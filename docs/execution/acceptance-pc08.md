# M1 fixture rehearsal

On December 14, 2026 a fresh Windows x64 clone of public revision 41f8d9e
served the shopping intent form in 182.8 seconds. The timer included cloning,
npm run setup, the fixture build, and the first successful HTTP probe of /plan.
Node 24.20.0 and npm 11.19.0 used the existing npm cache. The ten-minute target
applies to this measured environment. See [raw timing](evidence/m1/clean-timing.json).

## Try the journey

Start the fixture using the README commands. On the home page choose Find
considered alternatives and enter cotton. Review the USD 14 tote and its unknown
inventory, open its price evidence, press Escape, and follow its detail link to
compare both products. Remove the shirt. The keyboard test traverses the actual
tab order and checks that only the two expected same-origin form submissions occur.

## Verification

| Check | Observed result |
| --- | --- |
| Typecheck, lint, production build | Passed |
| Unit and component suite | 374 passed, including 26 intent and 18 adversarial cases |
| Core branch coverage | 669/692 (96.67%), per-file minimum 85% |
| Actual Oxygen runtime | Five cases passed |
| Chromium | 18 passed, including the continuous keyboard journey |
| Lighthouse mobile, home | Accessibility 100, performance 100, LCP 759 ms |
| Lighthouse mobile, initial planning form | Accessibility 100, performance 100, LCP 1193 ms |

Each Lighthouse score comes from one simulated mobile run using Lighthouse
13.8.0 and Chrome 158. The two pages each had ten manual checks and a zero-weight
brand-link visible-label mismatch. The local raw reports are under
.local/lighthouse/{home,plan}.json. These samples cover initial rendering.
The keyboard test exercises navigation and focus through populated results.

For reproduction, run the preview, then run Lighthouse with
--only-categories=performance,accessibility --output=json against / and /plan.
Stop the preview before test:runtime and test:e2e. Vite allows one preview per
project. The first concurrent run failed at that lock. The sequential rerun
passed. CI archives the browser, runtime, coverage and evaluation output.

## Milestone checklist

- [x] Credential-free clean clone and fixture journey measured.
- [x] Local type, build, unit, runtime, accessibility and browser checks recorded.
- [x] Independent review and [Linux CI](https://github.com/zemeng2015/proof-cart/actions/runs/49325206875) passed on rehearsal revision 3466291.

Live Storefront verification, cart execution, two buyer confirmations, and
checkout handoff require subsequent milestones.
