# PC-10 fixture cart verification

Choose a cup from a fixture plan, review the variant and quantity, then confirm
the addition. The second screen displays the current fixture cart and total.
Confirm checkout handoff to request a newly generated HTTPS example URL. Opening
that link requires a separate buyer action. The browser test intercepts the
reserved example hostname to demonstrate the click.

The server holds the selected proposal and its evidence in a bounded session
registry. Both confirmation tokens are opaque, session-specific, action-specific
and short-lived. Cart mutation reserves the session before its asynchronous
provider reads. The fixture provider checks the full expected cart delta before
committing. Known duplicate confirmation can return the previous result. An
uncertain write quarantines the operation. A read-only refresh of an applied
cart obtains a new checkout review without adding merchandise again.

A changed line, quantity, inventory count, currency or amount invalidates the
old review. Where safe, the buyer sees previous and current values. Raw cart
references and line configuration digests are excluded. The source and retrieval
time accompany the review. Unknown required inventory prevents a write.

On Windows, typecheck, lint, build, 450 unit/component tests, five actual worker
cases and 25 Chromium cases passed. Coverage was 972/1008 branches (96.42%).
The seven cart browser cases cover the complete keyboard journey, wrong session
and action, tampering and CSRF, duplicate confirmation, unknown inventory and
checkout replay and read-only refresh with token rotation. Additional authority tests cover concurrent reservations,
expired tokens, stale cart recovery, uncertain outcomes and unsafe URLs.
CI retains raw coverage, runtime, browser and evaluation artifacts.

Fixture state lives in one worker and expires. A restart loses its carts and
approvals. Real Shopify execution needs durable atomic operation storage,
provider reconciliation and an authorized development store. The fixture
checkout URL targets proof-cart.example.
