import {useEffect, useRef} from 'react';
import {data, Form, Link, useNavigation} from 'react-router';
import type {Route} from './+types/cart';
import {cartForms} from '../features/cart/cart-ui.server';
import {FIXTURE_PRODUCTS} from '../features/catalog/fixture-data';
import {EvidenceTime} from '../components/evidence/evidence-time';

const responseHeaders = {'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer'};
export const headers: Route.HeadersFunction = () => responseHeaders;
export const meta: Route.MetaFunction = () => [{title: 'Review your fixture cart — Proof Cart'}];

export async function action({request}: Route.ActionArgs) {
  const {view, status} = await cartForms.submit(request);
  if (view.stage === 'handoff') return data(view, {status, headers: responseHeaders});
  if (view.stage !== 'error') {
    const lines = view.lines.map(line => {
      const product = FIXTURE_PRODUCTS.find(item => item.variants.some(variant => variant.id === line.variantId));
      const variant = product?.variants.find(item => item.id === line.variantId);
      return {...line, label: product && variant ? product.title + ' · ' + variant.title : line.variantId};
    });
    return data({...view, lines}, {status, headers: responseHeaders});
  }
  return data({stage: 'error' as const, code: view.code, changes: view.changes ?? []}, {status, headers: responseHeaders});
}

const errors = {
  invalid: 'This confirmation is invalid or has already been used.',
  expired: 'The review has expired. Run your search again for fresh facts.',
  stale: 'The cart or merchandise changed. Review the updated facts before continuing.',
  busy: 'A confirmation is already in progress. Wait for its result.',
  uncertain: 'The result of the cart change is uncertain. Check the cart before trying again.',
  unavailable: 'The cart could not be checked. Please return to planning.',
  ineligible: 'The available catalog facts do not support this cart change.',
};

export default function Cart({actionData: view}: Route.ComponentProps) {
  const navigation = useNavigation();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {if (view) heading.current?.focus();}, [view]);
  const review = view?.stage === 'review';
  const title = review ? 'Review your proposed addition' : view?.stage === 'cart' ? 'Review your updated cart'
    : view?.stage === 'handoff' ? 'Fixture checkout link ready' : view?.stage === 'error' ? 'Cart review stopped' : 'Review a shopping proposal';
  return <section className="catalog-page">
    <h1 ref={heading} tabIndex={-1}>{title}</h1>
    {(!view || view.stage === 'error') && <>
      <p role={view ? 'alert' : undefined}>{view ? errors[view.code] : 'Choose an alternative on the planning page to review its cart proposal.'}</p>
      {view?.stage === 'error' && view.changes.length > 0 && <ul aria-label="Changed facts">{view.changes.map((change, i) => <li key={i}>{change.scope} · {change.field}{change.variantId && <> · {change.variantId}</>}{change.before !== undefined && change.after !== undefined && <> · {change.before} → {change.after}</>}</li>)}</ul>}
    </>}
    {view && (view.stage === 'review' || view.stage === 'cart') && <>
      <p>{review ? 'Confirm the items and quantity to add to your fixture cart.' : 'Confirm this cart to request your fixture checkout link.'}</p>
      <ul aria-label={review ? 'Items to add' : 'Current cart lines'}>{view.lines.map((line, i) =>
        <li key={i}>{line.label} · Quantity {line.quantity}</li>)}</ul>
      <p className="proposal-total">{view.total.currencyCode} {view.total.amount}</p>
      <p>{review ? 'Merchandise subtotal for the proposed addition.' : 'Estimated fixture cart total.'} Shipping and tax are excluded.</p>
      <details><summary>Source for this review</summary>
        <p>Synthetic fixture · proof-cart-demo · v1 · Observed <EvidenceTime value={view.observedAt} />.</p>
        <ul>{view.lines.map((line, i) => <li key={i}>{line.variantId} · quantity {line.quantity}</li>)}</ul>
        <p>Subtotal {view.subtotal.currencyCode} {view.subtotal.amount}. Total {view.total.currencyCode} {view.total.amount}.</p>
      </details>
      <p>Confirmation expires <EvidenceTime value={view.expiresAt} />.</p>
      <Form method="post" action="/cart">
        <input type="hidden" name="action" value={review ? 'apply' : 'handoff'} />
        <input type="hidden" name="token" value={view.token} />
        <button type="submit" className="button-link" disabled={navigation.state !== 'idle'}>
          {review ? 'Confirm addition to fixture cart' : 'Confirm checkout handoff'}
        </button>
      </Form>
    </>}
    {view?.stage === 'handoff' && <>
      <p>This demonstration link uses a reserved example domain. It has no payment or order form.</p>
      <a className="button-link" href={view.url} rel="noreferrer">Open fixture checkout</a>
    </>}
    {(!view || view.stage === 'error' || view.stage === 'handoff') && <Form method="post" action="/cart"><input type="hidden" name="action" value="refresh" /><button className="secondary-button" type="submit" disabled={navigation.state !== 'idle'}>Review current cart</button></Form>}
    <p><Link to="/plan">Return to planning</Link></p>
  </section>;
}
