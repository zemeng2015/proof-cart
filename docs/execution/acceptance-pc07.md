# PC-07 planning UI and evidence verification

The `/plan` form now invokes the deterministic planner using trusted fixture
dependencies. It accepts only the five documented scalar fields, preserves exact
decimal budgets, rejects duplicate/unsupported fields, and displays at most three
alternatives with a separate proposal preview for each. Pending results are hidden;
completion focuses the result heading. No cart or checkout action is available.

Catalog facts and recommendation reasons use a synchronous display-binding check
against the observed subject, field, exact value, source, context, retrieval time,
and unique evidence ID. Foreign/mismatched claims become Unknown. The helper does
not claim cryptographic authenticity or fresh live inventory. The server catalog
boundary continues to validate snapshots. Displayed subtotals are independently
derived from cited unit price and proposal quantity, and compared with the supplied
subtotal; factual exclusion reasons and backorder notices also require evidence.

## Actual verification

Main-agent Windows checks, Node 24.20.0 and npm 11.19.0, December 14, 2026:

| Check | Result |
| --- | --- |
| Unit/component/coverage suite | 374 passing tests across 21 files |
| Aggregate branch coverage | 667/688 (96.94%); every per-file 85% gate passed |
| Evidence-binding helper | 23 tests; 104/108 branches (96.29%) |
| Worker form boundary | 93.54% branches; now included in coverage gates |
| Focused planning UI/drawer tests | 39 passed |
| Strict TypeScript and lint | Passed |
| Build | Browser and SSR worker built |
| Runtime | Five cases passed, including actual planning POSTs in dev and preview |
| Chromium | 17 cases passed: four planning, seven catalog, six foundation |

Raw output lives in `.local/pc07-*.log`, `coverage/`, `test-results/runtime/`,
`test-results/playwright/`, and `playwright-report/`. The existing 26 intent and
18 adversarial evaluations remain in the full suite with their JSON artifact.
CI retains these artifacts; current-head remote checks gate integration.
No dependencies were added or changed in this increment.

The December 14 audit of the existing lockfile failed with 41 vulnerabilities:
14 moderate, 25 high, and two critical. Raw output is retained in
`.local/pc07-audit.json`. This functional checkpoint is not approved for merge;
a separate dependency repair and renewed compatibility checks are required.

## Accessibility and visual inspection

The native dialog is labeled and modal. Chromium checks keyboard opening, initial
close-button focus, containment of tab navigation, Escape dismissal, and return
to the invoking button. Catalog keyboard navigation still passes. Component tests
polyfill dialog methods only in jsdom; browser tests exercise native behavior.

Desktop planning and 360-pixel phone evidence screenshots were inspected. Labels,
prices, unknowns, and proof details remain readable; the phone drawer stays inside
the viewport. Long evidence identities wrap. No clipping or horizontal overflow
was observed in the checked layouts. This is bounded visual/keyboard evidence,
not a Lighthouse score or screen-reader certification.

The interrupted initial implementation had incomplete drawer test polyfills and
an unchecked subtotal presentation. These were corrected before acceptance;
negative tests cover altered subtotal, currency, quantity, fingerprint, rationale,
fact bindings, and unsupported exclusion claims. Independent review inspected
the final code and retained test evidence.

M1 rehearsal, live-mode evidence, buyer approvals, cart mutation/revalidation,
checkout handoff, full release-flow tests, Lighthouse, clean-clone release proof,
English demo/README GIF, and v0.1.0 remain open. The 17 browser cases are not full
cart-to-checkout flows.
