// @vitest-environment node
import {describe,expect,it,vi} from 'vitest';
import {createStorefrontCartService} from '../../app/features/cart/storefront-cart.server';
import {CART_ADD,CART_BASELINE,CART_CREATE,CART_HANDOFF,CART_READ} from '../../app/features/cart/storefront-operations';
import type {CartProposal} from '../../app/features/cart/proposal';

const merchant='proof-cart-test.myshopify.com';
const privateCartId='gid://shopify/Cart/synthetic?key=private-marker';
const config={merchant,privateToken:'private-header-marker',buyerIp:'192.0.2.3',country:'US',language:'EN',checkoutHost:merchant,sessionCartRef:'a'.repeat(64)};
const money=(amount:string)=>({amount,currencyCode:'USD' as const});
const variant={id:'gid://shopify/ProductVariant/1',product:{id:'gid://shopify/Product/1'},price:money('19.999'),
  availableForSale:true,currentlyNotInStock:false,quantityAvailable:10,quantityRule:{minimum:1,maximum:10,increment:1}};
const proposal:CartProposal={schemaVersion:1,proposalId:'review',action:'add_lines',rationaleEvidenceIds:['price'],
  currency:'USD',expiresAt:60_000,priceSnapshotHash:'b'.repeat(64),lines:[{variantId:variant.id,quantity:2}]};

function snapshot(quantity:number) {
  const subtotal=money(({1:'19.999',2:'39.998',3:'59.997',4:'79.996',5:'99.995'} as Record<number,string>)[quantity]!);
  return {id:privateCartId,buyerIdentity:{countryCode:'US'},attributes:[],appliedGiftCards:[],discountCodes:[],discountAllocations:[],
    totalQuantity:quantity,cost:{subtotalAmount:subtotal,totalAmount:subtotal,subtotalAmountEstimated:true,totalAmountEstimated:true},
    lines:{pageInfo:{hasNextPage:false},nodes:[{__typename:'CartLine',id:'gid://shopify/CartLine/abc',quantity,
      merchandise:variant,attributes:[],parentRelationship:null,discountAllocations:[],sellingPlanAllocation:null,
      cost:{amountPerQuantity:variant.price,subtotalAmount:subtotal,totalAmount:subtotal}}]}};
}
function json(data:unknown) {
  return Response.json({data,extensions:{context:{country:'US',language:'EN'}}},{headers:{'X-Shopify-API-Version':'2026-04'}});
}
function mock(initial=0){
  let quantity=initial;
  const calls:string[]=[];
  const fetcher=vi.fn<typeof fetch>(async(url,init)=>{
    expect(url).toBe('https://'+merchant+'/api/2026-04/graphql.json');
    expect(init?.redirect).toBe('error');
    const headers=new Headers(init?.headers);
    expect(headers.get('Shopify-Storefront-Buyer-IP')).toBe('192.0.2.3');
    expect(headers.get('Shopify-Storefront-Private-Token')).toBe('private-header-marker');
    const {query,variables}=JSON.parse(String(init?.body));
    calls.push(query);
    if(query===CART_BASELINE) return json({nodes:[variant]});
    if(query===CART_CREATE||query===CART_ADD){
      if(query===CART_CREATE) expect(variables.input.buyerIdentity.countryCode).toBe('US');
      quantity+=2;
      return json({[query===CART_CREATE?'cartCreate':'cartLinesAdd']:{cart:{id:privateCartId},warnings:[],userErrors:[]}});
    }
    expect(variables.id).toBe(privateCartId);
    return json({nodes:[variant],cart:{...snapshot(quantity),...(query===CART_HANDOFF&&{checkoutUrl:'https://'+merchant+'/checkouts/demo'})}});
  });
  const constructed=createStorefrontCartService(config,{fetch:fetcher,now:()=>1000});
  if(!constructed.ok) throw new Error();
  return {service:constructed.value,fetcher,calls};
}

describe('private Storefront cart transport',()=>{
  it.each([0,1])('prepares, makes one authorized write, reconciles full state, then obtains a fresh handoff (%i prior items)',async(initial)=>{
    const {service,calls}=mock(initial);
    const id=initial?privateCartId:null;
    const prepared=await service.prepare(id,proposal);
    if(prepared.status!=='ready') throw new Error();
    expect(JSON.stringify(prepared)).not.toContain('private-marker');
    const result=await service.apply(id,proposal,prepared.review);
    if(result.status!=='applied') throw new Error(result.status);
    expect(result.privateCartId).toBe(privateCartId);
    expect(result.review.total).toEqual(money(initial?'59.997':'39.998'));
    expect(calls).toEqual([initial?CART_READ:CART_BASELINE,initial?CART_READ:CART_BASELINE,initial?CART_ADD:CART_CREATE,CART_READ]);
    expect(calls.every(query=>!query.includes('checkoutUrl'))).toBe(true);
    const link=await service.checkout(privateCartId,proposal,result.review);
    expect(link.status).toBe('ready');
    expect(calls.at(-1)).toBe(CART_HANDOFF);
  });
  it('reconciles an existing cart after proposal expiry with one read and no checkout link',async()=>{
    const {service,calls}=mock(2);
    const result=await service.readCurrent(privateCartId,{...proposal,expiresAt:1});
    expect(result).toMatchObject({status:'ready',review:{total:money('39.998')}});
    expect(result).not.toHaveProperty('url');
    expect(await service.readCurrent('invalid',proposal)).toEqual({status:'unavailable'});
    expect(calls).toEqual([CART_READ]);
  });
  it('rejects invalid configuration, secretless cart IDs, malformed lines, unavailable stock, stale or expired approvals before dispatch',async()=>{
    const {service,calls,fetcher}=mock();
    expect(createStorefrontCartService({...config,buyerIp:'forwarded,untrusted'},{fetch:fetcher,now:Date.now}).ok).toBe(false);
    expect(await service.prepare('gid://shopify/Cart/public',proposal)).toEqual({status:'unavailable'});
    expect(await service.prepare(null,{...proposal,lines:[{quantity:2,variantId:'fixture:variant:cup'}]})).toEqual({status:'unavailable'});
    for (const invalid of [privateCartId + '%',privateCartId + '&extra=value']) {
      expect(await service.prepare(invalid,proposal)).toEqual({status:'unavailable'});
    }
    expect(calls).toHaveLength(0);
    fetcher.mockResolvedValueOnce(json({nodes:[{...variant,quantityAvailable:0}]}));
    expect((await service.prepare(null,proposal)).status).toBe('unavailable');
    const p=await service.prepare(null,proposal);
    if(p.status!=='ready') throw new Error();
    expect(await service.apply(null,proposal,{...p.review,total:money('10')})).toEqual({status:'stale'});
    expect(await service.apply(null,{...proposal,expiresAt:999},p.review)).toEqual({status:'rejected'});
    expect((await service.prepare(null,{...proposal,expiresAt:999})).status).toBe('unavailable');
    expect(calls).not.toContain(CART_CREATE);
  });
  it.each(['warning','partial','ambiguous','missing','line','price','cartId'])('quarantines post-write %s outcome without retry',async(mode)=>{
    const {service,fetcher}=mock(1);
    const p=await service.prepare(privateCartId,proposal);
    if(p.status!=='ready') throw new Error();
    fetcher.mockResolvedValueOnce(json({cart:snapshot(1),nodes:[variant]}));
    if(mode==='ambiguous') fetcher.mockRejectedValueOnce(new Error('private-marker'));
    else fetcher.mockResolvedValueOnce(json({cartLinesAdd:{cart:mode==='missing'?null:{id:mode==='cartId'?privateCartId+'2':privateCartId},
      warnings:mode==='warning'?[{code:'PRICE_CHANGED'}]:[],userErrors:mode==='partial'?[{code:'INVALID'}]:[]}}));
    if(mode==='line'||mode==='price') fetcher.mockResolvedValueOnce(json({cart:snapshot(mode==='line'?1:3),
      nodes:[mode==='price'?{...variant,price:money('31')}:variant]}));
    expect(await service.apply(privateCartId,proposal,p.review)).toEqual({status:'uncertain'});
    const calls=fetcher.mock.calls.map(call=>JSON.parse(String(call[1]?.body)).query);
    expect(calls.filter(query=>query===CART_ADD)).toHaveLength(1);
  });
  it('rejects incomplete, discounted, anonymous, duplicate, or inconsistent provider carts',async()=>{
    const {service,fetcher}=mock(1);
    const valid=snapshot(1);
    for(const cart of [
      {...valid,discountCodes:[{applicable:true}]},{...valid,buyerIdentity:{countryCode:'CA'}},
      {...valid,lines:{...valid.lines,pageInfo:{hasNextPage:true}}},{...valid,totalQuantity:2},
      {...valid,lines:{...valid.lines,nodes:[...valid.lines.nodes,...valid.lines.nodes]}},
      {...valid,cost:{...valid.cost,totalAmount:money('1')}},
      {...valid,lines:{...valid.lines,nodes:[{...valid.lines.nodes[0],cost:{...valid.lines.nodes[0]!.cost,totalAmount:money('5')}}]}},
      {...valid,id:privateCartId+'2'},
    ]){
      fetcher.mockResolvedValueOnce(json({cart,nodes:[variant]}));
      expect(await service.prepare(privateCartId,proposal)).toEqual({status:'unavailable'});
    }
    fetcher.mockResolvedValueOnce(json({nodes:[]}));
    expect((await service.prepare(null,proposal)).status).toBe('unavailable');
  });
  it.each([NaN, 100, 61_000])('withholds dispatch on action-time clock change to %s',async(finalTime)=>{
    const {service,fetcher,calls}=mock();
    const p=await service.prepare(null,proposal);
    if(p.status!=='ready') throw new Error();
    const now=vi.fn().mockReturnValueOnce(1000).mockReturnValueOnce(1000).mockReturnValueOnce(1000).mockReturnValue(finalTime);
    const changed=createStorefrontCartService(config,{fetch:fetcher,now});
    if(!changed.ok) throw new Error();
    const result=await changed.value.apply(null,{...proposal,expiresAt:100_000},p.review);
    expect(result.status).toBe('rejected');
    expect(calls).not.toContain(CART_CREATE);
  });
  it('withholds links on stale carts, malformed responses and disallowed origins',async()=>{
    const {service,fetcher}=mock(1);
    const p=await service.prepare(privateCartId,proposal);
    if(p.status!=='ready') throw new Error();
    for(const checkoutUrl of ['http://'+merchant+'/x','https://other.example/x','https://user@'+merchant+'/x','invalid']){
      fetcher.mockResolvedValueOnce(json({nodes:[variant],cart:{...snapshot(1),checkoutUrl}}));
      expect(await service.checkout(privateCartId,proposal,p.review)).toEqual({status:'unavailable'});
    }
    expect(await service.checkout(privateCartId,proposal,{...p.review,total:money('33')})).toEqual({status:'stale'});
  });
  it('bounds response size and wait time, rejects version drift, partial GraphQL and mismatched market',async()=>{
    const {service,fetcher}=mock(1);
    for(const response of [
      Response.json({errors:[{message:'private-marker'}]}),
      Response.json({data:{},extensions:{context:{country:'CA',language:'EN'}}},{headers:{'X-Shopify-API-Version':'2026-04'}}),
      Response.json({data:{},errors:[{}],extensions:{context:{country:'US',language:'EN'}}},{headers:{'X-Shopify-API-Version':'2026-04'}}),
      new Response('x'.repeat(2*1024*1024+1),{headers:{'Content-Type':'application/json','X-Shopify-API-Version':'2026-04'}}),
      new Response(null,{status:503}),
    ]){
      fetcher.mockResolvedValueOnce(response);
      expect(await service.prepare(privateCartId,proposal)).toEqual({status:'unavailable'});
    }
    const slow=createStorefrontCartService({...config,timeoutMs:10},{fetch:()=>new Promise(()=>{}),now:()=>1000});
    if(!slow.ok) throw new Error();
    expect(await slow.value.prepare(privateCartId,proposal)).toEqual({status:'unavailable'});
  });
});
