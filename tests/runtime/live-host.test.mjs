import assert from 'node:assert/strict';
import {mkdtemp, realpath, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {chromium, expect} from '@playwright/test';
import app from '../../dist/server/index.js';
import {createLiveServices} from '../../.local/live-build/services.mjs';
import {startLiveHost} from '../../scripts/live-host.mjs';

const merchant = 'synthetic-merchant.myshopify.com';
const privateToken = 'private-header-sentinel';
const buyerIp = '192.0.2.83';
const checkout = 'https://' + merchant + '/checkouts/synthetic';
const cartId = 'gid://shopify/Cart/demo?key=server-private-id';

function mockShop() {
  const productId = 'gid://shopify/Product/90';
  const price = {amount: '9.99', currencyCode: 'USD'};
  const variant = {id: 'gid://shopify/ProductVariant/900', product: {id: productId}, title: 'Black',
    availableForSale: true, currentlyNotInStock: false, price, quantityAvailable: 4,
    quantityRule: {minimum: 1, maximum: 4, increment: 1}};
  const pageInfo = {hasNextPage: false};
  const product = {id: productId, title: 'Mock mug', description: 'A cup', onlineStoreUrl: null,
    material: null, variants: {nodes: [variant], pageInfo}};
  let cart;
  const mutations = [];
  const operations = [];
  async function fetcher(url, init) {
    assert.equal(url, 'https://' + merchant + '/api/2026-04/graphql.json');
    const headers = new globalThis.Headers(init.headers);
    assert.equal(headers.get('Shopify-Storefront-Private-Token'), privateToken);
    assert.equal(headers.get('Shopify-Storefront-Buyer-IP'), buyerIp);
    const {query, variables} = JSON.parse(init.body);
    const [, kind, name] = query.match(/\b(query|mutation) (Pc\w+)/);
    operations.push(name);
    if (kind === 'mutation') mutations.push(name);
    let data;
    switch (name) {
      case 'PcSearch':
        data = {search: {nodes: [{...product, __typename: 'Product'}], pageInfo}};
        break;
      case 'PcProductById':
        assert.equal(variables.id, productId);
        data = {product};
        break;
      case 'PcCartBaseline':
        data = {nodes: [variant]};
        break;
      case 'PcCartCreate': {
        assert.equal(cart, undefined);
        assert.deepEqual(variables.input.lines, [{merchandiseId: variant.id, quantity: 1}]);
        const line = {__typename: 'CartLine', id: 'gid://shopify/CartLine/demo',
          quantity: 1, attributes: [], parentRelationship: null, sellingPlanAllocation: null,
          discountAllocations: [], merchandise: variant, cost: {amountPerQuantity: price, subtotalAmount: price, totalAmount: price}};
        cart = {id: cartId, totalQuantity: 1, buyerIdentity: {countryCode: 'US'}, attributes: [],
          discountCodes: [], discountAllocations: [], appliedGiftCards: [],
          cost: {subtotalAmount: price, totalAmount: price, subtotalAmountEstimated: true, totalAmountEstimated: true},
          lines: {pageInfo, nodes: [line]}};
        data = {cartCreate: {cart: {id: cartId}, warnings: [], userErrors: []}};
        break;
      }
      case 'PcCartRead':
      case 'PcCartHandoff':
        assert.ok(cart);
        assert.equal(variables.id, cartId);
        data = {nodes: [variant], cart: name === 'PcCartHandoff' ? {...cart, checkoutUrl: checkout} : cart};
        break;
      default: throw new Error('Unexpected Storefront operation');
    }
    return globalThis.Response.json({data, extensions: {context: {country: 'US', language: 'EN'}}},
      {headers: {'X-Shopify-API-Version': '2026-04'}});
  }
  return {fetcher, mutations, operations};
}

test('Chromium follows the compiled Storefront catalog and both separate approvals on the Node host', {timeout: 60_000}, async () => {
  const dir = await mkdtemp(join(await realpath(tmpdir()), 'proof-cart-chromium-'));
  const shop = mockShop();
  let runtime, server, browser;
  try {
    runtime = createLiveServices({merchant, checkoutHost: merchant, privateToken, buyerIp, ledgerDirectory: dir}, {fetch: shop.fetcher});
    server = await startLiveHost({app, services: runtime.services, port: 0});
    const origin = 'http://127.0.0.1:' + server.address().port;
    browser = await chromium.launch();
    const context = await browser.newContext({baseURL: origin, serviceWorkers: 'block'});
    const outside = [];
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === origin) return route.continue();
      outside.push(url.origin);
      return route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    await page.goto('/catalog');
    await page.getByRole('searchbox').fill('mug');
    await page.getByRole('button', {name: 'Search', exact: true}).click();
    await page.getByRole('link', {name: 'Mock mug', exact: true}).click();
    await expect(page.getByRole('heading', {level: 1})).toHaveText('Mock mug');
    await page.getByRole('link', {name: 'Compare Mock mug'}).click();
    await expect(page.getByRole('status')).toHaveText('1 of 3 products selected');
    assert.ok(shop.operations.includes('PcProductById'));

    await page.goto('/plan');
    await page.getByLabel('What are you looking for?').fill('mug');
    await page.getByRole('button', {name: 'Find alternatives'}).click();
    await page.getByRole('button', {name: 'Review Mock mug for cart'}).click();
    await expect(page.getByRole('heading', {name: 'Review your proposed addition'})).toBeVisible();
    const checkoutLink = page.getByRole('link', {name: 'Open Shopify Checkout'});
    await expect(checkoutLink).toHaveCount(0);
    assert.deepEqual(shop.mutations, []);

    await page.getByRole('button', {name: 'Confirm addition to Shopify cart'}).click();
    await expect(page.getByRole('heading', {name: 'Review your updated cart'})).toBeVisible();
    await expect(page.locator('.proposal-total')).toHaveText('USD 9.99');
    await expect(checkoutLink).toHaveCount(0);
    assert.deepEqual(shop.mutations, ['PcCartCreate']);
    assert.ok(!shop.operations.includes('PcCartHandoff'));

    await page.getByRole('button', {name: 'Confirm checkout handoff'}).click();
    await expect(checkoutLink).toBeVisible();
    await expect(checkoutLink).toHaveAttribute('href', checkout);
    assert.equal(shop.operations.filter(name => name === 'PcCartHandoff').length, 1);
    assert.deepEqual(shop.mutations, ['PcCartCreate']);
    assert.deepEqual(outside, []);
    assert.equal(context.pages().length, 1);
    assert.equal(new URL(page.url()).origin, origin);
    const html = await page.content();
    for (const secret of [privateToken, buyerIp, 'server-private-id']) assert.ok(!html.includes(secret));
  } finally {
    await browser?.close();
    if (server) await new Promise(resolve => server.close(resolve));
    runtime?.close();
    await rm(dir, {recursive: true, force: true});
  }
});
