const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');
const source=fs.readFileSync(__dirname+'/../web/realtime/stream.js','utf8');
const code=source.slice(source.indexOf(';(function islandPresence()'),source.indexOf('// A second window'));
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function page({bus=new Set(),store=null,platform='Windows',mobile=false,live=true,ua='',hints=true}={}){
  function target(){const handlers={};return {addEventListener(k,f){handlers[k]=f},fire(k,v){handlers[k]?.(v)}}}
  const badge=target(),box=target(),dialog={showModal(){this.open=true}},label={},notice={};
  const window=target(),document={...target(),hidden:false,getElementById:id=>({presence:badge,presenceCount:label,presenceAssist:box,presenceOptions:dialog,presenceNotice:notice})[id]};
  const posts=[],messages=[],storage=[],timers=new Set();let expire,now=1800000,reads=0;
  class Channel{
    constructor(){if(!bus)throw Error();bus.add(this)}
    postMessage(data){messages.push(data);for(const other of bus)if(other!==this)queueMicrotask(()=>other.onmessage?.({data}))}
    close(){bus.delete(this)}
  }
  const context={window,document,live,location:{protocol:'http:'},crypto:{getRandomValues:a=>crypto.randomFillSync(a)},AbortController,
    Date:{now:()=>now},BroadcastChannel:Channel,
    navigator:{get userAgentData(){reads++;return hints?{platform,mobile}:undefined},get userAgent(){reads++;return ua}},
    localStorage:{getItem:k=>store.get(k),setItem(k,v){storage.push([k,v]);store.set(k,v)}},
    setInterval(f){timers.add(f);return f},clearInterval:f=>timers.delete(f),setTimeout(f){expire=f},clearTimeout(){expire=null},
    async fetch(url,options){posts.push({url,options,...JSON.parse(options.body)});return {ok:true,json:async()=>({count:1,revision:posts.length})}}
  };
  vm.runInNewContext('let receivePresence;'+code,context);
  return {expire:()=>expire?.(),badge,box,label,notice,dialog,posts,storage,messages,window,document,last:()=>posts.at(-1),reads:()=>reads,
    tick(ms=4000){now+=ms;for(const f of [...timers])f()},toggle(on=true){box.checked=on;box.fire('change')}};
}
test('default random ID shared via storage, no feature reads, replay stays idle',async()=>{
  const store=new Map(),a=page({store}),b=page({store});await flush();
  assert.equal(a.last().device,b.last().device);assert.notEqual(a.last().tab,b.last().tab);
  assert.equal(a.reads()+b.reads(),0);assert.equal(page({live:false}).posts.length,0);
  a.badge.fire('click');assert.ok(a.dialog.open);assert.equal(a.box.checked,false);
  store.clear();a.window.fire('storage',{key:null});assert.notEqual(a.last().device,b.last().device);
});
test('HTTP with blocked storage, consent scoped to page and partition, revocation',async()=>{
  const bus=new Set(),a=page({bus}),b=page({bus}),c=page(),original=a.last();
  a.toggle();await flush();assert.equal(b.reads(),0);assert.notEqual(a.last().device,b.last().device);
  b.toggle();c.toggle();await flush();assert.equal(a.last().device,b.last().device);assert.notEqual(a.last().device,c.last().device);
  const old=a.last();a.toggle(false);assert.equal(a.last().device,original.device);assert.equal(bus.size,1);
  assert.equal(a.posts.at(-2).tab,old.tab);assert.equal(a.posts.at(-2).active,false);assert.ok(a.posts.at(-2).options.keepalive);
  const reads=a.reads();a.tick(900000);assert.equal(a.reads(),reads);assert.equal(a.last().device,original.device);
});
test('SHA-256 matches Node, coarse features separate, only protocol fields on wire',async()=>{
  const store=new Map(),bus=new Set(),a=page({store,bus}),b=page({bus,mobile:true});a.toggle();b.toggle();await flush();
  const seed=[a.messages[0].seed,b.messages[0].seed].sort()[0];
  assert.equal(a.last().device,crypto.createHash('sha256').update(seed+':2:3:0:0').digest('hex').slice(0,32));
  assert.notEqual(a.last().device,b.last().device);assert.equal(store.size,1);assert.equal(a.storage.length,1);
  for(const m of a.messages)assert.deepEqual(Object.keys(m).sort(),['epoch','seed']);
  for(const p of a.posts){assert.equal(p.url,'/presence');assert.deepEqual(Object.keys(JSON.parse(p.options.body)),['device','tab','active']);assert.match(p.device,/^[a-f0-9]{32}$/)}
});
test('LAN HTTP without client hints keeps only browser and OS families',async()=>{
  const bus=new Set(),sample=ua=>page({bus,hints:false,ua});
  const a=sample('Windows NT 10.0 Chrome/118 Safari/537'),b=sample('Windows NT 11.0 Chrome/131 Safari/540');
  const c=sample('Windows NT 10.0 Firefox/119'),d=sample('Linux Chrome/118 Safari/537');
  for(const p of [a,b,c,d])p.toggle();
  await flush();
  assert.equal(a.last().device,b.last().device);
  assert.notEqual(a.last().device,c.last().device);
  assert.notEqual(a.last().device,d.last().device);
  for(const p of [a,b,c,d])assert.doesNotMatch(JSON.stringify([p.posts,p.messages,p.storage]),/Chrome|Windows|Firefox|Safari|Linux/);
});
test('rotation converges, visibility and pagehide leave, restored page defaults',async()=>{
  const bus=new Set(),a=page({bus}),b=page({bus});const initial=a.last();a.toggle();b.toggle();await flush();
  const old=a.last();a.tick(900000);b.tick(900000);await flush();assert.notEqual(old.device,a.last().device);assert.equal(a.last().device,b.last().device);
  const current=a.last();a.document.hidden=true;a.document.fire('visibilitychange');assert.equal(a.last().active,false);assert.equal(a.last().tab,current.tab);
  a.document.hidden=false;a.document.fire('visibilitychange');assert.notEqual(a.last().tab,current.tab);
  a.window.fire('pagehide');assert.equal(a.last().active,false);a.window.fire('pageshow');assert.equal(a.last().device,initial.device);assert.equal(a.box.checked,false);
});
test('channel failure preserves default without reading features',()=>{
  const a=page({bus:null});a.toggle();assert.equal(a.box.checked,false);assert.equal(a.reads(),0);assert.equal(a.posts.length,1);assert.ok(a.notice.textContent);
});
test('expired assisted lease hides stale count but leaves revocation available',async()=>{
  const a=page();a.toggle();await flush();a.expire();assert.equal(a.badge.hidden,false);assert.equal(a.label.textContent,'—');
  a.badge.fire('click');a.toggle(false);assert.equal(a.box.checked,false);assert.equal(a.badge.hidden,true);
});
