import {commerceContext} from '../lib/commerce-context.server';
import type {Route} from './+types/home';

export const meta: Route.MetaFunction = () => [
  {title: 'Proof Cart — A considered way to shop'},
  {name: 'description', content: 'Explore the catalog, compare sourced facts, and keep decisions yours.'},
];

export function loader({context}: Route.LoaderArgs) {
  return {live: context.get(commerceContext)?.planner.source.kind === 'storefront'};
}

export default function Home({loaderData}: Route.ComponentProps) {
  const {live} = loaderData;
  return (
    <>
      <section className="hero" aria-labelledby="home-title">
        <div className="hero-copy">
          <p className="eyebrow"><span className="rule" />A considered way to shop</p>
          <h1 id="home-title">Good choices.<br /><span>Grounded in proof.</span></h1>
          <p className="hero-intro">A shopping companion built around clear evidence and decisions that stay yours.</p>
          <a className="button-link" href="/catalog">Explore the catalog <span aria-hidden="true">↓</span></a>
          <p><a href="/plan">Find considered alternatives →</a></p><p className="quiet-note">{live ? 'Products from your connected Shopify development store.' : 'Synthetic products. No store connection required.'}</p>
        </div>
        <aside className="principle-card" aria-labelledby="principle-title">
          <div className="card-topline"><span>THE PROOF CART PRINCIPLE</span><span aria-hidden="true">01 / 03</span></div>
          <div className="proof-symbol" aria-hidden="true"><span>✓</span></div>
          <h2 id="principle-title">See the reason.<br />Make the call.</h2>
          <p>Explore product facts with their sources. Compare your choices and see clearly where information is missing.</p>
          <div className="card-footnote"><span aria-hidden="true">↳</span> Evidence first. Your choice, always.</div>
        </aside>
      </section>
      <section className="status-section" id="preview-status" tabIndex={-1} aria-labelledby="status-title">
        <div className="section-heading"><p className="eyebrow">Built with care, in the open</p><h2 id="status-title">A catalog you can explore.</h2><p>Review product facts, compare alternatives and approve your cart.</p></div>
        <dl className="status-grid">
          <div><dt><span className="status-number">01</span>{live ? 'Development store' : 'Local preview'}</dt><dd><span className="status-tag">Available now</span><p>{live ? 'Catalog reads use the configured Shopify Storefront API.' : 'This preview uses synthetic products and stock levels.'}</p></dd></div>
          <div><dt><span className="status-number">02</span>Evidence-led discovery</dt><dd><span className="status-tag">Available now</span><p>Search, product details, comparisons, and fact evidence are available. Sourced alternatives and proposal previews are available.</p></dd></div>
          <div><dt><span className="status-number">03</span>Buyer-controlled checkout</dt><dd><span className="status-tag">Available now</span><p>{live ? 'Confirm the cart addition and review the updated cart before opening Shopify Checkout.' : 'Confirm a fixture cart addition and review the updated cart before requesting the demonstration link.'}</p></dd></div>
        </dl>
      </section>
    </>
  );
}
