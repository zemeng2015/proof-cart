import {Form, Link, useNavigation} from 'react-router';
import type {ReactNode} from 'react';
import type {Fact, Product} from '../../features/catalog/domain';
import type {CatalogSnapshot, EvidenceRecord} from '../../features/catalog/evidence';
import {resolveFactEvidence} from '../../features/catalog/evidence-view';
import {EvidenceDrawer} from '../evidence/evidence-drawer';

export function selectionUrl(path: string, selected: readonly string[], query?: string) {
  const params = new URLSearchParams();
  selected.forEach(id => params.append('productId', id));
  if (query) params.set('q', query);
  return `${path}${params.size ? `?${params}` : ''}`;
}
export function SearchForm({query = '', selected = [], live = false}: {query?: string; selected?: readonly string[]; live?: boolean}) {
  const navigation = useNavigation();
  return <Form action="/catalog" method="get" className="search-form" role="search">
    {selected.map(id => <input key={id} type="hidden" name="productId" value={id} />)}
    <label htmlFor="catalog-query">Find something considered</label>
    <div className="search-input-row"><input key={query} id="catalog-query" name="q" type="search" defaultValue={query} maxLength={256} placeholder={live ? 'Search products' : 'Try cup, bottle, or bag'} /><button className="button-link" type="submit">Search</button></div>
    <p role="status" className="quiet-note">{navigation.state !== 'idle' ? 'Loading product facts…' : 'Open a product to inspect its facts and sources.'}</p>
  </Form>;
}
export function FactView<T>({label, fact, snapshot, subject, fieldPath, format}: {label: string; fact: Fact<T>; snapshot: CatalogSnapshot; subject: EvidenceRecord['subject']; fieldPath: string; format: (value: T) => ReactNode}) {
  const evidence = resolveFactEvidence(snapshot, subject, fieldPath, fact);
  return <div className="fact"><dt>{label}</dt><dd>{fact.status === 'known' && evidence ? <><span>{format(fact.value)}</span><EvidenceDrawer label={label} evidence={evidence} /></> : <span className="unknown">Unknown · {fact.status === 'unknown' ? fact.reason.replace('_', ' ') : 'evidence unavailable'}</span>}</dd></div>;
}
export function ProductFacts({product, snapshot}: {product: Product; snapshot: CatalogSnapshot}) {
  return <><dl className="product-facts">{product.specifications.map(spec => <FactView key={spec.key} subject={{kind: 'product', id: product.id}} fieldPath={`specifications.${spec.key}`} label={spec.label} fact={spec.fact} snapshot={snapshot} format={value => value} />)}</dl>
    {product.variants.map(variant => <section className="variant" key={variant.id} aria-label={`${variant.title} variant`}><h3>{variant.title}</h3><dl className="product-facts">
      <FactView subject={{kind: 'variant', id: variant.id}} fieldPath="price" label="Price" fact={variant.price} snapshot={snapshot} format={value => `${value.currencyCode} ${value.amount}`} />
      <FactView subject={{kind: 'variant', id: variant.id}} fieldPath="availableForSale" label="Availability" fact={variant.availableForSale} snapshot={snapshot} format={value => value ? 'Available for sale' : 'Unavailable'} />
      <FactView subject={{kind: 'variant', id: variant.id}} fieldPath="quantityAvailable" label="Inventory" fact={variant.quantityAvailable} snapshot={snapshot} format={value => `${value} units reported`} />
      <FactView subject={{kind: 'variant', id: variant.id}} fieldPath="currentlyNotInStock" label="Backorder" fact={variant.currentlyNotInStock} snapshot={snapshot} format={value => value ? 'Marked as backordered' : 'Not marked as backordered'} />
      <FactView subject={{kind: 'variant', id: variant.id}} fieldPath="quantityRule" label="Quantity rule" fact={variant.quantityRule} snapshot={snapshot} format={value => `Minimum ${value.minimum} · increments of ${value.increment} · maximum ${value.maximum === null ? 'not specified' : value.maximum}`} />
    </dl></section>)}{!product.variantsComplete && <p>More variants may exist. Only the retrieved variants are shown.</p>}</>;
}
export function ProductCard({product, snapshot, selected}: {product: Product; snapshot: CatalogSnapshot; selected: readonly string[]}) {
  const included = selected.includes(product.id);
  return <article className="product-card"><p className="eyebrow">{snapshot.observation.source.kind === 'fixture' ? 'Synthetic catalog' : 'Shopify catalog'}</p><h2><Link to={selectionUrl(`/products/${encodeURIComponent(product.id)}`, selected)}>{product.title}</Link></h2><ProductFacts product={product} snapshot={snapshot} />
    {included ? <p className="selection-note">Selected for comparison</p> : selected.length >= 3 ? <p className="selection-note">Three products selected. Remove one to add another.</p> : <Link className="secondary-button" to={selectionUrl('/compare', [...selected, product.id])}>Compare {product.title}</Link>}
  </article>;
}
