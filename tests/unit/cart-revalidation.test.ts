import {describe, expect, it, vi} from 'vitest';
import {observeCartReview, revalidateCartReview, type CartReviewInput} from '../../app/features/cart/revalidation';

const policy = {now: 1_100, maxAgeMs: 200};
const money = (amount: string, currencyCode: 'USD' | 'CAD' = 'USD') => ({amount, currencyCode});
const variant = (name: string) => ({
  variantId: 'fixture:variant:' + name, productId: 'fixture:product:' + name,
  price: money('19.999'), availableForSale: true, quantityAvailable: 5,
  currentlyNotInStock: false, quantityRule: {minimum: 1, maximum: 10, increment: 1},
});
const line = (name: string) => ({
  lineRef: name.repeat(64), variantId: 'fixture:variant:' + name, configurationHash: '0'.repeat(64),
  quantity: 2, unitPrice: money('19.999'), subtotal: money('39.998'), total: money('39.998'),
});
function observation() {
  return {
    fetchedAt: 1_000, source: {kind: 'fixture' as const, dataset: 'demo', version: 'v1'},
    context: {market: 'retail', country: 'US', language: 'EN'}, cartRef: 'd'.repeat(64),
    currency: 'USD', linesComplete: true, variants: [variant('a'), variant('b')],
    lines: [line('a'), line('b')], subtotal: money('79.996'), total: money('79.996'),
    subtotalEstimated: true, totalEstimated: true,
  } satisfies CartReviewInput;
}
type Draft = ReturnType<typeof observation>;
const mutate = (change: (draft: Draft) => void) => {
  const draft = observation();
  change(draft);
  return draft;
};

describe('material cart review observations', () => {
  it('binds canonical reviewed facts across transport ordering, fetch time and exact decimal spelling', async () => {
    const original = observation();
    const fresh = mutate(draft => {
      draft.fetchedAt = policy.now;
      draft.lines.reverse();
      draft.variants.reverse();
      draft.total.amount = '079.99600';
    });
    const first = await observeCartReview(original, policy);
    const result = await revalidateCartReview(original, fresh, policy);
    expect(first.ok && result.ok && result.current.fingerprint).toEqual(first.ok && first.observation.fingerprint);
    expect(result).toMatchObject({ok: true, status: 'unchanged', changes: []});
    expect(result.ok && Object.isFrozen(result.current.facts.lines)).toBe(true);
    expect(result.ok && Object.isFrozen(result.current.facts.variants[0]?.quantityRule)).toBe(true);
  });

  it.each([
    ['cart', 'source', (d: Draft) => { d.source.version = 'v2'; }],
    ['cart', 'context', (d: Draft) => { d.context.country = 'CA'; }],
    ['cart', 'cartRef', (d: Draft) => { d.cartRef = 'e'.repeat(64); }],
    ['cart', 'subtotal', (d: Draft) => { d.subtotal.amount = '79.997'; }],
    ['cart', 'total', (d: Draft) => { d.total.amount = '79.997'; }],
    ['cart', 'subtotalEstimated', (d: Draft) => { Object.assign(d, {subtotalEstimated: false}); }],
    ['cart', 'totalEstimated', (d: Draft) => { Object.assign(d, {totalEstimated: false}); }],
    ['variant', 'productId', (d: Draft) => { d.variants[0]!.productId = 'fixture:product:c'; }],
    ['variant', 'price', (d: Draft) => { d.variants[0]!.price.amount = '20.000000000000000001'; }],
    ['variant', 'availableForSale', (d: Draft) => { d.variants[0]!.availableForSale = false; }],
    ['variant', 'quantityAvailable', (d: Draft) => { d.variants[0]!.quantityAvailable = 0; }],
    ['variant', 'currentlyNotInStock', (d: Draft) => { d.variants[0]!.currentlyNotInStock = true; }],
    ['variant', 'quantityRule', (d: Draft) => { d.variants[0]!.quantityRule.maximum = 3; }],
    ['variant', 'added', (d: Draft) => { d.variants.push(variant('c')); }],
    ['variant', 'removed', (d: Draft) => { d.lines.pop(); d.variants.pop(); }],
    ['line', 'added', (d: Draft) => { d.lines.push({...line('a'), lineRef: 'f'.repeat(64)}); }],
    ['line', 'removed', (d: Draft) => { d.lines.pop(); }],
    ['line', 'variantId', (d: Draft) => { d.lines[0]!.variantId = d.variants[1]!.variantId; }],
    ['line', 'configurationHash', (d: Draft) => { d.lines[0]!.configurationHash = 'f'.repeat(64); }],
    ['line', 'quantity', (d: Draft) => { d.lines[0]!.quantity = 3; }],
    ['line', 'unitPrice', (d: Draft) => { d.lines[0]!.unitPrice = money('19.5'); }],
    ['line', 'subtotal', (d: Draft) => { d.lines[0]!.subtotal = money('39'); }],
    ['line', 'total', (d: Draft) => { d.lines[0]!.total = money('39'); }],
  ] as const)('reports a changed %s %s', async (scope, field, change) => {
    const original = observation();
    const prior = await observeCartReview(original, policy);
    const result = await revalidateCartReview(original, mutate(change), policy);
    expect(result).toMatchObject({ok: true, status: 'changed'});
    expect(result.ok && result.changes).toContainEqual(expect.objectContaining({scope, field}));
    expect(result.ok && result.current.fingerprint).not.toBe(prior.ok && prior.observation.fingerprint);
    expect(Object.isFrozen(result)).toBe(true);
    expect(result.ok && Object.isFrozen(result.changes) && result.changes.every(Object.isFrozen)).toBe(true);
  });

  it.each([true, false])('rejects inconsistent digest and field diff when material values match = %s', async equalFacts => {
    const original = observation();
    const fresh = equalFacts ? observation() : {...observation(), total: money('78.996')};
    const firstHash = new Uint8Array(32);
    const nextHash = new Uint8Array(32);
    if (equalFacts) nextHash[0] = 1;
    const hashing = vi.spyOn(crypto.subtle, 'digest')
      .mockResolvedValueOnce(firstHash.buffer).mockResolvedValueOnce(nextHash.buffer);
    try {
      const result = await revalidateCartReview(original, fresh, policy);
      expect(result).toEqual({ok: false, reason: 'invalid_observation'});
      expect(Object.isFrozen(result)).toBe(true);
      expect(hashing).toHaveBeenCalledTimes(2);
    } finally {
      hashing.mockRestore();
    }
  });

  it('reports complete market-currency and merchant switches even at the same numeric price', async () => {
    const reviewed = observation();
    const converted = mutate(draft => {
      Object.assign(draft, {currency: 'CAD'});
      for (const amount of [draft.total, draft.subtotal, ...draft.variants.map(v => v.price), ...draft.lines.flatMap(l => [l.unitPrice, l.total, l.subtotal])]) amount.currencyCode = 'CAD';
    });
    const change = await revalidateCartReview(reviewed, converted, policy);
    expect(change.ok && change.changes).toContainEqual({scope: 'cart', field: 'currency'});

    const shop = {
      ...reviewed, source: {kind: 'storefront', merchant: 'one.myshopify.com', apiVersion: '2026-04'},
      variants: [{...variant('a'), variantId: 'gid://shopify/ProductVariant/1', productId: 'gid://shopify/Product/1'}],
      lines: [],
    };
    const merchant = await revalidateCartReview(shop, {...shop, source: {...shop.source, merchant: 'two.myshopify.com'}}, policy);
    expect(merchant.ok && merchant.changes).toEqual([{scope: 'cart', field: 'source'}]);
  });

  it.each([
    ['unknown inventory', (d: Draft) => { Object.assign(d.variants[0]!, {quantityAvailable: {status: 'unknown'}}); }],
    ['missing rule', (d: Draft) => { Reflect.deleteProperty(d.variants[0]!, 'quantityRule'); }],
    ['noncanonical provider identity', (d: Draft) => { d.variants[0]!.productId = 'gid://shopify/Product/1'; }],
    ['incomplete pagination', (d: Draft) => { Object.assign(d, {linesComplete: false}); }],
    ['duplicate variant', (d: Draft) => { d.variants.push(variant('a')); }],
    ['duplicate line', (d: Draft) => { d.lines.push(line('a')); }],
    ['dangling variant', (d: Draft) => { d.lines[0]!.variantId = 'fixture:variant:c'; }],
    ['cart currency', (d: Draft) => { d.total.currencyCode = 'CAD'; }],
    ['subtotal currency', (d: Draft) => { d.subtotal.currencyCode = 'CAD'; }],
    ['variant currency', (d: Draft) => { d.variants[0]!.price.currencyCode = 'CAD'; }],
    ['line currency', (d: Draft) => { d.lines[0]!.total.currencyCode = 'CAD'; }],
    ['invalid amount', (d: Draft) => { d.lines[0]!.total.amount = 'NaN'; }],
    ['line quantity', (d: Draft) => { d.lines[0]!.quantity = 0; }],
    ['secret identifier', (d: Draft) => { d.cartRef = 'secret-marker'; }],
    ['extra checkout data', (d: Draft) => { Object.assign(d, {checkoutUrl: 'secret-marker'}); }],
  ] as const)('rejects %s with an opaque error', async (_label, change) => {
    expect(await revalidateCartReview(observation(), mutate(change), policy)).toEqual({ok: false, reason: 'invalid_observation'});
  });

  it('rejects old, reversed or future observations independently of value equality', async () => {
    const current = observation();
    expect(await revalidateCartReview({...current, fetchedAt: 900}, current, policy)).toMatchObject({reason: 'stale_observation'});
    expect(await revalidateCartReview(current, {...current, fetchedAt: 999}, policy)).toMatchObject({reason: 'out_of_order'});
    expect(await revalidateCartReview(current, {...current, fetchedAt: 1101}, policy)).toMatchObject({reason: 'future_observation'});
  });

  it.each([{now: NaN, maxAgeMs: 1}, {now: -1, maxAgeMs: 1}, {now: 10, maxAgeMs: Infinity}, {now: 10, maxAgeMs: 0}])(
    'fails closed for an invalid clock or freshness window', async invalidClock => {
      expect(await observeCartReview(observation(), invalidClock)).toEqual({ok: false, reason: 'invalid_clock'});
    },
  );

  it('returns an opaque error for unreadable input', async () => {
    const unreadable = new Proxy({}, {get() { throw new Error('secret-marker'); }});
    expect(await observeCartReview(unreadable, policy)).toEqual({ok: false, reason: 'invalid_observation'});
  });
});
