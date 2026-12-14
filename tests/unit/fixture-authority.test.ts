// @vitest-environment node
import {describe, it, expect, vi} from 'vitest';
import {createFixtureAuthority, type CartView} from '../../app/features/cart/fixture-authority.server';
import {runPlanner} from '../../app/features/planner/planner';
import {createFixtureCatalog} from '../../app/features/catalog/fixture-adapter';
import {FIXTURE_CONTEXT, FIXTURE_SOURCE} from '../../app/features/catalog/fixture-data';
import type {CartReviewInput} from '../../app/features/cart/revalidation';

const session = 'buyer-session-000001';
const start = 100_000;
const money = (amount: string) => ({amount, currencyCode: 'USD' as const});
function token(view: CartView) {
  if (!('token' in view)) throw new Error(JSON.stringify(view));
  return view.token;
}

async function shop() {
  const time = {value: start};
  const now = () => time.value;
  const result = await runPlanner({query: 'cup', currency: 'USD', quantity: 2}, {
    source: FIXTURE_SOURCE, context: FIXTURE_CONTEXT, catalog: createFixtureCatalog({now}), now,
  });
  if (!result.ok) throw new Error('expected fixture plan');
  const proposal = result.candidates[0]!.proposal;
  const item = proposal.lines[0]!;
  const row = {
    productId: 'fixture:product:ceramic-cup', variantId: item.variantId, price: money('19.999'),
    availableForSale: true, quantityAvailable: 12, currentlyNotInStock: false,
    quantityRule: {minimum: 1, maximum: null, increment: 1},
  };
  const before: CartReviewInput = {
    fetchedAt: start, source: FIXTURE_SOURCE, context: FIXTURE_CONTEXT, cartRef: 'e'.repeat(64),
    linesComplete: true, variants: [row], lines: [], subtotal: money('0'), total: money('0'),
    currency: 'USD', subtotalEstimated: true, totalEstimated: true,
  };
  const after: CartReviewInput = {...before, subtotal: money('39.998'), total: money('39.998'),
    lines: [{lineRef: 'f'.repeat(64), configurationHash: 'a'.repeat(64), variantId: item.variantId,
      quantity: 2, unitPrice: row.price, subtotal: money('39.998'), total: money('39.998')}]};
  const state = {cart: before, url: 'https://proof-cart.example/checkouts/test'};
  const provider = {
    read: vi.fn(async () => structuredClone(state.cart)),
    apply: vi.fn(async () => {state.cart = after; return structuredClone(after);}),
    checkout: vi.fn(async () => ({review: structuredClone(state.cart), url: state.url})),
  };
  const authority = createFixtureAuthority({createProvider: () => provider, now, checkoutHost: 'proof-cart.example'});
  const prepare = () => authority.prepare(session, proposal, result.snapshot);
  const review = async () => token(await prepare());
  const cart = async () => token(await authority.confirmCart(session, await review()));
  return {authority, state, provider, time, proposal, snapshot: result.snapshot, prepare, review, cart, before, after};
}

describe('session-bound fixture cart approvals', () => {
  it('reserves once, returns a known duplicate without writing, consumes the second confirmation once', async () => {
    const f = await shop();
    const first = await f.review();
    expect(f.provider.apply).not.toHaveBeenCalled();
    expect(await f.authority.confirmCheckout(session, first)).toMatchObject({code: 'invalid'});
    const [success, competing] = await Promise.all([f.authority.confirmCart(session, first), f.authority.confirmCart(session, first)]);
    expect(competing).toMatchObject({code: 'busy'});
    expect(success).toMatchObject({stage: 'cart', total: money('39.998')});
    expect(await f.authority.confirmCart(session, first)).toEqual(success);
    expect(f.provider.apply).toHaveBeenCalledTimes(1);
    expect(f.provider.checkout).not.toHaveBeenCalled();
    expect(await f.authority.confirmCart(session, token(success))).toMatchObject({code: 'invalid'});
    expect(await f.authority.confirmCheckout(session, token(success))).toEqual({stage: 'handoff', url: f.state.url});
    expect(await f.authority.confirmCheckout(session, token(success))).toMatchObject({code: 'invalid'});
    expect(await f.prepare()).toMatchObject({code: 'invalid'});
  });

  it('rejects cross-session, tampered, superseded and missing approvals', async () => {
    const f = await shop();
    const superseded = await f.review();
    const current = await f.review();
    for (const [id, nonce] of [['other-buyer-session', current], [session, current + 'x'], [session, superseded]]) {
      expect(await f.authority.confirmCart(id!, nonce!)).toMatchObject({code: 'invalid'});
    }
    expect(await f.authority.prepare('short', f.proposal, f.snapshot)).toMatchObject({code: 'invalid'});
    expect(f.provider.apply).not.toHaveBeenCalled();
  });

  it('rejects expired and altered proposals and mismatch against the original observation', async () => {
    const f = await shop();
    expect(await f.authority.prepare(session, {...f.proposal, priceSnapshotHash: '0'.repeat(64)}, f.snapshot)).toMatchObject({code: 'ineligible'});
    f.before.variants = [];
    expect(await f.prepare()).toMatchObject({code: 'stale'});
    f.before.variants = f.after.variants.map(v => ({...v, quantityAvailable: 2}));
    expect(await f.prepare()).toMatchObject({code: 'stale'});
    f.before.variants = f.after.variants;
    f.before.source = {...FIXTURE_SOURCE, version: 'v2'};
    expect(await f.prepare()).toMatchObject({code: 'stale'});
    f.before.source = FIXTURE_SOURCE;
    const first = await f.review();
    f.time.value = f.proposal.expiresAt;
    expect(await f.authority.confirmCart(session, first)).toMatchObject({code: 'expired'});
    expect(f.provider.apply).not.toHaveBeenCalled();
  });

  it('checks expiry after each asynchronous validation, including URL fetching', async () => {
    const f = await shop();
    f.provider.read.mockImplementationOnce(async () => {f.time.value = f.proposal.expiresAt;return {...f.before, fetchedAt: f.time.value};});
    expect(await f.prepare()).toMatchObject({code: 'expired'});
    const g = await shop();
    const first = await g.review();
    g.provider.read.mockImplementationOnce(async () => {g.time.value = g.proposal.expiresAt - 1;return {...g.before, fetchedAt: g.time.value};});
    const second = token(await g.authority.confirmCart(session, first));
    g.time.value += 10;
    expect(await g.authority.confirmCheckout(session, second)).toMatchObject({code: 'expired'});
  });

  it('rejects price, inventory, cart or money changes observed while consuming approvals', async () => {
    const f = await shop();
    const first = await f.review();
    f.state.cart = {...f.before, total: money('21')};
    expect(await f.authority.confirmCart(session, first)).toMatchObject({code: 'stale', changes: [{field: 'total', before: 'USD 0', after: 'USD 21'}]});
    expect(await f.authority.confirmCart(session, first)).toMatchObject({code: 'invalid'});
    expect(f.provider.apply).not.toHaveBeenCalled();
    const g = await shop();
    const second = await g.cart();
    g.state.cart = {...g.after, lines: []};
    expect(await g.authority.confirmCheckout(session, second)).toMatchObject({code: 'stale', changes: [{field: 'removed', before: 'Present', after: 'Absent', variantId: 'fixture:variant:cup-blue'}]});
  });

  it('shows exact commercial changes and redacts internal identity and configuration hashes', async () => {
    const f = await shop();
    const second = await f.cart();
    const newRef = 'b'.repeat(64);
    f.state.cart = {...f.after, cartRef: newRef,
      variants: f.after.variants.map(v => ({...v, price: money('15'), quantityAvailable: 1,
        quantityRule: {minimum: 2, maximum: 4, increment: 2}})),
      lines: f.after.lines.map(l => ({...l, configurationHash: '3'.repeat(64), quantity: 3}))};
    const response = await f.authority.confirmCheckout(session, second);
    expect(response).toMatchObject({code: 'stale', changes: expect.arrayContaining([
      {scope: 'cart', field: 'cartRef'},
      {scope: 'line', field: 'configurationHash', variantId: 'fixture:variant:cup-blue'},
      {scope: 'line', field: 'quantity', variantId: 'fixture:variant:cup-blue', before: '2', after: '3'},
      {scope: 'variant', field: 'price', variantId: 'fixture:variant:cup-blue', before: 'USD 19.999', after: 'USD 15'},
      {scope: 'variant', field: 'quantityRule', variantId: 'fixture:variant:cup-blue',
        before: 'Minimum 1, maximum unlimited, increment 1', after: 'Minimum 2, maximum 4, increment 2'},
    ])});
    for (const privateValue of [newRef, 'f'.repeat(64), '3'.repeat(64)]) expect(JSON.stringify(response)).not.toContain(privateValue);
  });

  it('quarantines uncertain writes across retries and new proposal preparation', async () => {
    for (const mode of ['lost-reply','different-cart']) {
      const f = await shop();
      const first = await f.review();
      f.provider.apply.mockImplementationOnce(async () => {
        if (mode === 'lost-reply') throw new Error('secret');
        return f.after;
      });
      expect(await f.authority.confirmCart(session, first)).toEqual({stage: 'error', code: 'uncertain'});
      expect(await f.authority.confirmCart(session, first)).toMatchObject({code: 'uncertain'});
      expect(await f.prepare()).toMatchObject({code: 'uncertain'});
      expect(f.provider.apply).toHaveBeenCalledTimes(1);
    }
  });

  it('refreshes the same applied cart after checkout changes, expiry and handoff with no additional write', async () => {
    const f = await shop();
    expect(await f.authority.refreshCart(session)).toMatchObject({code: 'invalid'});
    await f.review();
    expect(await f.authority.refreshCart(session)).toMatchObject({code: 'invalid'});
    const original = await f.cart();
    f.state.cart = {...f.after, total: money('41')};
    expect(await f.authority.confirmCheckout(session, original)).toMatchObject({code: 'stale'});
    f.time.value += 60_100;
    f.state.cart.fetchedAt = f.time.value;
    const ready = await f.authority.refreshCart(session);
    expect(ready).toMatchObject({stage: 'cart', total: money('41')});
    expect(ready).not.toHaveProperty('url');
    expect(await f.authority.confirmCheckout(session, original)).toMatchObject({code: 'invalid'});
    expect(await f.authority.confirmCheckout(session, token(ready))).toMatchObject({stage: 'handoff'});
    const onceMore = await f.authority.refreshCart(session);
    expect(onceMore).toMatchObject({stage: 'cart'});
    expect(token(onceMore)).not.toEqual(token(ready));
    expect(f.provider.apply).toHaveBeenCalledTimes(1);
  });

  it('refuses empty, out-of-stock or quantity-rule-ineligible carts and expired sessions on refresh', async () => {
    const f = await shop();
    await f.cart();
    for (const cart of [f.before,
      {...f.after, variants: f.after.variants.map(v => ({...v, quantityAvailable: 1}))},
      {...f.after, variants: f.after.variants.map(v => ({...v, quantityRule: {...v.quantityRule, maximum: 1}}))}]) {
      f.state.cart = cart;
      expect(await f.authority.refreshCart(session)).toMatchObject({code: 'ineligible'});
    }
    f.provider.read.mockRejectedValueOnce(new Error('opaque'));
    expect(await f.authority.refreshCart(session)).toEqual({stage: 'error', code: 'unavailable'});
    f.time.value += 30 * 60_000;
    expect(await f.authority.refreshCart(session)).toMatchObject({code: 'expired'});
    expect(f.provider.apply).toHaveBeenCalledTimes(1);
  });

  it.each(['http://proof-cart.example/a', 'https://proof-cart.example.evil.invalid/a',
    'https://foo@proof-cart.example/','https://:x@proof-cart.example/', 'https://proof-cart.example:1234/', 'not a URL'])(
    'withholds unsafe provider URL %s', async url => {
      const f = await shop();
      const second = await f.cart();
      f.state.url = url;
      expect(await f.authority.confirmCheckout(session, second)).toMatchObject({stage: 'error'});
    });

  it('fails closed on invalid clocks, provider errors, and malformed fresh observations', async () => {
    const f = await shop();
    f.provider.read.mockRejectedValueOnce(new Error('private credential'));
    expect(await f.prepare()).toEqual({stage: 'error', code: 'unavailable'});
    const first = await f.review();
    f.provider.read.mockRejectedValueOnce(new Error('private response'));
    expect(await f.authority.confirmCart(session, first)).toEqual({stage: 'error', code: 'unavailable'});
    const retry = await f.review();
    f.provider.read.mockResolvedValueOnce({...f.before, variants: []});
    expect(await f.authority.confirmCart(session, retry)).toMatchObject({code: 'stale'});
    const second = await f.cart();
    f.state.cart = {...f.after, variants: []};
    expect(await f.authority.confirmCheckout(session, second)).toMatchObject({code: 'stale'});
    f.time.value = -1;
    expect(await f.prepare()).toEqual({stage: 'error', code: 'unavailable'});
  });
});
