import {z} from 'zod';
import {addMoney, type Money, type MoneyResult} from '../catalog/money';
import {MoneySchema, ProductIdSchema, QuantityRuleSchema, VariantIdSchema} from '../catalog/schemas';
import {STOREFRONT_API_VERSION} from '../catalog/storefront-transport.server';
import type {CartProposal} from './proposal';
import {observeCartReview, type CartReviewInput} from './revalidation';
import {invalid, type Config} from './storefront-cart-request.server';

export const privateCartKey = z.string().max(2048).regex(/^gid:\/\/shopify\/Cart\/(?:[A-Za-z0-9._~-]|%[0-9A-Fa-f]{2})+\?key=(?:[A-Za-z0-9._~=-]|%[0-9A-Fa-f]{2})+$/);
const variant = z.object({
  id:VariantIdSchema, product:z.object({id:ProductIdSchema}), price:MoneySchema, availableForSale:z.boolean(),
  currentlyNotInStock:z.boolean(), quantityAvailable:z.int().nonnegative(), quantityRule:QuantityRuleSchema,
});
const empty = z.array(z.unknown()).max(0);
const cartSchema = z.object({
  id:privateCartKey, totalQuantity:z.int().nonnegative(), buyerIdentity:z.object({countryCode:z.string()}),
  discountCodes:empty, discountAllocations:empty, appliedGiftCards:empty, attributes:empty,
  cost:z.object({subtotalAmount:MoneySchema,totalAmount:MoneySchema,subtotalAmountEstimated:z.boolean(),totalAmountEstimated:z.boolean()}),
  lines:z.object({pageInfo:z.object({hasNextPage:z.literal(false)}),nodes:z.array(z.object({
    __typename:z.literal('CartLine'),id:z.string().max(2048).regex(/^gid:\/\/shopify\/CartLine\//),
    merchandise:variant, quantity:z.int().positive(),attributes:empty,discountAllocations:empty,
    sellingPlanAllocation:z.null(),parentRelationship:z.null(),
    cost:z.object({amountPerQuantity:MoneySchema,subtotalAmount:MoneySchema,totalAmount:MoneySchema}),
  })).max(250)}),
});
export async function digest(value: string) {
  const bytes = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2,'0')).join('');
}
export function exact(value: MoneyResult): Money {return value.ok ? value.value : invalid();}
export function sameMoney(a:Money,b:Money) {return a.currencyCode === b.currencyCode && a.amount === b.amount;}

// Double-and-add bounds the work even for a large provider-reported quantity.
export function lineCost(price:Money,quantity:number): Money {
  let total:Money = {amount:'0',currencyCode:price.currencyCode};
  let unit = price;
  for (let count = quantity; count > 0; count = Math.floor(count / 2)) {
    if (count % 2) total = exact(addMoney(total,unit));
    if (count > 1) unit = exact(addMoney(unit,unit));
  }
  return total;
}
function project(item:z.output<typeof variant>): CartReviewInput['variants'][number] {
  return {variantId:item.id,productId:item.product.id,price:item.price,availableForSale:item.availableForSale,
    currentlyNotInStock:item.currentlyNotInStock,quantityAvailable:item.quantityAvailable,quantityRule:item.quantityRule};
}

export async function mapCart(data:Record<string,unknown>,id:string|null,proposal:CartProposal,config:Config,fetchedAt:number) {
  const selected = z.array(variant).max(3).parse(data.nodes);
  const variants = new Map(selected.map(item => [item.id,project(item)]));
  if (selected.length !== proposal.lines.length || proposal.lines.some(line => !variants.has(line.variantId))) return invalid();
  const zero:Money = {amount:'0',currencyCode:proposal.currency};
  const result:CartReviewInput = {
    source:{kind:'storefront',merchant:config.merchant,apiVersion:STOREFRONT_API_VERSION},
    context:{market:'retail',country:config.country,language:config.language},
    cartRef:id ? await digest(id) : config.sessionCartRef, currency:proposal.currency, fetchedAt, linesComplete:true,
    variants:[],lines:[],subtotal:zero,total:zero,subtotalEstimated:false,totalEstimated:false,
  };
  if (id !== null) {
    const cart = cartSchema.parse(data.cart);
    if (cart.id !== id || cart.buyerIdentity.countryCode !== config.country) return invalid();
    let count = 0;
    let sum = zero;
    const configurations = new Set<string>();
    const configurationHash = await digest('v1:no-attributes:no-selling-plan:no-parent');
    for (const row of cart.lines.nodes) {
      const item = project(row.merchandise);
      const previous = variants.get(item.variantId);
      if ((previous && JSON.stringify(previous) !== JSON.stringify(item)) || configurations.has(item.variantId)) return invalid();
      configurations.add(item.variantId);
      variants.set(item.variantId,item);
      const cost = lineCost(item.price,row.quantity);
      if (!sameMoney(item.price,row.cost.amountPerQuantity) || !sameMoney(cost,row.cost.subtotalAmount) || !sameMoney(cost,row.cost.totalAmount)) return invalid();
      sum = exact(addMoney(sum,cost));
      count += row.quantity;
      result.lines.push({lineRef:await digest(row.id),variantId:item.variantId,configurationHash,
        quantity:row.quantity,unitPrice:item.price,subtotal:cost,total:row.cost.totalAmount});
    }
    // This adapter supports uncomplicated merchandise-only carts. Additional
    // tax, discounts or delivery adjustments need a separate reconciliation policy.
    if (count !== cart.totalQuantity || !sameMoney(sum,cart.cost.subtotalAmount) || !sameMoney(sum,cart.cost.totalAmount)) return invalid();
    result.subtotal = cart.cost.subtotalAmount;
    result.total = cart.cost.totalAmount;
    result.subtotalEstimated = cart.cost.subtotalAmountEstimated;
    result.totalEstimated = cart.cost.totalAmountEstimated;
  }
  result.variants = [...variants.values()];
  const checked = await observeCartReview(result,{now:fetchedAt,maxAgeMs:60_000});
  if (!checked.ok) return invalid();
  return result;
}
