// The final work ledger, day links and CSV must tell the same story.
"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const nodes=new Map();
function byId(id){
  if(["dayNav","skyReview","crewReview","cueMarks"].includes(id))return null;
  if(!nodes.has(id))nodes.set(id,{hidden:true,textContent:"",parentElement:{},setAttribute(){}});
  return nodes.get(id);
}
const read=id=>byId(id).textContent;
const days=[8,12,16,20,24,28,32,36,40];
const frame=k=>[k/6,0,0,0,0,0,4,1,0,56,0,50,4];
const data={
  start:0,speed:6,day:0,status:"completed",dailyFrames:true,peopleFrom:0,mindFrom:0,servicesFrom:0,catchFrom:8,
  habitat:{seed:214,builds:{}},frames:[8,10,...days.slice(1)].map(frame),
  climate:days.map(k=>[k,8,70,3,1012,k===12?.7:0,4,0,0,0]),
  services:days.map(k=>[k,1,0,0,0,0,0,0]),
  decisions:days.map(k=>[k,0,k===8?6:k===16?5:0,3,k===8?12:k===16?11:3,80,90,55,12,7,11]),
  people:[
    {at:8,until:12,kind:"fisher",action:"prepNet",seed:5,cost:19,prep:{at:8,forTick:12,risk:"precip",chance:46}},
    {at:16,until:20,kind:"fisher",action:"fish",seed:7,stockBefore:48,haul:30,stockAfter:78},
    {at:24,until:28,kind:"keeper",action:"prepSnow",seed:13,cost:10,prep:{at:24,forTick:28,risk:"snow",chance:20}},
    ...["keeper","fisher"].map((kind,id)=>({at:40,until:44,kind,action:"pairRope",seed:14,
      lead:id===1,need:43,gain:29,cost:id?14:10}))
  ],
  prepResults:[[12,"prepNet",.7,9,6]],meals:[[20,0,16]],
  visits:[[32,1,0,2,3,8],[36,0,1,1,1,13]],events:[[2,"天象 · 流星"]],
  routines:[
    [8,["read",91,"watch",31,29],["prepNet",71,"net",39,13]],
    [12,["shelter",88],["tea",98]],
    [16,["tea",88],["fish",72,"stores",48,78]],
    [20,["fishMeal",96],["nap",100]],
    [24,["prepSnow",70],["mend",99,"net",14,12]],
    [28,["nap",94],["tea",100]],
    [32,["host",77,"stores",32,44],["tea",97]],
    [36,["tea",84],["visit",85,"energy",81,85]],
    [40,["pairRope",70],["pairRope",76,"rope",66,14]]
  ]
};
const original=JSON.stringify(data);
const ctx=vm.createContext({data,live:false,skyNames:["晴"],matchMedia:()=>({matches:false}),
  URLSearchParams,location:{search:"",protocol:"file:"},zoneStamp:()=>"",performance:{now:()=>0},
  islandCamera:{view:{}},document:{getElementById:byId,documentElement:{dataset:{}}}});
const run=code=>vm.runInContext(code,ctx);
for(const file of ["shore.js","biodiversity.js","scene.js","journal.js","realtime/controls.js","crew-history.js","world-controls.js"]){
  vm.runInContext(fs.readFileSync(path.join(__dirname,"../web",file),"utf8"),ctx,{filename:file});
}
function view(k){
  const row=ctx.data.frames[ctx.islandRecordIndex(ctx.data.frames,k/6)];
  ctx.state=ctx.islandState(row,false,k);
  run("islandView=state");
  ctx.updatePeopleDecision(k,true,ctx.state.life);
}
// Bypass only the animation timer and drawing. Locate and follow the actual person.
ctx.paint=()=>{};
ctx.refreshFrame=()=>view(run("reel.tick"));
ctx.replayDates=(from,to,options)=>{
  assert.equal(from,to);
  assert.equal(options.place,"main");
  ctx.selected={from,to,...options};
  run("reel=selected");
  ctx.locateDay(ctx.selected,from,0,options.focus);
};
function follow(button,k,id){
  const el=byId(button);
  assert.ok(!el.hidden && el.textContent.includes(ctx.islandDate(k)),button);
  el.onclick();
  assert.equal(ctx.selected.tick,k);
  assert.equal(run("watchedPerson"),id);
  assert.equal(run("linkedResident"),-1);
  assert.equal(ctx.selected.note,undefined);
}
function inactive(...ids){
  for(const id of ids){
    assert.ok(byId(id).hidden,id);
    assert.equal(byId(id).onclick,null);
    assert.equal(read(id),"");
  }
}
view(10);
assert.match(read("keeperCondition"),/体力 80% → 91%.*瞭望需求 31% → 29%/);
assert.match(read("fisherCondition"),/体力 90% → 71%.*渔网磨损 39% → 13%.*降水概率 46%.*渔网磨损 9% → 6%/);
run("watchedPerson=1");
follow("fisherRelated",12,1);
assert.match(read("precautionEffect"),/昨日收起晾网.*降水 0.7.*渔网磨损 9% → 6%/);
inactive("keeperRelated","fisherRelated");
follow("precautionBack",8,1);
inactive("precautionBack");
assert.equal(read("precautionEffect"),"");
view(16);
assert.match(read("fisherCondition"),/体力 90% → 72%.*钓到鱼.*食物储备 48% → 78%/);
follow("fisherRelated",20,0);
assert.match(read("keeperCondition"),/体力 80% → 96%/);
assert.ok(read("keeperCondition").includes(ctx.islandDate(16)));
inactive("fisherRelated");
follow("keeperRelated",16,1);
view(24);
assert.match(read("keeperCondition"),/观测不完整.*未结算/);
follow("keeperRelated",28,0);
assert.match(read("precautionEffect"),/观测不完整.*未结算/);
view(32);
inactive("precautionBack","keeperRelated","fisherRelated");
assert.match(read("keeperCondition"),/体力 80% → 77%.*食物储备 32% → 44%.*接待/);
view(36);
assert.match(read("fisherCondition"),/体力 90% → 85%.*恢复 4 点体力.*往返/);
view(40);
assert.match(read("fisherCondition"),/系缆需求 66% → 14%.*协作减少 29 点/);
assert.doesNotMatch(read("keeperCondition"),/系缆需求/);

const [columns,...rows]=ctx.replayCSV().split("\r\n").map(row=>row.split(","));
assert.ok(rows.every(row=>row.length===columns.length));
const start=columns.indexOf("守塔人实际行动");
assert.ok(start>0);
assert.deepEqual(rows[1].slice(start,start+7),Array(7).fill(""));
function field(k,label){return rows[data.frames.findIndex(r=>r[0]===k/6)][columns.indexOf(label)]}
assert.match(field(12,"今日防护结果"),/渔网磨损 9% → 6%/);
assert.equal(field(12,"昨日准备"),"收起晾网");
assert.equal(field(16,"东湾镇转出粮食份数"),"0");
assert.equal(field(32,"东湾镇转出粮食份数"),"2");
assert.match(field(32,"守塔人实际行动"),/迎接镇民/);
assert.match(field(36,"渔民体力与结果"),/恢复 4 点体力/);
assert.equal(field(20,"鱼获来源岛历"),ctx.islandDate(16));
assert.equal(JSON.stringify(data),original);

// A cropped or unobserved day must never keep a stale button or act as a miss.
ctx.data={...data,frames:data.frames.filter(row=>![12,16].includes(row[0]*6))};
view(8);inactive("fisherRelated");
view(20);inactive("keeperRelated");
ctx.data={...data,status:"running",frames:data.frames.slice(0,3),prepResults:[]};
view(12);
assert.match(read("precautionEffect"),/等待今日观测结束/);
ctx.updatePeopleDecision(12,false,null);
inactive("precautionBack","keeperRelated","fisherRelated");
assert.ok(byId("precautionEffect").hidden);

// A sealed volume can lead into the current one only while online. The first
// observation of a new volume can also link back into a sealed predecessor.
ctx.data={...data,day:0,days:[0],observedThrough:8643,frames:[8636,8639].map(frame)};
assert.ok(!ctx.hasRelatedDate(8640));
ctx.location.protocol="http:";
assert.ok(ctx.hasRelatedDate(8640));
assert.ok(!ctx.hasRelatedDate(8644));
ctx.data={...data,day:1,days:[0],frames:[8640,8643].map(frame)};
assert.ok(ctx.hasRelatedDate(8636));
ctx.data={...ctx.data,days:[]};
assert.ok(!ctx.hasRelatedDate(8636));
ctx.data={...data,routines:undefined};
assert.doesNotMatch(ctx.replayCSV(),/实际行动|体力与结果|东湾镇转出粮食份数/);
console.log("Daily settlements, ferry debits, related dates, camera follow and result CSV passed");
