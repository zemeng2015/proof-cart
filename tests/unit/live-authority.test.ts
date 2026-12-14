// @vitest-environment node
import {afterEach,describe,expect,it,vi} from 'vitest';
import {mkdtempSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname,basename} from 'node:path';
import {openLiveCartLedger} from '../../scripts/live-cart-ledger.mjs';
import {createLiveAuthority,liveCartRef,type LiveCartProvider} from '../../scripts/live-authority';
import {mapStorefrontResult} from '../../app/features/catalog/storefront-mapper.server';
import type {CartView} from '../../app/features/cart/fixture-authority.server';
import type {CartReviewInput} from '../../app/features/cart/revalidation';
import type {CartProposal} from '../../app/features/cart/proposal';

const session='synthetic-session-0001';
const checkoutHost='proof-cart.example';
const privateId='gid://shopify/Cart/synthetic?key=private_fixture_marker';
const money=(amount:string)=>({amount,currencyCode:'USD' as const});
const cleanup:(()=>void)[]=[];
afterEach(()=>{while(cleanup.length) cleanup.pop()!();});

async function setup(){
  const time={value:1000};
  const now=()=>time.value;
  const directory=realpathSync.native(mkdtempSync(join(tmpdir(),'pc12-authority-')));
  let ledger=openLiveCartLedger({directory,now});
  cleanup.push(()=>{ledger.close();if(dirname(directory)===realpathSync.native(tmpdir()) && basename(directory).startsWith('pc12-authority-')) rmSync(directory,{recursive:true});});
  const productId='gid://shopify/Product/1';
  const variantId='gid://shopify/ProductVariant/11';
  const source={kind:'storefront' as const,merchant:'proof-cart.myshopify.com',apiVersion:'2026-04'};
  const context={market:'retail',country:'US',language:'EN'};
  const row={id:variantId,product:{id:productId},title:'Cup',price:money('19.999'),quantityRule:{minimum:1,maximum:10,increment:1},
    quantityAvailable:10,availableForSale:true,currentlyNotInStock:false};
  const mapped=await mapStorefrontResult('product',{product:{id:productId,title:'Cup',description:'',onlineStoreUrl:null,material:null,
    variants:{nodes:[row],pageInfo:{hasNextPage:false}}}},{source,context,fetchedAt:now()});
  if(!mapped.ok) throw new Error('Bad test snapshot');
  const snapshot=mapped.value;
  const proposal:CartProposal={schemaVersion:1,proposalId:'synthetic-review-1',priceSnapshotHash:snapshot.fingerprint,
    currency:'USD',action:'add_lines',expiresAt:61_000,lines:[{variantId,quantity:2}],
    rationaleEvidenceIds:snapshot.evidence.map(e=>e.id)};
  const before:CartReviewInput={source,context,cartRef:liveCartRef(session),currency:'USD',linesComplete:true,lines:[],
    variants:[{variantId,productId,price:row.price,quantityRule:row.quantityRule,quantityAvailable:10,availableForSale:true,currentlyNotInStock:false}],
    subtotal:money('0'),total:money('0'),totalEstimated:true,subtotalEstimated:false,fetchedAt:now()};
  const after:CartReviewInput={...before,cartRef:'f'.repeat(64),subtotal:money('39.998'),total:money('39.998'),
    lines:[{variantId,quantity:2,lineRef:'a'.repeat(64),configurationHash:'b'.repeat(64),unitPrice:row.price,subtotal:money('39.998'),total:money('39.998')}]};
  const state={cart:before,url:'https://'+checkoutHost+'/checkouts/test'};
  const provider={
    prepare:vi.fn<LiveCartProvider['prepare']>(async()=>({status:'ready',review:structuredClone(state.cart)})),
    readCurrent:vi.fn<LiveCartProvider['readCurrent']>(async()=>({status:'ready',review:structuredClone(state.cart)})),
    apply:vi.fn<LiveCartProvider['apply']>(async()=>{state.cart=after;return {status:'applied',privateCartId:privateId,review:after};}),
    checkout:vi.fn<LiveCartProvider['checkout']>(async()=>({status:'ready',url:state.url,review:structuredClone(state.cart)})),
  };
  const make=()=>createLiveAuthority({ledger,providerFor:()=>provider,checkoutHost,now});
  const authority=make();
  function restart(){ledger.close();ledger=openLiveCartLedger({directory,now});return make();}
  const prepare=()=>authority.prepare(session,proposal,snapshot);
  const first=async()=>token(await prepare());
  const cart=async()=>authority.confirmCart(session,await first());
  return {authority,prepare,first,cart,provider,proposal,snapshot,before,after,state,time,restart};
}
function token(view:CartView){if(!('token' in view)) throw new Error(JSON.stringify(view));return view.token;}

describe('live authority backed by SQLite',()=>{
  it('requires two separate session-bound confirmations and suppresses concurrent writes and link replay',async()=>{
    const f=await setup(), first=await f.first();
    expect(f.provider.apply).not.toHaveBeenCalled();
    expect(await f.authority.confirmCheckout(session,first)).toMatchObject({code:'invalid'});
    expect(await f.authority.confirmCart('another-session-0001',first)).toMatchObject({code:'invalid'});
    expect(await f.authority.confirmCart(session,first+'x')).toMatchObject({code:'invalid'});
    const [cart,parallel]=await Promise.all([f.authority.confirmCart(session,first),f.authority.confirmCart(session,first)]);
    expect(cart).toMatchObject({stage:'cart',total:money('39.998')});
    expect(JSON.stringify(cart)).not.toContain(privateId);
    expect(parallel).toMatchObject({code:'busy'});
    expect(await f.authority.confirmCart(session,first)).toEqual(cart);
    expect(f.provider.checkout).not.toHaveBeenCalled();
    expect(await f.authority.confirmCheckout(session,token(cart))).toEqual({stage:'handoff',url:f.state.url});
    expect(await f.authority.confirmCheckout(session,token(cart))).toMatchObject({code:'invalid'});
    expect(f.provider.apply).toHaveBeenCalledTimes(1);
    expect(token(await f.authority.refreshCart(session))).not.toBe(token(cart));
  });

  it('rejects forged proposal, invalid sessions, missing selected stock and price drift',async()=>{
    const f=await setup();
    expect(await f.authority.prepare('bad',f.proposal,f.snapshot)).toMatchObject({code:'invalid'});
    expect(await f.authority.prepare(session,{...f.proposal,priceSnapshotHash:'0'.repeat(64)},f.snapshot)).toMatchObject({code:'ineligible'});
    f.state.cart={...f.before,variants:f.before.variants.map(v=>({...v,price:money('20')}))};
    expect(await f.prepare()).toMatchObject({code:'stale'});
    f.provider.prepare.mockResolvedValueOnce({status:'unavailable'});
    expect(await f.prepare()).toMatchObject({code:'unavailable'});
    expect(f.provider.apply).not.toHaveBeenCalled();
  });

  it('invalidates stale before-apply approval and before-handoff review with buyer-safe field diffs',async()=>{
    const f=await setup(),first=await f.first();
    f.state.cart={...f.before,total:money('20')};
    expect(await f.authority.confirmCart(session,first)).toMatchObject({code:'stale',changes:[{field:'total',before:'USD 0',after:'USD 20'}]});
    expect(f.provider.apply).not.toHaveBeenCalled();
    f.state.cart=f.before;
    const second=token(await f.cart());
    f.state.cart={...f.after,total:money('41')};
    expect(await f.authority.confirmCheckout(session,second)).toMatchObject({code:'stale',changes:[{field:'total',after:'USD 41'}]});
    expect(f.provider.checkout).not.toHaveBeenCalled();
  });

  it.each(['uncertain','throw','bad-post'] as const)('fences %s mutation after restart',async mode=>{
    const f=await setup(),first=await f.first();
    f.provider.apply.mockImplementationOnce(async()=>{
      if(mode==='throw') throw new Error('private');
      if(mode==='uncertain') return {status:'uncertain'};
      return {status:'applied',privateCartId:privateId,review:{...f.after,lines:[]}};
    });
    expect(await f.authority.confirmCart(session,first)).toMatchObject({code:'uncertain'});
    const restarted=f.restart();
    expect(await restarted.confirmCart(session,first)).toMatchObject({code:'invalid'});
    expect(await restarted.prepare(session,f.proposal,f.snapshot)).toMatchObject({code:'busy'});
    expect(f.provider.apply).toHaveBeenCalledTimes(1);
  });

  it('rejects reissued same-proposal confirmation after successful persistence and restart',async()=>{
    const f=await setup(),cart=await f.cart();
    expect(cart.stage).toBe('cart');
    const restarted=f.restart();
    expect(await restarted.confirmCheckout(session,token(cart))).toMatchObject({code:'invalid'});
    expect(await restarted.prepare(session,f.proposal,f.snapshot)).toMatchObject({code:'invalid'});
    expect(f.provider.prepare).toHaveBeenLastCalledWith(privateId,f.proposal);
    expect(f.provider.apply).toHaveBeenCalledTimes(1);
  });

  it('rejects expired permits, bad clocks and expired session recovery before any provider submission',async()=>{
    const f=await setup(),first=await f.first();
    f.time.value=f.proposal.expiresAt;
    expect(await f.authority.confirmCart(session,first)).toMatchObject({code:'expired'});
    expect(f.provider.apply).not.toHaveBeenCalled();
    expect(await f.authority.refreshCart(session)).toMatchObject({code:'invalid'});
    f.time.value=1000;
    expect(await f.prepare()).toMatchObject({code:'unavailable'});
    const g=await setup(),cart=await g.cart();
    g.time.value=g.proposal.expiresAt;
    expect(await g.authority.confirmCheckout(session,token(cart))).toMatchObject({code:'expired'});
    g.time.value=2_000_000;
    expect(await g.authority.refreshCart(session)).toMatchObject({code:'invalid'});
  });

  it('declines unavailable or incomplete fresh observations and definite provider rejections',async()=>{
    for(const status of ['unavailable','incomplete','rejected','stale'] as const){
      const f=await setup(),first=await f.first();
      if(status==='unavailable') f.provider.prepare.mockResolvedValueOnce({status:'unavailable'});
      else if(status==='incomplete') f.provider.prepare.mockResolvedValueOnce({status:'ready',review:{...f.before,variants:[]}});
      else f.provider.apply.mockResolvedValueOnce({status});
      const result=await f.authority.confirmCart(session,first);
      expect(result).toMatchObject({code:status==='rejected'?'ineligible':'stale'});
      expect(await f.authority.confirmCart(session,first)).toMatchObject({code:'invalid'});
    }
    const g=await setup(),cart=await g.cart();
    g.provider.readCurrent.mockResolvedValue({status:'unavailable'});
    expect(await g.authority.confirmCheckout(session,token(cart))).toMatchObject({code:'stale'});
    expect(await g.authority.refreshCart(session)).toMatchObject({code:'unavailable'});
    g.provider.readCurrent.mockResolvedValue({status:'ready',review:{...g.after,lines:[]}});
    expect(await g.authority.refreshCart(session)).toMatchObject({code:'ineligible'});
  });

  it('rejects expiry during handoff settlement, returning no provider URL',async()=>{
    const f=await setup(),cart=await f.cart();
    f.provider.checkout.mockImplementationOnce(async()=>{
      f.time.value=61_000;
      return {status:'ready',url:f.state.url,review:f.after};
    });
    expect(await f.authority.confirmCheckout(session,token(cart))).toMatchObject({stage:'error'});
  });

  it('rejects unsafe checkout links and handles provider errors without leaking secrets',async()=>{
    for(const mode of ['bad-url','credential-url','provider-error','provider-stale','changed']){
      const f=await setup(),cart=await f.cart();
      f.provider.checkout.mockImplementationOnce(async()=>{
        if(mode==='provider-error') throw new Error(privateId);
        if(mode==='provider-stale') return {status:'stale'};
        return {status:'ready',review:mode==='changed'?{...f.after,total:money('0')}:f.after,
          url:mode==='bad-url'?'http://unsafe.invalid/':mode==='credential-url'?'https://a:b@proof-cart.example/x':f.state.url};
      });
      const result=await f.authority.confirmCheckout(session,token(cart));
      expect(result.stage).toBe('error');
      expect(JSON.stringify(result)).not.toContain(privateId);
    }
  });
});
