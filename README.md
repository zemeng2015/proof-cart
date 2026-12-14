# Proof Cart

Evidence-backed shopping recommendations with human-confirmed cart mutations.

**Agent recommends. Buyer decides. Shopify completes checkout.**

Proof Cart is an independent, early-stage reference application for a buyer-facing
storefront built with Hydrogen, React Router, and strict TypeScript.
It is not affiliated with or endorsed by Shopify.

## Status

**M2 in development.** Search synthetic products, inspect
variant facts and their evidence, and compare up to three products. The application
uses SSR, loaders, and a read-only comparison form action. Fixture and typed
Storefront adapters exist; live mode is not connected to the routes yet.
The Plan page accepts structured preferences and shows up to three alternatives,
exact proposal subtotals, unknowns, and sourced reasons. Evidence drawers expose
the observed values and provenance. The fixture cart has separate confirmations for adding lines and requesting a checkout link. See the [planner contract](docs/planner.md).
No live-store or release claim is made.

Follow the [roadmap](docs/roadmap.md), [execution state](docs/execution/state.md),
and [GitHub issues](https://github.com/zemeng2015/proof-cart/issues).
Accepted foundation: [PC-01 verification](docs/execution/acceptance-pc01.md).
The [M1 rehearsal](docs/execution/acceptance-pc08.md) covers a fresh public clone, the keyboard shopping journey and two Lighthouse measurements.

## Fixture walkthrough

Watch the [100-second captioned demo](media/proof-cart-fixture.mp4) to see
how missing inventory stops an addition and how two cups reach an estimated
USD 39.998 cart total. A second buyer confirmation produces the synthetic
checkout link.

![A shopper inspects cup price evidence, confirms the fixture cart, and requests a checkout link](media/proof-cart-fixture.gif)

## Three principles

- **Facts:** every displayed price, availability, specification, and recommendation
  reason links to evidence. Missing facts appear as unknown.
- **Approval:** the planner uses read-only catalog tools. Only a trusted server can
  apply a validated proposal after an explicit, single-use buyer confirmation.
- **Handoff:** revalidate the cart and obtain a second confirmation before offering
  a fresh, merchant-allowlisted Shopify Checkout URL for the buyer to open.

```mermaid
flowchart TD
    Need[Shopping need] --> Catalog[Read-only catalog]
    Catalog --> Evidence[Product facts and evidence]
    Evidence --> Planner[Deterministic recommendations]
    Planner --> Proposal[Cart proposal: no mutation]
    Proposal --> Confirm[First buyer confirmation]
    Confirm --> Cart[Trusted server cart mutation]
    Cart --> Revalidate[Revalidate variants, prices, stock, currency and totals]
    Revalidate -->|Changed| Diff[Show diff and invalidate old approval]
    Diff --> Proposal
    Revalidate -->|Unchanged| Confirm2[Second buyer confirmation]
    Confirm2 --> Link[Fresh validated checkout URL]
    Link --> Checkout[Buyer opens Shopify Checkout; application stops]
```

## Development path

The first usable milestone is a credential-free fixture storefront with search,
product detail, comparison of at most three candidates, and an evidence drawer.
Deterministic planning comes first. An optional model provider must never gain
cart permissions or invent product facts.

Use Node **24.20.0** and npm **11.11.0**:

```sh
git clone https://github.com/zemeng2015/proof-cart.git
cd proof-cart
npm run setup
npm run demo:fixture
```

Open `http://127.0.0.1:4173`. Installation needs the npm registry; the running
fixture preview uses local assets and needs no Shopify account, token, or `.env`.

```sh
npm run typecheck
npm run lint
npm test
npm run build
npm run test:runtime
npx playwright install chromium
npm run test:e2e
```

See [local development](docs/development.md) for Linux browser dependencies,
port overrides, the pinned framework compatibility exceptions, and test scope.
These scaffold checks do not establish the complete cart, provenance, accessibility,
performance, or live-store acceptance targets in the charter.

## Project documents

- [Product charter and safety invariants](docs/charter.md)
- [Milestones and acceptance criteria](docs/roadmap.md)
- [Architecture](docs/architecture.md)
- [Threat model](docs/threat-model.md)
- [Local development and dependency baseline](docs/development.md)
- [Evidence and read-only planning decision](docs/adr/0001-evidence-and-read-only-planning.md)
- [Confirmation and checkout decision](docs/adr/0002-confirmation-and-checkout-boundary.md)
- [First sprint backlog](docs/execution/backlog.md)
- [Contribution guide](CONTRIBUTING.md), [security policy](SECURITY.md), and [code of conduct](CODE_OF_CONDUCT.md)

## Boundaries and license

No payment collection, order completion, automatic redirects, scraping, browser
automation, seller operations, or multi-merchant universal cart. Fixtures and
official commerce APIs are the only planned data sources. No production-readiness,
traffic-scale, or security guarantees are claimed by this initial design.

Released under the [MIT License](LICENSE). The project name is a working name;
repository creation is not trademark clearance.
