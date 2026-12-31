"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const source=name=>fs.readFileSync(path.join(__dirname,"../web",name+".js"),"utf8");
const noop=()=>{},nodes=new Map(),element=()=>({children:[],classList:{toggle:noop},setAttribute:noop,
  append(...items){this.children.push(...items)},replaceChildren(...items){this.children=items}});
function byId(id){
  if(id==="harborTrend")return null;
  if(!nodes.has(id))nodes.set(id,element());
  return nodes.get(id);
}
const harbor=[12,10,20,10,8,5,3,2,30,10,10,0,200,10,9,10,0,0,45,8,0,0,0,2,3,0];
const data={speed:6,start:0,clockFrom:12,tidePhase:[0,0],harborFrom:12,harbor:[harbor]};
const frame=[2,0,0,0,0,0,4,1,0,50,0],snapshot=JSON.stringify(data);
const c=new Proxy({globalAlpha:1},{get:(target,key)=>target[key]??noop});
const canvas={getContext:()=>c,setAttribute:noop};
let coast,sky,ferry,ship,changed;
const capture=(_,view)=>{coast=view};
const context=vm.createContext({data,URLSearchParams,location:{search:"?island=west"},scene:canvas,
  document:{createElement:element},byId,text:(id,value)=>byId(id).textContent=value,
  MutationObserver:class{constructor(cb){changed=cb}observe(){}},
  islandView:{minute:12,weather:2,tide:81,season:0},currentFrame:()=>frame,islandRecordIndex:()=>0,
  seasons:["春"],skyNames:["晴","云","雨"],islandCamera:{focus:noop},following:true,
  paintEastTown:capture,paintWestReef:capture,paintWeather:noop,paintStormSky:noop,
  paintVessels:options=>{ship=options},IslandExchange:{paint:(_,trip,tick)=>{ferry=tick}},
  paintBeacon:noop,shorePoints:{west:-256,east:972}});
const run=code=>vm.runInContext(code,context);
for(const name of ["shore","biodiversity","sky_art","scene","world-controls"])run(source(name));
assert.equal(context.islandMoment(2,100,6).clock,820); // extracted scene without player
const controls=source("realtime/controls"),stats=source("realtime/stats");
run(controls.slice(controls.indexOf("function clockIsNew"),controls.indexOf("function clockLabel")));
run(stats.slice(0,stats.indexOf("//")));
const label=k=>run(`hhmmss(islandMoment(${k}/6,0,6).clock)`);
assert.deepEqual([11,12,13,14,15,16].map(label),["08:11:00","00:00:00","06:00:00","12:00:00","18:00:00","00:00:00"]);
context.paintSkyArt=view=>{sky=view};
const draw=options=>context.paintIsland(canvas,frame,0,0,6,0,{seed:214,builds:{}},
  {harbor,still:true,replayTick:12,festival:null,...options});
for(const place of ["east","west"]){
  draw({place,lightMinute:13.0625,skyMinute:13.08,riverSeconds:135.94});
  assert.equal(coast.minute,13.0625);
  assert.equal(coast.hour,6.375);
  assert.equal(coast.riverSeconds,135.94);
  assert.equal(sky.minute,13.08);
  assert.equal(sky.night,false);
  draw({place,lightMinute:15,skyMinute:15.5,show:{kind:"lunar",at:15,until:16,strength:1}});
  assert.equal(sky.night,true);
  assert.equal(sky.minute,15.5);
  assert.ok(sky.discAlpha>.9);
  assert.equal(coast.riverSeconds,165);
}
draw({camera:{x:972,y:124,skyX:972,z:2},lightMinute:13.5,trip:[12,0,1,1,0,8],exchangeTick:13,
  vessels:[{kind:"liner",seed:1}],passageProgress:1/3});
assert.equal(coast.hour,9);
assert.equal(ferry,13);
assert.equal(ship.passageProgress,1/3);
assert.equal(ship.panorama,true);
const seen=(kind,at,k)=>context.visibleIslandAnimals([{kind,at,until:at+8}],k,context.clockHour(k),0,{rh:76,t:20},data).length;
assert.equal(seen("egret",13,14),1);
assert.equal(seen("egret",13,15),0);
assert.equal(seen("egret",13,17),0);
assert.equal(seen("firefly",15,16),1);
assert.equal(seen("firefly",15,17),0);
context.syncPlace();
assert.match(byId("season").textContent,/雨/);
assert.match(byId("placeBrief").textContent,/81%/);
context.islandView.tide=34;
changed();
assert.match(byId("placeBrief").textContent,/34%/);
assert.match(byId("isleFigures").children[2].children[1].textContent,/34%/);
context.islandView.tide=81;
context.syncPlace();
assert.match(byId("placeBrief").textContent,/81%/);
assert.equal(JSON.stringify(data),snapshot);
const clinic=run(source("clinic-art")+"\npaintTownClinic");
function palette(hour){
  const colors=[];
  clinic({fillRect(){colors.push(this.fillStyle)}},{clinic:1,hour,still:true});
  return colors;
}
assert.notDeepEqual(palette(0),palette(12));
assert.notDeepEqual(palette(6.125),palette(6.25));
delete data.clockFrom;
assert.equal(label(12),"08:12:00");
draw({place:"east",replayTick:12.5});
assert.equal(coast.hour,undefined);
assert.equal(coast.riverSeconds,125);
data.clockFrom=0;
assert.equal(label(0),"00:00:00");
console.log("Three-island clock, frozen sky, crossings, wildlife and tide readings passed");
