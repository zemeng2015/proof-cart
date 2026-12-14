// @vitest-environment node
import {existsSync,mkdtempSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {createLiveServices} from '../../scripts/live-services';
import * as storefront from '../../app/features/catalog/storefront-transport.server';
import {runPlanner} from '../../app/features/planner/planner';

const merchant = 'synthetic-merchant.myshopify.com';
const config = {merchant,privateToken:'private-header-sentinel',buyerIp:'192.0.2.83',checkoutHost:merchant};
const directories:string[] = [];
function privateDir() {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(),'proof-cart-host-')));
  directories.push(dir);
  return dir;
}
afterEach(()=>{for(const path of directories.splice(0)) rmSync(path,{recursive:true,force:true});});

describe('Node live service composition',()=>{
  it('rejects a ledger directory inside the checkout before creating it',()=>{
    const ledgerDirectory = join(process.cwd(),'dist','client','refused-private-database');
    expect(() => createLiveServices({...config, ledgerDirectory})).toThrow('Invalid live commerce configuration.');
    expect(existsSync(ledgerDirectory)).toBe(false);
  });
  it('uses a shared merchant, authenticated buyer and selected market across planner reads',async()=>{
    const fetcher=vi.fn<typeof fetch>(async(url,init)=>{
      expect(url).toBe('https://'+merchant+'/api/2026-04/graphql.json');
      const headers = new Headers(init?.headers);
      expect(headers.get('Shopify-Storefront-Private-Token')).toBe(config.privateToken);
      expect(headers.get('Shopify-Storefront-Buyer-IP')).toBe(config.buyerIp);
      const {query,variables}=JSON.parse(String(init?.body));
      expect(query).toContain('query PcSearch');
      expect(variables).toMatchObject({country:'CA',language:'FR'});
      return Response.json({data:{search:{nodes:[],pageInfo:{hasNextPage:false}}},
        extensions:{context:{country:'CA',language:'FR'}}},{headers:{'X-Shopify-API-Version':'2026-04'}});
    });
    const runtime=createLiveServices({...config,ledgerDirectory:privateDir(),country:'CA',language:'FR'},{fetch:fetcher,now:()=>1000});
    try {
      expect(fetcher).not.toHaveBeenCalled();
      const result=await runPlanner({query:'mug',currency:'CAD'},runtime.services.planner);
      expect(result.ok).toBe(true);
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(result)).not.toContain(config.privateToken);
      expect(JSON.stringify(result)).not.toContain(config.buyerIp);
      const denied=await runtime.services.forms.submit(new Request('http://localhost/cart',{method:'POST',
        headers:{Origin:'https://foreign.example'},body:new URLSearchParams({action:'refresh'})}));
      expect(denied.status).toBe(403);
      expect(fetcher).toHaveBeenCalledTimes(1);
    } finally {runtime.close();runtime.close();}
  });

  it('carries a real planner proposal through both confirmations with a synthetic Shopify transport',async()=>{
    const variantId='gid://shopify/ProductVariant/900';
    const product={id:'gid://shopify/Product/90',title:'Mock mug',description:'A cup',
      onlineStoreUrl:null,material:null};
    const cost={amount:'9.99',currencyCode:'USD'};
    const variant={id:variantId,product:{id:product.id},availableForSale:true,currentlyNotInStock:false,
      price:cost,quantityAvailable:4,quantityRule:{minimum:1,maximum:4,increment:1}};
    const privateCartId='gid://shopify/Cart/demo?key=server-private-id';
    const order:string[]=[];
    const fetcher=vi.fn<typeof fetch>(async(url,init)=>{
      expect(url).toBe('https://'+merchant+'/api/2026-04/graphql.json');
      const {query,variables}=JSON.parse(String(init?.body));
      const name=String(query).match(/(?:query|mutation) (Pc\w+)/)?.[1];
      if(!name) throw new Error('Missing operation');
      order.push(name);
      let data;
      if(name==='PcSearch'){
        data={search:{nodes:[{...product,__typename:'Product',variants:{
          nodes:[{...variant,title:'Black'}],pageInfo:{hasNextPage:false}}}],pageInfo:{hasNextPage:false}}};
      }else if(name==='PcCartBaseline') data={nodes:[variant]};
      else if(name==='PcCartCreate'){
        expect(variables.input.lines).toEqual([{merchandiseId:variantId,quantity:1}]);
        data={cartCreate:{cart:{id:privateCartId},warnings:[],userErrors:[]}};
      }else if(name==='PcCartRead'||name==='PcCartHandoff'){
        expect(variables.id).toBe(privateCartId);
        data={nodes:[variant],cart:{id:privateCartId,totalQuantity:1,buyerIdentity:{countryCode:'US'},
          attributes:[],discountCodes:[],discountAllocations:[],appliedGiftCards:[],
          cost:{subtotalAmount:cost,totalAmount:cost,subtotalAmountEstimated:true,totalAmountEstimated:true},
          lines:{pageInfo:{hasNextPage:false},nodes:[{__typename:'CartLine',id:'gid://shopify/CartLine/demo',
            quantity:1,attributes:[],parentRelationship:null,sellingPlanAllocation:null,discountAllocations:[],
            merchandise:variant,cost:{amountPerQuantity:cost,subtotalAmount:cost,totalAmount:cost}}]},
          ...(name==='PcCartHandoff'&&{checkoutUrl:'https://'+merchant+'/checkouts/synthetic'})}};
      }else throw new Error('Unexpected operation');
      return Response.json({data,extensions:{context:{country:'US',language:'EN'}}},
        {headers:{'X-Shopify-API-Version':'2026-04'}});
    });
    const runtime=createLiveServices({...config,ledgerDirectory:privateDir()},{fetch:fetcher,now:()=>1000});
    try {
      const plan=await runPlanner({query:'mug',currency:'USD'},runtime.services.planner);
      if(!plan.ok) throw new Error('No planner result');
      const origin='http://127.0.0.1:4281';
      const {headers,handles}=runtime.services.forms.publish(new Request(origin+'/plan'),plan);
      const cookie=headers.get('Set-Cookie')!.split(';')[0]!;
      const submit=(form:Record<string,string>)=>runtime.services.forms.submit(new Request(origin+'/cart',{
        method:'POST',headers:{Origin:origin,Cookie:cookie},body:new URLSearchParams(form),
      }));
      const first=await submit({action:'review',handle:handles[variantId]!});
      expect(first.view.stage).toBe('review');
      if(first.view.stage!=='review') throw new Error();
      expect(order).not.toContain('PcCartCreate');
      const second=await submit({action:'apply',token:first.view.token});
      expect(second.view.stage).toBe('cart');
      if(second.view.stage!=='cart') throw new Error();
      expect(second.view.total).toEqual(cost);
      expect(order.filter(op=>op==='PcCartCreate')).toHaveLength(1);
      expect(order).not.toContain('PcCartHandoff');
      const last=await submit({action:'handoff',token:second.view.token});
      expect(last.view).toEqual({stage:'handoff',url:'https://'+merchant+'/checkouts/synthetic'});
      expect(order.at(-1)).toBe('PcCartHandoff');
      expect(JSON.stringify([first,second,last])).not.toContain('server-private-id');
    } finally {runtime.close();}
  });

  it.each([{buyerIp:'192.0.2.1, 127.0.0.1'},{country:'INVALID'},{privateToken:''},{merchant:'untrusted.example'},
    {checkoutHost:'*.example'},{ledgerDirectory:'relative'}])('rejects invalid operator configuration',patch=>{
    expect(()=>createLiveServices({...config,ledgerDirectory:privateDir(),...patch})).toThrow('Invalid live commerce configuration.');
  });
  it('sanitizes a ledger initialization error',()=>{
    const dir=privateDir();
    const runtime=createLiveServices({...config,ledgerDirectory:dir});
    runtime.close();
    expect(()=>createLiveServices({...config,ledgerDirectory:join(dir,'cart-ledger.sqlite','private-path-sentinel')}))
      .toThrow('Private cart storage is unavailable.');
  });
  it('leaves private storage unopened when the Storefront catalog rejects startup',()=>{
    const directory=privateDir();
    const unavailable=vi.spyOn(storefront,'createStorefrontCatalog')
      .mockReturnValueOnce({ok:false,error:'invalid_configuration'});
    try {
      expect(()=>createLiveServices({...config,ledgerDirectory:directory})).toThrow('Invalid live commerce configuration.');
      expect(existsSync(join(directory,'cart-ledger.sqlite'))).toBe(false);
    } finally {unavailable.mockRestore();}
  });
});
