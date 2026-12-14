import {describe, expect, it} from 'vitest';
import {createStorefrontCatalog, STOREFRONT_API_VERSION} from '../../app/features/catalog/storefront-transport.server';
import {validateEvidenceSnapshot} from '../../app/features/catalog/evidence';

describe('authorized development store catalog', () => {
  it('reads search, product and variant evidence from the configured merchant', async () => {
    const merchant = process.env.PRIVATE_STOREFRONT_SHOP;
    const privateToken = process.env.PRIVATE_STOREFRONT_API_TOKEN;
    const query = process.env.PROOF_CART_LIVE_QUERY?.trim();
    if (!merchant || !privateToken || !query || process.env.PROOF_CART_LIVE_READ !== '1') {
      throw new Error('Set the opt-in flag, development shop, private token and a query matching a published test product.');
    }
    const context = {market: 'retail', country: 'US', language: 'EN'} as const;
    const catalog = createStorefrontCatalog({merchant, privateToken, context, requestMode: 'background'}, {fetch, now: Date.now});
    if (!catalog.ok) throw new Error('Invalid Storefront configuration');
    const search = await catalog.value.search({query, limit: 3, context});
    if (!search.ok) throw new Error('Storefront search failed: ' + search.error);
    const product = search.value.observation.products[0];
    const variant = product?.variants[0];
    if (!product || !variant) throw new Error('The query needs a published product with a variant.');
    const detail = await catalog.value.getProduct({productId: product.id, context});
    const variants = await catalog.value.getVariants({variantIds: [variant.id], context});
    if (!detail.ok || !variants.ok) throw new Error('Storefront detail or variant read failed.');
    for (const snapshot of [search.value, detail.value, variants.value]) {
      const checked = await validateEvidenceSnapshot(snapshot, {now: Date.now(), maxAgeMs: 60_000});
      expect(checked.ok).toBe(true);
      const source = snapshot.observation.source;
      expect(source.kind === 'storefront' && source.merchant === merchant && source.apiVersion === STOREFRONT_API_VERSION).toBe(true);
    }
    expect(detail.value.observation.products.some(item => item.id === product.id)).toBe(true);
    expect(variants.value.observation.products.some(item => item.variants.some(row => row.id === variant.id))).toBe(true);
  }, 30_000);
});
