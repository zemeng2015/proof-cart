import {describe, expect, it, vi} from 'vitest';
import {createCartForms} from '../../app/features/cart/cart-ui.server';
import {submitPlannerForm} from '../../app/features/planner/planner-ui.server';

const origin = 'https://fixture.example';
function request(cookie = '', body?: string, site = origin) {
  return new Request(origin + '/cart', body === undefined ? {headers: {cookie}} : {
    method: 'POST', headers: {cookie, Origin: site, 'Content-Type': 'application/x-www-form-urlencoded'}, body,
  });
}
async function setup() {
  const form = new FormData();
  form.set('query', 'cup');
  form.set('currency', 'USD');
  const plan = await submitPlannerForm(form);
  if (!plan.ok) throw new Error('Fixture plan failed');
  let time = Date.now();
  const error = {stage: 'error', code: 'invalid'} as const;
  const done = {stage: 'handoff', url: 'https://proof-cart.example/demo'} as const;
  const authority = {
    prepare: vi.fn().mockResolvedValue(error), confirmCart: vi.fn().mockResolvedValue(error),
    confirmCheckout: vi.fn().mockResolvedValue(done), refreshCart: vi.fn().mockResolvedValue(error),
  };
  const forms = createCartForms(authority, () => time);
  const {headers, handles} = forms.publish(request(), plan.result);
  const cookie = headers.get('Set-Cookie')!.split(';')[0]!;
  const handle = Object.values(handles)[0]!;
  return {forms, authority, cookie, handle, headers, plan: plan.result, advance(ms: number) {time += ms;}};
}

describe('fixture cart form authority', () => {
  it('binds a single-use choice to its server session and keeps the selected proposal server-side', async () => {
    const {forms, authority, cookie, handle, headers, plan} = await setup();
    expect(headers.get('Set-Cookie')).toContain('HttpOnly; Secure; SameSite=Strict');
    expect(headers.get('Cache-Control')).toBe('no-store');
    const body = 'action=review&handle=' + handle;
    expect((await forms.submit(request(cookie + '; ' + cookie, body))).status).toBe(403);
    expect((await forms.submit(request('bad=1', body))).status).toBe(403);
    expect((await forms.submit(request(cookie, body, 'https://other.example'))).status).toBe(403);
    expect((await forms.submit(request(cookie))).status).toBe(403);
    expect(authority.prepare).not.toHaveBeenCalled();
    await forms.submit(request(cookie, body));
    expect(authority.prepare).toHaveBeenCalledWith(cookie.split('=')[1], plan.candidates[0]!.proposal, plan.snapshot);
    await forms.submit(request(cookie, body));
    expect(authority.prepare).toHaveBeenCalledTimes(1);
  });

  it('rejects malformed or extra scalar fields and unknown action names', async () => {
    const {forms, cookie, authority} = await setup();
    for (const body of ['action=reprice', 'action=review&token=' + crypto.randomUUID(), 'action=apply&token=short',
      'action=apply&token=' + crypto.randomUUID() + '&quantity=7', 'action=refresh&token=ignored']) {
      expect((await forms.submit(request(cookie, body))).status).toBe(400);
    }
    expect(authority.confirmCart).not.toHaveBeenCalled();
  });

  it('passes each action only to its matching server operation and contains errors', async () => {
    const {forms, cookie, authority} = await setup();
    const token = crypto.randomUUID();
    expect((await forms.submit(request(cookie, 'action=apply&token=' + token))).status).toBe(409);
    expect((await forms.submit(request(cookie, 'action=handoff&token=' + token))).status).toBe(200);
    expect((await forms.submit(request(cookie, 'action=refresh'))).status).toBe(409);
    authority.refreshCart.mockResolvedValueOnce({stage: 'cart', lines: []});
    expect((await forms.submit(request(cookie, 'action=refresh'))).status).toBe(200);
    authority.confirmCart.mockRejectedValueOnce(new Error('private provider payload'));
    expect(await forms.submit(request(cookie, 'action=apply&token=' + token))).toEqual({status: 503, view: {stage: 'error', code: 'unavailable'}});
  });

  it('revokes prior choices on replanning and enforces proposal and session expiries', async () => {
    const {forms, cookie, handle, plan, advance, authority} = await setup();
    forms.publish(request(cookie), {...plan, candidates: []});
    expect((await forms.submit(request(cookie, 'action=review&handle=' + handle))).status).toBe(409);
    const next = forms.publish(request(cookie), plan);
    expect(next.headers.get('Set-Cookie')).toBeNull();
    await forms.submit(request(cookie, 'action=review&handle=' + handle));
    expect(authority.prepare).not.toHaveBeenCalled();
    advance(65_000);
    expect((await forms.submit(request(cookie, 'action=review&handle=' + Object.values(next.handles)[0]))).view).toEqual({stage: 'error', code: 'expired'});
    advance(900_000);
    expect((await forms.submit(request(cookie, 'action=refresh'))).status).toBe(403);
  });

  it('bounds retained sessions and avoids allocating a session for empty recommendations', async () => {
    const {forms, plan} = await setup();
    expect(forms.publish(request(), {...plan, candidates: []}).headers.has('Set-Cookie')).toBe(false);
    for (let i = 1; i < 128; i++) forms.publish(request(), plan);
    expect(forms.publish(request(), plan).handles).toEqual({});
  });
});
