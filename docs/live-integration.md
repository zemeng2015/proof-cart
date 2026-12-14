# Server-side live cart integration

The 2026-04 Storefront catalog adapter can verify real search, detail and
variant responses through the opt-in read check. For shopping sessions every
provider call must use the same configured merchant, country and language. A
trusted ingress supplies the buyer IP. The server holds the private Storefront
token and the complete Shopify cart identifier, including its secret key.

## Buyer actions and durable reservations

1. Prepare a proposal from verified catalog evidence. Read existing cart state
   and all selected variants. Persist the canonical review and its exact expiry
   under a server-generated session and logical operation identity.
2. On the buyer's first confirmation, load the reviewed snapshot server-side.
   Read fresh facts, verify eligibility, compare the full cart and merchandise
   using the commercial digest, and pass the expected cart version to the
   durable reservation. Only the caller receiving a newly reserved receipt may
   contact the mutation endpoint.
3. Create the cart with the selected lines if this is the first addition.
   Otherwise use the cart identifier already bound to this session. Re-read the
   cart and compare with the expected addition. Persist the provider identifier
   and verified facts before presenting the second review. A timeout or
   indeterminate mutation result freezes the operation for reconciliation.
4. On the buyer's second confirmation, reserve the distinct handoff operation
   and fetch the full cart with its checkout URL. Revalidate the commercial
   facts and check the exact configured HTTPS host and URL credentials. The
   ledger must settle the handoff within its original expiry before returning
   the URL to the buyer. The checkout link lives only in that response.

Node SQLite belongs to a single-host server outside the Oxygen worker. All
workers sharing a cart must reach the same authority. The fixture module's
in-process state can serve the synthetic demo. A live route requires an actual
connection to the durable authority, trusted session handling, and end-to-end
verification. The adapter and ledger contract tests alone do not exercise that
connection.
