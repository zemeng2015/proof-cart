/* eslint-disable eslint-comments/disable-enable-pair */
/* eslint-disable eslint-comments/no-unlimited-disable */
/* eslint-disable */
import type * as StorefrontAPI from '@shopify/hydrogen/storefront-api-types';

export type PcCartVariantFragment = (
  Pick<StorefrontAPI.ProductVariant, 'id' | 'availableForSale' | 'currentlyNotInStock' | 'quantityAvailable'>
  & { product: Pick<StorefrontAPI.Product, 'id'>, price: Pick<StorefrontAPI.MoneyV2, 'amount' | 'currencyCode'>, quantityRule: Pick<StorefrontAPI.QuantityRule, 'minimum' | 'maximum' | 'increment'> }
);

export type PcCartStateFragment = (
  Pick<StorefrontAPI.Cart, 'id' | 'totalQuantity'>
  & { buyerIdentity: Pick<StorefrontAPI.CartBuyerIdentity, 'countryCode'>, discountCodes: Array<Pick<StorefrontAPI.CartDiscountCode, 'applicable'>>, discountAllocations: Array<{ __typename: 'CartAutomaticDiscountAllocation' | 'CartCodeDiscountAllocation' | 'CartCustomDiscountAllocation' }>, appliedGiftCards: Array<{ __typename: 'AppliedGiftCard' }>, attributes: Array<Pick<StorefrontAPI.Attribute, 'key'>>, cost: (
    Pick<StorefrontAPI.CartCost, 'subtotalAmountEstimated' | 'totalAmountEstimated'>
    & { subtotalAmount: Pick<StorefrontAPI.MoneyV2, 'amount' | 'currencyCode'>, totalAmount: Pick<StorefrontAPI.MoneyV2, 'amount' | 'currencyCode'> }
  ), lines: { pageInfo: Pick<StorefrontAPI.PageInfo, 'hasNextPage'>, nodes: Array<(
      { __typename: 'CartLine' }
      & Pick<StorefrontAPI.CartLine, 'id' | 'quantity'>
      & { parentRelationship?: StorefrontAPI.Maybe<{ __typename: 'CartLineParentRelationship' }>, attributes: Array<Pick<StorefrontAPI.Attribute, 'key'>>, discountAllocations: Array<{ __typename: 'CartAutomaticDiscountAllocation' | 'CartCodeDiscountAllocation' | 'CartCustomDiscountAllocation' }>, sellingPlanAllocation?: StorefrontAPI.Maybe<{ __typename: 'SellingPlanAllocation' }>, merchandise: (
        Pick<StorefrontAPI.ProductVariant, 'id' | 'availableForSale' | 'currentlyNotInStock' | 'quantityAvailable'>
        & { product: Pick<StorefrontAPI.Product, 'id'>, price: Pick<StorefrontAPI.MoneyV2, 'amount' | 'currencyCode'>, quantityRule: Pick<StorefrontAPI.QuantityRule, 'minimum' | 'maximum' | 'increment'> }
      ), cost: { amountPerQuantity: Pick<StorefrontAPI.MoneyV2, 'amount' | 'currencyCode'>, subtotalAmount: Pick<StorefrontAPI.MoneyV2, 'amount' | 'currencyCode'>, totalAmount: Pick<StorefrontAPI.MoneyV2, 'amount' | 'currencyCode'> } }
    ) | (
      { __typename: 'ComponentizableCartLine' }
      & Pick<StorefrontAPI.ComponentizableCartLine, 'id' | 'quantity'>
      & { attributes: Array<Pick<StorefrontAPI.Attribute, 'key'>>, discountAllocations: Array<{ __typename: 'CartAutomaticDiscountAllocation' | 'CartCodeDiscountAllocation' | 'CartCustomDiscountAllocation' }>, sellingPlanAllocation?: StorefrontAPI.Maybe<{ __typename: 'SellingPlanAllocation' }>, merchandise: (
        Pick<StorefrontAPI.ProductVariant, 'id' | 'availableForSale' | 'currentlyNotInStock' | 'quantityAvailable'>
        & { product: Pick<StorefrontAPI.Product, 'id'>, price: Pick<StorefrontAPI.MoneyV2, 'amount' | 'currencyCode'>, quantityRule: Pick<StorefrontAPI.QuantityRule, 'minimum' | 'maximum' | 'increment'> }
      ), cost: { amountPerQuantity: Pick<StorefrontAPI.MoneyV2, 'amount' | 'currencyCode'>, subtotalAmount: Pick<StorefrontAPI.MoneyV2, 'amount' | 'currencyCode'>, totalAmount: Pick<StorefrontAPI.MoneyV2, 'amount' | 'currencyCode'> } }
    )> } }
);

export type PcCartBaselineQueryVariables = StorefrontAPI.Exact<{
  ids: Array<StorefrontAPI.Scalars['ID']['input']> | StorefrontAPI.Scalars['ID']['input'];
  country: StorefrontAPI.CountryCode;
  language: StorefrontAPI.LanguageCode;
}>;


export type PcCartBaselineQuery = { nodes: Array<StorefrontAPI.Maybe<(
    Pick<StorefrontAPI.ProductVariant, 'id' | 'availableForSale' | 'currentlyNotInStock' | 'quantityAvailable'>
    & { product: Pick<StorefrontAPI.Product, 'id'>, price: Pick<StorefrontAPI.MoneyV2, 'amount' | 'currencyCode'>, quantityRule: Pick<StorefrontAPI.QuantityRule, 'minimum' | 'maximum' | 'increment'> }
  )>> };

export type PcCartReadQueryVariables = StorefrontAPI.Exact<{
  id: StorefrontAPI.Scalars['ID']['input'];
  ids: Array<StorefrontAPI.Scalars['ID']['input']> | StorefrontAPI.Scalars['ID']['input'];
  country: StorefrontAPI.CountryCode;
  language: StorefrontAPI.LanguageCode;
}>;


export type PcCartReadQuery = { cart?: StorefrontAPI.Maybe<(
    Pick<StorefrontAPI.Cart, 'id' | 'totalQuantity'>
    & { buyerIdentity: Pick<StorefrontAPI.CartBuyerIdentity, 'countryCode'>, discountCodes: Array<Pick<StorefrontAPI.CartDiscountCode, 'applicable'>>, discountAllocations: Array<{ __typename: 'CartAutomaticDiscountAllocation' | 'CartCodeDiscountAllocation' | 'CartCustomDiscountAllocation' }>, appliedGiftCards: Array<{ __typename: 'AppliedGiftCard' }>, attributes: Array<Pick<StorefrontAPI.Attribute, 'key'>>, cost: (
      Pick<StorefrontAPI.CartCost, 'subtotalAmountEstimated' | 'totalAmountEstimated'>
      & { subtotalAmount: Pick<StorefrontAPI.MoneyV2, 'amount' | 'currencyCode'>, totalAmount: Pick<StorefrontAPI.MoneyV2, 'amount' | 'currencyCode'> }
    ), lines: { pageInfo: Pick<StorefrontAPI.PageInfo, 'hasNextPage'>, nodes: Array<(
        { __typename: 'CartLine' }
        & Pick<StorefrontAPI.CartLine, 'id' | 'quantity'>
        & { parentRelationship?: StorefrontAPI.Maybe<{ __typename: 'CartLineParentRelationship' }>, attributes: Array<Pick<StorefrontAPI.Attribute, 'key'>>, discountAllocations: Array<{ __typename: 'CartAutomaticDiscountAllocation' | 'CartCodeDiscountAllocation' | 'CartCustomDiscountAllocation' }>, sellingPlanAllocation?: StorefrontAPI.Maybe<{ __typename: 'SellingPlanAllocation' }>, merchandise: (
          Pick<StorefrontAPI.ProductVariant, 'id' | 'availableForSale' | 'currentlyNotInStock' | 'quantityAvailable'>
          & { product: Pick<StorefrontAPI.Product, 'id'>, price: Pick<StorefrontAPI.MoneyV2, 'amount' | 'currencyCode'>, quantityRule: Pick<StorefrontAPI.QuantityRule, 'minimum' | 'maximum' | 'increment'> }
        ), cost: { amountPerQuantity: Pick<StorefrontAPI.MoneyV2, 'amount' | 'currencyCode'>, subtotalAmount: Pick<StorefrontAPI.MoneyV2, 'amount' | 'currencyCode'>, totalAmount: Pick<StorefrontAPI.MoneyV2, 'amount' | 'currencyCode'> } }
      ) | (
        { __typename: 'ComponentizableCartLine' }
        & Pick<StorefrontAPI.ComponentizableCartLine, 'id' | 'quantity'>
        & { attributes: Array<Pick<StorefrontAPI.Attribute, 'key'>>, discountAllocations: Array<{ __typename: 'CartAutomaticDiscountAllocation' | 'CartCodeDiscountAllocation' | 'CartCustomDiscountAllocation' }>, sellingPlanAllocation?: StorefrontAPI.Maybe<{ __typename: 'SellingPlanAllocation' }>, merchandise: (
          Pick<StorefrontAPI.ProductVariant, 'id' | 'availableForSale' | 'currentlyNotInStock' | 'quantityAvailable'>
          & { product: Pick<StorefrontAPI.Product, 'id'>, price: Pick<StorefrontAPI.MoneyV2, 'amount' | 'currencyCode'>, quantityRule: Pick<StorefrontAPI.QuantityRule, 'minimum' | 'maximum' | 'increment'> }
        ), cost: { amountPerQuantity: Pick<StorefrontAPI.MoneyV2, 'amount' | 'currencyCode'>, subtotalAmount: Pick<StorefrontAPI.MoneyV2, 'amount' | 'currencyCode'>, totalAmount: Pick<StorefrontAPI.MoneyV2, 'amount' | 'currencyCode'> } }
      )> } }
  )>, nodes: Array<StorefrontAPI.Maybe<(
    Pick<StorefrontAPI.ProductVariant, 'id' | 'availableForSale' | 'currentlyNotInStock' | 'quantityAvailable'>
    & { product: Pick<StorefrontAPI.Product, 'id'>, price: Pick<StorefrontAPI.MoneyV2, 'amount' | 'currencyCode'>, quantityRule: Pick<StorefrontAPI.QuantityRule, 'minimum' | 'maximum' | 'increment'> }
  )>> };

export type PcCartHandoffQueryVariables = StorefrontAPI.Exact<{
  id: StorefrontAPI.Scalars['ID']['input'];
  ids: Array<StorefrontAPI.Scalars['ID']['input']> | StorefrontAPI.Scalars['ID']['input'];
  country: StorefrontAPI.CountryCode;
  language: StorefrontAPI.LanguageCode;
}>;


export type PcCartHandoffQuery = { cart?: StorefrontAPI.Maybe<(
    Pick<StorefrontAPI.Cart, 'checkoutUrl' | 'id' | 'totalQuantity'>
    & { buyerIdentity: Pick<StorefrontAPI.CartBuyerIdentity, 'countryCode'>, discountCodes: Array<Pick<StorefrontAPI.CartDiscountCode, 'applicable'>>, discountAllocations: Array<{ __typename: 'CartAutomaticDiscountAllocation' | 'CartCodeDiscountAllocation' | 'CartCustomDiscountAllocation' }>, appliedGiftCards: Array<{ __typename: 'AppliedGiftCard' }>, attributes: Array<Pick<StorefrontAPI.Attribute, 'key'>>, cost: (
      Pick<StorefrontAPI.CartCost, 'subtotalAmountEstimated' | 'totalAmountEstimated'>
      & { subtotalAmount: Pick<StorefrontAPI.MoneyV2, 'amount' | 'currencyCode'>, totalAmount: Pick<StorefrontAPI.MoneyV2, 'amount' | 'currencyCode'> }
    ), lines: { pageInfo: Pick<StorefrontAPI.PageInfo, 'hasNextPage'>, nodes: Array<(
        { __typename: 'CartLine' }
        & Pick<StorefrontAPI.CartLine, 'id' | 'quantity'>
        & { parentRelationship?: StorefrontAPI.Maybe<{ __typename: 'CartLineParentRelationship' }>, attributes: Array<Pick<StorefrontAPI.Attribute, 'key'>>, discountAllocations: Array<{ __typename: 'CartAutomaticDiscountAllocation' | 'CartCodeDiscountAllocation' | 'CartCustomDiscountAllocation' }>, sellingPlanAllocation?: StorefrontAPI.Maybe<{ __typename: 'SellingPlanAllocation' }>, merchandise: (
          Pick<StorefrontAPI.ProductVariant, 'id' | 'availableForSale' | 'currentlyNotInStock' | 'quantityAvailable'>
          & { product: Pick<StorefrontAPI.Product, 'id'>, price: Pick<StorefrontAPI.MoneyV2, 'amount' | 'currencyCode'>, quantityRule: Pick<StorefrontAPI.QuantityRule, 'minimum' | 'maximum' | 'increment'> }
        ), cost: { amountPerQuantity: Pick<StorefrontAPI.MoneyV2, 'amount' | 'currencyCode'>, subtotalAmount: Pick<StorefrontAPI.MoneyV2, 'amount' | 'currencyCode'>, totalAmount: Pick<StorefrontAPI.MoneyV2, 'amount' | 'currencyCode'> } }
      ) | (
        { __typename: 'ComponentizableCartLine' }
        & Pick<StorefrontAPI.ComponentizableCartLine, 'id' | 'quantity'>
        & { attributes: Array<Pick<StorefrontAPI.Attribute, 'key'>>, discountAllocations: Array<{ __typename: 'CartAutomaticDiscountAllocation' | 'CartCodeDiscountAllocation' | 'CartCustomDiscountAllocation' }>, sellingPlanAllocation?: StorefrontAPI.Maybe<{ __typename: 'SellingPlanAllocation' }>, merchandise: (
          Pick<StorefrontAPI.ProductVariant, 'id' | 'availableForSale' | 'currentlyNotInStock' | 'quantityAvailable'>
          & { product: Pick<StorefrontAPI.Product, 'id'>, price: Pick<StorefrontAPI.MoneyV2, 'amount' | 'currencyCode'>, quantityRule: Pick<StorefrontAPI.QuantityRule, 'minimum' | 'maximum' | 'increment'> }
        ), cost: { amountPerQuantity: Pick<StorefrontAPI.MoneyV2, 'amount' | 'currencyCode'>, subtotalAmount: Pick<StorefrontAPI.MoneyV2, 'amount' | 'currencyCode'>, totalAmount: Pick<StorefrontAPI.MoneyV2, 'amount' | 'currencyCode'> } }
      )> } }
  )>, nodes: Array<StorefrontAPI.Maybe<(
    Pick<StorefrontAPI.ProductVariant, 'id' | 'availableForSale' | 'currentlyNotInStock' | 'quantityAvailable'>
    & { product: Pick<StorefrontAPI.Product, 'id'>, price: Pick<StorefrontAPI.MoneyV2, 'amount' | 'currencyCode'>, quantityRule: Pick<StorefrontAPI.QuantityRule, 'minimum' | 'maximum' | 'increment'> }
  )>> };

export type PcCartCreateMutationVariables = StorefrontAPI.Exact<{
  input: StorefrontAPI.CartInput;
  country: StorefrontAPI.CountryCode;
  language: StorefrontAPI.LanguageCode;
}>;


export type PcCartCreateMutation = { cartCreate?: StorefrontAPI.Maybe<{ cart?: StorefrontAPI.Maybe<Pick<StorefrontAPI.Cart, 'id'>>, warnings: Array<Pick<StorefrontAPI.CartWarning, 'code'>>, userErrors: Array<Pick<StorefrontAPI.CartUserError, 'code'>> }> };

export type PcCartAddMutationVariables = StorefrontAPI.Exact<{
  cartId: StorefrontAPI.Scalars['ID']['input'];
  lines: Array<StorefrontAPI.CartLineInput> | StorefrontAPI.CartLineInput;
  country: StorefrontAPI.CountryCode;
  language: StorefrontAPI.LanguageCode;
}>;


export type PcCartAddMutation = { cartLinesAdd?: StorefrontAPI.Maybe<{ cart?: StorefrontAPI.Maybe<Pick<StorefrontAPI.Cart, 'id'>>, warnings: Array<Pick<StorefrontAPI.CartWarning, 'code'>>, userErrors: Array<Pick<StorefrontAPI.CartUserError, 'code'>> }> };

interface GeneratedQueryTypes {
  "#graphql\n  query PcCartBaseline($ids:[ID!]!, $country:CountryCode!, $language:LanguageCode!) @inContext(country:$country,language:$language) {\n    nodes(ids:$ids) {...PcCartVariant}\n  }\n  #graphql\n  fragment PcCartVariant on ProductVariant {\n    id product { id } price {amount currencyCode} availableForSale currentlyNotInStock quantityAvailable\n    quantityRule {minimum maximum increment}\n  }\n\n": {return: PcCartBaselineQuery, variables: PcCartBaselineQueryVariables},
  "#graphql\n  query PcCartRead($id:ID!, $ids:[ID!]!, $country:CountryCode!, $language:LanguageCode!) @inContext(country:$country,language:$language) {\n    cart(id:$id) {...PcCartState}\n    nodes(ids:$ids) {...PcCartVariant}\n  }\n  #graphql\n  fragment PcCartState on Cart {\n    id totalQuantity buyerIdentity {countryCode}\n    discountCodes {applicable} discountAllocations {__typename} appliedGiftCards {__typename}\n    attributes {key}\n    cost {\n      subtotalAmount {amount currencyCode} totalAmount {amount currencyCode}\n      subtotalAmountEstimated totalAmountEstimated\n    }\n    lines(first: 250) {\n      pageInfo {hasNextPage} nodes {\n        __typename id quantity attributes {key} discountAllocations {__typename}\n        sellingPlanAllocation {__typename}\n        ... on CartLine {parentRelationship {__typename}}\n        merchandise {...PcCartVariant}\n        cost {amountPerQuantity {amount currencyCode} subtotalAmount {amount currencyCode} totalAmount {amount currencyCode}}\n      }\n    }\n  }\n  #graphql\n  fragment PcCartVariant on ProductVariant {\n    id product { id } price {amount currencyCode} availableForSale currentlyNotInStock quantityAvailable\n    quantityRule {minimum maximum increment}\n  }\n\n\n": {return: PcCartReadQuery, variables: PcCartReadQueryVariables},
  "#graphql\n  query PcCartHandoff($id:ID!, $ids:[ID!]!, $country:CountryCode!, $language:LanguageCode!) @inContext(country:$country,language:$language) {\n    cart(id:$id) {...PcCartState checkoutUrl}\n    nodes(ids:$ids) {...PcCartVariant}\n  }\n  #graphql\n  fragment PcCartState on Cart {\n    id totalQuantity buyerIdentity {countryCode}\n    discountCodes {applicable} discountAllocations {__typename} appliedGiftCards {__typename}\n    attributes {key}\n    cost {\n      subtotalAmount {amount currencyCode} totalAmount {amount currencyCode}\n      subtotalAmountEstimated totalAmountEstimated\n    }\n    lines(first: 250) {\n      pageInfo {hasNextPage} nodes {\n        __typename id quantity attributes {key} discountAllocations {__typename}\n        sellingPlanAllocation {__typename}\n        ... on CartLine {parentRelationship {__typename}}\n        merchandise {...PcCartVariant}\n        cost {amountPerQuantity {amount currencyCode} subtotalAmount {amount currencyCode} totalAmount {amount currencyCode}}\n      }\n    }\n  }\n  #graphql\n  fragment PcCartVariant on ProductVariant {\n    id product { id } price {amount currencyCode} availableForSale currentlyNotInStock quantityAvailable\n    quantityRule {minimum maximum increment}\n  }\n\n\n": {return: PcCartHandoffQuery, variables: PcCartHandoffQueryVariables},
}

interface GeneratedMutationTypes {
  "#graphql\n  mutation PcCartCreate($input:CartInput!, $country:CountryCode!, $language:LanguageCode!) @inContext(country:$country,language:$language) {\n    cartCreate(input:$input) { cart {id} warnings {code} userErrors {code} }\n  }\n": {return: PcCartCreateMutation, variables: PcCartCreateMutationVariables},
  "#graphql\n  mutation PcCartAdd($cartId:ID!, $lines:[CartLineInput!]!, $country:CountryCode!, $language:LanguageCode!) @inContext(country:$country,language:$language) {\n    cartLinesAdd(cartId:$cartId,lines:$lines) { cart {id} warnings {code} userErrors {code} }\n  }\n": {return: PcCartAddMutation, variables: PcCartAddMutationVariables},
}

declare module '@shopify/hydrogen' {
  interface StorefrontQueries extends GeneratedQueryTypes {}
  interface StorefrontMutations extends GeneratedMutationTypes {}
}
