import {z} from 'zod';
import {addMoney} from '../catalog/money';
import {CartProposalSchema, type CartProposal} from './proposal';
import {revalidateCartReview, type CartReviewInput} from './revalidation';
import {CART_ADD, CART_BASELINE, CART_CREATE, CART_HANDOFF, CART_READ} from './storefront-operations';
import type {PcCartAddMutationVariables, PcCartBaselineQueryVariables, PcCartCreateMutationVariables, PcCartReadQueryVariables} from './storefront-cart.generated';
import {CartServiceConfig, createCartRequest, invalid} from './storefront-cart-request.server';
import {exact, lineCost, mapCart, privateCartKey, sameMoney} from './storefront-cart-map.server';

type ReadResult = {status:'ready'; review:CartReviewInput} | {status:'unavailable'};
type WriteResult = {status:'applied'; privateCartId:string; review:CartReviewInput} |
  {status:'rejected'|'uncertain'|'stale'};
type CheckoutResult = {status:'ready';url:string;review:CartReviewInput} | {status:'stale'|'unavailable'};
const payload = z.object({
  cart:z.object({id:privateCartKey}).nullable(), userErrors:z.array(z.object({code:z.string().nullable()})),
  warnings:z.array(z.object({code:z.string()})),
});

function validate(id:string|null,input:CartProposal) {
  const proposal = CartProposalSchema.parse(input);
  if ((id !== null && !privateCartKey.safeParse(id).success) || proposal.lines.some(line => !line.variantId.startsWith('gid://shopify/ProductVariant/'))) return invalid();
  return proposal;
}

function desired(before:CartReviewInput,proposal:Pick<CartProposal,'lines'>) {
  const quantities = new Map(before.lines.map(line => [line.variantId,line.quantity]));
  let total = before.total;
  for (const line of proposal.lines) {
    const item = before.variants.find(v => v.variantId === line.variantId)!;
    quantities.set(item.variantId,(quantities.get(item.variantId) ?? 0) + line.quantity);
    total = exact(addMoney(total,lineCost(item.price,line.quantity)));
  }
  for (const [id,count] of quantities) {
    const item = before.variants.find(v => v.variantId === id)!;
    const rule = item.quantityRule;
    if (!item.availableForSale || item.currentlyNotInStock || count > item.quantityAvailable || count < rule.minimum ||
        (rule.maximum !== null && count > rule.maximum) || count % rule.increment !== 0) return invalid();
  }
  return {quantities,total};
}

function checkoutEligible(cart:CartReviewInput) {
  // Reuse the same cart-wide quantity and inventory policy without adding a line.
  return cart.lines.length > 0 && desired(cart,{lines:[]}).quantities.size > 0;
}

/** Server-only transport. The caller must reserve its durable action before apply
 * and consume a distinct handoff confirmation before checkout. Never serialize
 * the private cart ID or configuration to the buyer. */
export function createStorefrontCartService(input:unknown, dependencies:{fetch:typeof fetch;now:()=>number}) {
  const parsed = CartServiceConfig.safeParse(input);
  if (!parsed.success) return {ok:false as const,error:'invalid_configuration' as const};
  const config = parsed.data;
  const request = createCartRequest(config,dependencies.fetch);
  const context = {country:config.country,language:config.language};
  let lastTime = 0;
  function clock() {
    const time = dependencies.now();
    if (!Number.isSafeInteger(time) || time < lastTime) return invalid();
    lastTime = time;
    return time;
  }
  const policy = () => ({now:clock(),maxAgeMs:60_000});
  function fresh(time:number, observed:number) {return time >= observed && time - observed < 60_000;}

  async function load(id:string|null,proposal:CartProposal,handoff=false) {
    const variables:PcCartBaselineQueryVariables = {...context,ids:proposal.lines.map(line => line.variantId)};
    const started = clock();
    const data = id === null ? await request(CART_BASELINE,variables)
      : await request(handoff ? CART_HANDOFF : CART_READ,{...variables,id} satisfies PcCartReadQueryVariables);
    const review = await mapCart(data,id,proposal,config,started);
    if (!fresh(clock(),started)) return invalid();
    return {review,cart:data.cart};
  }
  async function prepare(id:string|null,input:CartProposal):Promise<ReadResult> {
    try {
      const proposal = validate(id,input);
      const {review} = await load(id,proposal);
      desired(review,proposal);
      if (clock() >= proposal.expiresAt) return {status:'unavailable'};
      return {status:'ready',review};
    } catch {return {status:'unavailable'};}
  }
  /** Read the current cart even after the original addition expires. The caller
   * may reconcile a reservation or present a new read-only checkout review. */
  async function readCurrent(id:string,input:CartProposal):Promise<ReadResult> {
    try {
      const proposal = validate(id,input);
      const {review} = await load(id,proposal);
      return {status:'ready',review};
    } catch {return {status:'unavailable'};}
  }
  async function apply(id:string|null,input:CartProposal,baseline:CartReviewInput):Promise<WriteResult> {
    let dispatched = false;
    try {
      const proposal = validate(id,input);
      const {review:before} = await load(id,proposal);
      const match = await revalidateCartReview(baseline,before,policy());
      if (!match.ok || match.status !== 'unchanged') return {status:'stale'};
      const expected = desired(before,proposal);
      const lines = proposal.lines.map(line => ({merchandiseId:line.variantId,quantity:line.quantity}));
      const actionTime = clock();
      if (actionTime >= proposal.expiresAt || !fresh(actionTime,baseline.fetchedAt)) return {status:'rejected'};
      dispatched = true;
      const data = id === null
        ? await request(CART_CREATE,{...context,input:{buyerIdentity:{countryCode:config.country},lines}} satisfies PcCartCreateMutationVariables)
        : await request(CART_ADD,{...context,cartId:id,lines} satisfies PcCartAddMutationVariables);
      const result = payload.parse(id === null ? data.cartCreate : data.cartLinesAdd);
      // A post-dispatch error, warning or null cart gives no proof that the write
      // did not happen. The authority quarantines this operation for reconciliation.
      if (!result.cart || result.warnings.length || result.userErrors.length || (id !== null && id !== result.cart.id)) return {status:'uncertain'};
      const {review:after} = await load(result.cart.id,proposal);
      if (after.lines.length !== expected.quantities.size || after.lines.some(line => expected.quantities.get(line.variantId) !== line.quantity)
          || !sameMoney(after.total,expected.total)) return {status:'uncertain'};
      const expectedVariants = new Map(before.variants.map(v => [v.variantId,JSON.stringify(v)]));
      if (after.variants.length !== expectedVariants.size || after.variants.some(v => JSON.stringify(v) !== expectedVariants.get(v.variantId))) return {status:'uncertain'};
      if (before.lines.some(prior => !after.lines.some(line => line.variantId === prior.variantId && line.lineRef === prior.lineRef))) return {status:'uncertain'};
      if (id !== null && (before.subtotalEstimated !== after.subtotalEstimated || before.totalEstimated !== after.totalEstimated)) return {status:'uncertain'};
      return {status:'applied',privateCartId:result.cart.id,review:after};
    } catch {return {status:dispatched ? 'uncertain' : 'rejected'};}
  }
  async function checkout(id:string,input:CartProposal,baseline:CartReviewInput):Promise<CheckoutResult> {
    try {
      const proposal = validate(id,input);
      const {review,cart} = await load(id,proposal,true);
      const checked = await revalidateCartReview(baseline,review,policy());
      if (!checked.ok || checked.status !== 'unchanged' || !checkoutEligible(review)) return {status:'stale'};
      const {checkoutUrl} = z.object({checkoutUrl:z.string().max(4096)}).parse(cart);
      const url = new URL(checkoutUrl);
      if (url.protocol !== 'https:' || url.host !== config.checkoutHost || url.username || url.password) return {status:'unavailable'};
      if (!fresh(clock(),baseline.fetchedAt)) return {status:'stale'};
      return {status:'ready',review,url:url.href};
    } catch {return {status:'unavailable'};}
  }
  return {ok:true as const,value:{prepare,readCurrent,apply,checkout}};
}
