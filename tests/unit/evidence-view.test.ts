// @vitest-environment node
import {beforeAll, describe, expect, it} from 'vitest';
import type {Fact} from '../../app/features/catalog/domain';
import type {CatalogSnapshot, EvidenceRecord} from '../../app/features/catalog/evidence';
import {resolveFactEvidence} from '../../app/features/catalog/evidence-view';
import {createFixtureCatalog} from '../../app/features/catalog/fixture-adapter';
import {FIXTURE_CONTEXT} from '../../app/features/catalog/fixture-data';

let snapshot: CatalogSnapshot;
let price: Fact<unknown>;
const subject = {kind: 'variant', id: 'fixture:variant:cup-blue'} as const;
const resolve = (value = snapshot, fact = price, field = 'price', owner: EvidenceRecord['subject'] = subject) => resolveFactEvidence(value, owner, field, fact);
function editedRecord(patch: Partial<EvidenceRecord>): CatalogSnapshot {
  return {...snapshot, evidence: snapshot.evidence.map(record => record.id === (price.status === 'known' ? price.evidenceId : '') ? {...record, ...patch} as EvidenceRecord : record)};
}
beforeAll(async () => {
  const result = await createFixtureCatalog({now: () => 100_000}).getProduct({context: FIXTURE_CONTEXT, productId: 'fixture:product:ceramic-cup'});
  if (!result.ok) throw new Error('Fixture unavailable');
  snapshot = result.value;
  price = snapshot.observation.products[0]!.variants[0]!.price;
});

describe('fact-to-evidence display binding', () => {
  it('resolves every supported known variant field and product specification', () => {
    const product = snapshot.observation.products[0]!;
    const variant = product.variants[0]!;
    for (const field of ['price', 'availableForSale', 'currentlyNotInStock', 'quantityAvailable', 'quantityRule'] as const) {
      const fact = variant[field];
      expect(resolveFactEvidence<unknown>(snapshot, subject, field, fact)?.fieldPath).toBe(field);
    }
    expect(resolveFactEvidence(snapshot, {kind: 'product', id: product.id}, 'specifications.material', product.specifications[0]!.fact)?.value).toBe('Glazed ceramic');
  });
  it('treats missing and unknown facts as unsourced rather than zero or false', () => {
    expect(resolve(snapshot, {status: 'unknown', reason: 'missing'})).toBeUndefined();
    expect(resolve({...snapshot, evidence: []})).toBeUndefined();
    expect(resolve(snapshot, {status: 'known', evidenceId: 'not-in-ledger', value: 0})).toBeUndefined();
    expect(resolve(snapshot, {status: 'known', evidenceId: '', value: 0})).toBeUndefined();
  });
  it.each([
    {subject: {kind: 'variant', id: 'fixture:variant:cup-white'}},
    {subject: {kind: 'product', id: 'fixture:product:ceramic-cup'}},
    {fieldPath: 'availableForSale'},
    {value: {amount: '0', currencyCode: 'USD'}},
    {value: {amount: '19.9990', currencyCode: 'USD'}},
    {fetchedAt: 100_001},
    {source: {kind: 'fixture', dataset: 'other', version: 'v1'}},
    {source: {kind: 'storefront', merchant: 'example.myshopify.com', apiVersion: '2026-04'}},
    {context: {...FIXTURE_CONTEXT, country: 'CA'}},
  ])('rejects a ledger record that does not bind the displayed claim (%j)', patch => {
    expect(resolve(editedRecord(patch as Partial<EvidenceRecord>))).toBeUndefined();
  });
  it('does not rely on evidence ID alone when the observation has changed', () => {
    const product = snapshot.observation.products[0]!;
    for (const observedPrice of [{status: 'known', evidenceId: 'different', value: {amount: '19.999', currencyCode: 'USD'}}, {status: 'known', evidenceId: price.status === 'known' ? price.evidenceId : '', value: {amount: '0', currencyCode: 'USD'}}, {status: 'unknown', reason: 'missing'}]) {
      const products = [{...product, variants: [{...product.variants[0]!, price: observedPrice}]}];
      expect(resolve({...snapshot, observation: {...snapshot.observation, products}} as CatalogSnapshot)).toBeUndefined();
    }
  });
  it('rejects duplicate IDs anywhere in the ledger and ambiguous observed ownership', () => {
    expect(resolve({...snapshot, evidence: [...snapshot.evidence, snapshot.evidence[0]!]})).toBeUndefined();
    const product = snapshot.observation.products[0]!;
    for (const products of [[product, product], [{...product, variants: [product.variants[0]!, product.variants[0]!]}], [{...product, variants: [{...product.variants[0]!, productId: 'fixture:product:foreign'}]}], []]) {
      expect(resolve({...snapshot, observation: {...snapshot.observation, products}})).toBeUndefined();
    }
  });
  it('requires an actual matching product specification and forbids fields owned by the wrong subject kind', () => {
    const product = snapshot.observation.products[0]!;
    const specification = product.specifications[0]!;
    const owner = {kind: 'product', id: product.id} as const;
    for (const specifications of [[], [specification, specification]]) {
      expect(resolveFactEvidence({...snapshot, observation: {...snapshot.observation, products: [{...product, specifications}]}}, owner, 'specifications.material', specification.fact)).toBeUndefined();
    }
    expect(resolve(snapshot, price, 'price', {kind: 'product', id: product.id})).toBeUndefined();
    expect(resolveFactEvidence(snapshot, subject, 'description', {status: 'known', evidenceId: 'description', value: 'Buy now'})).toBeUndefined();
  });
  it('accepts structurally identical values and metadata regardless of property insertion order', () => {
    const value = editedRecord({value: {currencyCode: 'USD', amount: '19.999'}, context: {language: 'EN', country: 'US', market: 'retail'}, source: {version: 'v1', dataset: 'proof-cart-demo', kind: 'fixture'}});
    expect(resolve(value)?.fieldPath).toBe('price');
    const variant = snapshot.observation.products[0]!.variants[0]!;
    if (variant.quantityRule.status !== 'known') throw new Error();
    const reordered = {...variant.quantityRule, value: {increment: 1, maximum: null, minimum: 1}};
    expect(resolveFactEvidence(snapshot, subject, 'quantityRule', reordered)).toBeDefined();
  });
  it('binds official-provider metadata and canonical subject IDs without asserting a live fetch', () => {
    const source = {kind: 'storefront', merchant: 'demo.myshopify.com', apiVersion: '2026-04'} as const;
    const productId = 'gid://shopify/Product/10';
    const variantId = 'gid://shopify/ProductVariant/20';
    const original = snapshot.observation.products[0]!;
    const product = {...original, id: productId, variants: [{...original.variants[0]!, id: variantId, productId}]};
    const value = {...snapshot, observation: {...snapshot.observation, source, products: [product]}, evidence: snapshot.evidence.filter(record => record.subject.kind === 'product' || record.subject.id === subject.id).map(record => ({...record, source, subject: {...record.subject, id: record.subject.kind === 'product' ? productId : variantId}}))};
    expect(resolve(value, price, 'price', {kind: 'variant', id: variantId})?.source).toEqual(source);
  });
  it('rejects fields that have evidence but are not supported for their actual subject', () => {
    const product = snapshot.observation.products[0]!;
    const owner = {kind: 'product', id: product.id} as const;
    expect(resolve(editedRecord({subject: owner}), price, 'price', owner)).toBeUndefined();
    const specification = product.specifications[0]!.fact;
    if (specification.status !== 'known') throw new Error();
    const value = {...snapshot, evidence: snapshot.evidence.map(record => record.id === specification.evidenceId ? {...record, subject} : record)};
    expect(resolveFactEvidence(value, subject, 'specifications.material', specification)).toBeUndefined();
  });
  it('rejects mismatched primitive and structured values without coercion', () => {
    const variant = snapshot.observation.products[0]!.variants[0]!;
    const examples = [
      ['availableForSale', {...variant.availableForSale, value: 1}],
      ['quantityAvailable', {...variant.quantityAvailable, value: '12'}],
      ['quantityRule', {...variant.quantityRule, value: {minimum: 1, maximum: null, increment: 2}}],
      ['price', {...price, value: {amount: '19.999', currencyCode: 'CAD'}}],
    ] as const;
    for (const [field, fact] of examples) expect(resolveFactEvidence(snapshot, subject, field, fact as Fact<unknown>)).toBeUndefined();
  });
  it.each([null, {}, {observation: null}, {observation: {products: []}, evidence: null}])('returns undefined for malformed structures without throwing (%j)', value => {
    expect(resolve(value as unknown as CatalogSnapshot)).toBeUndefined();
  });
  it('rejects malformed metadata, overflowed collections, extra value keys and accessors', () => {
    expect(resolve({...snapshot, observation: {...snapshot.observation, fetchedAt: NaN}})).toBeUndefined();
    expect(resolve({...snapshot, observation: {...snapshot.observation, context: {...FIXTURE_CONTEXT, country: ''}}})).toBeUndefined();
    expect(resolve({...snapshot, evidence: Array.from({length: 4097}, () => snapshot.evidence[0]!)})).toBeUndefined();
    expect(resolve({...snapshot, observation: {...snapshot.observation, products: Array.from({length: 21}, () => snapshot.observation.products[0]!)}})).toBeUndefined();
    expect(resolve(editedRecord({value: {amount: '19.999', currencyCode: 'USD', extra: true} as EvidenceRecord['value']}))).toBeUndefined();
    expect(resolve(editedRecord({source: {get kind() {throw new Error('untrusted');}} as unknown as EvidenceRecord['source']}))).toBeUndefined();
  });
});
