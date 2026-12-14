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
| Aggregate branch coverage | 669/692 (96.67%) after dependency refresh; every per-file 85% gate passed |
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
The UI-only checkpoint `c60eed9` changed no dependencies and measured 667/688
branches (96.94%). The table above records the subsequent refreshed toolchain.

The December 14 audit of the existing lockfile failed with 41 vulnerabilities:
14 moderate, 25 high, and two critical. Raw output is retained in
`.local/pc07-audit.json`. That checkpoint was withheld from merge. The subsequent
dependency repair reports zero vulnerabilities in
`.local/pc07-security-audit-final.json`, with byte-identical offline generated
types. Fresh main-agent logs use `.local/pc07-refreshed-*.log`.

Mini Oxygen moved from 4.2.2 to 4.4.0 because its old Miniflare 3 dependency
retained vulnerable Zod 3; forcing Zod 4 into that runtime was not accepted.
Hydrogen 2026.4.5 and API 2026-04 remain unchanged. Router, validation, build,
test, and transitive security patches are exact-pinned in the lockfile; see
[the dependency policy](../development.md#framework-lineage-and-dependency-policy).
Scoped GraphQL utils 10-to-12 and minimatch 10-to-11 overrides were checked
against consumer exports and exact code-generation parity. Fresh real worker
tests verify both request framing modes, byte integrity, concurrency, limits,
timeouts, safe logs, and comparison/planning actions through dev and preview.

Primary findings: [Zod](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5),
[GraphQL utils](https://github.com/advisories/GHSA-c4qx-w738-7hr3),
[cross-spawn](https://github.com/advisories/GHSA-w3gc-668g-rf8f),
[shell-quote](https://github.com/advisories/GHSA-pqg4-j6r4-53mv),
[minimatch](https://github.com/advisories/GHSA-3924-r96c-gp9w), and
[sharp](https://github.com/advisories/GHSA-wq5f-xc86-pv6w).
The audit describes known advisories at check time, not a general security proof.

The first Linux run passed installation, audit, codegen, types, lint, coverage,
and build, then failed to install Chromium because `ubuntu-latest` resolved to
Ubuntu 26.04, unsupported by pinned Playwright 1.58.2. Application CI now pins
the supported Ubuntu 24.04 image; no verification step was removed.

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
