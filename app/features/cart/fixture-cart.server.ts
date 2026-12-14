// This in-process provider is owned by one fixture authority session.
import {createFixtureCatalog} from '../catalog/fixture-adapter';
import {FIXTURE_CONTEXT} from '../catalog/fixture-data';
import type {Fact} from '../catalog/domain';
import {addMoney, multiplyMoney, type Money, type MoneyResult} from '../catalog/money';
import {CartProposalSchema, type CartProposal} from './proposal';
import {revalidateCartReview, type CartReviewInput} from './revalidation';

export const FIXTURE_CHECKOUT_HOST = 'proof-cart.example';
const maxAgeMs = 60_000;
type Quantities = ReadonlyMap<string, number>;

function fail(): never { throw new Error('Fixture cart could not be verified.'); }

function known<T>(fact: Fact<T>): T {
  return fact.status === 'known' ? fact.value : fail();
}

function exact(result: MoneyResult): Money {
  return result.ok ? result.value : fail();
}

async function hash(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}

// The proposal quantity is at most ten. A cart can contain multiple additions.
function lineCost(price: Money, quantity: number): Money {
  let sum: Money = {amount: '0', currencyCode: price.currencyCode};
  for (let remaining = quantity; remaining > 0; remaining -= 10) {
    sum = exact(addMoney(sum, exact(multiplyMoney(price, Math.min(remaining, 10)))));
  }
  return sum;
}

function eligible(variant: CartReviewInput['variants'][number], quantity: number): void {
  const rule = variant.quantityRule;
  if (!variant.availableForSale || variant.currentlyNotInStock || quantity > variant.quantityAvailable
      || quantity < rule.minimum || (rule.maximum !== null && quantity > rule.maximum) || quantity % rule.increment !== 0) fail();
}

export function createFixtureCart({now = Date.now}: {now?: () => number} = {}) {
  const catalog = createFixtureCatalog({now});
  const cartRef = hash(crypto.randomUUID());
  const configurationHash = hash('fixture-v1:no-attributes:no-selling-plan');
  let quantities: Quantities = new Map();

  async function project(proposal: CartProposal, rows: Quantities): Promise<CartReviewInput> {
    const variantIds = [...new Set([...rows.keys(), ...proposal.lines.map(line => line.variantId)])];
    const response = await catalog.getVariants({context: FIXTURE_CONTEXT, variantIds});
    if (!response.ok) return fail();
    const {products, fetchedAt, source, context} = response.value.observation;
    const variants = products.flatMap(product => product.variants.map(variant => ({
      productId: product.id, variantId: variant.id, price: known(variant.price),
      availableForSale: known(variant.availableForSale), currentlyNotInStock: known(variant.currentlyNotInStock),
      quantityAvailable: known(variant.quantityAvailable), quantityRule: known(variant.quantityRule),
    })));
    const lines: CartReviewInput['lines'] = [];
    let subtotal: Money = {amount: '0', currencyCode: proposal.currency};
    for (const variant of variants) {
      if (variant.price.currencyCode !== proposal.currency) return fail();
      const quantity = rows.get(variant.variantId);
      if (quantity === undefined) continue;
      eligible(variant, quantity);
      const cost = lineCost(variant.price, quantity);
      subtotal = exact(addMoney(subtotal, cost));
      lines.push({
        lineRef: await hash('line:' + variant.variantId), configurationHash: await configurationHash,
        variantId: variant.variantId, quantity, unitPrice: variant.price, subtotal: cost, total: cost,
      });
    }
    return {fetchedAt, source, context, cartRef: await cartRef, currency: proposal.currency,
      linesComplete: true, variants, lines, subtotal, total: subtotal, subtotalEstimated: false, totalEstimated: true};
  }

  async function read(input: CartProposal) {
    const proposal = CartProposalSchema.safeParse(input);
    if (!proposal.success) return fail();
    return project(proposal.data, quantities);
  }

  async function apply(input: CartProposal, reviewed: CartReviewInput): Promise<CartReviewInput> {
    const result = CartProposalSchema.safeParse(input);
    if (!result.success) return fail();
    const proposal = result.data;
    const initial = quantities;
    const before = await project(proposal, initial);
    const match = await revalidateCartReview(reviewed, before, {now: now(), maxAgeMs});
    if (!match.ok || match.status !== 'unchanged') return fail();

    const updated = new Map(initial);
    let expectedTotal = before.total;
    for (const line of proposal.lines) {
      const variant = before.variants.find(item => item.variantId === line.variantId)!;
      const quantity = (initial.get(line.variantId) ?? 0) + line.quantity;
      eligible(variant, quantity);
      updated.set(line.variantId, quantity);
      expectedTotal = exact(addMoney(expectedTotal, lineCost(variant.price, line.quantity)));
    }
    // Fetch all existing and selected merchandise again. Compare the complete
    // observation against the expected delta before publishing the new state.
    const after = await project(proposal, updated);
    const expectedLines = await Promise.all([...updated].map(async ([variantId, quantity]) => {
      const variant = before.variants.find(item => item.variantId === variantId)!;
      const cost = lineCost(variant.price, quantity);
      return {lineRef: await hash('line:' + variantId), configurationHash: await configurationHash,
        variantId, quantity, unitPrice: variant.price, subtotal: cost, total: cost};
    }));
    const expected = {...before, lines: expectedLines, subtotal: expectedTotal, total: expectedTotal};
    const post = await revalidateCartReview(expected, after, {now: now(), maxAgeMs});
    const commitTime = now();
    if (!post.ok || post.status !== 'unchanged' || !Number.isSafeInteger(commitTime)
        || commitTime < after.fetchedAt || commitTime - reviewed.fetchedAt >= maxAgeMs
        || commitTime >= proposal.expiresAt || quantities !== initial) return fail();
    quantities = updated;
    return after;
  }

  async function checkout(proposal: CartProposal) {
    const initial = quantities;
    if (!initial.size) return fail();
    const review = await read(proposal);
    if (quantities !== initial) return fail();
    return {review, url: 'https://' + FIXTURE_CHECKOUT_HOST + '/checkout/' + crypto.randomUUID()};
  }

  return Object.freeze({read, apply, checkout});
}
