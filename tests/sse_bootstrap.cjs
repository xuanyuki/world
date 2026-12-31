"use strict";
// A replay or a polling response must never become the baseline for a stream ID.
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const {join}=require("node:path");
const vm=require("node:vm");
const script=readFileSync(join(__dirname,"../web/realtime/stream.js"),"utf8");
const noop=()=>{};
const id=n=>String(n).repeat(24);
const packet=last=>({start:1,last,status:"running",dailyFrames:true,samples:1,minutes:[[1]],frames:[[last]]});
const update=(base,last)=>({base,set:{last},lists:{frames:[0,1,[[last]]]}});
function fixture(snapshot){
  const streams=[],requests=[],timeouts=new Map(),replay=packet(10);
  let pending=packet(20);
  const ctx={data:pending,location:{protocol:"file:"},window:{addEventListener:noop},
    document:{hidden:false,getElementById:key=>key==="viewUpdate"?{dataset:{snapshot}}:null,addEventListener:noop},
    journal:noop,refreshFrame:noop,toggleMotion:noop,updateStatus:noop,isRunning:()=>true,
    jumpFromURL(){ctx.data=replay;},dateHome:()=>pending,
    holdLivePacket(next){if(next.last>=pending.last)pending=next;return true;},
    setTimeout(fn,ms){timeouts.set(ms,fn);return ms;},clearTimeout:ms=>timeouts.delete(ms),
    setInterval:()=>1,clearInterval:noop,AbortController,following:false,pulseAt:null,transport:null,missed:false,
    fetch(url,options){requests.push({url,signal:options.signal});return new Promise(()=>{});},
    EventSource:class {
      constructor(url){this.url=url;streams.push(this);}
      addEventListener(k,fn){this[k]=fn;}
      send(type,value,lastEventId){this[type]({data:JSON.stringify(value),lastEventId});}
      close(){this.closed=true;}
    }
  };
  vm.runInNewContext('"use strict";\n'+script,ctx);
  return {ctx,streams,timeouts,requests,replay};
}
const path="/events?delta=1";
assert.equal(fixture().streams[0].url,path);
assert.equal(fixture("malformed").streams[0].url,path);
const {ctx,streams,timeouts,requests,replay}=fixture(id(1));
const first=streams[0];
assert.equal(first.url,path+"&base="+id(1));
first.send("delta",update(20,30),id(2));
assert.equal(ctx.data,replay);
assert.equal(ctx.dateHome().last,30);
assert.equal(ctx.dateHome().frames[0][0],20);
ctx.takePacket(packet(40)); // Poll caught up with a later frame while SSE was down.
ctx.connect();
const second=streams[1];
assert.ok(first.closed);
assert.equal(second.url,path+"&base="+id(2));
first.send("archive",packet(99),id(9));
second.send("delta",update(30,50),id(3));
assert.equal(ctx.dateHome().last,50);
assert.equal(ctx.dateHome().frames[0][0],20);
second.send("delta",update(45,60),id(4));
assert.ok(second.closed);
assert.equal(ctx.dateHome().last,50);
assert.equal(requests[0].url,"/live.json");
timeouts.get(1000)();
const recovery=streams[2];
assert.equal(recovery.url,path+"&base=");
recovery.send("archive",packet(60),id(5));
recovery.send("pulse",[[Date.now()/1000]]);
assert.ok(requests[0].signal.aborted);
assert.equal(ctx.transport,"SSE");
recovery.send("delta",update(60,70),id(6));
assert.equal(ctx.dateHome().frames[0][0],60);
assert.equal(ctx.dateHome().last,70);
assert.equal(ctx.data,replay);
ctx.connect();
assert.equal(streams[3].url,path+"&base="+id(6));
console.log("SSE bootstrap, replay, reconnect, polling and baseline recovery passed");
