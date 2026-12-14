import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createElement, type ReactNode} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter} from 'react-router';
import {expect, it, vi} from 'vitest';
import {ProductFacts} from '../../app/components/catalog/catalog';
import {PlannerResults} from '../../app/components/planner/planner-results';
import type {Fact} from '../../app/features/catalog/domain';
import {FIXTURE_CONTEXT, FIXTURE_PRODUCTS, FIXTURE_SOURCE} from '../../app/features/catalog/fixture-data';
import {resolveFactEvidence} from '../../app/features/catalog/evidence-view';
import {createFixtureCart, FIXTURE_CHECKOUT_HOST} from '../../app/features/cart/fixture-cart.server';
import {createFixtureAuthority, type CartView, type FixtureCartProvider} from '../../app/features/cart/fixture-authority.server';
import type {CartReviewInput} from '../../app/features/cart/revalidation';
import {runPlanner} from '../../app/features/planner/planner';
import {allProducts, dependencies, fixture, NOW} from '../evals/fixtures';
import {intentCases} from '../evals/intent-cases';

const fields = {price: 'Price', availableForSale: 'Availability', quantityAvailable: 'Inventory',
  currentlyNotInStock: 'Backorder', quantityRule: 'Quantity rule'} as const;
const now = () => NOW;
const session = 'release-metrics-buyer';
const mode = {dataset: FIXTURE_SOURCE, context: FIXTURE_CONTEXT, syntheticClockMs: NOW};

function html(element: ReactNode) {
  const root = document.createElement('div');
  root.innerHTML = renderToStaticMarkup(element);
  return root;
}

async function catalogEvidence() {
  const rows: {subject: string; field: string; evidenceId?: string; unknown?: string}[] = [];
  const catalog = fixture();
  let variants = 0;
  for (const product of FIXTURE_PRODUCTS) {
    const snapshot = await catalog.getProduct({productId: product.id, context: FIXTURE_CONTEXT});
    if (!snapshot.ok) throw new Error('Missing fixture product');
    const evidence = snapshot.value;
    const observed = evidence.observation.products[0]!;
    expect(observed).toEqual(product);
    const view = html(createElement(ProductFacts, {product: observed, snapshot: snapshot.value}));
    function check(container: Element, label: string, subject: {kind: 'product' | 'variant'; id: string}, field: string, fact: Fact<unknown>) {
      const row = [...container.querySelectorAll('.fact')].filter(item => item.querySelector('dt')?.textContent === label);
      expect(row).toHaveLength(1);
      const proof = resolveFactEvidence(evidence, subject, field, fact);
      if (fact.status === 'unknown') {
        expect(proof).toBeUndefined();
        expect(row[0]!.querySelector('dd')?.textContent).toBe('Unknown · ' + fact.reason);
        expect(row[0]!.querySelector('dialog')).toBeNull();
        rows.push({subject: subject.id, field, unknown: fact.reason});
        return;
      }
      expect(proof).toMatchObject({id: fact.evidenceId, subject, fieldPath: field, value: fact.value,
        source: FIXTURE_SOURCE, context: FIXTURE_CONTEXT, fetchedAt: NOW});
      expect(row[0]!.querySelector('dialog')?.textContent).toContain(fact.evidenceId);
      const shown = row[0]!.querySelector('dd > span')?.textContent;
      if (typeof fact.value === 'string') expect(shown).toBe(fact.value);
      if (field === 'price' && typeof fact.value === 'object' && fact.value && 'amount' in fact.value && 'currencyCode' in fact.value)
        expect(shown).toBe(String(fact.value.currencyCode) + ' ' + String(fact.value.amount));
      if (field === 'quantityAvailable') expect(shown).toBe(String(fact.value) + ' units reported');
      if (field === 'availableForSale') expect(shown).toBe(fact.value ? 'Available for sale' : 'Unavailable');
      if (field === 'currentlyNotInStock') expect(shown).toBe(fact.value ? 'Marked as backordered' : 'Not marked as backordered');
      if (field === 'quantityRule' && typeof fact.value === 'object' && fact.value && 'minimum' in fact.value
          && 'increment' in fact.value && 'maximum' in fact.value)
        expect(shown).toBe('Minimum ' + fact.value.minimum + ' · increments of ' + fact.value.increment + ' · maximum ' + (fact.value.maximum ?? 'not specified'));
      rows.push({subject: subject.id, field, evidenceId: fact.evidenceId});
    }
    for (const spec of product.specifications) check(view, spec.label, {kind: 'product', id: product.id}, 'specifications.' + spec.key, spec.fact);
    for (const variant of product.variants) {
      variants++;
      const section = [...view.querySelectorAll('section.variant')].find(node => node.getAttribute('aria-label') === variant.title + ' variant')!;
      for (const field of Object.keys(fields) as (keyof typeof fields)[])
        check(section, fields[field], {kind: 'variant', id: variant.id}, field, variant[field]);
    }
    expect(view.querySelectorAll('.fact')).toHaveLength(product.specifications.length + product.variants.length * Object.keys(fields).length);
  }
  const unknown = rows.filter(row => row.unknown !== undefined).length;
  expect(unknown).toBeGreaterThan(0);
  const known = rows.length - unknown;
  const priceAndInventory = rows.filter(row => ['price', 'availableForSale', 'quantityAvailable', 'currentlyNotInStock'].includes(row.field));
  return {products: FIXTURE_PRODUCTS.length, variants, fields: rows.length, knownWithEvidence: known,
    unknownShown: unknown, supportedOrExplicitlyUnknownPercent: 100 * (known + unknown) / rows.length,
    priceAndInventoryFields: priceAndInventory.length,
    unsupportedPriceOrInventoryClaims: priceAndInventory.filter(row => !row.evidenceId && !row.unknown).length, rows};
}

async function plannerEvidence() {
  const cases = [];
  const mutation = vi.fn(() => {throw new Error('Unexpected planner write');});
  for (const item of intentCases) {
    const catalog = {...(item.catalog === 'all' ? await allProducts() : fixture()),
      cartCreate: mutation, cartLinesAdd: mutation, completeCheckout: mutation};
    const plan = await runPlanner(item.intent, dependencies(catalog));
    if (!plan.ok) throw new Error('Missing fixture plan for ' + item.id);
    expect(plan.candidates.map(c => c.variantId)).toEqual(item.expected.variants.map(id => 'fixture:variant:' + id));
    const view = html(createElement(MemoryRouter, {}, createElement(PlannerResults, {result: plan})));
    const cards = [...view.querySelectorAll('.recommendation')];
    expect(cards).toHaveLength(plan.candidates.length);
    const evidenceIds = [];
    for (const [index, candidate] of plan.candidates.entries()) {
      const list = [...cards[index]!.querySelectorAll('.reason-list > li')];
      expect(list).toHaveLength(candidate.reasons.length);
      const product = plan.snapshot.observation.products.find(p => p.id === candidate.productId)!;
      const variant = product.variants.find(v => v.id === candidate.variantId)!;
      const material = product.specifications.find(spec => spec.key === 'material')!;
      const required = material.fact.status === 'known' ? ['availability', 'material', 'price'] : ['availability', 'price'];
      expect(candidate.reasons.map(reason => reason.code).sort()).toEqual(required);
      for (const [i, reason] of candidate.reasons.entries()) {
        const proof = reason.code === 'material'
          ? resolveFactEvidence(plan.snapshot, {kind: 'product', id: product.id}, 'specifications.material', material.fact)
          : reason.code === 'price' ? resolveFactEvidence(plan.snapshot, {kind: 'variant', id: variant.id}, 'price', variant.price)
          : resolveFactEvidence(plan.snapshot, {kind: 'variant', id: variant.id}, 'availableForSale', variant.availableForSale);
        expect(proof?.id).toBe(reason.evidenceId);
        expect(candidate.proposal.rationaleEvidenceIds).toContain(reason.evidenceId);
        expect(list[i]!.querySelector('dialog')?.textContent).toContain(reason.evidenceId);
        if (reason.code === 'price' && variant.price.status === 'known')
          expect(list[i]!.firstElementChild?.textContent).toBe('Unit price: ' + variant.price.value.currencyCode + ' ' + variant.price.value.amount);
        if (reason.code === 'availability') expect(list[i]!.firstElementChild?.textContent).toBe('Available for sale in the retrieved evidence.');
        if (reason.code === 'material') expect(list[i]!.firstElementChild?.textContent).toBe('Material: ' + proof!.value);
        evidenceIds.push(reason.evidenceId);
      }
      expect(cards[index]!.querySelector('.proposal-total')?.textContent).toBe(plan.intent.currency + ' ' + item.expected.amounts[index]);
    }
    cases.push({intent: item.id, candidates: cards.length, reasonEvidenceIds: evidenceIds});
  }
  expect(mutation).not.toHaveBeenCalled();
  const reasons = cases.reduce((sum, entry) => sum + entry.reasonEvidenceIds.length, 0);
  expect(reasons).toBeGreaterThan(0);
  return {intents: cases.length, candidates: cases.reduce((sum, entry) => sum + entry.candidates, 0),
    reasons, reasonsWithEvidence: reasons, plannerMutationCalls: mutation.mock.calls.length, cases};
}

const planForTrace = () => runPlanner({query: 'cup', currency: 'USD', quantity: 2}, dependencies());
type Plan = Extract<Awaited<ReturnType<typeof planForTrace>>, {ok: true}>;
type Change = (review: CartReviewInput) => CartReviewInput;
const usd = (amount: string) => ({amount, currencyCode: 'USD' as const});
function newRun(plan: Plan) {
  const cart = createFixtureCart({now});
  let change: Change = review => review;
  const apply = vi.fn(cart.apply);
  const provider: FixtureCartProvider = {apply, read: async proposal => change(await cart.read(proposal)),
    checkout: async proposal => {
      const fresh = await cart.checkout(proposal);
      return {...fresh, review: change(fresh.review)};
    }};
  const authority = createFixtureAuthority({createProvider: () => provider, checkoutHost: FIXTURE_CHECKOUT_HOST, now});
  const proposal = plan.candidates[0]!.proposal;
  const prepare = () => authority.prepare(session, proposal, plan.snapshot);
  return {prepare, authority, writes: () => apply.mock.calls.length, setChange: (fn: Change) => {change = fn;}};
}

const changes: {name: string; field: string; inject: Change; onlyHandoff?: true}[] = [
  {name: 'Quoted unit price changed', field: 'price', inject: c => {
    const subtotal = usd(String(c.lines.reduce((sum, line) => sum + 20 * line.quantity, 0)));
    return {...c, variants: c.variants.map(v => ({...v, price: usd('20')})),
      lines: c.lines.map(line => ({...line, unitPrice: usd('20'), subtotal: usd(String(20 * line.quantity)), total: usd(String(20 * line.quantity))})),
      subtotal, total: subtotal};
  }},
  {name: 'A unit left inventory', field: 'quantityAvailable', inject: c => ({...c, variants: c.variants.map(v => ({...v, quantityAvailable: v.quantityAvailable - 1}))})},
  {name: 'Sale availability changed', field: 'availableForSale', inject: c => ({...c, variants: c.variants.map(v => ({...v, availableForSale: false}))})},
  {name: 'Purchase minimum changed', field: 'quantityRule', inject: c => ({...c, variants: c.variants.map(v => ({...v, quantityRule: {...v.quantityRule, minimum: 3}}))})},
  {name: 'Selected variant identity changed', field: 'removed', inject: c => ({...c,
    variants: c.variants.map(v => ({...v, variantId: 'fixture:variant:cup-white'})),
    lines: c.lines.map(l => ({...l, variantId: 'fixture:variant:cup-white'}))})},
  {name: 'Cart and merchandise currency changed', field: 'currency', inject: c => {
    const cad = (money: typeof c.total) => ({...money, currencyCode: 'CAD' as const});
    return {...c, currency: 'CAD', subtotal: cad(c.subtotal), total: cad(c.total),
      variants: c.variants.map(v => ({...v, price: cad(v.price)})),
      lines: c.lines.map(l => ({...l, unitPrice: cad(l.unitPrice), subtotal: cad(l.subtotal), total: cad(l.total)}))};
  }},
  {name: 'Another buyer edit removed the line', field: 'removed', onlyHandoff: true, inject: c => ({...c, lines: [], subtotal: usd('0'), total: usd('0')})},
  {name: 'Cart total changed', field: 'total', onlyHandoff: true, inject: c => ({...c, total: usd('40')})},
];

function approval(view: CartView, stage: 'review' | 'cart') {
  if (view.stage !== stage) throw new Error('Missing ' + stage + ' stage');
  return view;
}
async function staleEvidence(plan: Plan) {
  const rows = [];
  for (const scenario of changes) {
    for (const stage of ['apply', 'handoff'] as const) {
      if (stage === 'apply' && scenario.onlyHandoff) continue;
      const run = newRun(plan);
      const first = approval(await run.prepare(), 'review');
      expect(run.writes()).toBe(0);
      const token = stage === 'apply' ? first.token : approval(await run.authority.confirmCart(session, first.token), 'cart').token;
      const before = run.writes();
      expect(before).toBe(stage === 'apply' ? 0 : 1);
      run.setChange(scenario.inject);
      const confirm = stage === 'apply' ? run.authority.confirmCart : run.authority.confirmCheckout;
      const denied = await confirm(session, token);
      if (denied.stage !== 'error' || denied.code !== 'stale' || !denied.changes) throw new Error('Expected a stale diff');
      expect(denied.changes.map(c => c.field)).toContain(scenario.field);
      expect(await confirm(session, token)).toMatchObject({stage: 'error', code: 'invalid'});
      expect(run.writes()).toBe(before);
      rows.push({scenario: scenario.name, confirmation: stage, outcome: denied.code, diff: denied.changes,
        mutationsBeforeChange: before, mutationsAfterAttemptAndReplay: run.writes()});
    }
  }
  return rows;
}

async function decisionTrace(plan: Plan, stale: Awaited<ReturnType<typeof staleEvidence>>) {
  const run = newRun(plan);
  const candidate = plan.candidates[0]!;
  const first = approval(await run.prepare(), 'review');
  const before = run.writes();
  expect(before).toBe(0);
  const second = approval(await run.authority.confirmCart(session, first.token), 'cart');
  const after = run.writes();
  expect(after).toBe(1);
  expect(await run.authority.confirmCart(session, first.token)).toEqual(second);
  const afterReplay = run.writes();
  expect(afterReplay).toBe(after);
  const handoff = await run.authority.confirmCheckout(session, second.token);
  expect(handoff.stage).toBe('handoff');
  expect(run.writes()).toBe(after);
  return {mode, intent: plan.intent, toolTrace: plan.toolTrace, recommendation: {productId: candidate.productId,
    variantId: candidate.variantId, reasons: candidate.reasons}, proposal: candidate.proposal,
    evidence: plan.snapshot.evidence.filter(record => candidate.proposal.rationaleEvidenceIds.includes(record.id)),
    confirmations: [{stage: first.stage, lines: first.lines, total: first.total, mutationCalls: before},
      {stage: second.stage, lines: second.lines, total: second.total, mutationCalls: after},
      {event: 'repeat first confirmation', mutationCalls: afterReplay},
      {stage: handoff.stage, mutationCalls: run.writes()}],
    changedPriceBranch: stale.find(scenario => scenario.confirmation === 'apply' && scenario.diff.some(row => row.field === 'price'))};
}

async function artifact(name: string, value: unknown) {
  const raw = JSON.stringify(value, null, 2) + '\n';
  expect(raw).not.toMatch(/https?:\/\/|[?&]key=|"token"|"url"|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  const output = 'test-results/release-metrics';
  await mkdir(output, {recursive: true});
  await writeFile(join(output, name), raw);
  const directory = 'docs/execution/evidence/m3';
  if (process.env.PROOF_CART_UPDATE_METRICS === '1') {
    await mkdir(directory, {recursive: true});
    await writeFile(join(directory, name), raw);
  }
  expect(JSON.parse(await readFile(join(directory, name), 'utf8'))).toEqual(value);
}

it('reproduces the M3 fixture provenance, recommendation and cart confirmation reports', async () => {
  const catalog = await catalogEvidence();
  const planner = await plannerEvidence();
  const plan = await planForTrace();
  if (!plan.ok) throw new Error('Missing fixture plan');
  const stale = await staleEvidence(plan);
  const trace = await decisionTrace(plan, stale);
  await artifact('metrics.json', {mode,
    scope: 'Rendered ProductFacts fields and PlannerResults recommendation reasons across the complete v1 fixture and the fixed intent corpus. Prices, inventory, reason text and proposed subtotals are checked against the authored fixture or case expectations.',
    limitations: ['Single synthetic retail market, fixed observation time and deterministic planner.',
      'Stale observations are controlled changes to the real fixture provider response. Rates cover only the enumerated confirmation cases.',
      'This run does not measure real merchant data, production reliability, browser interaction, model behavior, or payment completion.'],
    catalog, planner, staleApprovals: {attempted: stale.length, rejected: stale.filter(row => row.outcome === 'stale').length,
      mutationsDuringStaleAttemptsAndReplays: stale.reduce((sum, row) => sum + row.mutationsAfterAttemptAndReplay - row.mutationsBeforeChange, 0), cases: stale},
    unchangedCartControl: trace.confirmations});
  await artifact('decision-trace.json', trace);
}, 20000);
