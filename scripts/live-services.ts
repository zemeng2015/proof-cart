import {dirname, isAbsolute, relative, sep, toNamespacedPath} from 'node:path';
import {findPackageJSON} from 'node:module';

import {z} from 'zod';
import {createStorefrontCatalog, STOREFRONT_API_VERSION} from '../app/features/catalog/storefront-transport.server';
import {createStorefrontCartService} from '../app/features/cart/storefront-cart.server';
import {CartServiceConfig} from '../app/features/cart/storefront-cart-request.server';
import {createCartForms} from '../app/features/cart/cart-ui.server';
import type {CommerceServices} from '../app/lib/commerce-context.server';
import {openLiveCartLedger} from './live-cart-ledger.mjs';
import {createLiveAuthority,liveCartRef} from './live-authority';

const checkout = dirname(findPackageJSON('./', import.meta.url)!);
function outsideCheckout(directory: string) {
  if (!isAbsolute(directory)) return false;
  const path = relative(toNamespacedPath(checkout), toNamespacedPath(directory));
  return path === '..' || path.startsWith('..' + sep) || isAbsolute(path);
}

const optionsSchema = CartServiceConfig.omit({sessionCartRef:true,timeoutMs:true}).extend({
  country:CartServiceConfig.shape.country.default('US'),
  language:CartServiceConfig.shape.language.default('EN'),
  ledgerDirectory:z.string().min(1).refine(outsideCheckout),
});
type Dependencies = {fetch?:typeof globalThis.fetch; now?:()=>number};

/** Single-operator services owned by the loopback Node process. buyerIp comes
 * from operator configuration for this buyer, never an incoming request header. */
export function createLiveServices(input:unknown, dependencies:Dependencies = {}): {services:CommerceServices;close:()=>void} {
  const parsed = optionsSchema.safeParse(input);
  if (!parsed.success) throw new Error('Invalid live commerce configuration.');
  const {ledgerDirectory,...config} = parsed.data;
  const {merchant,privateToken,buyerIp,country,language,checkoutHost} = config;
  const deps = {fetch:dependencies.fetch ?? globalThis.fetch, now:dependencies.now ?? Date.now};
  const context = Object.freeze({market:'retail' as const,country,language});
  const catalog = createStorefrontCatalog({merchant,privateToken,context,requestMode:'buyer',buyerIp},deps);
  if (!catalog.ok) throw new Error('Invalid live commerce configuration.');
  const source = Object.freeze({kind:'storefront' as const,merchant,apiVersion:STOREFRONT_API_VERSION});

  let ledger:ReturnType<typeof openLiveCartLedger>;
  try {
    ledger = openLiveCartLedger({directory:ledgerDirectory,now:deps.now});
  } catch {
    throw new Error('Private cart storage is unavailable.');
  }
  try {
    const authority = createLiveAuthority({
      ledger, checkoutHost, now:deps.now,
      providerFor(session:string) {
        const cart = createStorefrontCartService({...config,sessionCartRef:liveCartRef(session)},deps);
        if (!cart.ok) throw new Error('Cart service is unavailable.');
        return cart.value;
      },
    });
    const services = Object.freeze({
      planner:Object.freeze({catalog:catalog.value,source,context,now:deps.now}),
      forms:createCartForms(authority,deps.now),
    });
    let closed = false;
    return {services,close() {
      if (!closed) {
        ledger.close();
        closed = true;
      }
    }};
  } catch {
    ledger.close();
    throw new Error('Live commerce services are unavailable.');
  }
}
