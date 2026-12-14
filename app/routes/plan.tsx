import {data, useFetcher} from 'react-router';
import {useEffect, useRef} from 'react';
import {commerceContext} from '../lib/commerce-context.server';
import type {Route} from './+types/plan';
import {submitPlannerForm} from '../features/planner/planner-ui.server';
import {cartForms} from '../features/cart/cart-ui.server';
import {PlannerResults} from '../components/planner/planner-results';

export const meta: Route.MetaFunction = () => [{title: 'Find considered alternatives — Proof Cart'}];
export const headers: Route.HeadersFunction = ({actionHeaders}) => {
  const result = new Headers(actionHeaders);
  result.set('Cache-Control', 'no-store');
  result.set('Referrer-Policy', 'same-origin');
  return result;
};
export function loader({context}: Route.LoaderArgs) {return {live: context.get(commerceContext)?.planner.source.kind === 'storefront'};}
export async function action({request, context}: Route.ActionArgs) {
  let form: FormData;
  try {form = await request.formData();} catch {return data({ok: false as const, status: 400, message: 'The form could not be read. Please try again.'}, {status: 400});}
  const services = context.get(commerceContext);
  const result = await submitPlannerForm(form, services?.planner);
  if (!result.ok) return data(result, {status: result.status, headers: {'Cache-Control': 'no-store'}});
  const {headers, handles} = (services?.forms ?? cartForms).publish(request, result.result);
  return data({...result, handles}, {headers});
}
export default function Plan({actionData, loaderData}: Route.ComponentProps) {
  const fetcher = useFetcher<typeof action>();
  const result = fetcher.data ?? actionData;
  const pending = fetcher.state !== 'idle';
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {if (result && !pending) heading.current?.focus();}, [result, pending]);
  return <section className="catalog-page"><div className="catalog-heading"><p className="eyebrow">A little help choosing</p><h1>Consider the possibilities.</h1><p>Tell us what matters. Review up to three alternatives with sourced facts and a proposal for each.</p></div>
    <fetcher.Form method="post" action="/plan" className="planner-form" aria-label="Shopping preferences" aria-busy={pending}>
      <div className="form-field query-field"><label htmlFor="plan-query">What are you looking for?</label><input id="plan-query" name="query" required maxLength={256} placeholder={loaderData.live ? 'Enter a product name' : 'Try cup, cotton, or bottle'} /></div>
      <div className="form-field"><label htmlFor="plan-currency">Currency</label><select id="plan-currency" name="currency" defaultValue="USD"><option>USD</option><option>CAD</option><option>EUR</option><option>GBP</option></select></div>
      <div className="form-field"><label htmlFor="plan-quantity">Quantity per alternative</label><input id="plan-quantity" name="quantity" type="number" min="1" max="10" step="1" required defaultValue="1" /></div>
      <div className="form-field"><label htmlFor="plan-budget">Maximum merchandise subtotal (optional)</label><input id="plan-budget" name="maxTotal" inputMode="decimal" maxLength={49} aria-describedby="budget-hint" /><p id="budget-hint" className="quiet-note">In the selected currency. Use a decimal point; excludes tax and shipping.</p></div>
      <div className="form-field"><label htmlFor="plan-material">Exact material (optional)</label><input id="plan-material" name="material" maxLength={80} aria-describedby="material-hint" /><p id="material-hint" className="quiet-note">For example, Cotton or Glazed ceramic. Unknown material will not match.</p></div>
      <div className="query-field"><button type="submit" className="button-link" disabled={pending}>Find alternatives</button><p className="quiet-note">{loaderData.live ? 'Search products from the development store. Review your proposal before changing a cart.' : 'Synthetic fixture preview. This search cannot change a cart or open checkout.'}</p></div>
    </fetcher.Form><p role="status">{pending ? 'Checking product facts and preparing alternatives…' : result?.ok ? `${result.result.candidates.length} ${result.result.candidates.length === 1 ? 'alternative' : 'alternatives'} prepared.` : ''}</p>
    {result && !pending ? <section className="planner-output" aria-labelledby="plan-result-title"><h2 id="plan-result-title" ref={heading} tabIndex={-1}>{result.ok ? 'Your considered alternatives.' : 'Check your request.'}</h2>{result.ok ? <PlannerResults result={result.result} handles={result.handles} /> : <p className="notice" role="alert">{result.message}</p>}</section> : !pending && <div className="empty-state"><h2>Start with what matters to you.</h2><p>Search by product or material. Price, availability, and missing information will stay visible.</p></div>}
  </section>;
}
