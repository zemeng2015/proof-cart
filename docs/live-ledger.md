# Local live cart ledger

The Node 24 service process opens a local SQLite file with
`openLiveCartLedger({directory})` from `scripts/live-cart-ledger.mjs`. The
process owning the service must supply an absolute, canonical directory outside
the checkout and all public assets. Create this directory under a private
service account. On POSIX the ledger verifies owner-only directory and file
modes and rejects linked paths and multiply linked database files. On Windows,
restrict the directory ACL to the service account before enrollment. Node mode
bits do not enforce Windows ACLs. The upstream HTTP handler must be loopback
only for local development or run behind its authenticated application service.

Each transaction uses BEGIN IMMEDIATE, local file locking, a rollback journal
and synchronous FULL commits. Concurrent Node processes on the same host can
open the same file. Use a local filesystem providing SQLite's locking and
durability guarantees. Oxygen worker instances require a separate authenticated
service that owns this file. A disk copy per worker or a network share cannot
provide a common transaction boundary.

## Server API

1. Call `bind({session,cart})` with an opaque server-issued session and logical
   cart identity. A session owns one cart and a cart has one session. Both are
   hashed for lookup. The result includes the committed version and whether a
   previous mutation was recorded as applied. `providerIdentity({session,cart})`
   retrieves the private Shopify cart ID inside the trusted service.
2. Review a validated proposal and a complete fresh observation. Calculate a
   canonical logical operation key from the merchant, cart, version, action
   and proposal identity. Reissuing an approval for the same logical action
   uses the same key. Pass its 64-character hexadecimal SHA-256 digest as
   `operation`. The separate `digest` field binds the reviewed commercial facts.
3. Call `issue({session,cart,version,action,operation,digest,expiresAt})`.
   Supported actions are `apply` and `handoff`. Set expiry to the earliest of
   the proposal deadline, evidence deadline and a maximum 60-second TTL. A
   checkout approval requires a previously applied cart. Render the one-use
   random token inside the same-origin confirmation form, never in a URL.
4. On the explicit buyer POST, enforce origin, session cookie, form limits and
   action selection. Obtain a fresh observation server-side. Send the same
   trusted bindings plus `token` and `currentDigest` to `reserve`. Mismatching
   current facts increment the cart version and stale all its approvals.
   Only the caller receiving `reserved` and a receipt may dispatch a provider
   action. The receipt is a server-side secret. Duplicates get a status without
   a receipt. Reservation and version advancement commit before return.
5. Dispatch immediately, checking the approval deadline again at dispatch.
   Verify the resulting cart against the complete expected line delta. Call
   `settle({receipt,outcome:'applied',resultDigest,providerCartId})` after
   verified success. A first successful write must supply a private provider cart ID.
   A missing identity or one already owned by another logical cart fences the
   dispatch as uncertain. Later additions retain the same private identifier. A definitely
   unexecuted failure may settle as `failed`. An ambiguous timeout or partial
   mutation must settle as `uncertain` and leaves the cart fenced.
6. For `handoff`, reserve a separately confirmed review. Read the current cart
   and the checkout URL together, validate its HTTPS origin and exact merchant
   allowlist, and settle using the fresh commercial digest. Only the first
   successful `settle` returning `handoff` permits returning the transient URL
   to the buyer. A stale result invalidates the approval. A recorded duplicate
   response contains outcome metadata only. Every further link requires a
   new review, fresh read and explicit confirmation.

Validate every operation argument and derive identity, observation, version,
digests, expiry and logical operation server-side. The browser may only select
an action and present its opaque handle/token. A service must impose session
rate and storage quotas, keep merchant-specific sessions isolated, and redact
server data from logs. The ledger enforces up to 64 unexpired approvals per cart
and persists the last observed wall clock to reject rollback.

## Restart and recovery

`inspect({session,cart,operation})` finds an existing committed operation. A
reservation remains pending until expiry. Inspection after expiry marks it
uncertain and preserves the cart fence. A dropped reply after Shopify success
therefore cannot trigger a blind repeat. Known operations preserve a terminal
outcome and, on success, a digest. Private provider identities are stored in
SQLite in plaintext, so backups, journal files and the host volume require
the same access controls. The database never stores a checkout URL or a raw
confirmation token.

Uncertain operations require provider-side read-only reconciliation. This
primitive provides no administrative override or automatic reconciliation.
Retain operation records for the lifetime of the owning cart. Database
retention and restoration need coordinated operational controls. Restoring
older state while allowing new writes would invalidate the uniqueness guarantee.

## Verification

Run `node --test tests/runtime/ledger.test.mjs`. The suite uses temporary
databases, races two independent Node processes against one logical operation,
reopens committed state, and checks action, identity, version, expiry, stale
handoff, digest mismatch, and uncertain-outcome fences. The ledger module has
no transport, HTTP route or Shopify credential dependency.
