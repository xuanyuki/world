"use strict";
// Delayed POST replies must never undo updates delivered over the live feed.
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const {join}=require("node:path");
const vm=require("node:vm");
const {webcrypto}=require("node:crypto");
const script=readFileSync(join(__dirname,"../web/realtime/stream.js"),"utf8");
const noop=()=>{};
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(live=true){
  const events={}, requests=[], timers=new Map(), streams=[];
  const label={textContent:""}, badge={hidden:true,setAttribute:noop};
  const listeners={addEventListener(k,fn){(events[k]??=[]).push(fn);}};
  const document={...listeners,hidden:false,visibilityState:"visible",
    getElementById:id=>({presence:badge,presenceCount:label})[id]};
  const env={live,location:{protocol:"http:"},window:listeners,document,
    data:{dailyFrames:true},crypto:webcrypto,AbortController,
    byId:()=>({}),journal:noop,refreshFrame:noop,jumpFromURL:noop,toggleMotion:noop,
    updateStatus:noop,isRunning:()=>live,
    EventSource:class {
      constructor(){streams.push(this);}
      addEventListener(k,fn){this[k]=fn;}
      close(){this.closed=true;}
    },
    localStorage:{getItem(){return 'e'.repeat(32);}},
    fetch(url,options){
      assert.equal(url,'/presence');
      return new Promise((resolve,reject)=>requests.push({body:JSON.parse(options.body),reject,
        reply:(count,revision)=>resolve({ok:true,json:async()=>({count,revision})})}));
    },
    setInterval(fn,ms){timers.set(ms,fn);return ms;},
    setTimeout(fn,ms){timers.set(ms,fn);return ms;},
    clearInterval:id=>timers.delete(id),clearTimeout:id=>timers.delete(id)
  };
  vm.runInNewContext(script,env);
  function emit(type){for(const fn of events[type]??[])fn({key:null});}
  const notify=(count,revision,stream=streams.at(-1))=>stream.presence({data:JSON.stringify({count,revision})});
  return {requests,streams,timers,emit,notify,badge,label,env};
}
(async()=>{
  assert.equal(fixture(false).requests.length,0);
  for(const acknowledged of [false,true]){
    const page=fixture();
    page.env.localStorage.getItem=()=>'f'.repeat(32);
    page.emit('storage');
    const [initial,leave,rejoin]=page.requests;
    assert.equal(leave.body.active,false);
    assert.equal(leave.body.tab,initial.body.tab);
    assert.notEqual(leave.body.tab,rejoin.body.tab);
    if(acknowledged)leave.reply(0,101);
    await settle();
    if(acknowledged)assert.ok(!page.timers.has(1000));
    else {
      page.timers.get(1000)();
      assert.deepEqual(page.requests[3].body,leave.body);
      page.requests[3].reply(0,100);
    }
    rejoin.reply(2,102);await settle();
    assert.equal(page.label.textContent,'2');
  }
  const {requests,streams,timers,emit,notify,badge,label}=fixture();
  assert.equal(requests.length,1);
  notify(2,101);
  assert.ok(badge.hidden);
  requests[0].reply(1,100);await settle();
  assert.equal(label.textContent,'2');
  timers.get(4000)();
  notify(1,103);
  requests[1].reply(3,102);await settle();
  assert.equal(label.textContent,'1');
  emit('pagehide');
  assert.equal(requests[2].body.active,false);
  assert.ok(badge.hidden);
  emit('pageshow');
  assert.notEqual(requests[3].body.tab,requests[2].body.tab);
  assert.equal(requests[3].body.device,requests[2].body.device);
  requests[3].reply(1,104);await settle();
  notify(99,106,streams[0]);
  assert.equal(label.textContent,'1');
  timers.get(4000)();
  requests[4].reject(Error('offline'));await settle();
  const expiry=[...timers.keys()].find(n=>n>10000 && n<=12000);
  timers.get(expiry)();
  assert.ok(badge.hidden);
  emit('online');
  requests[5].reply(2,105);await settle();
  assert.equal(label.textContent,'2');
  assert.ok(!badge.hidden);
  console.log('Presence push, late heartbeat, visibility, expiry and reconnect passed');
})().catch(err=>{console.error(err);process.exitCode=1;});
