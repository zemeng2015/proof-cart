import {createHash} from 'node:crypto';
import {validateCartProposal, type CartProposal} from '../app/features/cart/proposal';
import {observeCartReview, revalidateCartReview, type CartReviewInput} from '../app/features/cart/revalidation';
import {matchesSelection, eligibleCart, staleCartReview, type CartView} from '../app/features/cart/fixture-authority.server';
import type {CatalogSnapshot} from '../app/features/catalog/evidence';
import type {Money} from '../app/features/catalog/money';
import type {createStorefrontCartService} from '../app/features/cart/storefront-cart.server';
import type {LedgerBinding, LiveCartLedger} from './live-cart-ledger.mjs';

export type LiveCartProvider = Extract<ReturnType<typeof createStorefrontCartService>, {ok:true}>['value'];
type ErrorCode = Extract<CartView,{stage:'error'}>['code'];
type Summary = Extract<CartView,{token:string}>;
type Review = {binding:LedgerBinding; baseline:CartReviewInput; summary:Summary; proposal:CartProposal};
type Session = {touched:number; busy:boolean; review?:Review; applied?:CartProposal; previous?:string};

const AGE = 60_000;
const SESSION_TTL = 15 * AGE;
const digest = (...fields:string[]) => createHash('sha256').update(JSON.stringify(fields)).digest('hex');
export const liveCartRef = (session:string) => digest('live-cart-v1',session);
const fail = (code:ErrorCode):CartView => ({stage:'error',code});
const ledgerError = (status:string):CartView => {
  if (status === 'pending' || status === 'busy') return fail('busy');
  if (status === 'stale' || status === 'expired' || status === 'uncertain' || status === 'unavailable') return fail(status);
  return fail('invalid');
};

export function createLiveAuthority(options:{
  ledger:LiveCartLedger; providerFor:(session:string)=>LiveCartProvider; checkoutHost:string; now?:()=>number;
}) {
  const {ledger,providerFor,checkoutHost} = options;
  const now = options.now ?? Date.now;
  const sessions = new Map<string,Session>();
  const owner = (session:string) => ({session,cart:liveCartRef(session)});
  const policy = () => ({now:now(),maxAgeMs:AGE});

  async function withSession(id:string, create:boolean, action:(s:Session)=>Promise<CartView>):Promise<CartView> {
    const time = now();
    if (!Number.isSafeInteger(time) || time < 0 || !/^[A-Za-z0-9_-]{16,128}$/.test(id)) return fail('invalid');
    for (const [key,state] of sessions) if (!state.busy && time-state.touched >= SESSION_TTL) sessions.delete(key);
    let state = sessions.get(id);
    if (!state) {
      if (!create) return fail('invalid');
      if (sessions.size >= 128) return fail('busy');
      state = {touched:time,busy:false};
      sessions.set(id,state);
    }
    if (state.busy) return fail('busy');
    if (time < state.touched) return fail('unavailable');
    state.busy = true;
    state.touched = time;
    try {return await action(state);} catch {return fail('unavailable');} finally {state.busy=false;}
  }

  function identity(id:string) {
    const found = ledger.providerIdentity(owner(id));
    if (found.status !== 'bound' || found.providerCartId === undefined) throw new Error('Cart unavailable');
    return found.providerCartId;
  }

  async function issue(id:string, s:Session, version:number, proposal:CartProposal, baseline:CartReviewInput,
    stage:'review'|'cart', merchandise?:Money):Promise<CartView> {
    const observed = await observeCartReview(baseline,policy());
    if (!observed.ok) return fail('stale');
    const {facts,fetchedAt,fingerprint} = observed.observation;
    if (stage === 'cart' && !eligibleCart(facts)) return fail('ineligible');
    const action = stage === 'cart' ? 'handoff' : 'apply';
    const expiresAt = stage === 'cart' ? fetchedAt+AGE : Math.min(proposal.expiresAt,fetchedAt+AGE);
    // An apply key stays stable across backend restarts and cart version changes.
    const operation = action === 'apply' ? digest(action,id,proposal.proposalId) : digest(action,id,String(version),fingerprint);
    const binding = {...owner(id),version,operation,action,digest:fingerprint,expiresAt} satisfies LedgerBinding;
    const permit = ledger.issue(binding);
    if (permit.status !== 'issued' || !permit.token) return ledgerError(permit.status);
    const lines = stage === 'cart' ? facts.lines : proposal.lines;
    const summary:Summary = Object.freeze({
      stage,token:permit.token,expiresAt,observedAt:fetchedAt,
      lines:Object.freeze(lines.map(({variantId,quantity})=>Object.freeze({variantId,quantity}))),
      total:merchandise ?? facts.total,subtotal:merchandise ?? facts.subtotal,
    });
    s.review = {binding,proposal,baseline:structuredClone(baseline),summary};
    return summary;
  }

  function prepare(id:string, input:CartProposal, snapshot:CatalogSnapshot):Promise<CartView> {
    return withSession(id,true,async s=>{
      delete s.review;
      delete s.previous;
      const validated = await validateCartProposal(input,snapshot,policy());
      if (!validated.ok || validated.notices.length || snapshot.observation.source.kind !== 'storefront') return fail('ineligible');
      const proposal = validated.value;
      const cart = ledger.bind(owner(id));
      if (cart.status !== 'ready' || cart.version === undefined) return ledgerError(cart.status);
      const current = await providerFor(id).prepare(identity(id),proposal);
      if (current.status !== 'ready') return fail('unavailable');
      if (!matchesSelection(proposal,snapshot,current.review)) return fail('stale');
      return issue(id,s,cart.version,proposal,current.review,'review',validated.merchandiseSubtotal);
    });
  }

  async function reserve(review:Review, fresh:CartReviewInput) {
    const delta = await revalidateCartReview(review.baseline,fresh,policy());
    if (!delta.ok) return {failure:fail('stale')} as const;
    const reservation = ledger.reserve({...review.binding,token:review.summary.token,currentDigest:delta.current.fingerprint});
    if (delta.status === 'changed') return {failure:staleCartReview(delta.changes,review.baseline,fresh)} as const;
    if (reservation.status !== 'reserved' || !reservation.receipt || reservation.version === undefined)
      return {failure:ledgerError(reservation.status)} as const;
    return {receipt:reservation.receipt,version:reservation.version} as const;
  }

  function confirmCart(id:string, token:string):Promise<CartView> {
    return withSession(id,false,async s=>{
      const review = s.review;
      if (s.previous === token && review?.summary.stage === 'cart' && now() < review.summary.expiresAt) return review.summary;
      if (!review || review.binding.action !== 'apply' || review.summary.token !== token) return fail('invalid');
      delete s.review;
      if (now() >= review.binding.expiresAt) return fail('expired');
      const provider = providerFor(id);
      const key = identity(id);
      const fresh = await provider.prepare(key,review.proposal);
      if (fresh.status !== 'ready') return fail('stale');
      const slot = await reserve(review,fresh.review);
      if ('failure' in slot && slot.failure) return slot.failure;
      const receipt = slot.receipt!;
      try {
        const applied = await provider.apply(key,review.proposal,review.baseline);
        if (applied.status !== 'applied') {
          const status = applied.status === 'uncertain' ? 'uncertain' : 'failed';
          const settled = ledger.settle({receipt,outcome:status});
          return settled.status === status ? fail(applied.status === 'rejected' ? 'ineligible' : applied.status) : fail('uncertain');
        }
        const observed = await observeCartReview(applied.review,policy());
        if (!observed.ok || !eligibleCart(observed.observation.facts)) throw new Error('Invalid cart result');
        const settled = ledger.settle({receipt,outcome:'applied',providerCartId:applied.privateCartId,resultDigest:observed.observation.fingerprint});
        if (settled.status !== 'applied') return fail('uncertain');
        s.previous = token;
        s.applied = review.proposal;
        return issue(id,s,slot.version!,review.proposal,applied.review,'cart');
      } catch {
        ledger.settle({receipt,outcome:'uncertain'});
        return fail('uncertain');
      }
    });
  }

  function confirmCheckout(id:string, token:string):Promise<CartView> {
    return withSession(id,false,async s=>{
      const review = s.review;
      if (!review || review.binding.action !== 'handoff' || review.summary.token !== token) return fail('invalid');
      delete s.review;
      if (now() >= review.binding.expiresAt) return fail('expired');
      const provider = providerFor(id);
      const key = identity(id);
      if (!key) return fail('invalid');
      const fresh = await provider.readCurrent(key,review.proposal);
      if (fresh.status !== 'ready') return fail('stale');
      const slot = await reserve(review,fresh.review);
      if ('failure' in slot && slot.failure) return slot.failure;
      const receipt = slot.receipt!;
      try {
        const handoff = await provider.checkout(key,review.proposal,review.baseline);
        if (handoff.status !== 'ready') {
          ledger.settle({receipt,outcome:'failed'});
          return fail(handoff.status);
        }
        const check = await revalidateCartReview(review.baseline,handoff.review,policy());
        const url = new URL(handoff.url);
        if (!check.ok || check.status !== 'unchanged' || !eligibleCart(check.current.facts) ||
          url.protocol !== 'https:' || url.host !== checkoutHost || url.username || url.password) {
          ledger.settle({receipt,outcome:'failed'});
          return check.ok && check.status === 'changed' ? staleCartReview(check.changes,review.baseline,handoff.review) : fail('invalid');
        }
        const settled = ledger.settle({receipt,outcome:'handoff',resultDigest:check.current.fingerprint});
        if (settled.status !== 'handoff') return ledgerError(settled.status);
        return {stage:'handoff',url:url.href};
      } catch {
        ledger.settle({receipt,outcome:'failed'});
        return fail('unavailable');
      }
    });
  }

  function refreshCart(id:string):Promise<CartView> {
    return withSession(id,false,async s=>{
      if (!s.applied) return fail('invalid');
      delete s.review;
      delete s.previous;
      const cart = ledger.bind(owner(id));
      const key = identity(id);
      if (!key || cart.version === undefined) return fail('unavailable');
      const current = await providerFor(id).readCurrent(key,s.applied);
      if (current.status !== 'ready') return fail('unavailable');
      return issue(id,s,cart.version,s.applied,current.review,'cart');
    });
  }
  return {prepare,confirmCart,confirmCheckout,refreshCart};
}
