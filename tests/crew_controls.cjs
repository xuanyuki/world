// Run the actual island and playback scripts on a compact, synthetic archive.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const nodes = new Map();
function byId(id) {
  if (id === "dayNav" || id === "skyReview") return null;
  if (!nodes.has(id)) nodes.set(id, {textContent:"", hidden:true, setAttribute() {}});
  return nodes.get(id);
}
const days = [8, 12, 16, 20, 24];
const data = {
  start:0, speed:6, peopleFrom:0, mindFrom:0, servicesFrom:0, dailyFrames:true,
  habitat:{seed:214, builds:{}, history:[[14,{hut:14}]]},
  frames:days.map(k=>[k/6,0,0,0,0,0,4,1,0,56,0,50,4]),
  climate:days.map(k=>[k,8,70,3,1012,0,4,0,0,k===16?.6:0]),
  services:days.map(k=>[k,1,0,0,0,0,0,0]),
  decisions:days.map(k=>[k,0,0,3,3,80,90,55,12,7,11]),
  people:[], visits:[], events:[[2,"小镇 · 开市"], [2,"人物 · 一起系缆"]]
};
const cases = [
  [8,"pairNet","一起补网","渔网磨损"],
  [12,"pairRope","合力加固船缆","系缆需求"],
  [16,"pairSnow","合力清雪","小路积雪"]
];
for (const [at,action] of cases) {
  const pair = ["keeper","fisher"].map((kind,i)=>({
    kind, action, at, until:at+4, seed:at+20, need:43, gain:29,
    lead:i===Number(action!=="pairSnow"), cost:i?14:10
  }));
  data.people.push(...(at===12 ? pair.reverse() : pair));
}
// A solo intention becomes shared, another date retains the old solo schedule.
data.decisions[1].splice(2,3,7,3,14);
data.decisions[3].splice(1,4,1,0,6,3);
data.people.push({kind:"keeper", action:"inspect", at:20, until:24, seed:97});
const before = JSON.stringify(data);
const menu=byId("crewReview");
menu.replaceChildren=(...children)=>{menu.children=children};
menu.append=child=>menu.children.push(child);
const context = vm.createContext({
  data, skyNames:["晴"], matchMedia:()=>({matches:false}),
  islandCamera:{watch:(x,y)=>{context.focus=[x,y]}},
  document:{getElementById:byId, documentElement:{dataset:{}}},
  zoneStamp:()=>"", Option:class {constructor(label,value){this.label=label;this.value=value}}
});
for (const file of ["shore.js","biodiversity.js","scene.js","journal.js","realtime/controls.js","crew-history.js"]) {
  const source = fs.readFileSync(path.join(__dirname,"../web",file),"utf8");
  vm.runInContext(source,context,{filename:file});
}
const read = id=>byId(id).textContent;
for (const [at,action,title,need] of [...cases,...cases.slice().reverse()]) {
  for (const tick of [at+3,at,at+2]) {
    const state = context.islandState(data.frames[days.indexOf(at)],false,tick);
    assert.equal(state.life.outings.length,2);
    assert.ok(state.life.rooms.every(room=>room===null));
    assert.ok(!state.life.chat && !state.life.quiet);
    assert.equal(state.people.find(p=>p.kind==="keeper").home,Number(tick>=14));
    assert.equal(state.people.find(p=>p.kind==="fisher").home,0);
    const headline = `守塔人和渔民${title}`;
    assert.equal(context.activityTitle(null,state.people),headline);
    assert.equal(context.previousActivity(at+4).title,headline);
    assert.equal(context.previousActivity(at+4).at,at);
    assert.equal(context.islandDecision(tick).keeper.action,action);
    context.updatePeopleDecision(tick,true,state.life);
    assert.equal(menu.hidden,false);
    assert.match(read("keeperChoice"),/^守塔人 · /);
    assert.match(read("fisherChoice"),/^渔民 · /);
    assert.match(read("keeperCondition"),/^体力 80% → 70%/);
    assert.match(read("fisherCondition"),/^体力 90% → 76%/);
    const details = ["keeper","fisher"].map(role=>read(role+"Choice")+read(role+"Condition")).join(" ");
    assert.doesNotMatch(details,/undefined|NaN|休息|歇一歇|同类情形/);
    assert.equal(details.split(need+" 43% → 14%").length,2);
    assert.ok(!byId("keeperFollow").hidden && !byId("fisherFollow").hidden);
    context.state=state;
    vm.runInContext("islandView=state",context);
    for (const [id,role] of ["keeper","fisher"].entries()) {
      vm.runInContext(`watchedPerson=${id}`,context);
      const poses=context.residentPoses(56,20,null,.6,true);
      const pose=poses.find(p=>p.kind===role);
      assert.equal(pose.job,action);
      assert.deepEqual(context.focus,[pose.x,pose.y-6]);
      assert.ok(read(role+"Step"));
      assert.ok(read("watchStep").endsWith(read(role+"Step")));
      assert.ok(!read(role+"Choice").includes(read(role+"Step")));
    }
  }
}
const solo = context.islandState(data.frames[3]);
context.updatePeopleDecision(20,true,solo.life);
assert.equal(context.activityTitle(null,solo.people),"守塔人巡检");
assert.match(read("keeperCondition"),/同类情形下已选 7 次/);
assert.ok(solo.life.rooms[1]);
const csv=context.replayCSV();
const [header,...records]=csv.split("\r\n").map(row=>row.split(","));
assert.doesNotMatch(header.join(","),/CPU|内存|负载|磁盘|网卡/);
assert.equal(header[5],"树木");
for(const row of records){
  assert.equal(row.length,header.length);
  assert.deepEqual(row.slice(5,8),["4","1","晴"]);
}
for (const [,,title] of cases) assert.equal(csv.split(title).length,2);
assert.equal(JSON.stringify(data),before);
// Choosing one record should use the journal's full-day replay for the lead.
assert.deepEqual(menu.children.map(item=>item.value),["","16","12","8"]);
assert.equal(menu.children[0].disabled,true);
context.replayDates=(from,to,{cue,note,place,focus})=>{context.jumped={from,to,cue,note,place,focus}};
for (const [at,action,title] of cases) {
  const entry=menu.children.find(item=>item.value===String(at));
  assert.ok(entry.label.includes(context.islandDate(at)) && entry.label.includes(title));
  menu.value=entry.value;
  menu.onchange();
  assert.equal(menu.value,"");
  assert.deepEqual(context.jumped,{
    from:at/4,to:at/4,cue:at,note:at===12?"人物 · 一起系缆":`守塔人和渔民${title}`,
    place:"main",focus:true
  });
  assert.equal(vm.runInContext("linkedResident",context),Number(action!=="pairSnow"));
}
// The rolling view can begin after the opening while preserving both routes.
const clipped=data.frames[0].slice();
clipped[0]=10/data.speed;
context.data={...data,frames:[clipped,...data.frames.slice(1)]};
const partial=context.islandState(clipped);
assert.equal(partial.life.k,8);
assert.ok(partial.people.every(p=>p.life && p.action==="pairNet"));
assert.equal(partial.people.length,2);
assert.ok(partial.life.rooms.every(room=>room===null));
context.document.activeElement=menu;
context.updatePeopleDecision(10,true,partial.life);
assert.match(read("fisherCondition"),/渔网磨损 43% → 14%/);
assert.equal(menu.children.length,4);
context.document.activeElement=null;
menu.onblur();
assert.deepEqual(menu.children.map(item=>item.value),["","16","12"]);
context.data={...data,people:data.people.filter(p=>p.lead || p.action==="inspect")};
context.updatePeopleDecision(20,true,solo.life);
assert.ok(menu.hidden);
context.updatePeopleDecision(0,false);
assert.ok(byId("peopleDecision").hidden && byId("keeperFollow").hidden);
assert.equal(read("keeperChoice"),"");
console.log("Crew schedules, activity history, reverse seeking and CSV passed");
