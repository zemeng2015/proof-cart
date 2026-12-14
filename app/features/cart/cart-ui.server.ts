import type {PlannerResult} from '../planner/planner';
import {createFixtureAuthority, type CartView} from './fixture-authority.server';
import {createFixtureCart, FIXTURE_CHECKOUT_HOST} from './fixture-cart.server';

type Plan = Extract<PlannerResult, {ok: true}>;
type Receipt = {proposal: Plan['candidates'][number]['proposal']; snapshot: Plan['snapshot']; variantId: string; label?: string};
type Session = {expires: number; receipts: Map<string, Receipt>; labels: Map<string, string>};
const COOKIE = '__Host-proof-cart-session';
const SESSION_MS = 15 * 60_000;
const SESSION_CAP = 128;
const MAX_LABELS_PER_SESSION = 100;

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
    const headers = new Headers({'Cache-Control': 'no-store', 'Referrer-Policy': 'same-origin'});
    const handles: Record<string, string> = {};
    let key = sessionFrom(request);
    let session = sessions.get(key);
    // A new plan replaces all earlier choices even if no alternatives qualify.
    session?.receipts.clear();
    if (plan.candidates.length === 0) return {headers, handles};
    if (!session) {
      if (sessions.size >= SESSION_CAP) return {headers, handles};
      key = crypto.randomUUID();
      session = {expires: time + SESSION_MS, receipts: new Map(), labels: new Map()};
      sessions.set(key, session);
      headers.set('Set-Cookie', COOKIE + '=' + key + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=900');
    }
    for (const {proposal, productId, variantId} of plan.candidates) {
      const handle = crypto.randomUUID();
      const product = plan.snapshot.observation.products.find(item => item.id === productId);
      const variant = product?.variants.find(item => item.id === variantId);
      const label = product && variant ? product.title + ' · ' + variant.title : undefined;
      session.receipts.set(handle, {proposal, snapshot: plan.snapshot, variantId, ...(label && {label})});
      handles[variantId] = handle;
    }
    return {headers, handles};
  }

  async function submit(request: Request): Promise<{status: number; view: CartView; labels?: Record<string, string>}> {
    const fail = (status: number, code: 'invalid' | 'expired' | 'unavailable' = 'invalid') =>
      ({status, view: {stage: 'error' as const, code}});
    if (request.method !== 'POST' || request.headers.get('Origin') !== new URL(request.url).origin) return fail(403);
    const time = now();
    purge(time);
    const key = sessionFrom(request);
    const session = sessions.get(key);
    if (!session) return fail(403);
    const present = (view: CartView) => {
      if (view.stage === 'error') return {status: 409, view};
      if (view.stage === 'handoff') return {status: 200, view};
      const labels = Object.fromEntries(view.lines.flatMap(({variantId}) => {
        const label = session.labels.get(variantId);
        return label ? [[variantId, label]] : [];
      }));
      return {status: 200, view, labels};
    };
    try {
      const form = await request.formData();
      const action = form.get('action');
      if (action === 'refresh') {
        if ([...form.keys()].length !== 1) return fail(400);
        const view = await authority.refreshCart(key);
        return present(view);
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
        if (view.stage === 'review' && receipt.label) {
          session.labels.delete(receipt.variantId);
          session.labels.set(receipt.variantId, receipt.label);
          if (session.labels.size > MAX_LABELS_PER_SESSION) session.labels.delete(session.labels.keys().next().value!);
        }
      } else if (action === 'apply') {
        view = await authority.confirmCart(key, value);
      } else {
        view = await authority.confirmCheckout(key, value);
      }
      return present(view);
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
