// Replay the final assignments, even when both residents worked on one date.
"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
function element(){
  return {children:[],hidden:true,textContent:"",setAttribute(){},
    append(item){this.children.push(item)},replaceChildren(...items){this.children=items}};
}
const nodes=new Map();
function byId(id){
  if(["dayNav","skyReview","cueMarks"].includes(id))return null;
  if(!nodes.has(id))nodes.set(id,element());
  return nodes.get(id);
}
const menu=byId("crewReview");
const options=()=>menu.children.slice(1).flatMap(group=>group.children);
const choices=()=>options().map(item=>item.value);
const jobs=[["look","tea"],["inspect","moor"],["sweep","net"],["lamp","sleep"],
  ["read","mend"],["meal","nap"],["porch","tea"],["shelter","shelter"],
  ["greet","greet"],["visit","tea"],["read","visit"],["nap","host"],["visit","tea"]];
const dates=jobs.map((_,i)=>i*4);
const frame=k=>[k/6,0,0,0,0,0,4,1,0,56,0,50,4];
const data={start:0,speed:6,peopleFrom:0,mindFrom:0,servicesFrom:0,dailyFrames:true,
  habitat:{seed:214,builds:{},history:[]},frames:dates.map(frame),
  climate:dates.map(k=>[k,8,70,3,1012,0,4,0,0,0]),
  services:dates.map(k=>[k,1,0,0,0,0,0,0]),
  decisions:dates.map(k=>[k,0,0,3,3,80,90,55,12,7,11]),
  people:[],meals:[],routines:jobs.map(([a,b],i)=>[dates[i],[a,66],[b,72]]),
  visits:[[36,0,1,0,0,8],[40,0,1,1,1,8],[44,1,0,2,3,9],[48,0,1,0,0,6]],
  events:dates.map(k=>[k/6,"天象 · 流星"])};
for(const [i,codes] of [[0,[2,0]],[1,[1,7]],[2,[4,6]],[3,[3,0]]]){
  for(const [id,code] of codes.entries()){
    if(!code)continue;
    data.decisions[i][1+id]=code;
    data.people.push({at:i*4,until:i*4+4,seed:177,kind:id?"fisher":"keeper",action:jobs[i][id]});
  }
}
const saved=JSON.stringify(data);
const ctx=vm.createContext({
  data,skyNames:["晴"],matchMedia:()=>({matches:false}),zoneStamp:()=>"",
  live:true,isRunning:()=>true,performance:{now:()=>0},islandCamera:{},activePlace:"main",
  document:{getElementById:byId,documentElement:{dataset:{}},createElement:element},
  Option:class {constructor(label,value){this.label=label;this.value=value}}
});
const run=code=>vm.runInContext(code,ctx);
for(const file of ["shore.js","biodiversity.js","scene.js","journal.js","realtime/controls.js","crew-history.js"]){
  vm.runInContext(fs.readFileSync(path.join(__dirname,"../web",file),"utf8"),ctx,{filename:file});
}
function update(){run("updateCrewHistory(0,true)")}
ctx.refreshFrame=()=>run("islandView=islandState(data.frames[index],false,reel.tick)");
ctx.toggleResident=id=>{ctx.follow=id};
ctx.replayDates=(from,to,opts)=>{
  assert.equal(from,to);
  ctx.selected={...opts,from,to};
  run("reel=selected");
  ctx.locateDay(ctx.selected,from,0,opts.focus);
};
update();
assert.deepEqual(menu.children.slice(1).map(g=>g.label),["日常工作","岛上生活","跨岛往来"]);
assert.deepEqual(choices(),[
  "12/0","8/0","8/1","4/0","4/1","0/0",
  "48/1","44/0","40/0","32/0","28/0","24/0","20/0","16/1","12/1",
  "48/0","44/1","40/1"
].map(value=>`routine/${value}`));
for(const {value,label} of options()){
  const [,at,id]=value.split("/").map(Number);
  assert.ok(label.includes(ctx.islandDate(at)));
  ctx.follow=null;
  menu.value=value;
  menu.onchange();
  assert.equal(ctx.follow,id);
  assert.equal(ctx.selected.tick,at);
  assert.equal(ctx.selected.place,"main");
  assert.ok(label.startsWith(ctx.selected.note+" · "));
  assert.ok(ctx.crewReviewNote(at,ctx.selected.note));
  assert.ok(!ctx.crewReviewNote(at,ctx.selected.note+"?"));
}
assert.equal(JSON.stringify(data),saved);
assert.ok(!ctx.crewReviewNote(4,"守塔人瞭望"));
assert.ok(!ctx.crewReviewNote(36,"渔民乘船到东湾镇探亲"));
// Do not change an open native picker on a streaming update. Fall back to
// the next observed instance if the latest entry has no departure sample.
ctx.document.activeElement=menu;
ctx.data={...data,frames:data.frames.slice(1,-1)};
update();
assert.ok(choices().includes("routine/0/0"));
ctx.document.activeElement=null;
menu.onblur();
assert.ok(!choices().includes("routine/0/0"));
assert.ok(!choices().includes("routine/48/0"));
assert.ok(choices().includes("routine/36/0"));
ctx.data={...data,visits:[],people:[]};
update();
assert.deepEqual(menu.children.slice(1).map(g=>g.label),["岛上生活"]);
ctx.data={...data,routines:[[4,["prepSnow",80],["fish",77]],[8,["pairNet",81],["pairNet",70]],
  [12,["fishMeal",80],["greet",91]],[16,["unknown",90],["visit",89]]]};
update();
assert.ok(menu.hidden);
ctx.data=data;update();
ctx.data={...data,routines:undefined};update();
assert.ok(menu.hidden);
console.log("Final work, leisure, meeting, ferry and reception history, role following and rolling updates passed");
