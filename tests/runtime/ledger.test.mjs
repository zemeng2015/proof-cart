import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync, realpathSync, readFileSync, rmSync, statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, dirname, basename} from 'node:path';

import {test} from 'node:test';
import {openLiveCartLedger} from '../../scripts/live-cart-ledger.mjs';

const id = {session:'opaque-fixture-session-A',cart:'opaque-fixture-cart-A'};
const review = {...id,version:0,digest:'1'.repeat(64),operation:'a'.repeat(64),action:'apply',expiresAt:1100};
const checkout = {...review,version:1,operation:'b'.repeat(64),action:'handoff'};
const providerCartId = 'gid://shopify/Cart/synthe%74ic?key=fi.x~tu%2Fre_only==';
function setup(t) {
  const directory = realpathSync.native(mkdtempSync(join(tmpdir(),'proof-cart-ledger-')));
  const clock = {value:1000};
  const open = () => openLiveCartLedger({directory,now:()=>clock.value});
  const ledger = open();
  const handles = [ledger];
  t.after(() => {
    for (const db of handles) db.close();
    assert.equal(dirname(directory), realpathSync.native(tmpdir()));
    assert.ok(basename(directory).startsWith('proof-cart-ledger-'));
    rmSync(directory,{recursive:true,force:true});
  });
  function reopen() {handles.pop().close();const db=open();handles.push(db);return db;}
  assert.deepEqual(ledger.bind(id),{status:'ready',version:0,applied:false});
  return {ledger,clock,directory,reopen};
}
function request(ledger, binding=review) {
  const issued=ledger.issue(binding);
  assert.equal(issued.status,'issued');
  return {...binding,token:issued.token,currentDigest:binding.digest};
}

test('file-backed cart survives restart and only matching owner accesses private provider identity',t=>{
  const {ledger,directory,reopen}=setup(t);
  const input=request(ledger);
  const {receipt}=ledger.reserve(input);
  assert.match(receipt,/^[a-f0-9]{64}$/);
  assert.deepEqual(ledger.settle({receipt,outcome:'applied',resultDigest:checkout.digest,providerCartId}),{status:'applied'});
  const db=reopen();
  assert.deepEqual(db.bind(id),{status:'ready',version:1,applied:true});
  assert.deepEqual(db.bind({...id,session:'another-owner-session'}),{status:'invalid'});
  assert.deepEqual(db.bind({...id,cart:'different-logical-cart'}),{status:'invalid'});
  assert.deepEqual(db.providerIdentity(id),{status:'bound',providerCartId});
  assert.deepEqual(db.providerIdentity({...id,session:'another-owner-session'}),{status:'invalid'});
  assert.deepEqual(db.reserve(input),{status:'recorded',outcome:'applied',resultDigest:checkout.digest});
  const bytes=readFileSync(join(directory,'cart-ledger.sqlite'));
  for(const v of [id.session,id.cart,input.token,receipt]) assert.equal(bytes.includes(v),false);
  if(process.platform!=='win32') assert.equal(statSync(join(directory,'cart-ledger.sqlite')).mode & 0o077,0);
});

test('token, operation, action, digest, version, owner and cart mismatches never acquire a receipt',t=>{
  const {ledger,clock}=setup(t);
  const input=request(ledger);
  for(const patch of [{token:'0'.repeat(64)},{action:'handoff'},{digest:'e'.repeat(64)},{operation:'c'.repeat(64)},
    {version:1},{cart:'different-logical-cart'},{session:'another-owner-session'}]) {
    assert.deepEqual(ledger.reserve({...input,...patch}),{status:'invalid'});
  }
  assert.equal(ledger.issue({...checkout,version:0}).status,'invalid');
  assert.equal(ledger.issue({...review,expiresAt:61_001}).status,'expired');
  clock.value=1100;
  assert.equal(ledger.reserve(input).status,'expired');
  assert.equal(ledger.inspect(review).status,'unknown');
});

test('stale review invalidates the whole version, including alternate approvals and reverted provider state',t=>{
  const {ledger}=setup(t);
  const first=request(ledger);
  const alternate=request(ledger,{...review,operation:'c'.repeat(64)});
  assert.deepEqual(ledger.reserve({...first,currentDigest:'2'.repeat(64)}),{status:'stale'});
  assert.equal(ledger.reserve(first).status,'stale');
  assert.equal(ledger.reserve(alternate).status,'stale');
  assert.equal(ledger.inspect(first).status,'unknown');
  assert.equal(ledger.bind(id).version,1);
});

test('new tokens and process restart never dispatch a reserved operation twice, even after expiry',t=>{
  const {ledger,clock,reopen}=setup(t);
  const first=request(ledger), second=request(ledger);
  const {receipt}=ledger.reserve(first);
  const db=reopen();
  assert.deepEqual(db.reserve(second),{status:'pending'});
  assert.equal(db.issue({...review,version:1,operation:'e'.repeat(64)}).status,'busy');
  assert.deepEqual(db.inspect(review),{status:'pending'});
  clock.value=1100;
  assert.deepEqual(db.inspect(review),{status:'uncertain'});
  assert.equal(db.settle({receipt,outcome:'applied',resultDigest:review.digest}).status,'invalid');
  assert.equal(db.issue({...review,version:1,operation:'f'.repeat(64),expiresAt:1200}).status,'busy');
  assert.deepEqual(reopen().inspect(review),{status:'uncertain',resultDigest:null});
});

test('handoff reservation is action-specific, checks final digest and TTL and cannot persist or replay the URL',t=>{
  const {ledger,clock,directory}=setup(t);
  const applied=ledger.reserve(request(ledger));
  assert.equal(ledger.settle({receipt:applied.receipt,outcome:'handoff',resultDigest:review.digest}).status,'invalid');
  assert.equal(ledger.settle({receipt:applied.receipt,outcome:'applied',resultDigest:checkout.digest,providerCartId}).status,'applied');
  const changed=ledger.reserve(request(ledger,checkout));
  assert.equal(ledger.settle({receipt:changed.receipt,outcome:'handoff',resultDigest:'9'.repeat(64)}).status,'stale');
  const next={...checkout,version:2,operation:'c'.repeat(64)};
  const input=request(ledger,next);
  const permit=ledger.reserve(input);
  const url='https://fixture.example/checkout/private-marker';
  assert.equal(ledger.settle({receipt:permit.receipt,outcome:'handoff',resultDigest:next.digest,url}).status,'handoff');
  assert.deepEqual(ledger.reserve(input),{status:'recorded',outcome:'handoff',resultDigest:next.digest});
  assert.equal(readFileSync(join(directory,'cart-ledger.sqlite')).includes(url),false);
  const last={...checkout,version:3,operation:'d'.repeat(64)};
  const late=ledger.reserve(request(ledger,last));
  clock.value=1100;
  assert.deepEqual(ledger.settle({receipt:late.receipt,outcome:'handoff',resultDigest:last.digest}),{status:'stale'});
});

test('only a known no-effect failure releases its cart, uncertain provider results stay fenced',t=>{
  const {ledger,clock}=setup(t);
  const first=ledger.reserve(request(ledger));
  assert.equal(ledger.settle({receipt:first.receipt,outcome:'failed'}).status,'failed');
  assert.equal(ledger.settle({receipt:first.receipt,outcome:'applied',resultDigest:review.digest}).status,'invalid');
  const input=request(ledger,{...review,version:1,operation:'e'.repeat(64)});
  const second=ledger.reserve(input);
  assert.equal(ledger.settle({receipt:second.receipt,outcome:'uncertain'}).status,'uncertain');
  assert.equal(ledger.reserve(input).status,'uncertain');
  clock.value=999;
  assert.equal(ledger.bind(id).status,'unavailable');
});

test('concurrent Node processes with separate approvals for one logical action acquire exactly one receipt',{timeout:15_000},async t=>{
  const {ledger,directory}=setup(t);
  const inputs=[request(ledger),request(ledger)];
  const moduleUrl=new URL('../../scripts/live-cart-ledger.mjs',import.meta.url).href;
  const script=`import {openLiveCartLedger} from ${JSON.stringify(moduleUrl)};
    const db=openLiveCartLedger({directory:process.argv[1],now:()=>1000});
    process.stdout.write('ready\\n');
    process.stdin.once('data',json=>{process.stdout.write(db.reserve(JSON.parse(json)).status+'\\n');db.close();});
  `;
  const children=inputs.map(()=>spawn(process.execPath,['--input-type=module','-e',script,directory],{stdio:['pipe','pipe','pipe'],windowsHide:true}));
  t.after(()=>children.forEach(child=>child.kill()));
  const results=children.map(child=>new Promise((resolve,reject)=>{
    let text='';
    child.stdout.on('data',chunk=>{text+=chunk;});
    child.on('error',reject);
    child.on('close',code=>code===0 ? resolve(text.trim().split('\n').at(-1)):reject(new Error('Child failed')));
  }));
  await Promise.all(children.map(child=>new Promise(resolve=>child.stdout.once('data',resolve))));
  children.forEach((child,i)=>child.stdin.end(JSON.stringify(inputs[i])));
  assert.deepEqual((await Promise.all(results)).sort(),['pending','reserved']);
  assert.equal(ledger.bind(id).version,1);
});

test('rejects a relative database location',()=>{
  assert.throws(()=>openLiveCartLedger({directory:'relative'}),/Absolute/);
});

test('invalid or unbound server inputs and known operation reuse cannot mint or settle actions',t=>{
  const {ledger}=setup(t);
  assert.equal(ledger.bind(null).status,'invalid');
  assert.equal(ledger.issue({...review,action:'other'}).status,'invalid');
  assert.equal(ledger.issue({...review,session:'other-owner-session'}).status,'invalid');
  assert.equal(ledger.issue({...review,version:1}).status,'stale');
  assert.equal(ledger.reserve({}).status,'invalid');
  assert.equal(ledger.settle({}).status,'invalid');
  assert.equal(ledger.inspect({}).status,'invalid');
  assert.equal(ledger.inspect({...review,cart:'unknown-cart-id-123'}).status,'invalid');
  assert.equal(ledger.providerIdentity({}).status,'invalid');
  const {receipt}=ledger.reserve(request(ledger));
  for (const bad of ['echo-no-secret',providerCartId + '&another=param',providerCartId + '%',providerCartId + '%XZ',providerCartId + 'x'.repeat(2048)])
    assert.equal(ledger.settle({receipt,outcome:'applied',resultDigest:review.digest,providerCartId:bad}).status,'invalid');
  assert.equal(ledger.settle({receipt,outcome:'applied',resultDigest:'wrong'}).status,'invalid');
  assert.equal(ledger.settle({receipt,outcome:'failed',providerCartId}).status,'invalid');
  assert.equal(ledger.settle({receipt,outcome:'failed'}).status,'failed');
  assert.equal(ledger.issue({...review,version:1}).status,'invalid');
});

test('unexpired approval limit bounds storage per cart and expired permits are pruned',t=>{
  const {ledger,clock}=setup(t);
  for(let i=0;i<64;i++) request(ledger);
  assert.equal(ledger.issue(review).status,'busy');
  clock.value=1101;
  assert.equal(ledger.issue({...review,expiresAt:1200}).status,'issued');
});

test('an applied create without a provider identity is fenced across a restart',t=>{
  const {ledger,reopen}=setup(t);
  const request1=request(ledger);
  const {receipt}=ledger.reserve(request1);
  assert.equal(ledger.settle({receipt,outcome:'applied',resultDigest:checkout.digest}).status,'uncertain');
  const db=reopen();
  assert.equal(db.inspect(review).status,'uncertain');
  assert.equal(db.reserve(request1).status,'uncertain');
  assert.equal(db.issue({...checkout,action:'apply'}).status,'busy');
  assert.deepEqual(db.providerIdentity(id),{status:'bound',providerCartId:null});
});

test('one provider cart belongs to one logical cart and later same-cart additions retain its identity',t=>{
  const {ledger,reopen}=setup(t);
  const {receipt}=ledger.reserve(request(ledger));
  assert.equal(ledger.settle({receipt,outcome:'applied',resultDigest:review.digest,providerCartId}).status,'applied');
  const db=reopen();
  const more={...review,version:1,operation:'d'.repeat(64)};
  const extra=db.reserve(request(db,more));
  assert.equal(db.settle({receipt:extra.receipt,outcome:'applied',resultDigest:review.digest}).status,'applied');
  const other={...review,session:'another-owner-session',cart:'another-logical-cart',operation:'e'.repeat(64)};
  db.bind(other);
  const clash=db.reserve(request(db,other));
  assert.equal(db.settle({receipt:clash.receipt,outcome:'applied',resultDigest:other.digest,providerCartId}).status,'uncertain');
  const final=reopen();
  assert.deepEqual(final.providerIdentity(id),{status:'bound',providerCartId});
  assert.deepEqual(final.providerIdentity(other),{status:'bound',providerCartId:null});
  assert.equal(final.bind(id).version,2);
  assert.equal(final.inspect(other).status,'uncertain');
});