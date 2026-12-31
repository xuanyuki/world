// Exercise the real decision panel and person replay on recorded bulletins.
"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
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
const read=id=>byId(id).textContent;
const menu=byId("crewReview");
const options=()=>menu.children.flatMap(group=>group.children??[]).map(option=>option.value);
const frame=k=>[k/6,0,0,0,0,0,4,1,0,56,0,50,4];
const activities=[
  [8,"prepRope","fisher","gale",42,"加固船缆","强阵风","实测强阵风 13.9 m/s"],
  [16,"prepNet","fisher","precip",63,"收起晾网","降水","未见降水"],
  [24,"prepSnow","keeper","snow",27,"备好雪铲和防滑砂","积雪增加","净增 0.1 cm"],
  [32,"prepShutter","keeper","gale",17,"合上防风板","强阵风","未见强阵风"]
];
const prep=([at,action,kind,risk,chance])=>({at,until:at+4,seed:at*13,action,kind,cost:10,
  prep:{at,forTick:at+4,risk,chance}});
const dates=Array.from({length:9},(_,i)=>8+4*i);
const data={
  start:0,speed:6,dailyWeatherFrom:0,peopleFrom:0,mindFrom:0,servicesFrom:0,dailyFrames:true,
  habitat:{seed:214,builds:{},history:[]},
  frames:[8,10,...dates.slice(1)].map(frame),
  climate:dates.map(k=>[k,8,70,3,1012,0,k===12?13.9:k===36?13.8:4,0,0,k===28?.2:k===32?.3:0]),
  services:dates.map(k=>[k,1,0,0,0,0,0,0]),
  decisions:dates.map(k=>[k,0,k===24?5:0,3,k===24?11:3,80,90,55,12,7,11]),
  people:activities.map(prep),meals:[[16,0,4]],visits:[],events:[[24/6,"天象 · 流星"]],
  forecast:{at:40,days:[{k:44,gale:99,snow:99,precip:99}]}
};
data.people.splice(2,0,{kind:"fisher",action:"fish",at:24,until:28,seed:88,stockBefore:4,haul:45,stockAfter:49});
const before=JSON.stringify(data);
const ctx=vm.createContext({
  data,skyNames:["晴"],matchMedia:()=>({matches:false}),zoneStamp:()=>"",
  live:true,isRunning:()=>true,performance:{now:()=>0},activePlace:"main",
  islandCamera:{watch:(x,y)=>{ctx.focus=[x,y]}},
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
  ctx.state=ctx.islandState(ctx.data.frames[i],false,tick);
  ctx.updatePeopleDecision(tick,true,ctx.state.life);
  run("islandView=state");
  return ctx.state;
}
for(const [k,action,role,risk,chance,task,label,result] of [...activities,...activities.slice().reverse()]){
  const id=Number(role==="fisher"),name=id?"渔民":"守塔人";
  const state=view(k+2),summary=read(role+"Condition");
  assert.equal(read(role+"Choice"),`${name} · ${task}`);
  assert.ok(summary.includes(ctx.islandDate(k+4)));
  assert.ok(summary.includes(`${label}概率 ${chance}%`));
  assert.ok(summary.includes(result),summary);
  assert.ok(summary.includes(id?"体力 90% → 80%":"体力 80% → 70%"));
  assert.doesNotMatch(summary,/NaN|99%|undefined|歇一歇/);
  assert.ok(!state.life.chat && !state.life.rooms[id]);
  assert.ok(ctx.activityTitle(null,state.people).includes(`${name}${task}`));
  assert.ok(ctx.previousActivity(k+4).title.includes(`${name}${task}`));
  run(`watchedPerson=${id}`);
  ctx.residentPoses(56,0,null,0,true);
  assert.equal(read("watchStep"),`${name} · 明日${label}概率 ${chance}%`);
  const pose=ctx.residentPoses(56,20,null,0,true).find(p=>p.kind===role);
  assert.equal(pose.job,action);
  assert.deepEqual(ctx.focus,[pose.x,pose.y-6]);
  assert.equal(read("watchStep"),`${name} · ${ctx.islandWorkStep(pose)}`);
  assert.ok(read(role+"Step"));
}
assert.deepEqual(options(),["prep/32","prep/24","prep/16","prep/8","24","meal/16"]);
assert.equal(menu.children[1].label,"天气准备");
assert.match(view(16).life.rooms[0].task,/fishMeal/);
assert.equal(view(24).people.length,2);
assert.match(read("fisherCondition"),/钓到鱼/);
const [columns,...rows]=ctx.replayCSV().split("\r\n").map(line=>line.split(","));
const a=columns.indexOf("天气准备");
assert.ok(a>0 && rows.every(row=>row.length===columns.length));
assert.deepEqual(rows[0].slice(a,a+6),["加固船缆","10",ctx.islandDate(12),"强阵风","42","次日实测强阵风 13.9 m/s"]);
assert.deepEqual(rows[1].slice(a,a+6),["","","","","",""]);
assert.equal(JSON.stringify(data),before);

// Equipment is attached to the next opening, including its actual gust.
// A clipped archive can start there, without retaining yesterday's people.
for(const [k,action] of activities){
  for(const tick of [k+4,k+7,k+5]){
    const {precaution,climate}=view(tick);
    assert.equal(precaution.action,action);
    assert.equal(precaution.prep.forTick,k+4);
    assert.equal(precaution.gust,climate.gust);
  }
  assert.equal(view(k+8).precaution,undefined);
  assert.equal(view(k+3).precaution,undefined);
}
const carriedPrep=Object.freeze({forTick:8640,action:"prepShutter"});
ctx.data={...data,day:1,carriedPrep,people:[],frames:[8640,8643,8644].map(frame),
  climate:[[8640,8,70,7,1012,0,14.2,0,0,0],[8644,8,70,3,1012,0,4,0,0,0]]};
for(const at of [8640,8643,8644,8641]){
  const {precaution:p}=view(at);
  if(at===8644)assert.equal(p,undefined);
  else assert.deepEqual([p.action,p.prep.forTick,p.gust],["prepShutter",8640,14.2]);
}
ctx.data={...ctx.data,climate:ctx.data.climate.slice(1)};
assert.equal(view(8643).precaution,undefined);
ctx.data={...data,day:2,people:[],frames:[8642,8644,17280].map(frame),
  climate:[[8640,8,70,7,1012,0,14.2,0,0,0],[8644,8,70,3,1012,0,4,0,0,0]],
  prepResults:[[8640,"prepShutter",14.2,80,85]]};
assert.equal(view(8642).precaution.action,"prepShutter");
assert.equal(view(8644).precaution,undefined);
ctx.data={...data,climate:data.climate.filter(r=>r[0]!==36)};
assert.equal(view(37).precaution,undefined);

// Read the server's settled change, including partial credit at a cap.
// The final date needs no subsequent weather row to prove its result.
const prepResults=[[12,"prepRope",13.9,4,0],[20,"prepNet",.2,12,9],
  [28,"prepSnow",.12,50,32],[36,"prepShutter",14.8,98,100]];
const settled={...data,prepResults,status:"completed",day:0,
  frames:[...data.frames.slice(0,-1),frame(39)],climate:data.climate.slice(0,-1).map(row=>{
    const r=row.slice();
    if(r[0]===20)r[5]=.2;
    if(r[0]===32)r[9]=.32;
    if(r[0]===36)r[6]=14.8;
    return r;
  })};
ctx.data=settled;
const snapshot=JSON.stringify(settled);
const effects=["系缆需求 4% → 0%","渔网磨损 12% → 9%","小路积雪 50% → 32%","体力 98% → 100%"];
for(const i of [0,1,2,3,1,0]){
  const [k,,role,,chance]=activities[i];
  view(k);
  const label=read(role+"Condition");
  assert.ok(label.includes(`概率 ${chance}%`),label);
  assert.ok(label.includes(effects[i]),label);
  assert.equal(ctx.precautionOutcome(k+4),prepResults[i]);
}
const [headers,...outcomes]=ctx.replayCSV().split("\r\n").map(line=>line.split(","));
assert.ok(outcomes.every(row=>row.length===headers.length));
assert.ok(outcomes.find(row=>row[headers.indexOf("天气准备")]==="合上防风板")[headers.indexOf("次日实测")].includes(effects[3]));
assert.equal(JSON.stringify(settled),snapshot);

// Distinguish a true miss, a capped effect, an absent reading, and a date
// still being observed. Do not infer a failure from a neighbouring date.
ctx.data={...data,prepResults:[[20,"prepNet",0,11,11],[36,"prepShutter",13.9,100,100]],
  climate:data.climate.map(row=>row[0]===36?[...row.slice(0,6),13.9,...row.slice(7)]:row)};
view(16);
assert.match(read("fisherCondition"),/未见降水.*未触发防护/);
view(32);
assert.match(read("keeperCondition"),/实测强阵风.*无需额外防护/);
view(24);
assert.match(read("keeperCondition"),/观测不完整.*未结算/);
assert.doesNotMatch(read("keeperCondition"),/未见|未触发|净增/);
ctx.data={...data,status:"running",prepResults:[],frames:data.frames.slice(0,-1)};
view(32);
assert.match(read("keeperCondition"),/待次日观测/);
assert.doesNotMatch(read("keeperCondition"),/未见|未触发|未结算/);
ctx.data={...data,minutes:[[240],[360]]};
view(24);
assert.doesNotMatch(read("keeperCondition"),/净增|未触发/);
ctx.data={...data,minutes:[[240],[300],[360]]};
view(24);
assert.match(read("keeperCondition"),/净增 0.1 cm/);

ctx.data=data;
run("watchedPerson=-1");
ctx.refreshFrame=()=>run("islandView=islandState(data.frames[index],false,reel.tick)");
ctx.toggleResident=id=>{ctx.follow=id};
ctx.replayDates=(from,to,options)=>{
  assert.equal(from,to);
  ctx.selected={...options,from,to};
  run("reel=selected");
  ctx.locateDay(ctx.selected,from,0,options.focus);
};
for(const [key,k,id,text] of [
  ["prep/24",24,0,"守塔人备好雪铲和防滑砂 · 明日积雪增加概率 27%"],
  ["24",24,1,"渔民垂钓 · 钓到鱼"],["meal/16",16,0,"守塔人煮鱼汤"],
  ["prep/16",16,1,"渔民收起晾网 · 明日降水概率 63%"]
]){
  menu.value=key;ctx.follow=null;menu.onchange();
  assert.equal(ctx.selected.tick,k);
  assert.equal(ctx.selected.note,text);
  assert.equal(ctx.selected.place,"main");
  assert.equal(ctx.follow,id);
}
// A journal cue near the end of a day starts at its opening and follows the
// fisher, even when the keeper made a precaution earlier that same day.
const ready="人物 · 明日积雪增加概率 27%，守塔人在屋前备好雪铲和防滑砂";
const full="人物 · 渔民满载而归，食物储备从 4% 回升到 56%";
ctx.data={...data,events:[...data.events,[24/6,ready],[27/6,full]],
  people:data.people.map(p=>p.action==="fish"?{...p,haul:52,stockAfter:56}:p)};
for(const [k,content,id] of [[24,ready,0],[27,full,1],[24,ready,0],[24,"天象 · 流星",null]]){
  ctx.follow=null;
  ctx.jumpToMinute(k/6,{content});
  assert.equal(ctx.selected.tick,24);
  assert.equal(ctx.selected.cue,k);
  assert.equal(ctx.selected.note,content);
  assert.equal(ctx.selected.place,"main");
  assert.equal(ctx.follow,id);
}
// Rendering a clipped opening can still follow a recorded job. Missing or
// unfinished target days must not be counted as missed forecasts.
ctx.data={...data,frames:data.frames.slice(1)};
assert.equal(view(10).life.outings[0].action,"prepRope");
assert.ok(!options().includes("prep/8"));
ctx.data={...data,frames:data.frames.filter(f=>f[0]*6<=28)};
view(24);
assert.doesNotMatch(read("keeperCondition"),/净增/);
ctx.data={...data,climate:data.climate.filter(row=>row[0]!==12)};
view(8);
assert.doesNotMatch(read("fisherCondition"),/实测|未见/);
ctx.data={...data,climate:data.climate.map(r=>r[0]===20?[...r.slice(0,5),.01,...r.slice(6)]:r)};
view(16);
assert.match(read("fisherCondition"),/次日观测到降水/);
const many=dates.map(k=>prep([k,...activities[0].slice(1)]));
assert.deepEqual(Array.from(ctx.crewHistory({...data,people:many,meals:[]}),p=>p.at),[40,36,32]);
console.log("Preparation panel, follow captions, daily observations and independent replay selections passed");
