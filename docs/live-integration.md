# Local Storefront preview

Proof Cart can run the same search, detail, comparison, planner and cart routes
against the official Shopify Storefront API. The Node host serves the production
Hydrogen build on the loopback address. One operator uses a browser on the same
machine. The default Oxygen preview uses synthetic fixture data.

## Start the development-store session

Use an authorized Shopify development store with a published retail product,
known inventory, and a private Storefront token permitted to read the required
catalog fields and operate a cart. Build without credentials:

```sh
npm run setup
npm run build:storefront
```

Supply the following environment variables to the Node preview process:

| Variable | Value |
| --- | --- |
| `PROOF_CART_LIVE` | `1` to enable the Storefront host |
| `PRIVATE_STOREFRONT_SHOP` | Exact development shop hostname ending in `.myshopify.com` |
| `PRIVATE_STOREFRONT_API_TOKEN` | Server-side private Storefront token |
| `PROOF_CART_BUYER_IP` | Verified IP of the single buyer using the local preview |
| `PROOF_CART_CHECKOUT_HOST` | Exact hostname of this merchant's HTTPS checkout |
| `PROOF_CART_LEDGER_DIRECTORY` | Absolute canonical private directory outside the checkout and public assets, for this merchant only |
| `PROOF_CART_COUNTRY`, `PROOF_CART_LANGUAGE` | Optional market context, default `US` and `EN` |

Run `npm run demo:storefront` and open `http://127.0.0.1:4195`. Search for
the test product, inspect its price and inventory evidence, propose a quantity,
and review it. The first approval authorizes one cart addition. Proof Cart reads
the resulting cart and shows it for a second approval. The second approval
requests a fresh checkout URL. Open the link yourself to verify handoff and stop
before entering payment information. In a Shopify development store a cart
mutation changes test cart state.

For a separate read-only diagnostic set `PROOF_CART_LIVE_READ=1` and
`PROOF_CART_LIVE_QUERY` to a published test product, then run
`npm run verify:storefront-read`. This diagnostic uses US/EN and a background
catalog request.

## Storage and recovery

The [SQLite ledger](live-ledger.md) reserves each action before dispatch. The
private provider cart identifier stays in the ledger. The form session and
pending review live in process memory. Restarting the host invalidates open
forms. An indeterminate write remains fenced in durable storage and requires
operator reconciliation. Use a dedicated ledger per merchant and restrict
access to the service account. This local host supports one configured buyer,
without a reverse proxy or shared ingress.

## Offline integration evidence

After building and installing Chromium, `npm run test:storefront-host` drives a
real browser through this host with an injected synthetic GraphQL transport and
a temporary SQLite database. The test checks mutation counts and the returned
checkout link without contacting a merchant. The authorized real-store journey
is a separate release gate.
