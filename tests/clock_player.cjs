// Run the player against an in-memory mixed volume without a browser or real save.
"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const noop=()=>{},nodes=new Map();
function element(){
  return {children:[],dataset:{},style:{setProperty:noop},classList:{toggle:noop},setAttribute:noop,
    append(item){this.children.push(item)},replaceChildren(...items){this.children=items}};
}
function node(id){
  if(["dayNav","skyReview","cueMarks"].includes(id))return null;
  if(!nodes.has(id))nodes.set(id,element());
  return nodes.get(id);
}
const days=[8,12,16],ticks=[8,10,12,13,14,15,16,17,18,19];
const data={start:0,speed:6,clockFrom:12,tidePhase:[0,0],days:[0,1],day:0,status:"completed",
  peopleFrom:0,mindFrom:0,servicesFrom:0,dailyFrames:true,dailyWeatherFrom:0,
  habitat:{seed:214,builds:{},history:[]},frames:ticks.map(k=>[k/6,0,0,0,0,0,4,1,k>=16?15:0,50,0,50,4]),
  climate:days.map(k=>[k,8,70,3,1012,0,4,0,0,0,0,0,0,6]),
  services:days.map(k=>[k,1,0,0,0,0,0,0]),decisions:days.map(k=>[k,k===12?3:0,0,3,3,80,90,55,12,7,11]),
  people:[{kind:"keeper",action:"lamp",at:12,until:16,seed:35}],routines:[[12,["lamp",66],["visit",72]]],
  visits:[[12,0,1,1,0,8]],events:[],vessels:[{at:13,until:15,seconds:22.5}],
  shows:[{kind:"solar",at:13,until:15,title:"日食"},{kind:"lunar",at:15,until:16,title:"月食"}]};
const ctx=vm.createContext({data,live:false,skyNames:["晴"],performance:{now:()=>0},matchMedia:()=>({matches:false}),
  document:{getElementById:node,createElement:element,documentElement:{dataset:{}},addEventListener:noop},
  setInterval:()=>1,clearInterval:noop,setTimeout:noop,clearTimeout:noop,Option:class{},
  observedHarbor:k=>[k,...Array(25).fill(0)],activePlace:"main",islandCamera:{},
  capture:(_scene,frame,_start,_phase,_speed,_wind,_habitat,view)=>{ctx.view=view;ctx.frame=frame}});
const run=code=>vm.runInContext(code,ctx);
for(const file of ["shore.js","biodiversity.js","scene.js","east-town-art.js","exchange-art.js","realtime/stats.js",
  "journal.js","realtime/controls.js","crew-history.js"]){
  vm.runInContext(fs.readFileSync(path.join(__dirname,"../web",file),"utf8"),ctx,{filename:file});
}
run('paintIsland=capture;markJournal=()=>{}');
const legacy={speed:6,start:0},fresh={...legacy,clockFrom:0};
for(const [packet,first] of [[legacy,8640],[fresh,5760],[data,5764]]){
  assert.equal(ctx.clockVolumeTick(1,packet),first);
  assert.equal(ctx.clockVolumeAt(first-1,packet),0);
  assert.equal(ctx.clockVolumeAt(first,packet),1);
  for(const k of [0,1,11.875,12,12.5,first,first+1])assert.equal(ctx.clockTickAt(ctx.clockElapsed(k,packet),packet),k);
}
assert.equal(ctx.clockHour(60,legacy),9);
assert.equal(ctx.clockTickSeconds(11),10);
assert.equal(ctx.clockTickSeconds(12),15);
assert.equal(run('seconds(13/6)'),135);
assert.equal(ctx.clockTide(11,42),42);
assert.ok(Math.abs(ctx.clockTide(12.5,0)-(57+39*Math.cos(2*Math.PI/118.12236)))<1e-9);
assert.deepEqual([12,13,14,15,16].map(k=>ctx.clockHour(k)),[0,6,12,18,0]);
assert.ok(ctx.climateAt(14).t>ctx.climateAt(12).t);
assert.deepEqual(Array.from(ctx.islandSkyHighlights(data),p=>p.k),[15,14]);
const saved=JSON.stringify(data);
ctx.dayPicker();
assert.equal(node("days").children[0].textContent,"实况 · 近24小时");
assert.match(node("days").children[1].textContent,/历史.*2.*卷.*1970-01-02/);
const state=k=>ctx.islandState(data.frames[ticks.indexOf(k)],false,k);
assert.equal(state(16).weather,2);
assert.equal(state(17).weather,15);
assert.equal(state(12).trip,null);
assert.ok(state(12).life.rooms.every(room=>room.task==="sleep"));
assert.equal(state(13).people.length,0);
assert.ok(state(13).life.rooms[0]);
assert.equal(state(13).life.rooms[1],null);
assert.equal(state(15).life.town.actors.length,0);
assert.equal(state(15).life.rooms[0],null);
assert.equal(state(15).life.rooms[1].task,"sleep");
assert.equal(state(15).people[0].action,"lamp");
assert.equal(ctx.crewHistory({...data,frames:data.frames.slice(0,5)}).some(p=>p.action==="lamp"),false);
ctx.changeRate(1);
ctx.replayDates(2,3,{focus:false});
ctx.advanceReplay(41500);
assert.equal(run("reel.tick"),12.1);
assert.equal(node("end").textContent,"1/01/04");
assert.match(node("replaySpeed").title,/每天 60 秒/);
ctx.advanceReplay(62500);
assert.equal(ctx.view.lightMinute,13.5);
assert.equal(ctx.view.skyMinute,13.5);
assert.equal(ctx.view.riverSeconds,142.5);
assert.equal(ctx.view.exchangeTick,13);
assert.equal(ctx.view.lifeSeconds,10);
assert.equal(ctx.view.passageProgress,1/3);
assert.equal(node("islandClock").textContent,"岛上 09:00:00");
ctx.advanceReplay(92500);
assert.equal(ctx.view.lifeSeconds,20);
assert.equal(ctx.view.trip,null);
assert.equal(ctx.view.show.kind,"lunar");
ctx.switchFreeze(true);
assert.equal(ctx.view.lightMinute,15);
assert.equal(ctx.view.skyMinute,15.5);
assert.equal(ctx.view.riverSeconds,165);
assert.equal(node("islandClock").textContent,"岛上 18:00:00");
ctx.switchFreeze(false);
ctx.replayDates(3,3,{focus:false});
assert.equal(node("end").textContent,"01:00");
ctx.advanceReplay(22500);
assert.equal(ctx.view.lightMinute,13.5);
assert.equal(ctx.view.exchangeTick,13);
assert.equal(ctx.view.show.kind,"solar");
ctx.setPlaying(false);
run("reel=null;pendingPacket=null;live=true;following=true;data.status='running';index=3;Date.now=()=>142500;refreshFrame()");
assert.equal(ctx.view.skyMinute,13.5);
assert.equal(ctx.view.exchangeTick,13);
run("Date.now=()=>300000;paint()");
assert.ok(ctx.view.lightMinute<14 && ctx.view.lightMinute>13.99);
run("live=false;data.status='completed'");
assert.equal(JSON.stringify(data),saved);
// A missing archive must skip to the physical opening of the next volume.
ctx.location={protocol:"https:"};
ctx.AbortController=AbortController;
ctx.fetchData=url=>{ctx.requested=url;return new Promise(()=>{})};
ctx.data={...data,day:2,days:[1],frames:[[11524/6]],observedThrough:11524};
ctx.replayDates(1440,1442,{focus:false});
assert.equal(run("reel.day"),1441);
assert.equal(ctx.requested,"/day/1.json");
console.log("Clock migration, mixed volumes, shifts, replay, tides and single-tick sky passed");
