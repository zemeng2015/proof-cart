import type {PlannerResult} from '../planner/planner';
import {createFixtureAuthority, type CartView} from './fixture-authority.server';
import {createFixtureCart, FIXTURE_CHECKOUT_HOST} from './fixture-cart.server';

type Plan = Extract<PlannerResult, {ok: true}>;
type Receipt = {proposal: Plan['candidates'][number]['proposal']; snapshot: Plan['snapshot']};
type Session = {expires: number; receipts: Map<string, Receipt>};
const COOKIE = '__Host-proof-cart-session';
const SESSION_MS = 15 * 60_000;
const SESSION_CAP = 128;

function sessionFrom(request: Request) {
  const keys = (request.headers.get('Cookie') ?? '').split(';')
    .map(value => value.trim()).filter(value => value.startsWith(COOKIE + '='));
  if (keys.length !== 1) return '';
  return keys[0]!.slice(COOKIE.length + 1);
}

export function createCartForms(authority: Pick<ReturnType<typeof createFixtureAuthority>,
  'prepare' | 'confirmCart' | 'confirmCheckout' | 'refreshCart'>, now = Date.now) {
  const sessions = new Map<string, Session>();
  function purge(time: number) {
    for (const [key, session] of sessions) {
      if (time >= session.expires) sessions.delete(key);
    }
  }
  function publish(request: Request, plan: Plan) {
    const time = now();
    purge(time);
    const headers = new Headers({'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer'});
    const handles: Record<string, string> = {};
    if (plan.candidates.length === 0) return {headers, handles};
    let key = sessionFrom(request);
    let session = sessions.get(key);
    if (!session) {
      if (sessions.size >= SESSION_CAP) return {headers, handles};
      key = crypto.randomUUID();
      session = {expires: time + SESSION_MS, receipts: new Map()};
      sessions.set(key, session);
      headers.set('Set-Cookie', COOKIE + '=' + key + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=900');
    }
    // Only the most recent plan's choices are actionable in this session.
    session.receipts.clear();
    for (const {proposal, variantId} of plan.candidates) {
      const handle = crypto.randomUUID();
      session.receipts.set(handle, {proposal, snapshot: plan.snapshot});
      handles[variantId] = handle;
    }
    return {headers, handles};
  }

  async function submit(request: Request): Promise<{status: number; view: CartView}> {
    const fail = (status: number, code: 'invalid' | 'expired' | 'unavailable' = 'invalid') =>
      ({status, view: {stage: 'error' as const, code}});
    if (request.method !== 'POST' || request.headers.get('Origin') !== new URL(request.url).origin) return fail(403);
    const time = now();
    purge(time);
    const key = sessionFrom(request);
    const session = sessions.get(key);
    if (!session) return fail(403);
    try {
      const form = await request.formData();
      const action = form.get('action');
      if (action === 'refresh') {
        if ([...form.keys()].length !== 1) return fail(400);
        const view = await authority.refreshCart(key);
        return {status: view.stage === 'error' ? 409 : 200, view};
      }
      if (action !== 'review' && action !== 'apply' && action !== 'handoff') return fail(400);
      const name = action === 'review' ? 'handle' : 'token';
      const value = form.get(name);
      if ([...form.keys()].length !== 2 || typeof value !== 'string' || !/^[A-Za-z0-9_-]{20,180}$/.test(value)) return fail(400);
      let view: CartView;
      if (action === 'review') {
        const receipt = session.receipts.get(value);
        session.receipts.delete(value);
        if (!receipt) return fail(409);
        if (time >= receipt.proposal.expiresAt) return fail(409, 'expired');
        view = await authority.prepare(key, receipt.proposal, receipt.snapshot);
      } else if (action === 'apply') {
        view = await authority.confirmCart(key, value);
      } else {
        view = await authority.confirmCheckout(key, value);
      }
      return {status: view.stage === 'error' ? 409 : 200, view};
    } catch {
      return fail(503, 'unavailable');
    }
  }
  return {publish, submit};
}

export const cartForms = createCartForms(createFixtureAuthority({
  createProvider: () => createFixtureCart(),
  checkoutHost: FIXTURE_CHECKOUT_HOST,
}));
