const variant = `#graphql
  fragment PcCartVariant on ProductVariant {
    id product { id } price {amount currencyCode} availableForSale currentlyNotInStock quantityAvailable
    quantityRule {minimum maximum increment}
  }
` as const;

const cart = `#graphql
  fragment PcCartState on Cart {
    id totalQuantity buyerIdentity {countryCode}
    discountCodes {applicable} discountAllocations {__typename} appliedGiftCards {__typename}
    attributes {key}
    cost {
      subtotalAmount {amount currencyCode} totalAmount {amount currencyCode}
      subtotalAmountEstimated totalAmountEstimated
    }
    lines(first: 250) {
      pageInfo {hasNextPage} nodes {
        __typename id quantity attributes {key} discountAllocations {__typename}
        sellingPlanAllocation {__typename}
        ... on CartLine {parentRelationship {__typename}}
        merchandise {...PcCartVariant}
        cost {amountPerQuantity {amount currencyCode} subtotalAmount {amount currencyCode} totalAmount {amount currencyCode}}
      }
    }
  }
  ${variant}
` as const;

export const CART_BASELINE = `#graphql
  query PcCartBaseline($ids:[ID!]!, $country:CountryCode!, $language:LanguageCode!) @inContext(country:$country,language:$language) {
    nodes(ids:$ids) {...PcCartVariant}
  }
  ${variant}
` as const;
export const CART_READ = `#graphql
  query PcCartRead($id:ID!, $ids:[ID!]!, $country:CountryCode!, $language:LanguageCode!) @inContext(country:$country,language:$language) {
    cart(id:$id) {...PcCartState}
    nodes(ids:$ids) {...PcCartVariant}
  }
  ${cart}
` as const;
export const CART_HANDOFF = `#graphql
  query PcCartHandoff($id:ID!, $ids:[ID!]!, $country:CountryCode!, $language:LanguageCode!) @inContext(country:$country,language:$language) {
    cart(id:$id) {...PcCartState checkoutUrl}
    nodes(ids:$ids) {...PcCartVariant}
  }
  ${cart}
` as const;
export const CART_CREATE = `#graphql
  mutation PcCartCreate($input:CartInput!, $country:CountryCode!, $language:LanguageCode!) @inContext(country:$country,language:$language) {
    cartCreate(input:$input) { cart {id} warnings {code} userErrors {code} }
  }
` as const;
export const CART_ADD = `#graphql
  mutation PcCartAdd($cartId:ID!, $lines:[CartLineInput!]!, $country:CountryCode!, $language:LanguageCode!) @inContext(country:$country,language:$language) {
    cartLinesAdd(cartId:$cartId,lines:$lines) { cart {id} warnings {code} userErrors {code} }
  }
` as const;
