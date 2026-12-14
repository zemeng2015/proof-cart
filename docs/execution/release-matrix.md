# v0.1 verification matrix

The release remains open pending an authorized Shopify development-store run.
The synthetic results below cover the listed inputs and failure cases. They
use the deterministic planner, the public fixture dataset and a mock Storefront
transport. No real order, payment or merchant checkout was exercised.

| Scenario | Observation | Reproduction / raw record |
| --- | --- | --- |
| Display price, availability and specifications | All 53 checked fields across eight products and nine variants had evidence (44) or displayed unknown (9). Zero unsupported price/inventory claims across 36 fields. | [Field-level results](evidence/m3/metrics.json) |
| Explain recommendations | All 56 displayed reasons for 20 alternatives matched fixture evidence across 26 fixed intents. | [Intent and reason results](evidence/m3/metrics.json) |
| Invalid planner/tool requests | All 18 recorded adversarial cases passed, including injected product text, mismatched evidence, a denied write tool and a bounded read budget. | `npm run test:eval` writes `test-results/evals/planner.json` |
| Review, confirm, replay, hand off | Two blue cups total USD 39.998. The provider write counter reads 0 before approval, 1 after approval, 1 after replay and 1 after the separate handoff. | [Decision trace](evidence/m3/decision-trace.json) |
| Material change before approval | All 14 enumerated changes rejected the stale confirmation and replay without another write. Six target the addition, eight the handoff. | [Change matrix](evidence/m3/metrics.json) |
| Expired, wrong-session, wrong-action and duplicate approvals | Unit and browser checks exercise rejection, single-use reservations and a transient checkout link. Cross-process SQLite checks cover contention and restart. | `npm test`, `npm run test:ledger`, `npm run test:e2e` |
| Storefront browser wiring | Chromium exercised search, product detail, compare, proposal, cart creation and a fresh checkout link. Zero outside browser requests. Upstream responses were synthetic. | [Host results](acceptance-pc12.md), `npm run test:storefront-host` |
| Keyboard and native forms | A keyboard journey verifies focus and both cart confirmations. The JavaScript-disabled journey exercises native forms and suppresses the external checkout referrer. | `tests/e2e/cart.spec.ts`, `tests/e2e/native-cart.spec.ts` |
| Core branch coverage | 1,277 / 1,337 branches (95.51%). Each measured TypeScript file passed the 85% gate. SQLite separately reached 93.87%. | `npm run test:coverage`, `npm run test:ledger` |
| Accessibility and performance | Both measured fixture cart states scored 100 accessibility and 100 mobile navigation performance in one sample each. LCP 944 ms and 754 ms. The record documents a test-only referrer setting used for document navigation on the earlier build. | [Updated cart](evidence/m3/lighthouse-updated-cart.json), [checkout handoff](evidence/m3/lighthouse-checkout-handoff.json) |
| Clean public clone | On Windows x64 with an existing npm/browser cache, a fresh install and browser journey reached the fixture checkout link in 32.067 seconds. Opening the intercepted synthetic page took 32.719 seconds from clone start. | [Phase timing and tested revision](evidence/m3/clean-timing.json) |
| English demo | 100-second captioned fixture walkthrough and 78-second README GIF. | [MP4](../../media/proof-cart-fixture.mp4), [GIF](../../media/proof-cart-fixture.gif) |
| Actual Shopify Storefront API and hosted checkout | Pending a development shop and private server credentials. Real cart state, link opening and the five-minute live journey remain unmeasured. | [Storefront instructions](../live-integration.md) |

To regenerate the field, reason, change and decision records, run the
`release-metrics.test.ts` suite. It writes fresh JSON to the test results and
compares it with the public records. To update those records intentionally,
set `PROOF_CART_UPDATE_METRICS=1` for that test run and review the diff.
