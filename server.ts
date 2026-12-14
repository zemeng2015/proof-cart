import * as build from 'virtual:react-router/server-build';
import {createRequestHandler, type RouterContextProvider} from 'react-router';
import {ConfigurationError, createLoadContext, createStorefrontContext, type RuntimeEnvironment} from './app/lib/config.server';
import type {CommerceServices} from './app/lib/commerce-context.server';
import {rejectUnsupportedMethod} from './app/lib/request-policy.server';
import {isApplicationForm, prepareApplicationForm} from './app/lib/form-request.server';

async function serve(request: Request, getContext: () => RouterContextProvider): Promise<Response> {
  if (isApplicationForm(request)) {
    const prepared = await prepareApplicationForm(request);
    if (prepared instanceof Response) return prepared;
    request = prepared;
  } else {
    const rejected = rejectUnsupportedMethod(request);
    if (rejected) return rejected;
  }
  try {
    const handleRequest = createRequestHandler(build, import.meta.env.DEV ? 'development' : 'production');
    const response = await handleRequest(request, getContext());
    if (['/plan', '/plan.data', '/cart', '/cart.data'].includes(new URL(request.url).pathname)) {
      const privateResponse = new Response(response.body, response);
      privateResponse.headers.set('Cache-Control', 'private, no-store');
      privateResponse.headers.set('Referrer-Policy', 'same-origin');
      return privateResponse;
    }
    if (['/compare', '/compare.data'].includes(new URL(request.url).pathname)) {
      const comparison = new Response(response.body, response);
      comparison.headers.set('Referrer-Policy', 'same-origin');
      return comparison;
    }
    return response;
  } catch (error: unknown) {
    const status = error instanceof ConfigurationError ? 503 : 500;
    console.error(status === 503 ? 'Fixture configuration rejected.' : 'Request failed.');
    return new Response(request.method === 'HEAD' ? null : 'The preview is temporarily unavailable.', {
      status, headers: {'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store'},
    });
  }
}

export default {
  fetch(request: Request, env: RuntimeEnvironment) {
    return serve(request, () => createLoadContext(env));
  },
  fetchWithCommerce(request: Request, services: CommerceServices) {
    return serve(request, () => createStorefrontContext(services));
  },
};
