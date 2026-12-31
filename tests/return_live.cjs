// Exercise the real button in strict mode, including its live packet handoff.
"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const packet=(...ticks)=>({start:0,last:ticks.at(-1)*10,speed:6,status:"running",day:1,
  days:[0],dailyFrames:true,frames:ticks.map(t=>[t/6]),events:[]});
const noop=()=>{};
function dashboard({live=true,url="http://localhost/",reduced=false}={}){
  const nodes=new Map();
  function node(id){
    if(["dayNav","skyReview","cueMarks"].includes(id))return null;
    if(!nodes.has(id))nodes.set(id,{style:{setProperty:noop},classList:{toggle:noop},append:noop,
      attrs:{},setAttribute(k,v){this.attrs[k]=v}});
    return nodes.get(id);
  }
  const location=new URL(url);
  const ctx=vm.createContext({live,data:packet(8640,8644,8646),location,URL,URLSearchParams,
    history:{replaceState:(_state,_title,next)=>{location.href=next.href}},
    matchMedia:q=>({matches:reduced && q.includes("prefers-reduced-motion")}),
    document:{getElementById:node,documentElement:{dataset:{}},createElement:()=>({}),addEventListener:noop},
    window:{addEventListener:noop},performance,AbortController,EventSource:class{
      addEventListener(){}
      close(){this.closed=true}
    },
    setTimeout:noop,clearTimeout:noop,setInterval:()=>1,clearInterval:noop,skyNames:[]});
  const run=code=>vm.runInContext(code,ctx);
  const load=file=>vm.runInContext('"use strict";\n'+fs.readFileSync(path.join(__dirname,"../web",file),"utf8"),ctx,{filename:file});
  for(const file of ["realtime/stats.js","journal.js","realtime/controls.js"])load(file);
  // Keep the timeline, status, playback, and stream handlers. Skip drawing and journal I/O.
  run("journal=paint=()=>{}; prepareIsland=f=>{islandView={minute:f[0]*data.speed,clock:f[0]*360}}");
  load("realtime/stream.js");
  return {ctx,node,run,latest:()=>node("latest").onclick()};
}

const {ctx,node,run,latest}=dashboard();
assert.equal(node("nowText").textContent,"连接中");
ctx.takePoints([[Date.now()/1000]],"SSE");
assert.equal(node("nowText").textContent,"实时");
const firstStream=run("source");
run("missed=true;updateStatus()");
assert.equal(node("nowText").textContent,"等待更新");
latest();
assert.ok(firstStream.closed && firstStream!==run("source"));
ctx.takePoints([[Date.now()/1000]],"轮询");
assert.equal(node("nowText").textContent,"实时");
node("range").value="1";
node("range").oninput();
assert.equal(node("status").textContent,"回看中");
assert.equal(node("nowText").textContent,"回到实时");
assert.equal(node("latest").attrs["data-mode"],"return");
assert.equal(node("span").textContent,"距最新 00:00:20");
assert.match(node("range").attrs["aria-valuetext"],/距最新 00:00:20/);
ctx.takePacket(packet(8644,8646,8648));
assert.equal(node("span").textContent,"距最新 00:00:40");
assert.equal(node("range").value,0);
latest();
assert.equal(node("status").textContent,"实时观测");
assert.equal(node("nowText").textContent,"实时");
assert.match(node("span").textContent,/^已观测 /);
assert.equal(node("range").value,2);
ctx.takePacket(packet(8644,8646,8648,8650));
assert.equal(node("range").value,3);
assert.equal(run("islandView.minute"),8650);

// An archived day can still be in transit when a new live frame arrives.
ctx.fetchData=()=>new Promise(()=>{});
ctx.location.search="?minute=1&note=test&follow=fisher&place=east";
run("linkedResident=1; jumpFromURL()");
const signal=run("reel.request.signal");
assert.equal(node("status").textContent,"读档中");
assert.equal(node("nowText").textContent,"回到实时");
const next=packet(8652,8654);
ctx.takePacket(next);
assert.notEqual(ctx.data,next);
latest();
assert.ok(signal.aborted);
assert.equal(ctx.data,next);
assert.ok(run("isNow() && !reel && !playing && !pendingPacket && linkedResident===-1"));
assert.equal(node("range").value,1);
assert.equal(ctx.location.search,"?place=east");

// Even a failed cross-volume read must keep the return action available.
run(`replayDates(0,0); replayFailure(reel,"未观测")`);
assert.equal(node("status").textContent,"读档失败");
assert.equal(node("nowText").textContent,"回到实时");
latest();
assert.ok(run("isNow() && !reel && !playing"));

for(const reduced of [false,true]){
  const page=dashboard({reduced});
  page.run("switchFreeze(true); replayDates(2160,2160)");
  assert.ok(page.run("frozen && playing"));
  assert.equal(page.node("span").textContent,"当天末帧");
  page.run("setPlaying(false);refreshFrame(true)");
  assert.equal(page.node("span").textContent,"当天末帧");
  assert.equal(page.node("status").textContent,"已暂停");
  assert.equal(page.node("nowText").textContent,"回到实时");
  page.latest();
  assert.ok(page.run("!frozen && !playing && isNow()"));
  assert.equal(page.run("moving"),!reduced);
}

// The pause control can also be used outside a dated replay.
run("switchFreeze(true); selectedLog={frame:currentFrame()[0]}");
assert.equal(node("nowText").textContent,"回到实时");
assert.equal(node("status").textContent,"画面定格");
latest();
assert.ok(run("!frozen && moving && loop!==null && selectedLog===null && isNow()"));

const archive=dashboard({live:false,url:"http://localhost/day/0"});
assert.equal(archive.node("nowText").textContent,"回到实时");
let destination;
archive.ctx.location.assign=target=>{destination=target};
archive.latest();
assert.equal(destination,"/");
const file=dashboard({live:false,url:"file:///replay.html"});
file.run("seek(0)");
assert.equal(file.node("span").textContent,"距末帧 00:01:00");
file.latest();
assert.equal(file.node("nowText").textContent,"末帧");
assert.ok(file.run("index===latestIndex() && !isNow()"));
console.log("Return to live from timeline, pending archive, still mode and offline replay passed");
