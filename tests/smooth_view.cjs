// Synthetic player fixture. The optional trace input only supplies receipt delays.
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
ctx.live=true;
data.status="running";
ctx.ms=0;
run('Date.now=()=>ms;performance.now=()=>ms;following=true');
const at=(k,age)=>ctx.ms=(ctx.clockElapsed(k)+age)*1000;
function receive(k,age){
  at(k,age);
  run(`index=${ticks.indexOf(k)};refreshFrame()`);
}
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} vs ${b}`);
function temperature(){
  const t=ctx.climateAt(ctx.view.skyMinute).t;
  close(ctx.view.climate.t,t);
  assert.equal(node('temperature').textContent,t.toFixed(1));
}
receive(10,5);
assert.equal(ctx.sceneTick(),10.5);
receive(12,4);
const snapshot=JSON.stringify(data);
receive(13,4);
const base=run('islandView.climate.t');
at(13,11.5);ctx.paint();
close(ctx.view.lightMinute,13.5);temperature();
assert.equal(ctx.view.lifeSeconds,10);
assert.equal(ctx.view.exchangeTick,13);
assert.equal(ctx.view.passageProgress,1/3);
assert.equal(ctx.view.riverSeconds,142.5);
assert.equal(node('islandClock').textContent,'岛上 09:00:00');
run('pulseAt=ms/1000;refreshFrame(true)');
assert.equal(run('whenSecond'),146);
assert.equal(run('seconds(data.frames[index][0])'),135);
receive(13,11.5);close(ctx.sceneTick(),13.5);
ctx.switchFreeze(true);at(13,13);ctx.paint(true);close(ctx.sceneTick(),13.5);temperature();
ctx.switchFreeze(false);assert.ok(ctx.sceneTick()>13.5);
const high=ctx.sceneTick();at(13,12);assert.equal(ctx.sceneTick(),high);
at(13,18.71);ctx.paint();temperature();
assert.match(node('islandClock').textContent,/11:52:/);
assert.ok(Math.abs(ctx.view.climate.t-ctx.climateAt(14).t)<.05);
assert.ok(ctx.view.climate.t>base+10);
assert.equal(run('islandView.climate.t'),base);
assert.equal(JSON.stringify(data),snapshot);
receive(14,4);temperature();
assert.equal(ctx.view.lightMinute,14);
receive(15,4);at(15,16);ctx.paint();
ctx.switchFreeze(true);close(ctx.view.skyMinute,15.8);temperature();
ctx.switchFreeze(false);at(15,400);ctx.paint();
assert.ok(ctx.sceneTick()>15.999 && ctx.sceneTick()<16);
assert.equal(ctx.view.show.kind,'lunar');assert.equal(ctx.frame[8],0);
assert.equal(run('islandView.minute'),15);
assert.equal(ctx.view.people[0].action,'lamp');
assert.equal(node('islandClock').textContent,'岛上 23:59:59');
run('document.hidden=true');receive(18,6);run('document.hidden=false;toggleMotion(true)');
close(ctx.sceneTick(),18.4);temperature();
run('moving=false;index=9;refreshFrame()');assert.equal(ctx.sceneTick(),19);
run('moving=true;following=false;index=3;refreshFrame()');assert.equal(ctx.sceneTick(),13);
run('reel={tick:13.75,offset:1.75,end:5,phase:0,wind:0,drift:0};paint()');temperature();
close(ctx.view.lightMinute,13.75);
run('reel=null;following=true;smallScreen.matches=true;liveSceneClock=null');
receive(13,7.5);temperature();close(ctx.sceneTick(),13.5);
const writes=node('temperature').children.length;
ctx.paint();ctx.paint(true);assert.equal(node('temperature').children.length,writes);
// Unknown and constant temperatures must survive the same rendering path.
const rows=data.climate;data.climate=[];receive(13,8);assert.equal(ctx.view.climate,null);
assert.equal(node('temperature').textContent,'');
data.climate=rows.map(r=>r.slice(0,13));receive(13,9);temperature();assert.equal(ctx.view.climate.t,8);
data.climate=rows;
// Simulate native receipt times at 20 or 8 Hz. No archive file is required.
function trace(delays,hz){
  run('liveSceneClock=null;islandView={minute:5761}');
  let worst=0,stalls=0,oldStalls=0,oldWorst=0,previous,old;
  for(let i=0;i<delays.length-1;i++){
    const k=5761+i;run(`islandView.minute=${k}`);
    for(let n=0;n/hz<15+delays[i+1]-delays[i];n++){
      const age=delays[i]+n/hz;at(k,age);
      const value=ctx.sceneTick(),raw=k+Math.min(.999999,age/15);
      assert.ok(value>=k && value<k+1 && (previous==null || value>=previous));
      if(previous!=null){
        if(value===previous)stalls++;
        if(raw===old)oldStalls++;
        worst=Math.max(worst,(value-previous)*15);
        oldWorst=Math.max(oldWorst,(raw-old)*15);
      }
      previous=value;old=raw;
    }
  }
  return {hz,stalls,oldStalls,worst,oldWorst};
}
const delays=process.argv[2]?fs.readFileSync(process.argv[2],"utf8").trim().split(/\r?\n/)
  .map(line=>JSON.parse(line)).filter(r=>r.clock!=null && r.tick>=r.clock).map(r=>r.late)
  :[4.7,4.2,4,4.1,4.9,4.2,4.1,4,4.5,4];
for(const hz of [20,8]){
  const stats=trace(delays,hz);
  console.log(stats);assert.equal(stats.stalls,0);assert.ok(stats.oldStalls>30*hz);
  assert.ok(stats.worst<1);
  trace([4,4,0,0,1,8,13,4,3,4],hz);
  trace([4,4,0,0],hz);
  assert.ok(run('liveSceneClock.lag')<=.5);
  trace([4,4,13,13],hz);
  assert.ok(run('liveSceneClock.rate')<=1.5);
  assert.ok(run('liveSceneClock.lag')<=7.5);
}
console.log('Smooth display, solar temperature and bounded native playback passed');
