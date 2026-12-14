import {render, screen} from '@testing-library/react';
import {createMemoryRouter, RouterProvider} from 'react-router';
import {describe, expect, it, vi} from 'vitest';
import {submitPlannerForm} from '../../app/features/planner/planner-ui.server';
import {PlannerResults} from '../../app/components/planner/planner-results';
import {createFixtureCatalog} from '../../app/features/catalog/fixture-adapter';
import {FIXTURE_CONTEXT, FIXTURE_SOURCE} from '../../app/features/catalog/fixture-data';
import type {PlannerDependencies} from '../../app/features/planner/planner';
import {createEvidenceSnapshot} from '../../app/features/catalog/evidence';

const deps: PlannerDependencies = {catalog: createFixtureCatalog({now: () => 1000}), source: FIXTURE_SOURCE, context: FIXTURE_CONTEXT, now: () => 1000};
function form(fields: Record<string, string> = {}) {const result = new FormData(); for (const [key, value] of Object.entries({query: 'cup', currency: 'USD', quantity: '1', ...fields})) result.append(key, value); return result;}
function renderResult(element: React.ReactNode) {return render(<RouterProvider router={createMemoryRouter([{path: '*', element}])} />);}
describe('planner form boundary', () => {
  it('keeps exact decimal budget and quantity subtotal without float rounding', async () => {
    const result = await submitPlannerForm(form({quantity: '2', maxTotal: '39.998', material: ' Glazed ceramic '}), deps);
    expect(result).toMatchObject({ok: true, result: {intent: {quantity: 2, maxTotal: {amount: '39.998', currencyCode: 'USD'}}, candidates: [{merchandiseSubtotal: {amount: '39.998'}}]}});
  });
  it.each(['1.9', '2oops', '01', '1e1', '-1', '11', ' 2'])('rejects noncanonical quantity %s', async quantity => {
    expect(await submitPlannerForm(form({quantity}), deps)).toMatchObject({ok: false, status: 400});
  });
  it.each([{query: ''}, {query: 'x'.repeat(257)}, {currency: 'JPY'}, {currency: 'USDX'}, {maxTotal: '1e2'}, {maxTotal: 'x'.repeat(50)}, {material: 'x'.repeat(81)}, {extra: 'SECRET'}])('rejects invalid fields without reflecting their values', async values => {
    const result = await submitPlannerForm(form(values), deps);
    expect(result).toMatchObject({ok: false, status: 400}); expect(JSON.stringify(result)).not.toContain('SECRET');
  });
  it('rejects repeated fields and files, and permits empty optional fields/default quantity', async () => {
    const repeated = form(); repeated.append('query', 'SECRET'); expect(await submitPlannerForm(repeated, deps)).toMatchObject({ok: false, status: 400});
    const file = form(); file.set('query', new File(['x'], 'x')); expect(await submitPlannerForm(file, deps)).toMatchObject({ok: false, status: 400});
    const empty = form({quantity: '', material: ' ', maxTotal: ''}); expect(await submitPlannerForm(empty, deps)).toMatchObject({ok: true, result: {intent: {quantity: 1}}});
    expect((await submitPlannerForm(form())).ok).toBe(true);
  });
  it('contains provider exceptions and invalid clocks without exposing secrets', async () => {
    const bad = {...deps, catalog: {...deps.catalog, search: vi.fn().mockRejectedValue(new Error('SECRET'))}};
    expect(await submitPlannerForm(form(), bad)).toEqual({ok: false, status: 503, message: 'Recommendations could not be prepared. Please try again.'});
    expect(await submitPlannerForm(form(), {...deps, now: () => {throw new Error('SECRET');}})).toMatchObject({ok: false, status: 503});
    const evil = {keys: () => {throw new Error('SECRET');}} as unknown as FormData;
    expect(await submitPlannerForm(evil, deps)).toMatchObject({ok: false, status: 503});
  });
});
describe('planner result presentation', () => {
  it.each(['subtotal', 'quantity', 'variant', 'currency', 'fingerprint', 'rationale'] as const)('refuses a forged proposal %s even with a valid price record', async change => {
    const response = await submitPlannerForm(form({quantity: '2'}), deps); if (!response.ok) throw new Error('Expected fixture');
    const original = response.result.candidates[0]!;
    const proposal = {...original.proposal,
      ...(change === 'quantity' ? {lines: [{variantId: original.variantId, quantity: 1}]} : {}),
      ...(change === 'variant' ? {lines: [{variantId: 'fixture:variant:cup-white', quantity: 2}]} : {}),
      ...(change === 'currency' ? {currency: 'CAD' as const} : {}),
      ...(change === 'fingerprint' ? {priceSnapshotHash: 'a'.repeat(64)} : {}),
      ...(change === 'rationale' ? {rationaleEvidenceIds: []} : {}),
    };
    renderResult(<PlannerResults result={{...response.result, candidates: [{...original, proposal, ...(change === 'subtotal' ? {merchandiseSubtotal: {currencyCode: 'USD', amount: '0'}} : {})}]}} />);
    expect(screen.getByText('Unknown · subtotal could not be verified')).toBeVisible();
    expect(screen.queryByText('USD 0', {exact: true})).not.toBeInTheDocument();
  });
  it.each([
    [{query: 'scarf'}, 'Unavailable for sale.'],
    [{query: 'bottle', quantity: '9'}, 'Reported inventory is below the requested quantity.'],
    [{query: 'cup', currency: 'CAD'}, 'Price currency does not match your request.'],
    [{query: 'cup', material: 'Steel'}, 'Material does not match your request.'],
    [{query: 'cup', maxTotal: '19.99'}, 'Merchandise subtotal exceeds your budget.'],
    [{query: 'napkin'}, 'Requested quantity does not meet the purchase rules.'],
  ] as const)('binds factual exclusion %j to evidence', async (fields, message) => {
    const response = await submitPlannerForm(form(fields), deps); if (!response.ok) throw new Error('Expected fixture');
    renderResult(<PlannerResults result={response.result} />);
    expect(screen.getAllByText(message).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', {name: 'Evidence for exclusion reason', hidden: true}).length).toBeGreaterThan(0);
  });
  it('does not repeat an unsupported exclusion even when an unrelated value has evidence', async () => {
    const response = await submitPlannerForm(form(), deps); if (!response.ok) throw new Error('Expected fixture');
    renderResult(<PlannerResults result={{...response.result, candidates: [], exclusions: [{productId: 'fixture:product:ceramic-cup', variantId: 'fixture:variant:cup-blue', code: 'unavailable'}]}} />);
    expect(screen.getByText('Unknown · exclusion evidence unavailable')).toBeInTheDocument();
    expect(screen.queryByText('Unavailable for sale.')).not.toBeInTheDocument();
  });
  it('renders the actual unavailable observation and binds a backorder notice', async () => {
    const response = await submitPlannerForm(form(), deps); if (!response.ok) throw new Error('Expected fixture');
    const original = response.result.candidates[0]!;
    const snapshot = response.result.snapshot;
    const changed = await createEvidenceSnapshot({observation: {...snapshot.observation, products: snapshot.observation.products.map(product => ({...product, variants: product.variants.map(variant => variant.id !== original.variantId ? variant : {...variant, availableForSale: {...variant.availableForSale, status: 'known' as const, value: false}, currentlyNotInStock: {...variant.currentlyNotInStock, status: 'known' as const, value: true}})}))}, evidence: snapshot.evidence.map(record => record.subject.id !== original.variantId ? record : record.fieldPath === 'availableForSale' ? {...record, value: false} : record.fieldPath === 'currentlyNotInStock' ? {...record, value: true} : record)}, {now: 1000, maxAgeMs: 60_000});
    if (!changed.ok) throw new Error('Expected changed snapshot');
    renderResult(<PlannerResults result={{...response.result, snapshot: changed.value, candidates: [{...original, notices: [{variantId: original.variantId, code: 'backorder'}]}]}} />);
    expect(screen.getByText('Unavailable for sale in the retrieved evidence.')).toBeVisible();
    expect(screen.queryByText('Available for sale in the retrieved evidence.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', {name: 'Evidence for backorder'})).toBeVisible();
  });
  it('shows independent proposal subtotal and unknown inventory without approval controls', async () => {
    const response = await submitPlannerForm(form({query: 'bag', quantity: '2'}), deps); if (!response.ok) throw new Error('Expected fixture');
    renderResult(<PlannerResults result={response.result} />);
    expect(screen.getByText('USD 28')).toBeVisible();
    expect(screen.getByText('Inventory is unknown. This does not establish stock.')).toBeVisible();
    expect(screen.getByText('Merchandise subtotal for 2. Excludes tax and shipping.')).toBeVisible();
    expect(screen.getByRole('button', {name: 'Evidence for price'})).toBeVisible();
    expect(screen.queryByRole('button', {name: /approve|checkout|buy/i})).not.toBeInTheDocument();
    expect(screen.getByText('Proposal only. No cart has been changed.')).toBeVisible();
  });
  it('explains no eligible alternatives and missing material honestly', async () => {
    const response = await submitPlannerForm(form({query: 'guide', material: 'Cotton'}), deps); if (!response.ok) throw new Error('Expected fixture');
    renderResult(<PlannerResults result={response.result} />);
    expect(screen.getByRole('heading', {name: 'No eligible alternatives.'})).toBeVisible();
    expect(screen.getByText(/Material is unknown/)).toBeInTheDocument();
    expect(screen.queryByText(/^USD/)).not.toBeInTheDocument();
  });
  it('refuses a foreign reason ID while keeping valid reasons sourced', async () => {
    const response = await submitPlannerForm(form(), deps); if (!response.ok) throw new Error('Expected fixture');
    const result = {...response.result, candidates: response.result.candidates.map(candidate => ({...candidate, reasons: candidate.reasons.map(reason => reason.code === 'material' ? {...reason, evidenceId: 'fake-id'} : reason)}))};
    renderResult(<PlannerResults result={result} />);
    expect(screen.getByText('Unknown · evidence unavailable')).toBeVisible(); expect(screen.queryByRole('button', {name: 'Evidence for material'})).not.toBeInTheDocument();
  });
});
