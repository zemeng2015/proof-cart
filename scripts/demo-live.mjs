import {startLiveHost} from './live-host.mjs';

async function main() {
  const env = process.env;
  if (env.PROOF_CART_LIVE !== '1') throw new Error();
  const {default: app} = await import('../dist/server/index.js');
  const {createLiveServices} = await import('../.local/live-build/services.mjs');
  const live = createLiveServices({
    merchant: env.PRIVATE_STOREFRONT_SHOP, privateToken: env.PRIVATE_STOREFRONT_API_TOKEN,
    buyerIp: env.PROOF_CART_BUYER_IP, checkoutHost: env.PROOF_CART_CHECKOUT_HOST,
    ledgerDirectory: env.PROOF_CART_LEDGER_DIRECTORY,
    country: env.PROOF_CART_COUNTRY, language: env.PROOF_CART_LANGUAGE,
  });
  try {
    const server = await startLiveHost({app, services: live.services});
    console.log('Proof Cart Storefront is available at http://127.0.0.1:4195');
    let closing = false;
    const stop = () => {
      if (closing) return;
      closing = true;
      server.close(() => live.close());
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  } catch {
    live.close();
    throw new Error();
  }
}

main().catch(() => {
  console.error('Storefront preview could not start. Check the live build, opt-in and private configuration.');
  process.exitCode = 1;
});
