# Execution state

Updated: 2026-12-14

## Long-term objective

Deliver Proof Cart v0.1.0 against the [charter](../charter.md) and
[roadmap](../roadmap.md), including raw verification evidence and an English demo.
The long-running development goal is active. Repository creation is only M0.

## Current checkpoint

- Mode: Long-Goal Orchestration; bounded implementation followed by independent review.
- M0: accepted and published.
- M1 / PC-01: fixture SSR scaffold accepted and merged through
  [PR #9](https://github.com/zemeng2015/proof-cart/pull/9); local and Linux CI checks passed.
- PC-02: exact money, strict product/variant schemas, bound evidence snapshots,
  the read-only catalog boundary, and data-only CartProposal validation are
  accepted and merged. All 124 unit/component tests, typecheck,
  and lint pass locally; per-file branch thresholds of 85% pass (95.21% aggregate).
  Independent review, local integration, and Linux CI passed in
  [PR #10](https://github.com/zemeng2015/proof-cart/pull/10). See the [verification record](acceptance-pc02.md)
  and [domain contract](../domain-contract.md).
- PC-03: accepted through [PR #11](https://github.com/zemeng2015/proof-cart/pull/11),
  with independent review and passing Linux CI. See the [verification record](acceptance-pc03.md).
- PC-04: accepted and merged through [PR #12](https://github.com/zemeng2015/proof-cart/pull/12),
  with independent review and passing Linux CI. See the [verification record](acceptance-pc04.md).
- PC-05: accepted and merged through [PR #13](https://github.com/zemeng2015/proof-cart/pull/13),
  with independent review and passing Linux CI. See [verification](acceptance-pc05.md).
- PC-06: accepted and merged through [PR #14](https://github.com/zemeng2015/proof-cart/pull/14),
  with independent review and passing Linux CI. See [verification](acceptance-pc06.md).
- PC-07 merged in [PR #15](https://github.com/zemeng2015/proof-cart/pull/15).
  Evidence dialogs and read-only planning passed independent review, 374 unit
  checks, five worker tests, and 17 Chromium tests. The repaired dependency
  graph passed audit on Windows and in [Linux CI](https://github.com/zemeng2015/proof-cart/actions/runs/49323388567).
- PC-08 passed independent review and [Linux CI](https://github.com/zemeng2015/proof-cart/actions/runs/49325206875) and merged in [PR #16](https://github.com/zemeng2015/proof-cart/pull/16). See the [M1 rehearsal](acceptance-pc08.md).
- M1 was tagged [v0.0.1](https://github.com/zemeng2015/proof-cart/tree/v0.0.1) at the reviewed rehearsal merge.
- PC-09 commercial revalidation passed independent review and [Linux CI](https://github.com/zemeng2015/proof-cart/actions/runs/49326125504) and merged in [PR #17](https://github.com/zemeng2015/proof-cart/pull/17). PC-10 integrated the two confirmations with the fixture cart in [PR #18](https://github.com/zemeng2015/proof-cart/pull/18). Linux CI passed.
- Repository: https://github.com/zemeng2015/proof-cart (public; verified).
- Default/integration branch: `main`; later feature branches use `codex/`.

## Ownership and integration

- Main agent: scope, root policies, README, CI, backlog, repository operations, final acceptance.
- PC-01 builder: isolated `codex/pc01-scaffold` worktree; application/configuration,
  scoped tests, application CI, and development notes.
- Research: read-only official framework and catalog-contract investigation.
- Independent reviewer: actual scaffold, safety boundary, and evidence review.
- Integration order: builder checks → independent review → main verification →
  scoped commit/PR and Linux CI → accepted checkpoint → PC-02 contracts.

## Accepted evidence

An exclusive project directory and fresh Git repository were established after
detecting a shared-workspace collision during setup. No unrelated project files
were imported; the shared originals were preserved outside this repository.

- Initial published revision: `6c07b3475dfbf91044ae23ec0a84707d3bcd075e`.
- Independent review: PASS on all applicable M0 gates; 26 initial public files,
  44 relative Markdown links/anchors, and eight issue payloads inspected.
- `git diff --cached --check`: PASS before initial commit.
- [Initial GitHub repository hygiene run](https://github.com/zemeng2015/proof-cart/actions/runs/33926565932): success.
- Four GitHub milestones and [eight M1 issues](https://github.com/zemeng2015/proof-cart/issues) created; priority/area labels and private vulnerability reporting configured.
- [Acceptance record](acceptance-m0.md) preserves the scope and limits of these checks.

M0 evidence above concerns repository setup only. The [PC-01 acceptance record](acceptance-pc01.md)
records independent review, 29 unit/component tests, 3 real-process runtime cases,
6 Chromium scenarios, desktop/phone visual checks, a 125.8-second warm-cache
fresh public-clone demo, and passing Linux CI. No live-store or release acceptance exists.

## Next bounded work

The [fixture demo](../../media/proof-cart-fixture.mp4) and README GIF merged
in [PR #19](https://github.com/zemeng2015/proof-cart/pull/19).
[PC-11](https://github.com/zemeng2015/proof-cart/pull/20) added the Storefront
cart transport and durable single-host SQLite ledger. PC-12 connects them to
the buyer-facing routes. The browser integration uses a mock Shopify transport.
The [local Storefront guide](../live-integration.md) describes the live setup.
The [release matrix](release-matrix.md) records fixture results, raw evidence and the remaining authorized development-store journey.

Historical PC-02 checks were retained under `.local/proposal-*.log`:
124 tests across nine files, typecheck, lint, and coverage pass. Pinned additions
Zod 4.5.4 and coverage-v8 5.0.0 were audited with zero reported vulnerabilities
(`.local/pc02-audit.json`). CI runs coverage and retains its reports; both Linux
application runs for source revision `b81add2` passed. Final build, three runtime
cases, and six foundation browser cases also passed. These are contract and
foundation checks, not full-flow browser/release evidence.

## Open decisions and dependencies

- Framework/runtime versions and security compatibility overrides are documented
  in [local development](../development.md). Storefront API 2026-04 matches the
  pinned offline schema; no live API evidence exists.
- The corrected local body bridge and worker form limits must retain their
  dev/preview byte-integrity and negative-path tests when more actions are added.
- Name remains provisional; basic public collision checks are not trademark clearance.
- The local Node host keeps session reviews in memory and reservations in SQLite. Restart closes existing buyer sessions while preserving operation fences.
- Shopify credentials and an authorized development store are needed for live evidence.
- Optional LLM, UCP, Functions, and deployment are deferred.
- The fixture path must remain credential-free; never bypass confirmation to unblock progress.

## Completion rule

Mark the long goal complete only when the full v0.1 acceptance evidence exists.
Record environmental dependencies separately from successful fixture tests. Do
not mark a sprint or release complete based only on a builder report or CI status.
