import {z} from 'zod';
import type {FreshnessPolicy} from '../catalog/evidence';
import {CatalogContextSchema, MoneySchema, ProductIdSchema, QuantityRuleSchema, SourceSchema, VariantIdSchema} from '../catalog/schemas';

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const integer = z.int().min(0).max(2147483647);
const clock = z.int().min(0);
const currency = z.enum(['USD', 'CAD', 'EUR', 'GBP']);

// Input comes from the trusted adapter. Hash references keep cart keys and line
// customization values out of the review record, change report and errors.
const variant = z.strictObject({
  variantId: VariantIdSchema,
  productId: ProductIdSchema,
  price: MoneySchema,
  availableForSale: z.boolean(),
  quantityAvailable: integer,
  currentlyNotInStock: z.boolean(),
  quantityRule: QuantityRuleSchema,
}).readonly();

const line = z.strictObject({
  lineRef: digest,
  variantId: VariantIdSchema,
  // Digest of canonical attributes and selling-plan identity, including absence.
  configurationHash: digest,
  quantity: integer.min(1),
  unitPrice: MoneySchema,
  subtotal: MoneySchema,
  total: MoneySchema,
}).readonly();

const inputSchema = z.strictObject({
  fetchedAt: clock,
  source: SourceSchema,
  context: CatalogContextSchema,
  cartRef: digest,
  currency,
  linesComplete: z.literal(true),
  variants: z.array(variant).min(1).max(253),
  lines: z.array(line).max(250),
  subtotal: MoneySchema,
  total: MoneySchema,
  subtotalEstimated: z.boolean(),
  totalEstimated: z.boolean(),
});

export type CartReviewInput = z.output<typeof inputSchema>;
type Variant = z.output<typeof variant>;
type Line = z.output<typeof line>;
type ReviewFacts = Readonly<Omit<CartReviewInput, 'fetchedAt' | 'linesComplete' | 'variants' | 'lines'> & {
  variants: readonly Variant[];
  lines: readonly Line[];
}>;

export type CartObservation = Readonly<{fetchedAt: number; facts: ReviewFacts; fingerprint: string}>;
type Invalid = Readonly<{ok: false; reason: 'invalid_observation' | 'invalid_clock' | 'stale_observation' | 'future_observation' | 'out_of_order'}>;
type Observed = Invalid | Readonly<{ok: true; observation: CartObservation}>;
const invalid = (reason: Invalid['reason']): Invalid => Object.freeze({ok: false, reason});

function consistent(input: CartReviewInput): boolean {
  const variants = new Set(input.variants.map(item => item.variantId));
  const lines = new Set(input.lines.map(item => item.lineRef));
  const variantPrefix = input.source.kind === 'fixture' ? 'fixture:' : 'gid://shopify/';
  return variants.size === input.variants.length && lines.size === input.lines.length
    && input.total.currencyCode === input.currency && input.subtotal.currencyCode === input.currency
    && input.variants.every(item => item.variantId.startsWith(variantPrefix) && item.productId.startsWith(variantPrefix) && item.price.currencyCode === input.currency)
    && input.lines.every(item => variants.has(item.variantId) && [item.unitPrice, item.subtotal, item.total].every(cost => cost.currencyCode === input.currency));
}

function sorted<T>(rows: T[], key: (row: T) => string): readonly T[] {
  return Object.freeze(rows.sort((a, b) => {
    const left = key(a);
    const right = key(b);
    return left < right ? -1 : Number(left > right);
  }));
}

/** Check a complete server observation. An unchanged result alone grants no authority. */
export async function observeCartReview(input: unknown, policy: FreshnessPolicy): Promise<Observed> {
  try {
    if (!Number.isSafeInteger(policy.now) || policy.now < 0 || !Number.isSafeInteger(policy.maxAgeMs) || policy.maxAgeMs <= 0) {
      return invalid('invalid_clock');
    }
    const parsed = inputSchema.safeParse(input);
    if (!parsed.success || !consistent(parsed.data)) return invalid('invalid_observation');
    const {fetchedAt, source, context, cartRef, currency, variants, lines, subtotal, total, subtotalEstimated, totalEstimated} = parsed.data;
    if (fetchedAt > policy.now) return invalid('future_observation');
    if (policy.now - fetchedAt >= policy.maxAgeMs) return invalid('stale_observation');

    // Zod creates strict objects in schema-key order and MoneySchema normalizes
    // decimals. Only identities affect row order, never provider pagination.
    const facts: ReviewFacts = Object.freeze({
      source, context, cartRef, currency,
      variants: sorted(variants, item => item.variantId),
      lines: sorted(lines, item => item.lineRef),
      subtotal, total, subtotalEstimated, totalEstimated,
    });
    const bytes = new TextEncoder().encode(JSON.stringify(facts));
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    const fingerprint = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
    return Object.freeze({ok: true, observation: Object.freeze({fetchedAt, facts, fingerprint})});
  } catch {
    return invalid('invalid_observation');
  }
}

type CartField = Exclude<keyof ReviewFacts, 'variants' | 'lines'>;
export type CartReviewChange =
  | Readonly<{scope: 'cart'; field: CartField}>
  | Readonly<{scope: 'variant'; id: string; field: keyof Variant | 'added' | 'removed'}>
  | Readonly<{scope: 'line'; id: string; field: keyof Line | 'added' | 'removed'}>;

function compareRows<T extends object, K extends keyof T>(
  before: readonly T[], after: readonly T[], key: K, fields: readonly (keyof T)[],
  add: (id: string, field: keyof T | 'added' | 'removed') => void,
) {
  const prior = new Map(before.map(row => [row[key], row]));
  const current = new Map(after.map(row => [row[key], row]));
  for (const [id, row] of current) {
    const original = prior.get(id);
    if (original === undefined) add(String(id), 'added');
    else for (const field of fields) {
      if (JSON.stringify(original[field]) !== JSON.stringify(row[field])) add(String(id), field);
    }
  }
  for (const id of prior.keys()) {
    if (!current.has(id)) add(String(id), 'removed');
  }
}

type Comparison = Invalid | Readonly<{
  ok: true;
  status: 'unchanged' | 'changed';
  current: CartObservation;
  changes: readonly CartReviewChange[];
}>;

/** Recheck both observations at the supplied consumption time. The caller also
 * checks the buyer's absolute approval expiry and session/action bindings. */
export async function revalidateCartReview(reviewed: unknown, fresh: unknown, policy: FreshnessPolicy): Promise<Comparison> {
  const previous = await observeCartReview(reviewed, policy);
  if (!previous.ok) return previous;
  const next = await observeCartReview(fresh, policy);
  if (!next.ok) return next;
  if (next.observation.fetchedAt < previous.observation.fetchedAt) return invalid('out_of_order');

  const before = previous.observation.facts;
  const after = next.observation.facts;
  const changes: CartReviewChange[] = [];
  for (const field of ['source', 'context', 'cartRef', 'currency', 'subtotal', 'total', 'subtotalEstimated', 'totalEstimated'] as const) {
    if (JSON.stringify(before[field]) !== JSON.stringify(after[field])) changes.push({scope: 'cart', field});
  }
  compareRows(before.variants, after.variants, 'variantId',
    ['productId', 'price', 'availableForSale', 'quantityAvailable', 'currentlyNotInStock', 'quantityRule'],
    (id, field) => changes.push({scope: 'variant', id, field}));
  compareRows(before.lines, after.lines, 'lineRef',
    ['variantId', 'configurationHash', 'quantity', 'unitPrice', 'subtotal', 'total'],
    (id, field) => changes.push({scope: 'line', id, field}));
  const sameFingerprint = previous.observation.fingerprint === next.observation.fingerprint;
  if (sameFingerprint !== (changes.length === 0)) return invalid('invalid_observation');
  return Object.freeze({
    ok: true,
    status: sameFingerprint ? 'unchanged' : 'changed',
    current: next.observation,
    changes: Object.freeze(changes.map(change => Object.freeze(change))),
  });
}
