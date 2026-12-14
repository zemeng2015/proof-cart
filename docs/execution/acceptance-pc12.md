# Storefront host verification

The compiled React Router application ran on a loopback Node host with the
production Storefront adapters, a temporary SQLite ledger and a synthetic
GraphQL upstream. Chromium searched for a mug, visited its product page,
compared it, generated a proposal and reviewed the addition. The upstream
recorded zero mutations before confirmation, one cart creation after the first
confirmation, and one checkout-link read after the second. The browser stayed
on the local origin. The public response excluded the private token, buyer IP
and secret cart key.

## Local checks on December 14, 2026

| Check | Result |
| --- | --- |
| Strict TypeScript, lint, production worker and Node service build | Passed |
| Unit and component suite | 491 passed |
| Policy, commerce, provenance and host service branch coverage | 1,277 / 1,337 (95.51%); per-file threshold 85% |
| Durable SQLite tests | 12 passed, including restart and cross-process contention |
| Actual Oxygen worker runtime | 5 passed |
| Production fixture Chromium suite | 25 passed |
| Compiled Node host and synthetic Storefront Chromium journey | 1 passed |

The review identified a private data storage hazard when the ledger directory
was inside the checkout. Startup now rejects that configuration. The regression
test verifies the directory stays absent. The host's form-session registry
expires on restart. SQLite keeps in-flight or ambiguous writes fenced.

An authorized development-store read and a genuine Shopify checkout handoff
are pending. [Runtime setup](../live-integration.md) describes the operator inputs.
