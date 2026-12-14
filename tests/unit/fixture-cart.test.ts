// @vitest-environment node
import {describe, expect, it} from 'vitest';
import {createFixtureCart, FIXTURE_CHECKOUT_HOST} from '../../app/features/cart/fixture-cart.server';
import type {CartProposal} from '../../app/features/cart/proposal';
import {runPlanner} from '../../app/features/planner/planner';
import {createFixtureCatalog} from '../../app/features/catalog/fixture-adapter';
import {FIXTURE_CONTEXT, FIXTURE_SOURCE} from '../../app/features/catalog/fixture-data';

const time = 100_000;
const now = () => time;
async function plan(query = 'cup', quantity = 2): Promise<CartProposal> {
  const result = await runPlanner({query, quantity, currency: 'USD'}, {
    catalog: createFixtureCatalog({now}), now, source: FIXTURE_SOURCE, context: FIXTURE_CONTEXT,
  });
  if (!result.ok || !result.candidates[0]) throw new Error('Test planner failed');
  return result.candidates[0].proposal;
}

describe('session-owned fixture cart', () => {
  it('applies the exact delta to a complete cart and issues unique synthetic checkout URLs', async () => {
    const cart = createFixtureCart({now});
    const first = await plan();
    const before = await cart.read(first);
    expect(before.lines).toEqual([]);
    await expect(cart.checkout(first)).rejects.toThrow();
    const saved = await cart.apply(first, before);
    expect(saved.total.amount).toBe('39.998');
    const bottle = await plan('bottle', 1);
    const two = await cart.apply(bottle, await cart.read(bottle));
    expect(two.lines.map(line => line.quantity).sort()).toEqual([1, 2]);
    expect(two.total.amount).toBe('68.498');
    const one = await cart.checkout(bottle);
    const another = await cart.checkout(bottle);
    expect(new URL(one.url).origin).toBe('https://' + FIXTURE_CHECKOUT_HOST);
    expect(another.url).not.toBe(one.url);
    expect(another.review.lines).toEqual(two.lines);
  });

  it('rejects concurrent additions based on the same review and all stale retries', async () => {
    const cart = createFixtureCart({now});
    const selected = await plan();
    const reviewed = await cart.read(selected);
    const results = await Promise.allSettled([cart.apply(selected, reviewed), cart.apply(selected, reviewed)]);
    expect(results.map(item => item.status).sort()).toEqual(['fulfilled', 'rejected']);
    await expect(cart.apply(selected, reviewed)).rejects.toThrow();
    expect((await cart.read(selected)).lines[0]?.quantity).toBe(2);
  });

  it('enforces cumulative inventory while supporting a line quantity above ten', async () => {
    const cart = createFixtureCart({now});
    const ten = await plan('cup', 10);
    await cart.apply(ten, await cart.read(ten));
    const pair = await plan();
    expect((await cart.apply(pair, await cart.read(pair))).total.amount).toBe('239.988');
    await expect(cart.apply(pair, await cart.read(pair))).rejects.toThrow();
    expect((await cart.read(pair)).lines[0]?.quantity).toBe(12);
  });

  it('rejects changed totals, foreign carts, wrong currency, unknown stock, malformed and expired proposals', async () => {
    const cart = createFixtureCart({now});
    const selected = await plan();
    const before = await cart.read(selected);
    await expect(cart.apply(selected, {...before, total: {amount: '1', currencyCode: 'USD'}})).rejects.toThrow();
    await expect(createFixtureCart({now}).apply(selected, before)).rejects.toThrow();
    await expect(cart.read({...selected, currency: 'EUR'})).rejects.toThrow();
    await expect(cart.read(await plan('bag', 1))).rejects.toThrow();
    const malformed = {...selected, lines: []};
    await expect(cart.read(malformed)).rejects.toThrow();
    await expect(cart.apply(malformed, before)).rejects.toThrow();
    await expect(cart.apply({...selected, expiresAt: time}, before)).rejects.toThrow();
    await expect(cart.read({...selected, lines: [{variantId: 'fixture:variant:missing', quantity: 1}]})).rejects.toThrow();
    expect((await cart.read(selected)).lines).toEqual([]);
  });

  it('rejects unavailable variants even if an internal caller constructs a proposal for one', async () => {
    const cart = createFixtureCart({now});
    const base = await plan();
    const unavailable = {...base, lines: [{variantId: 'fixture:variant:sold-out', quantity: 1}]};
    await expect(cart.apply(unavailable, await cart.read(unavailable))).rejects.toThrow();
    const backordered = {...base, lines: [{variantId: 'fixture:variant:backorder', quantity: 1}]};
    await expect(cart.apply(backordered, await cart.read(backordered))).rejects.toThrow();
  });
});
