# ADR 0003: Separate observation integrity from cart change detection

Status: selected for the M2 implementation. The fixture acceptance suite will
exercise this design before the server exposes a cart-writing action.

An evidence snapshot binds the observed facts and their retrieval time. Fetching
the same facts later changes that snapshot fingerprint. Comparing the two
fingerprints directly would make every revalidation look like a price change.
Instead the server verifies each observation, checks freshness and compares the
commercial facts for the selected merchandise and the full cart. A changed
price, inventory, variant, currency, quantity, cart line or total invalidates the
matching approval version. A timestamp refresh alone can preserve that version.

Before the first confirmation the review identifies the proposed addition and
the cart the buyer expects to modify. The server reserves a single operation
against that version. After success it checks the returned cart against the
expected addition. Subsequent checkout review uses the resulting cart as its
baseline. Showing a changed cart to the buyer must never silently repeat the
original add-lines operation.

## Execution and persistence

Use explicit states for proposal review, reserved cart mutation, verified cart,
checkout review, stale review and uncertain provider outcome. Bind a random,
single-use approval to its session, action, commercial digest, logical operation,
expected version and absolute expiry. Keep the full private Shopify cart ID in
server storage. The browser receives an opaque session cookie.

Reservation must atomically check the approval, advance the cart version and
record the logical operation before contacting Shopify. Concurrent requests for
the same operation resolve to pending or its recorded result. A different
operation targeting an obsolete version must revalidate. A process crash or
transport timeout after reservation leaves an uncertain operation. Resolve it
by reading the provider cart or explicitly reconciling it before another write.
Changing a nonce or retrying from another tab cannot safely resolve uncertainty.

For the local fixture, a single authority instance can demonstrate the state
machine within its documented lifetime. Live writes require a store providing
durable compare-and-set and operation uniqueness across supported workers.
Acceptance requires tests for concurrent submissions, a lost reply after a
successful write, expired and wrong-session approvals, stale second confirmation,
and buyer-operated checkout handoff.

## PC-09 contract verification

The pure comparison accepts a complete cart and selected variant observations
from a trusted adapter. It validates identity, currency, quantities, money,
completeness and freshness, then returns structured field changes. Unchanged
requires both matching commercial digests and an empty difference list.
Eligibility and the authority to execute a mutation remain caller obligations.

The Windows run passed typecheck, lint and 422 unit/component tests. The new
contract covered 47 of 47 branches, including timestamp refresh, expired or
out-of-order evidence, reordered lines, changed stock, exact prices, currency,
variance in cart contents or totals, and mismatches between digest and field
comparison. Aggregate branch coverage was 716/739 (96.88%).
