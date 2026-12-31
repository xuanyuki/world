// Meals are settled by the server after the day's ferry and work roster.
function fishMealAt(k){
  const rows=data.meals;
  if(!rows?.length)return;
  const row=rows[islandRecordIndex(rows,k)];
  if(row?.[0]===k)return crewRoles[row[1]];
}

function crewShift(p,packet){
  if(!clockIsNew(p.at,packet))return 0;
  return p.action==="lamp"?3:p.action==="sleep"?0:1;
}

function crewReviewNote(k,note){
  if(!note || k%4!==0)return false;
  if(note===fishMealTitle(fishMealAt(k)))return true;
  if(data.routines?.length){
    const day=data.routines[islandRecordIndex(data.routines,k)];
    if(day?.[0]===k && crewRoles.some((_,id)=>routineReview(data,day,id)?.title===note))return true;
  }
  return islandActivities(k).some(p=>(recordedFishing(p) || weatherPreparation(p) || crewTeamJobs[p.action]) && outingTitle(p)===note);
}

// Read the settled roster. A ferry, joint job or precaution may have
// replaced a resident's first choice, including a proposed rest day.
const ordinaryJobs=new Set(["inspect","look","lamp","sweep","net","moor"]);
function routineReview(packet,day,id){
  const at=day[0],action=day[id+1]?.[0],kind=crewRoles[id];
  let title,section,key=action;
  if(action==="visit" || action==="host"){
    const visits=packet.visits??[],trip=visits[islandRecordIndex(visits,at)];
    if(trip?.[0]!==at || tripDuty(trip,id)!==(action==="host"?"host":"traveler"))return;
    title=action==="host"?`${tripRoles[id]}到栈桥迎接镇民`:tripTitle(trip);
    if(action==="visit")key=`visit/${trip[4]}`;
    section="跨岛往来";
  }else if(ordinaryJobs.has(action)){
    const people=packet.people??[],i=islandPeopleIndex(people,at);
    const matches=p=>p?.at===at && p.kind===kind && p.action===action;
    if(!matches(people[i]) && !matches(people[i+1]))return;
    title=outingTitle({action,kind});
    section="日常工作";
  }else if(action==="greet"){
    if(id!==0 || day[2]?.[0]!=="greet")return;
    title=outingTitle({action,kind});
    section="岛上生活";
  }else if(action!=="fishMeal" && Object.hasOwn(cabinLabels,action)){
    title=tripRoles[id]+cabinLabels[action];
    section="岛上生活";
  }else return;
  return {at,kind,action,title,section,key};
}

function recentRoutines(packet,first,available){
  const days=packet.routines??[],seen=new Set();
  const groups={"日常工作":[],"岛上生活":[],"跨岛往来":[]};
  for(let i=days.length-1;i>=0;i--){
    const day=days[i],at=day[0];
    if(at<first)break;
    for(let id=0;id<2;id++){
      if(seen.has(day[id+1]?.[0]))continue;
      const entry=routineReview(packet,day,id);
      if(!entry || seen.has(entry.key) || !available(at) || !available(at+crewShift(entry,packet)))continue;
      groups[entry.section].push(entry);
      seen.add(entry.key);
    }
  }
  return Object.values(groups).flat();
}

// The rolling window can keep an outing after its opening frame has expired.
// Only offer a replay when the recorded day can actually be viewed.
function crewHistory(packet) {
  const pairs=[],caught=[],empty=[],soups=[],prepared=[],counts=new Map();
  if(!packet.frames?.length)return [];
  const first=firstTick(packet),last=lastTick(packet);
  const available=at=>{
    if(at<first || at>last)return false;
    const i=islandRecordIndex(packet.frames,at/packet.speed);
    return i>=0 && frameTick(i,packet)===at;
  };
  const people=packet.people??[];
  for(let i=people.length-1;i>=0;i--){
    const p=people[i];
    if(p.at<first)break;
    if(weatherPreparation(p)){
      const count=counts.get(p.action)??0;
      if(count<3 && available(p.at)){
        prepared.push(p);
        counts.set(p.action,count+1);
      }
      continue;
    }
    if(recordedFishing(p)){
      const group=p.haul?caught:empty;
      if(group.length<3 && available(p.at))group.push(p);
      continue;
    }
    if(!p.lead || !crewTeamJobs[p.action] || !available(p.at))continue;
    const partner=people[i-1]?.at===p.at?people[i-1]:people[i+1];
    if(!partner || partner.kind===p.kind || partner.at!==p.at ||
       partner.action!==p.action || partner.seed!==p.seed || partner.lead)continue;
    pairs.push(p);
  }
  const meals=packet.meals??[];
  for(let i=meals.length-1;i>=0 && soups.length<3;i--){
    const [at,id]=meals[i];
    if(at<first)break;
    if(crewRoles[id] && available(at))soups.push({at,kind:crewRoles[id],action:"fishMeal"});
  }
  return [...prepared,...caught,...empty,...soups,...pairs,...recentRoutines(packet,first,available)]
    .filter(p=>available(p.at+crewShift(p,packet)));
}

const updateCrewHistory=(()=>{
  const menu=byId("crewReview");
  if(!menu)return ()=>{};
  let rows,meals,routines,visits,first,last,entries=new Map(),signature="";
  function draw(){
    const key=Array.from(entries.values(),p=>`${p.at}/${p.action}/${p.kind}/${p.haul}/${p.stockBefore}/${p.prep?.chance}/${p.title}`).join("|");
    if(key===signature)return;
    signature=key;
    menu.hidden=!entries.size;
    const grouped=Array.from(entries.values()).some(p=>!crewTeamJobs[p.action]);
    const header=new Option(`${grouped?"人物":"协作"}回看 · ${entries.size}`,"");
    header.disabled=true;
    menu.replaceChildren(header);
    let group;
    for(const [id,p] of entries){
      const pair=crewTeamJobs[p.action],soup=p.action==="fishMeal",prep=weatherPreparation(p);
      const title=p.title??(prep?prep.task:pair?pair.title:soup?fishMealTitle(p.kind):fishingResult(p));
      const section=p.section??(prep?"天气准备":pair?"双人协作":soup?"煮鱼汤":p.haul?"垂钓有收获":"垂钓空竿");
      if(grouped && group?.label!==section){
        group=document.createElement("optgroup");
        group.label=section;
        menu.append(group);
      }
      (group??menu).append(new Option(`${title} · ${islandDate(p.at)}`,id));
    }
    menu.value="";
  }
  menu.onblur=draw;
  menu.onchange=()=>{
    const p=entries.get(menu.value);
    menu.value="";
    draw();
    if(!p)return;
    const event=crewTeamJobs[p.action] && data.events.find(([m,body])=>logTick(m)===p.at && body.startsWith("人物 · "));
    const title=p.title??(p.action==="fishMeal"?fishMealTitle(p.kind):outingTitle(p));
    linkedResident=crewRoles.indexOf(p.kind);
    // Keep the actual journal key at midnight while opening on the active shift.
    const offset=crewShift(p,data);
    if(offset)return replayDates(dayOf(p.at),dayOf(p.at),{cue:p.at,note:event?.[1]??title,place:"main",offset});
    jumpToMinute(p.at/data.speed,{content:event?.[1]??title},"main");
  };
  return (_minute,visible)=>{
    if(!visible || !data.frames?.length)return;
    const start=firstTick(data),end=lastTick(data);
    if(rows===data.people && meals===data.meals && routines===data.routines && visits===data.visits &&
       start===first && end===last)return;
    rows=data.people;meals=data.meals;routines=data.routines;visits=data.visits;first=start;last=end;
    entries=new Map(crewHistory(data).map(p=>[p.section?`routine/${p.at}/${crewRoles.indexOf(p.kind)}`:
      weatherPreparation(p)?`prep/${p.at}`:
      p.action==="fishMeal"?`meal/${p.at}`:String(p.at),p]));
    // Leave an open native picker in place during SSE updates.
    if(document.activeElement!==menu)draw();
  };
})();
