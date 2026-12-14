import {fireEvent, render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {EvidenceDrawer} from '../../app/components/evidence/evidence-drawer';
import {FactView} from '../../app/components/catalog/catalog';
import {createFixtureCatalog} from '../../app/features/catalog/fixture-adapter';
import {FIXTURE_CONTEXT} from '../../app/features/catalog/fixture-data';

const originalShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
const originalClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close');
beforeEach(() => {
  // jsdom lacks native dialog methods; keyboard containment is checked in Chromium.
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {configurable: true, value: vi.fn(function (this: HTMLDialogElement) {this.setAttribute('open', '');})});
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {configurable: true, value: vi.fn(function (this: HTMLDialogElement) {this.removeAttribute('open'); this.dispatchEvent(new Event('close'));})});
});
afterEach(() => {
  if (originalShowModal) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', originalShowModal);
  else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  if (originalClose) Object.defineProperty(HTMLDialogElement.prototype, 'close', originalClose);
  else Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  vi.restoreAllMocks();
});
async function fixture() {
  const result = await createFixtureCatalog({now: () => 1000}).getProduct({context: FIXTURE_CONTEXT, productId: 'fixture:product:ceramic-cup'});
  if (!result.ok) throw new Error('Expected fixture');
  return result.value;
}
describe('evidence drawer', () => {
  it('opens the labeled evidence, focuses close, and restores the trigger', async () => {
    const snapshot = await fixture(); const evidence = snapshot.evidence.find(record => record.fieldPath === 'price')!;
    render(<EvidenceDrawer label="Price" evidence={evidence} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const trigger = screen.getByRole('button', {name: 'Evidence for price'});
    trigger.focus(); await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('dialog', {name: 'Evidence for price'})).toBeVisible();
    expect(screen.getByRole('button', {name: 'Close evidence'})).toHaveFocus();
    expect(screen.getByRole('dialog')).toHaveTextContent('retail · US · EN');
    expect(screen.getByRole('dialog')).toHaveTextContent('1970-01-01T00:00:01.000Z');
    expect(screen.getByRole('dialog')).toHaveTextContent('19.999');
    await userEvent.click(screen.getByRole('button', {name: 'Close evidence'}));
    expect(trigger).toHaveFocus(); expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  it('handles a native close event and displays official source metadata without linking externally', async () => {
    const snapshot = await fixture(); const evidence = {...snapshot.evidence[0]!, source: {kind: 'storefront' as const, merchant: 'example.myshopify.com', apiVersion: '2026-04'}};
    render(<EvidenceDrawer label="Material" evidence={evidence} />);
    const trigger = screen.getByRole('button', {name: 'Evidence for material'}); await userEvent.click(trigger);
    expect(screen.getByRole('dialog')).toHaveTextContent('Shopify Storefront · example.myshopify.com · API 2026-04');
    fireEvent(screen.getByRole('dialog'), new Event('close')); expect(trigger).toHaveFocus();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
  it('refuses a matching evidence ID attached to the wrong subject', async () => {
    const snapshot = await fixture(); const variant = snapshot.observation.products[0]!.variants[0]!;
    render(<dl><FactView label="Price" subject={{kind: 'variant', id: 'fixture:variant:cup-white'}} fieldPath="price" fact={variant.price} snapshot={snapshot} format={value => `${value.currencyCode} ${value.amount}`} /></dl>);
    expect(screen.getByText('Unknown · evidence unavailable')).toBeVisible();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByText('USD 19.999')).not.toBeInTheDocument();
  });
  it('renders an unrepresentable observation date as unknown without crashing', async () => {
    const snapshot = await fixture();
    render(<EvidenceDrawer label="Price" evidence={{...snapshot.evidence[0]!, fetchedAt: Number.MAX_SAFE_INTEGER}} />);
    await userEvent.click(screen.getByRole('button', {name: 'Evidence for price'}));
    expect(screen.getByRole('dialog')).toHaveTextContent('Unknown time');
    expect(screen.getByRole('button', {name: 'Close evidence'})).toHaveFocus();
  });
});
