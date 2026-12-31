// The rolling window can keep an outing after its opening frame has expired.
// Only offer a replay when the recorded day can actually be viewed.
function crewHistory(packet) {
  const items=[];
  if(!packet.people?.length || !packet.frames?.length)return items;
  const first=firstTick(packet),last=lastTick(packet);
  for(let i=packet.people.length-1;i>=0;i--){
    const p=packet.people[i];
    if(p.at<first)break;
    if(!p.lead || !crewTeamJobs[p.action] || p.at>last)continue;
    const partner=packet.people[i-1]?.at===p.at?packet.people[i-1]:packet.people[i+1];
    if(!partner || partner.kind===p.kind || partner.at!==p.at ||
       partner.action!==p.action || partner.seed!==p.seed || partner.lead)continue;
    items.push(p);
  }
  return items;
}

const updateCrewHistory=(()=>{
  const menu=byId("crewReview");
  if(!menu)return ()=>{};
  let rows,first,last,entries=new Map(),signature="";
  function draw(){
    const key=Array.from(entries.values(),p=>`${p.at}/${p.action}/${p.seed}`).join("|");
    if(key===signature)return;
    signature=key;
    menu.hidden=!entries.size;
    const header=new Option(`协作回看 · ${entries.size}`,"");
    header.disabled=true;
    menu.replaceChildren(header);
    for(const [id,p] of entries){
      menu.append(new Option(`${crewTeamJobs[p.action].title} · ${islandDate(p.at)}`,id));
    }
    menu.value="";
  }
  menu.onblur=draw;
  menu.onchange=()=>{
    const p=entries.get(menu.value);
    menu.value="";
    draw();
    if(!p)return;
    const event=data.events.find(([m,body])=>logTick(m)===p.at && body.startsWith("人物 · "));
    linkedResident=crewRoles.indexOf(p.kind);
    jumpToMinute(p.at/data.speed,{content:event?.[1]??outingTitle(p)},"main");
  };
  return (_minute,visible)=>{
    if(!visible || !data.frames?.length)return;
    const start=firstTick(data),end=lastTick(data);
    if(rows===data.people && start===first && end===last)return;
    rows=data.people;first=start;last=end;
    entries=new Map(crewHistory(data).map(p=>[String(p.at),p]));
    // Leave an open native picker in place during SSE updates.
    if(document.activeElement!==menu)draw();
  };
})();
