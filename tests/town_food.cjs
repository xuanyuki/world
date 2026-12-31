"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const nodes=new Map();
function element(){
  return {children:[],dataset:{},classList:{toggle(){}},setAttribute(){},contains(){return false},
    querySelectorAll(){return []},append(...items){this.children.push(...items)},replaceChildren(...items){this.children=items}};
}
function byId(id){
  if(["dayNav","skyReview","cueMarks"].includes(id))return null;
  if(!nodes.has(id))nodes.set(id,element());
  return nodes.get(id);
}
const harbor=(k,food,trade)=>[k,10,20,10,8,5,3,2,30,10,10,0,food,10,9,10,trade,0,45,8,0,0,0,2,3,0];
const data={
  speed:6,start:0,harborFrom:0,catchFrom:4,servicesFrom:0,
  harbor:[harbor(0,200,0),harbor(4,205,3),harbor(8,212,0),harbor(12,221,0),harbor(16,230,0)],
  frames:[0,4,8,12,16].map(k=>[k/6,0,0,0,0,0,4,1,0,56,0,50,4]),
  services:[0,4,8,12,16].map(k=>[k,1,0,0,0,0,0,0]),
  routines:[[4,["visit",75,"stores",42,48],["tea",87]],
    [8,["host",64,"stores",70,82],["fish",51,"stores",48,70]],
    [12,["nap",82],["visit",56,"energy",52,56]]],
  visits:[[0,0,1,0,3,8],[4,0,1,0,0,8],[8,1,0,2,3,8],[12,0,1,1,1,8]]
};
const ctx=vm.createContext({
  data,URLSearchParams,location:{search:"?island=east"},islandCamera:{focus(){}},
  matchMedia:()=>({matches:false}),skyNames:["晴"],live:true,isRunning:()=>true,
  document:{getElementById:byId,documentElement:{dataset:{}},createElement:element}
});
const run=source=>vm.runInContext(source,ctx);
for(const file of ["journal.js","realtime/controls.js","world-controls.js"]){
  vm.runInContext(fs.readFileSync(path.join(__dirname,"../web",file),"utf8"),ctx,{filename:file});
}
const trend=()=>byId("harborTrend").innerHTML;
function view(minute){
  ctx.tick=minute;
  run(`islandView={minute:tick,season:0,services:observedTownDay(data.services,tick),
    trip:observedTownDay(data.visits,tick)};syncPlace()`);
  return Object.fromEntries(byId("isleFigures").children.map(row=>row.children.map(cell=>cell.textContent)));
}
const snapshot=JSON.stringify(data);
assert.equal(view(4)["流通"],"外售 3 份 · 转给灯塔岛 1 份");
assert.equal(view(5)["用粮"],"食用 10 份 · 损耗 0 份");
assert.equal(view(10)["流通"],"无对外交易 · 转给灯塔岛 2 份");
assert.equal(view(8)["粮仓"],"212 份 · 可供 21 天");
assert.match(trend(),/存粮212份[^"]*转给灯塔岛2份/);
assert.match(trend(),/ht-gap">—<\/span>/);
assert.match(view(12)["流通"],/转给灯塔岛 0 份/);
assert.match(view(16)["流通"],/转给灯塔岛 缺测/);
assert.match(trend(),/转给灯塔岛缺测/);
assert.doesNotMatch(view(0)["流通"],/灯塔岛/);
assert.doesNotMatch(trend(),/转出|转给灯塔岛/);
assert.equal(JSON.stringify(data),snapshot);

// A late correction to an already visible day must invalidate both caches.
view(16);
data.routines.push([16,["tea",80],["fish",65,"stores",40,52]]);
assert.match(view(16)["流通"],/转给灯塔岛 0 份/);
assert.doesNotMatch(trend(),/转给灯塔岛缺测/);
data.routines.at(-1)[1]=["visit",60,"stores",52,53];
assert.match(view(16)["流通"],/转给灯塔岛 缺测/);
assert.match(trend(),/转给灯塔岛缺测/);
delete data.catchFrom;
delete data.routines;
assert.doesNotMatch(view(16)["流通"],/灯塔岛/);
assert.doesNotMatch(trend(),/转出|转给灯塔岛/);
// A mixed volume keeps the place strip when seeking before the first port.
// The requested town returns automatically once a port record exists again.
data.harborFrom=4;
view(0);
assert.equal(byId("places").hidden,false);
assert.equal(byId("placeBrief").textContent,"这段记录只有灯塔岛");
assert.equal(run("activePlace"),"main");
view(4);
assert.equal(run("activePlace"),"east");
assert.notEqual(byId("placeBrief").textContent,"这段记录只有灯塔岛");
data.harbor=[];
view(0);
assert.equal(byId("places").hidden,true);
console.log("东湾镇用粮、外贸和跨岛补给独立结算，粮仓趋势与历史兼容检查通过");
