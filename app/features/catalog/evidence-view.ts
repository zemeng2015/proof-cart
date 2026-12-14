import type {Fact, Variant} from './domain';
import type {CatalogSnapshot, EvidenceRecord} from './evidence';
import {CatalogContextSchema, MoneySchema, QuantityRuleSchema, SourceSchema} from './schemas';

function equalFlat(left: unknown, right: unknown, keys: readonly string[]): boolean {
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
  const a = Object.getOwnPropertyDescriptors(left);
  const b = Object.getOwnPropertyDescriptors(right);
  if (Reflect.ownKeys(a).length !== keys.length || Reflect.ownKeys(b).length !== keys.length) return false;
  return keys.every(key => a[key] && b[key] && 'value' in a[key] && 'value' in b[key] && a[key].value === b[key].value);
}

function equalValue(field: string, left: unknown, right: unknown): boolean {
  if (field === 'price') return MoneySchema.safeParse(left).success && MoneySchema.safeParse(right).success && equalFlat(left, right, ['amount', 'currencyCode']);
  if (field === 'quantityRule') return QuantityRuleSchema.safeParse(left).success && QuantityRuleSchema.safeParse(right).success && equalFlat(left, right, ['minimum', 'maximum', 'increment']);
  if (field === 'availableForSale' || field === 'currentlyNotInStock') return typeof left === 'boolean' && left === right;
  if (field === 'quantityAvailable') return typeof left === 'number' && Number.isInteger(left) && left >= 0 && left <= 2147483647 && left === right;
  return /^specifications\.[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(field) && typeof left === 'string' && left.length > 0 && left.length <= 1024 && left === right;
}

/** Display binding only. The server validates snapshot integrity and freshness;
 * this synchronous helper neither authenticates a hash nor asserts live facts.
 */
export function resolveFactEvidence<T>(snapshot: CatalogSnapshot, subject: EvidenceRecord['subject'], fieldPath: string, fact: Fact<T>): EvidenceRecord | undefined {
  try {
    if (fact.status !== 'known' || typeof fact.evidenceId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(fact.evidenceId)) return undefined;
    const {observation, evidence} = snapshot;
    if (!Array.isArray(evidence) || evidence.length > 4096 || !Array.isArray(observation.products) || observation.products.length > 20) return undefined;
    if (!Number.isSafeInteger(observation.fetchedAt) || observation.fetchedAt < 0 || !SourceSchema.safeParse(observation.source).success || !CatalogContextSchema.safeParse(observation.context).success) return undefined;
    const ids = new Set<string>();
    for (const record of evidence) {
      if (typeof record.id !== 'string' || ids.has(record.id)) return undefined;
      ids.add(record.id);
    }
    const record = evidence.find(entry => entry.id === fact.evidenceId);
    if (!record || record.subject.kind !== subject.kind || record.subject.id !== subject.id || record.fieldPath !== fieldPath || record.fetchedAt !== observation.fetchedAt) return undefined;
    const sourceKeys = observation.source.kind === 'fixture' ? ['kind', 'dataset', 'version'] : ['kind', 'merchant', 'apiVersion'];
    if (!equalFlat(record.source, observation.source, sourceKeys) || !equalFlat(record.context, observation.context, ['market', 'country', 'language']) || !equalValue(fieldPath, record.value, fact.value)) return undefined;
    let observed: Fact<unknown> | undefined;
    if (subject.kind === 'product') {
      const products = observation.products.filter(product => product.id === subject.id);
      if (products.length !== 1 || !fieldPath.startsWith('specifications.')) return undefined;
      const specifications = products[0]!.specifications;
      if (!Array.isArray(specifications) || specifications.length > 32) return undefined;
      const matches = specifications.filter(specification => `specifications.${specification.key}` === fieldPath);
      if (matches.length !== 1) return undefined;
      observed = matches[0]!.fact;
    } else if (subject.kind === 'variant') {
      if (!['price', 'availableForSale', 'currentlyNotInStock', 'quantityAvailable', 'quantityRule'].includes(fieldPath)) return undefined;
      if (observation.products.some(product => !Array.isArray(product.variants) || product.variants.length > 20)) return undefined;
      const matches = observation.products.flatMap(product => product.variants.filter((variant: Variant) => variant.id === subject.id).map((variant: Variant) => ({product, variant})));
      if (matches.length !== 1 || matches[0]!.variant.productId !== matches[0]!.product.id || observation.products.filter(product => product.id === matches[0]!.product.id).length !== 1) return undefined;
      observed = matches[0]!.variant[fieldPath as 'price' | 'availableForSale' | 'currentlyNotInStock' | 'quantityAvailable' | 'quantityRule'];
    }
    return observed?.status === 'known' && observed.evidenceId === fact.evidenceId && equalValue(fieldPath, observed.value, fact.value) ? record : undefined;
  } catch {return undefined;}
}
