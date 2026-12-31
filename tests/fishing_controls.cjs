"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");

const nodes=new Map();
function element(){
  return {children:[],hidden:true,textContent:"",setAttribute(){},
    append(item){this.children.push(item)},replaceChildren(...items){this.children=items}};
}
function byId(id){
  if(["dayNav","skyReview","cueMarks"].includes(id))return null;
  if(!nodes.has(id))nodes.set(id,element());
  return nodes.get(id);
}
const read=id=>byId(id).textContent;
const menu=byId("crewReview");
const choices=()=>menu.children.flatMap(group=>group.children??[]).map(option=>option.value);
function rod(at,haul,stockBefore){
  const row={at,until:at+4,seed:at*13,action:"fish",kind:"fisher"};
  if(haul!=null)Object.assign(row,{haul,stockBefore,stockAfter:Math.min(100,stockBefore+haul)});
  return row;
}
const dates=[8,12,16,20,24,28];
const frame=k=>[k/6,0,0,0,0,0,4,1,0,56,0,50,4];
const data={
  start:-3600,speed:6,peopleFrom:0,mindFrom:0,servicesFrom:0,catchFrom:12,dailyFrames:true,
  habitat:{seed:214,builds:{},history:[]},
  frames:[8,12,15,16,18,20,24,28].map(frame),
  climate:dates.map(k=>[k,8,70,3,1012,0,4,0,0,0]),
  services:dates.map(k=>[k,1,0,0,0,0,0,0]),
  decisions:dates.map(k=>[k,0,k===24?0:5,3,k===24?3:10,80,90,55,12,7,11]),
  people:[rod(8),rod(12,45,75),rod(16,0,56),rod(20,36,40),rod(28,36,100)],
  meals:[[16,0,12],[24,1,20]],visits:[],
  events:[[2,"小镇 · 当日开市"],[15/6,"人物 · 渔民归来"],[16/6,"天象 · 流星"]]
};
const before=JSON.stringify(data);
const ctx=vm.createContext({
  data,skyNames:["晴"],matchMedia:()=>({matches:false}),zoneStamp:()=>"",
  live:true,isRunning:()=>true,performance:{now:()=>0},islandCamera:{},activePlace:"main",
  document:{getElementById:byId,documentElement:{dataset:{}},createElement:element},
  Option:class {constructor(label,value){this.label=label;this.value=value}}
});
const run=code=>vm.runInContext(code,ctx);
for(const file of ["shore.js","biodiversity.js","scene.js","journal.js","realtime/controls.js","crew-history.js"]){
  const code=fs.readFileSync(path.join(__dirname,"../web",file),"utf8");
  vm.runInContext('"use strict";\n'+code,ctx,{filename:file});
}
function view(tick){
  const i=ctx.islandRecordIndex(ctx.data.frames,tick/6);
  const state=ctx.islandState(ctx.data.frames[i],false,tick);
  ctx.updatePeopleDecision(tick,true,state.life);
  return state;
}
for(const tick of [16,19,24,28,20,12,8,24,16]){
  const state=view(tick);
  const condition=read("fisherCondition");
  if(tick<12){
    assert.equal(ctx.outingTitle(state.people[0]),"渔民垂钓");
    assert.match(condition,/食物储备 88%/);
    assert.doesNotMatch(condition,/空竿|钓到鱼|→/);
  }else if(tick===12)assert.match(condition,/钓到鱼 · 食物储备 75% → 100%/);
  else if(tick===20)assert.match(condition,/钓到鱼 · 食物储备 40% → 76%/);
  else if(tick===28)assert.match(condition,/钓到鱼，储备已满 · 食物储备 100% → 100%/);
  else{
    const id=Number(tick===24),role=id?"fisher":"keeper";
    assert.equal(state.life.cook,role);
    assert.equal(state.life.rooms[id].task,"fishMeal");
    assert.ok(!state.life.chat);
    assert.ok(state.life.rooms[1-id]?.task!=="meal");
    assert.match(read(role+"Choice"),/准备鱼汤/);
    assert.ok(read(role+"Condition").includes(ctx.islandDate(id?20:12)));
    assert.equal(ctx.cabinStep(state.life.rooms[id],10),"在灶边煮鱼汤");
    assert.equal(ctx.cabinStep(state.life.rooms[id],30),"盛起热鱼汤");
    if(!id)assert.match(condition,/空竿 · 食物储备 56% → 56%/);
  }
}
assert.equal(ctx.previousActivity(20).title,"渔民垂钓 · 空竿、守塔人煮鱼汤");
assert.equal(ctx.previousActivity(28).title,"渔民煮鱼汤");
assert.deepEqual(choices(),["28","20","12","16","meal/24","meal/16"]);
assert.equal(menu.children[0].label,"人物回看 · 6");
const [header,...rows]=ctx.replayCSV().split("\r\n").map(line=>line.split(","));
assert.ok(rows.every(row=>row.length===header.length));
assert.deepEqual(rows[0].slice(-5),["","","","",""]);
assert.deepEqual(rows[1].slice(-5),["钓到鱼","75","100","",""]);
assert.deepEqual(rows[2].slice(-5),["","","","",""]);
assert.deepEqual(rows[3].slice(-5),["空竿","56","56","守塔人",ctx.islandDate(12)]);
assert.deepEqual(rows[4].slice(-5),["","","","",""]);
assert.deepEqual(rows[5].slice(-5),["钓到鱼","40","76","",""]);
assert.deepEqual(rows[7].slice(-5),["钓到鱼，储备已满","100","100","",""]);
assert.equal(JSON.stringify(data),before);

// Keep the actual journal dispatcher and locateDay, including cue selection.
ctx.refreshFrame=()=>run("islandView=islandState(data.frames[index],false,reel.tick)");
ctx.toggleResident=id=>{ctx.follow=id};
ctx.replayDates=(from,to,options)=>{
  assert.equal(from,to);
  ctx.selected={...options,from,to};
  run("reel=selected");
  ctx.locateDay(ctx.selected,from,0,options.focus);
};
for(const [key,tick,id,title] of [
  ["12",12,1,"渔民垂钓 · 钓到鱼"],["16",16,1,"渔民垂钓 · 空竿"],
  ["meal/16",16,0,"守塔人煮鱼汤"],["meal/24",24,1,"渔民煮鱼汤"]
]){
  menu.value=key;ctx.follow=null;menu.onchange();
  const r=ctx.selected;
  assert.equal(r.from,tick/4);
  assert.equal(r.tick,tick);
  assert.equal(r.note,title);
  assert.equal(r.place,"main");
  assert.equal(ctx.follow,id);
}
ctx.jumpToMinute(16/6,{content:"天象 · 流星"},"main");
assert.equal(ctx.selected.note,"天象 · 流星");
ctx.jumpToMinute(16/6,{content:"渔民垂钓 · 钓到鱼"},"main");
assert.equal(ctx.selected.note,"天象 · 流星");
ctx.seek=(...args)=>{ctx.seekArgs=args};
byId("latest").onclick();
assert.deepEqual(ctx.seekArgs,[data.frames.length-1,false,true]);

// SSE can replace just the meal ledger while the menu is open.
ctx.document.activeElement=menu;
ctx.data={...data,meals:data.meals.slice(0,1)};
view(16);
assert.ok(choices().includes("meal/24"));
ctx.document.activeElement=null;menu.onblur();
assert.ok(!choices().includes("meal/24"));
ctx.data={...data,frames:data.frames.filter(f=>f[0]>=3)};
const clipped=view(18);
assert.ok(clipped.people[0].life);
assert.equal(clipped.life.rooms[0].task,"fishMeal");
assert.deepEqual(choices(),["28","20","meal/24"]);
const ticks=Array.from({length:10},(_,i)=>4*i);
const recent=ctx.crewHistory({...data,frames:ticks.map(frame),meals:[],
  people:ticks.map((at,i)=>rod(at,i%2?30:0,20))});
assert.deepEqual(Array.from(recent,p=>p.at),[36,28,20,32,24,16]);
console.log("Fishing decisions, meal provenance, replay selection, live return and CSV passed");
