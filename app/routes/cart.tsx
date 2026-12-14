import {useEffect, useRef} from 'react';
import {data, Form, Link, useNavigation} from 'react-router';
import {commerceContext} from '../lib/commerce-context.server';
import type {Route} from './+types/cart';
import {cartForms} from '../features/cart/cart-ui.server';

import {EvidenceTime} from '../components/evidence/evidence-time';

const responseHeaders = {'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer'};
export const headers: Route.HeadersFunction = () => responseHeaders;
export const meta: Route.MetaFunction = () => [{title: 'Review your cart — Proof Cart'}];

export function loader({context}: Route.LoaderArgs) {
  const source = context.get(commerceContext)?.planner.source;
  return {live: source?.kind === 'storefront', sourceLabel: source?.kind === 'storefront'
    ? `Shopify Storefront · ${source.merchant} · API ${source.apiVersion}` : 'Synthetic fixture · proof-cart-demo · v1'};
}

export async function action({request, context}: Route.ActionArgs) {
  const services = context.get(commerceContext);
  const {view, status, labels} = await (services?.forms ?? cartForms).submit(request);
  const init = {status, headers: responseHeaders};
  if (view.stage === 'handoff') return data({stage: view.stage, url: view.url}, init);
  if (view.stage === 'error') {
    const changes = view.changes?.map(({scope, field, variantId, before, after}) => ({scope, field, variantId, before, after})) ?? [];
    return data({stage: view.stage, code: view.code, changes}, init);
  }
  return data({
    stage: view.stage,
    token: view.token,
    lines: view.lines.map(({variantId, quantity}) => ({variantId, quantity, label: labels?.[variantId] ?? variantId})),
    subtotal: {amount: view.subtotal.amount, currencyCode: view.subtotal.currencyCode},
    total: {amount: view.total.amount, currencyCode: view.total.currencyCode},
    expiresAt: view.expiresAt,
    observedAt: view.observedAt,
  }, init);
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

export default function Cart({actionData: view, loaderData}: Route.ComponentProps) {
  const {live, sourceLabel} = loaderData;
  const navigation = useNavigation();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {if (view) heading.current?.focus();}, [view]);
  const review = view?.stage === 'review';
  const title = review ? 'Review your proposed addition' : view?.stage === 'cart' ? 'Review your updated cart'
    : view?.stage === 'handoff' ? (live ? 'Shopify checkout link ready' : 'Fixture checkout link ready') : view?.stage === 'error' ? 'Cart review stopped' : 'Review a shopping proposal';
  return <section className="catalog-page">
    <h1 ref={heading} tabIndex={-1}>{title}</h1>
    {(!view || view.stage === 'error') && <>
      <p role={view ? 'alert' : undefined}>{view ? errors[view.code] : 'Choose an alternative on the planning page to review its cart proposal.'}</p>
      {view?.stage === 'error' && view.changes.length > 0 && <ul aria-label="Changed facts">{view.changes.map((change, i) => <li key={i}>{change.scope} · {change.field}{change.variantId && <> · {change.variantId}</>}{change.before !== undefined && change.after !== undefined && <> · {change.before} → {change.after}</>}</li>)}</ul>}
    </>}
    {view && (view.stage === 'review' || view.stage === 'cart') && <>
      <p>{review ? 'Confirm the items and quantity to add to your cart.' : 'Confirm this cart to request your checkout link.'}</p>
      <ul aria-label={review ? 'Items to add' : 'Current cart lines'}>{view.lines.map((line, i) =>
        <li key={i}>{line.label} · Quantity {line.quantity}</li>)}</ul>
      <p className="proposal-total">{view.total.currencyCode} {view.total.amount}</p>
      <p>{review ? 'Merchandise subtotal for the proposed addition. Shipping and tax are excluded.' : live ? 'Cart total at the latest Storefront check. Final charges are shown at checkout.' : 'Estimated fixture cart total. Shipping and tax are excluded.'}</p>
      <details><summary>Source for this review</summary>
        <p>{sourceLabel} · Observed <EvidenceTime value={view.observedAt} />.</p>
        <ul>{view.lines.map((line, i) => <li key={i}>{line.variantId} · quantity {line.quantity}</li>)}</ul>
        <p>Subtotal {view.subtotal.currencyCode} {view.subtotal.amount}. Total {view.total.currencyCode} {view.total.amount}.</p>
      </details>
      <p>Confirmation expires <EvidenceTime value={view.expiresAt} />.</p>
      <Form method="post" action="/cart">
        <input type="hidden" name="action" value={review ? 'apply' : 'handoff'} />
        <input type="hidden" name="token" value={view.token} />
        <button type="submit" className="button-link" disabled={navigation.state !== 'idle'}>
          {review ? (live ? 'Confirm addition to Shopify cart' : 'Confirm addition to fixture cart') : 'Confirm checkout handoff'}
        </button>
      </Form>
    </>}
    {view?.stage === 'handoff' && <>
      <p>{live ? 'Open the Shopify checkout link when you are ready to leave Proof Cart.' : 'This demonstration link uses a reserved example domain. It has no payment or order form.'}</p>
      <a className="button-link" href={view.url} rel="noreferrer">{live ? 'Open Shopify Checkout' : 'Open fixture checkout'}</a>
    </>}
    {(!view || view.stage === 'error' || view.stage === 'handoff') && <Form method="post" action="/cart"><input type="hidden" name="action" value="refresh" /><button className="secondary-button" type="submit" disabled={navigation.state !== 'idle'}>Review current cart</button></Form>}
    <p><Link to="/plan">Return to planning</Link></p>
  </section>;
}
