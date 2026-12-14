import type {CatalogSnapshot} from '../catalog/evidence';
import type {Money} from '../catalog/money';
import {validateCartProposal, type CartProposal} from './proposal';
import {observeCartReview, revalidateCartReview, type CartObservation, type CartReviewChange, type CartReviewInput} from './revalidation';

export interface FixtureCartProvider {
  read(proposal: CartProposal): Promise<CartReviewInput>;
  /** Atomically check the exact baseline and expiry, apply, and verify the expected delta. */
  apply(proposal: CartProposal, baseline: CartReviewInput): Promise<CartReviewInput>;
  checkout(proposal: CartProposal): Promise<{review: CartReviewInput; url: string}>;
}

type Summary = Readonly<{
  stage: 'review' | 'cart';
  token: string;
  lines: CartProposal['lines'];
  total: Money;
  subtotal: Money;
  observedAt: number;
  expiresAt: number;
}>;
type ErrorCode = 'invalid' | 'expired' | 'stale' | 'busy' | 'uncertain' | 'unavailable' | 'ineligible';
export type BuyerChange = Readonly<{
  scope: 'cart' | 'variant' | 'line'; field: string; variantId?: string; before?: string; after?: string;
}>;
type Failure = Readonly<{stage: 'error'; code: ErrorCode; changes?: readonly BuyerChange[]}>;
export type CartView = Summary | Failure | Readonly<{stage: 'handoff'; url: string}>;
type Review = {
  proposal: CartProposal;
  baseline: CartReviewInput;
  first?: Summary;
  second?: Summary;
};
type Session = {
  provider: FixtureCartProvider;
  touched: number;
  phase: 'idle' | 'preparing' | 'review' | 'applying' | 'cart' | 'opening' | 'uncertain';
  review?: Review;
  attempted: Map<string, number>;
  applied?: CartProposal;
};
const MAX_AGE = 60_000;
const SESSION_TTL = 30 * MAX_AGE;
const fail = (code: ErrorCode): Failure => Object.freeze({stage: 'error', code});
const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);

function matchesSelection(proposal: CartProposal, snapshot: CatalogSnapshot, before: CartReviewInput) {
  if (!same(snapshot.observation.source, before.source) || !same(snapshot.observation.context, before.context)) return false;
  const offered = snapshot.observation.products.flatMap(product => product.variants);
  return proposal.lines.every(line => {
    const variant = offered.find(row => row.id === line.variantId);
    const current = before.variants.find(row => row.variantId === line.variantId);
    if (!variant || !current || variant.productId !== current.productId) return false;
    return (['price', 'availableForSale', 'quantityRule', 'quantityAvailable', 'currentlyNotInStock'] as const)
      .every(key => variant[key].status === 'known' && same(variant[key].value, current[key]));
  });
}

function eligibleCart(facts: CartObservation['facts']) {
  if (!facts.lines.length) return false;
  const quantities = new Map<string, number>();
  for (const line of facts.lines) {
    quantities.set(line.variantId, (quantities.get(line.variantId) ?? 0) + line.quantity);
    const variant = facts.variants.find(item => item.variantId === line.variantId)!;
    const rule = variant.quantityRule;
    if (line.quantity < rule.minimum || line.quantity % rule.increment !== 0 ||
      (rule.maximum !== null && line.quantity > rule.maximum)) return false;
  }
  return facts.variants.every(item => {
    const quantity = quantities.get(item.variantId);
    return quantity === undefined || (item.availableForSale && !item.currentlyNotInStock && item.quantityAvailable >= quantity);
  });
}

function summary(stage: Summary['stage'], lines: CartProposal['lines'], total: Money, subtotal: Money, observedAt: number, expiresAt: number): Summary {
  return Object.freeze({stage, token: crypto.randomUUID(), lines: Object.freeze(lines.map(
    ({variantId, quantity}) => Object.freeze({variantId, quantity}))), total: Object.freeze({...total}), subtotal: Object.freeze({...subtotal}), observedAt, expiresAt});
}

// This object owns exactly one fixture cart per session in this worker lifetime.
// No network provider may be attached without durable reservation and reconciliation.
export function createFixtureAuthority(options: {
  createProvider: (session: string) => FixtureCartProvider;
  checkoutHost: string;
  now?: () => number;
}) {
  const sessions = new Map<string, Session>();
  const now = options.now ?? Date.now;
  let lastTime = 0;
  function clock() {
    const time = now();
    if (!Number.isSafeInteger(time) || time < lastTime) throw new Error('Clock unavailable');
    lastTime = time;
    return time;
  }
  const policy = () => ({now: clock(), maxAgeMs: MAX_AGE});
  const busy = (s: Session) => ['preparing', 'applying', 'opening'].includes(s.phase);

  function open(id: string, time: number): Session | undefined {
    for (const [key, value] of sessions) {
      if (!busy(value) && time - value.touched >= SESSION_TTL) sessions.delete(key);
    }
    let session = sessions.get(id);
    if (!session && sessions.size < 256) {
      session = {provider: options.createProvider(id), phase: 'idle', touched: time, attempted: new Map()};
      sessions.set(id, session);
    }
    return session;
  }

  async function prepare(id: string, proposal: CartProposal, snapshot: CatalogSnapshot): Promise<CartView> {
    if (!/^[a-zA-Z0-9_-]{16,128}$/.test(id)) return fail('invalid');
    let session: Session | undefined;
    let reserved = false;
    try {
      const time = clock();
      session = open(id, time);
      if (!session || busy(session)) return fail('busy');
      if (session.phase === 'uncertain') return fail('uncertain');
      for (const [key, expiry] of session.attempted) if (expiry <= time) session.attempted.delete(key);
      if (session.attempted.has(proposal.proposalId) || session.attempted.size >= 128) return fail('invalid');
      session.phase = 'preparing';
      reserved = true;
      session.touched = time;
      delete session.review;
      const checked = await validateCartProposal(proposal, snapshot, {now: time, maxAgeMs: MAX_AGE});
      if (!checked.ok || checked.notices.length) return fail('ineligible');
      const selected = checked.value;
      const baseline = structuredClone(await session.provider.read(selected));
      const observed = await observeCartReview(baseline, policy());
      if (!observed.ok || !matchesSelection(selected, snapshot, baseline)) return fail('stale');
      if (clock() >= selected.expiresAt) return fail('expired');
      const first = summary('review', selected.lines, checked.merchandiseSubtotal, checked.merchandiseSubtotal, baseline.fetchedAt, selected.expiresAt);
      session.review = {proposal: selected, first, baseline};
      session.phase = 'review';
      return first;
    } catch {return fail('unavailable');}
    finally {if (reserved && session?.phase === 'preparing') session.phase = 'idle';}
  }

  function stale(changes: readonly CartReviewChange[], before: CartReviewInput, after: CartReviewInput): Failure {
    const buyerChanges = changes.map((change): BuyerChange => {
      const {scope, field} = change;
      const find = (observation: CartReviewInput) => {
        if (change.scope === 'cart') return observation;
        if (change.scope === 'line') return observation.lines.find(row => row.lineRef === change.id);
        return observation.variants.find(row => row.variantId === change.id);
      };
      const old = find(before);
      const current = find(after);
      const row = current ?? old;
      const variantId = row && 'variantId' in row ? row.variantId : undefined;
      const display = (record: typeof row): string | undefined => {
        if (!record) return 'Absent';
        if (field === 'added' || field === 'removed') return 'Present';
        if (['cartRef', 'source', 'context', 'configurationHash'].includes(field)) return undefined;
        const value: unknown = record[field as keyof typeof record];
        if (typeof value === 'object' && value !== null && 'amount' in value && 'currencyCode' in value)
          return String(value.currencyCode) + ' ' + String(value.amount);
        if (field === 'quantityRule' && 'quantityRule' in record) {
          const rule = record.quantityRule;
          return 'Minimum ' + rule.minimum + ', maximum ' + (rule.maximum ?? 'unlimited') + ', increment ' + rule.increment;
        }
        return String(value);
      };
      const prior = display(old);
      const next = display(current);
      return Object.freeze({scope, field, ...(variantId && {variantId}),
        ...(prior !== undefined && {before: prior}), ...(next !== undefined && {after: next})});
    });
    return Object.freeze({stage: 'error', code: 'stale', changes: Object.freeze(buyerChanges)});
  }
  async function confirmCart(id: string, token: string): Promise<CartView> {
    const session = sessions.get(id);
    const review = session?.review;
    if (!session || !review || review.first?.token !== token) return fail('invalid');
    let reserved = false;
    let dispatched = false;
    try {
      if (clock() >= review.first.expiresAt) return fail('expired');
      if (session.phase === 'cart' && review.second) return review.second;
      if (session.phase === 'uncertain') return fail('uncertain');
      if (session.phase !== 'review') return fail('busy');
      session.phase = 'applying';
      reserved = true;
      const fresh = await session.provider.read(review.proposal);
      const result = await revalidateCartReview(review.baseline, fresh, policy());
      if (!result.ok) return fail('stale');
      if (result.status === 'changed') return stale(result.changes, review.baseline, fresh);
      if (clock() >= review.first.expiresAt) return fail('expired');
      session.attempted.set(review.proposal.proposalId, review.proposal.expiresAt);
      dispatched = true;
      const applied = structuredClone(await session.provider.apply(review.proposal, fresh));
      const actual = await session.provider.read(review.proposal);
      const verified = await revalidateCartReview(applied, actual, policy());
      if (!verified.ok || verified.status !== 'unchanged' || !eligibleCart(verified.current.facts)) return fail('uncertain');
      const expiresAt = Math.min(applied.fetchedAt + MAX_AGE, clock() + MAX_AGE);
      const second = summary('cart', actual.lines, verified.current.facts.total, verified.current.facts.subtotal, actual.fetchedAt, expiresAt);
      review.second = second;
      review.baseline = applied;
      session.applied = review.proposal;
      session.phase = 'cart';
      return second;
    } catch {return fail(dispatched ? 'uncertain' : 'unavailable');}
    finally {
      if (reserved && session.phase === 'applying') {
        session.phase = dispatched ? 'uncertain' : 'idle';
        if (!dispatched) delete session.review;
      }
    }
  }

  async function confirmCheckout(id: string, token: string): Promise<CartView> {
    const session = sessions.get(id);
    const review = session?.review;
    if (!session || !review?.second || review.second.token !== token || session.phase !== 'cart') return fail('invalid');
    session.phase = 'opening';
    try {
      if (clock() >= review.second.expiresAt) return fail('expired');
      const {review: fresh, url} = await session.provider.checkout(review.proposal);
      const result = await revalidateCartReview(review.baseline, fresh, policy());
      if (!result.ok) return fail('stale');
      if (result.status === 'changed') return stale(result.changes, review.baseline, fresh);
      const link = new URL(url);
      if (link.protocol !== 'https:' || link.host !== options.checkoutHost || link.username || link.password) return fail('invalid');
      if (clock() >= review.second.expiresAt) return fail('expired');
      return Object.freeze({stage: 'handoff', url: link.href});
    } catch {return fail('unavailable');}
    finally {
      session.phase = 'idle';
      delete session.review;
    }
  }
  async function refreshCart(id: string): Promise<CartView> {
    const session = sessions.get(id);
    if (!session) return fail('invalid');
    if (busy(session)) return fail('busy');
    if (session.phase === 'uncertain') return fail('uncertain');
    const proposal = session.applied;
    if (!proposal) return fail('invalid');
    session.phase = 'preparing';
    delete session.review;
    try {
      if (clock() - session.touched >= SESSION_TTL) return fail('expired');
      const baseline = structuredClone(await session.provider.read(proposal));
      const observed = await observeCartReview(baseline, policy());
      if (!observed.ok || !eligibleCart(observed.observation.facts)) return fail('ineligible');
      const expiresAt = baseline.fetchedAt + MAX_AGE;
      if (clock() >= expiresAt) return fail('expired');
      const second = summary('cart', baseline.lines, baseline.total, baseline.subtotal, baseline.fetchedAt, expiresAt);
      session.review = {proposal, baseline, second};
      session.phase = 'cart';
      session.touched = clock();
      return second;
    } catch {return fail('unavailable');}
    finally {if (session.phase === 'preparing') session.phase = 'idle';}
  }
  return {prepare, confirmCart, confirmCheckout, refreshCart};
}
