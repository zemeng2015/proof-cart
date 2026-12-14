import {createFixtureCatalog} from '../catalog/fixture-adapter';
import {FIXTURE_CONTEXT, FIXTURE_SOURCE} from '../catalog/fixture-data';
import {runPlanner, type PlannerDependencies, type PlannerResult} from './planner';

export type PlannerFormResult = {ok: true; result: Extract<PlannerResult, {ok: true}>} | {ok: false; status: number; message: string};
const invalid = (): PlannerFormResult => ({ok: false, status: 400, message: 'Check your search, currency, quantity (1–10), and optional budget or material.'});
const unavailable = (): PlannerFormResult => ({ok: false, status: 503, message: 'Recommendations could not be prepared. Please try again.'});
export async function submitPlannerForm(form: FormData, deps: PlannerDependencies = {catalog: createFixtureCatalog({now: Date.now}), source: FIXTURE_SOURCE, context: FIXTURE_CONTEXT, now: Date.now}): Promise<PlannerFormResult> {
  try {
    const allowed = ['query', 'currency', 'quantity', 'maxTotal', 'material'];
    if ([...form.keys()].some(key => !allowed.includes(key)) || allowed.some(key => form.getAll(key).length > 1)) return invalid();
    const fields = Object.fromEntries(allowed.map(key => [key, form.get(key) ?? '']));
    if (Object.values(fields).some(value => typeof value !== 'string')) return invalid();
    const {query, currency, quantity, maxTotal, material} = fields as Record<string, string>;
    if (!query || query.length > 256 || !currency || currency.length > 3 || (quantity !== '' && !/^(?:[1-9]|10)$/.test(quantity!)) || maxTotal!.length > 49 || material!.length > 80) return invalid();
    const result = await runPlanner({query, currency, quantity: quantity === '' ? 1 : Number(quantity), ...(maxTotal === '' ? {} : {maxTotal: {amount: maxTotal, currencyCode: currency}}), ...(material!.trim() === '' ? {} : {material})}, deps);
    if (!result.ok) return result.error === 'invalid_intent' ? invalid() : unavailable();
    return {ok: true, result};
  } catch {return unavailable();}
}
