import {Form, Link} from 'react-router';
import type {PlannerCandidate, PlannerResult, ExclusionCode, PlannerExclusion} from '../../features/planner/planner';
import {resolveFactEvidence} from '../../features/catalog/evidence-view';
import {compareMoney, multiplyMoney} from '../../features/catalog/money';
import {CartProposalSchema} from '../../features/cart/proposal';
import {EvidenceDrawer} from '../evidence/evidence-drawer';
import {EvidenceTime} from '../evidence/evidence-time';
import {selectionUrl} from '../catalog/catalog';

type Success = Extract<PlannerResult, {ok: true}>;
const exclusions: Partial<Record<ExclusionCode, string>> = {
  unknown_price: 'Price is unknown.', unknown_availability: 'Sale availability is unknown.', unavailable: 'Unavailable for sale.',
  currency_mismatch: 'Price currency does not match your request.', unknown_quantity_rule: 'Quantity requirements are unknown.',
  quantity_rule_violation: 'Requested quantity does not meet the purchase rules.', insufficient_inventory: 'Reported inventory is below the requested quantity.',
  material_unknown: 'Material is unknown.', material_mismatch: 'Material does not match your request.', over_budget: 'Merchandise subtotal exceeds your budget.',
  no_variants: 'No variants were retrieved.', alternative_variant: 'Another variant represents this product.', candidate_limit: 'Outside the first three eligible alternatives.',
};
function ExclusionReason({exclusion, result}: {exclusion: PlannerExclusion; result: Success}) {
  const product = result.snapshot.observation.products.find(item => item.id === exclusion.productId);
  const variant = product?.variants.find(item => item.id === exclusion.variantId);
  const material = product?.specifications.find(item => item.key === 'material')?.fact;
  const quantity = result.intent.quantity;
  const code = exclusion.code;
  let proof;
  let supported = false;
  if (code === 'material_mismatch' && product && material?.status === 'known') {
    proof = resolveFactEvidence(result.snapshot, {kind: 'product', id: product.id}, 'specifications.material', material);
    supported = result.intent.material !== undefined && material.value.trim().toLowerCase() !== result.intent.material.toLowerCase();
  } else if (variant) {
    const subject = {kind: 'variant' as const, id: variant.id};
    if (code === 'unavailable') {
      proof = resolveFactEvidence(result.snapshot, subject, 'availableForSale', variant.availableForSale);
      supported = variant.availableForSale.status === 'known' && !variant.availableForSale.value;
    } else if (code === 'insufficient_inventory') {
      proof = resolveFactEvidence(result.snapshot, subject, 'quantityAvailable', variant.quantityAvailable);
      supported = variant.quantityAvailable.status === 'known' && variant.quantityAvailable.value < quantity;
    } else if (code === 'quantity_rule_violation') {
      proof = resolveFactEvidence(result.snapshot, subject, 'quantityRule', variant.quantityRule);
      if (variant.quantityRule.status === 'known') {
        const rule = variant.quantityRule.value;
        supported = quantity < rule.minimum || (rule.maximum !== null && quantity > rule.maximum) || quantity % rule.increment !== 0;
      }
    } else if (code === 'currency_mismatch' || code === 'over_budget') {
      proof = resolveFactEvidence(result.snapshot, subject, 'price', variant.price);
      if (variant.price.status === 'known') {
        if (code === 'currency_mismatch') supported = variant.price.value.currencyCode !== result.intent.currency;
        else {
          const total = multiplyMoney(variant.price.value, quantity);
          const comparison = total.ok && result.intent.maxTotal ? compareMoney(total.value, result.intent.maxTotal) : undefined;
          supported = comparison?.ok === true && comparison.value > 0;
        }
      }
    }
  }
  const factual = ['material_mismatch', 'unavailable', 'insufficient_inventory', 'quantity_rule_violation', 'currency_mismatch', 'over_budget'].includes(code);
  return <>{factual ? proof && supported ? <>{exclusions[code]}<EvidenceDrawer label="exclusion reason" evidence={proof} /></> : 'Unknown · exclusion evidence unavailable' : exclusions[code] ?? 'The available facts could not support a valid proposal.'}</>;
}
function Candidate({candidate, result, handle}: {candidate: PlannerCandidate; result: Success; handle: string | undefined}) {
  const product = result.snapshot.observation.products.find(product => product.id === candidate.productId);
  const variant = product?.variants.find(variant => variant.id === candidate.variantId);
  if (!product || !variant) return <article className="product-card"><h2>Product facts unavailable.</h2><p>Run a new search to retrieve the facts.</p></article>;
  const price = resolveFactEvidence(result.snapshot, {kind: 'variant', id: variant.id}, 'price', variant.price);
  const proposal = CartProposalSchema.safeParse(candidate.proposal);
  const line = proposal.success && proposal.data.lines.length === 1 ? proposal.data.lines[0] : undefined;
  const total = price && variant.price.status === 'known' && proposal.success && line?.variantId === variant.id &&
    line.quantity === result.intent.quantity && proposal.data.currency === result.intent.currency && variant.price.value.currencyCode === result.intent.currency &&
    proposal.data.priceSnapshotHash === result.snapshot.fingerprint && proposal.data.rationaleEvidenceIds.includes(price.id)
    ? multiplyMoney(variant.price.value, line.quantity) : undefined;
  const comparison = total?.ok ? compareMoney(total.value, candidate.merchandiseSubtotal) : undefined;
  const verifiedTotal = total?.ok && comparison?.ok && comparison.value === 0 ? total.value : undefined;
  return <article className="product-card recommendation"><p className="eyebrow">An alternative to consider</p><h2>{product.title}</h2><p>{variant.title} · Quantity {result.intent.quantity}</p>
    <ul className="reason-list">{candidate.reasons.map(reason => {
      if (!['price', 'availability', 'material'].includes(reason.code)) return <li key={reason.code}>Unknown · unsupported reason</li>;
      const material = product.specifications.find(specification => specification.key === 'material');
      const record = reason.code === 'material' ? material && resolveFactEvidence(result.snapshot, {kind: 'product', id: product.id}, 'specifications.material', material.fact) : reason.code === 'price' ? price : resolveFactEvidence(result.snapshot, {kind: 'variant', id: variant.id}, 'availableForSale', variant.availableForSale);
      if (!record || record.id !== reason.evidenceId) return <li key={reason.code}>Unknown · evidence unavailable</li>;
      const text = reason.code === 'price' && variant.price.status === 'known' ? `Unit price: ${variant.price.value.currencyCode} ${variant.price.value.amount}` : reason.code === 'availability' ? (record.value === true ? 'Available for sale in the retrieved evidence.' : 'Unavailable for sale in the retrieved evidence.') : `Material: ${String(record.value)}`;
      return <li key={reason.code}><span>{text}</span><EvidenceDrawer label={reason.code} evidence={record} /></li>;
    })}</ul>
    {candidate.notices.length > 0 && <ul className="proposal-notices">{candidate.notices.map(notice => {
      const proof = notice.code === 'backorder' && notice.variantId === variant.id && variant.currentlyNotInStock.status === 'known' && variant.currentlyNotInStock.value
        ? resolveFactEvidence(result.snapshot, {kind: 'variant', id: variant.id}, 'currentlyNotInStock', variant.currentlyNotInStock) : undefined;
      return <li key={notice.code}>{notice.code === 'inventory_unknown' ? 'Inventory is unknown. This does not establish stock.' : notice.code === 'backorder_status_unknown' ? 'Backorder status is unknown.' : proof ? <>Marked as backordered in the retrieved evidence.<EvidenceDrawer label="backorder" evidence={proof} /></> : 'Unknown · backorder evidence unavailable'}</li>;
    })}</ul>}
    <section className="proposal-preview" aria-label={`Proposal for ${product.title}`}><h3>Proposal preview</h3><p className="proposal-total">{verifiedTotal ? `${verifiedTotal.currencyCode} ${verifiedTotal.amount}` : 'Unknown · subtotal could not be verified'}</p><p>Merchandise subtotal for {result.intent.quantity}. Excludes tax and shipping.</p>{verifiedTotal && <p className="quiet-note">Calculated from the sourced unit price × your quantity.</p>}<p className="quiet-note">Valid for review until <EvidenceTime value={candidate.proposal.expiresAt} />. Run a new search after this time.</p><p>Proposal only. No cart has been changed.</p></section>
    {verifiedTotal && handle && <Form method="post" action="/cart"><input type="hidden" name="action" value="review" /><input type="hidden" name="handle" value={handle} /><button className="button-link" type="submit">Review {product.title} for cart</button></Form>}
    <Link to={selectionUrl(`/products/${encodeURIComponent(product.id)}`, result.candidates.map(candidate => candidate.productId))}>View all product facts</Link>
  </article>;
}
export function PlannerResults({result, handles = {}}: {result: Success; handles?: Record<string, string>}) {
  return <><p>Sorted by merchandise subtotal, then stable product and variant order. Each proposal is a separate alternative.</p><p className="quiet-note">{result.snapshot.observation.source.kind === 'fixture' ? 'Synthetic' : 'Storefront'} evidence retrieved <EvidenceTime value={result.snapshot.observation.fetchedAt} />.</p>
    {result.notices.length > 0 && <p className="notice">Only the retrieved products and variants were considered. More may exist.</p>}
    {result.candidates.length ? <><div className="product-grid">{result.candidates.map(candidate => <Candidate key={candidate.variantId} candidate={candidate} result={result} handle={handles[candidate.variantId]} />)}</div><p><Link className="secondary-button" to={selectionUrl('/compare', result.candidates.map(candidate => candidate.productId))}>Compare these products</Link></p></> : <div className="empty-state"><h3>No eligible alternatives.</h3><p>Try a different search or adjust your quantity, budget, material, or currency.</p></div>}
    {result.exclusions.length > 0 && <details className="exclusion-list"><summary>Why other variants were not selected ({result.exclusions.length})</summary><ul>{result.exclusions.map(exclusion => {
      const product = result.snapshot.observation.products.find(product => product.id === exclusion.productId);
      const variant = product?.variants.find(variant => variant.id === exclusion.variantId);
      return <li key={`${exclusion.productId}:${exclusion.variantId}:${exclusion.code}`}><strong>{product?.title ?? 'Product'}{variant ? ` · ${variant.title}` : ''}:</strong> <ExclusionReason exclusion={exclusion} result={result} /></li>;
    })}</ul></details>}
  </>;
}
