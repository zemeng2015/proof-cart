import {matchRoutes, RouterContextProvider} from 'react-router';
import {describe, expect, it, vi} from 'vitest';
import {commerceContext} from '../../app/lib/commerce-context.server';
import {createCartForms} from '../../app/features/cart/cart-ui.server';
import {mapStorefrontResult} from '../../app/features/catalog/storefront-mapper.server';
import {loader as discover} from '../../app/routes/catalog';
import {loader as productDetails} from '../../app/routes/product';
import {loader as compare, action as updateSelection} from '../../app/routes/compare';
import {loader as planPage, action as plan} from '../../app/routes/plan';
import {loader as cartPage, action as cart} from '../../app/routes/cart';
import {loader as home} from '../../app/routes/home';

const origin = 'https://localhost';
const merchant = 'development-demo.myshopify.com';
const source = {kind: 'storefront' as const, merchant, apiVersion: '2026-04'};
const market = {market: 'retail', country: 'CA', language: 'FR'};
const price = {amount: '7.50', currencyCode: 'CAD' as const};
const productId = 'gid://shopify/Product/21';
const variantId = 'gid://shopify/ProductVariant/22';

async function setup() {
  const snapshot = await mapStorefrontResult('product', {product: {
    id: productId, title: 'Market mug', description: 'Handled cup', onlineStoreUrl: null, material: null,
    variants: {nodes: [{id: variantId, title: 'Rose', product: {id: productId}, price,
      availableForSale: true, currentlyNotInStock: false, quantityAvailable: 5,
      quantityRule: {minimum: 1, maximum: 5, increment: 1}}], pageInfo: {hasNextPage: false}},
  }}, {source, context: market, fetchedAt: 1000});
  if (!snapshot.ok) throw new Error('Invalid test snapshot');
  const catalog = {search: vi.fn().mockResolvedValue(snapshot), getProduct: vi.fn().mockResolvedValue(snapshot),
    getVariants: vi.fn().mockResolvedValue(snapshot)};
  const summary = {token: crypto.randomUUID(), lines: [{variantId, quantity: 1, privateLine: 'secret-line'}],
    subtotal: price, total: {...price, privateCost: 'secret-cost'}, observedAt: 1000, expiresAt: 60000,
    providerCartId: 'secret-cart'};
  const authority = {
    prepare: vi.fn().mockResolvedValue({...summary, stage: 'review'}),
    confirmCart: vi.fn().mockResolvedValue({...summary, stage: 'cart'}),
    confirmCheckout: vi.fn().mockResolvedValue({stage: 'handoff', url: origin + '/synthetic-checkout', providerCartId: 'secret-cart'}),
    refreshCart: vi.fn().mockResolvedValue({...summary, stage: 'cart'}),
  };
  const context = new RouterContextProvider();
  context.set(commerceContext, {planner: {catalog, source, context: market, now: () => 1000},
    forms: createCartForms(authority, () => 1000)});
  function args(path: string, fields?: Record<string, string>, cookie = '') {
    const request = new Request(origin + path, fields && {method: 'POST', headers: {Origin: origin, Cookie: cookie},
      body: new URLSearchParams(fields)});
    return {request, params: {productId}, context, url: new URL(request.url), pattern: path};
  }
  return {args, catalog, authority};
}

describe('buyer routes with injected Storefront services', () => {
  it('uses the configured market and preserves the public Shopify GID across detail and comparison links', async () => {
    const {args, catalog, authority} = await setup();
    const search = await discover(args('/catalog?q=mug'));
    expect(search.data).toMatchObject({live: true, result: {ok: true}});
    expect(catalog.search).toHaveBeenCalledWith({query: 'mug', limit: 20, context: market});
    const path = '/products/' + encodeURIComponent(productId);
    const params = matchRoutes([{path: '/products/:productId'}], path)?.[0]?.params;
    expect(params?.productId).toBe(productId);
    expect((await productDetails(args(path))).data.result.ok).toBe(true);
    expect((await compare(args('/compare?productId=' + encodeURIComponent(productId)))).data.ok).toBe(true);
    const redirect = await updateSelection(args('/compare', {productId}));
    expect(redirect).toBeInstanceOf(Response);
    expect(catalog.getProduct.mock.calls).toEqual(Array(3).fill([{productId, context: market}]));
    expect(home(args('/'))).toEqual({live: true});
    expect(planPage(args('/plan'))).toEqual({live: true});
    expect(cartPage(args('/cart'))).toEqual({live: true, sourceLabel: 'Shopify Storefront · ' + merchant + ' · API 2026-04'});
    for (const operation of Object.values(authority)) expect(operation).not.toHaveBeenCalled();
  });

  it('binds a real planner selection to its verified title and projects only buyer-visible fields through handoff', async () => {
    const {args, authority} = await setup();
    const planned = await plan(args('/plan', {query: 'mug', currency: 'CAD', quantity: '1'}));
    if (!planned.data.ok) throw new Error('Expected plan');
    const cookie = new Headers(planned.init?.headers).get('Set-Cookie')!.split(';')[0]!;
    const handle = planned.data.handles[variantId]!;
    const review = await cart(args('/cart', {action: 'review', handle}, cookie));
    if (review.data.stage !== 'review') throw new Error('Expected review');
    expect(review.data.lines).toEqual([{variantId, quantity: 1, label: 'Market mug · Rose'}]);
    expect(authority.confirmCart).not.toHaveBeenCalled();
    const updated = await cart(args('/cart', {action: 'apply', token: review.data.token}, cookie));
    if (updated.data.stage !== 'cart') throw new Error('Expected updated cart');
    expect(updated.data.lines[0]?.label).toBe('Market mug · Rose');
    expect(authority.confirmCheckout).not.toHaveBeenCalled();
    const handoff = await cart(args('/cart', {action: 'handoff', token: updated.data.token}, cookie));
    expect(handoff.data).toEqual({stage: 'handoff', url: origin + '/synthetic-checkout'});
    for (const result of [review, updated, handoff]) {
      expect(JSON.stringify(result.data)).not.toContain('secret-');
      expect(new Headers(result.init?.headers).get('Cache-Control')).toBe('no-store');
    }
  });
});
