const zoneStamp=s=>new Date((s+28800)*1000).toISOString().slice(0,19).replace("T"," ");
const hhmmss=s=>zoneStamp(s).slice(-8);
// Retain only the heartbeat timestamp for the live clock and connection status.
let pulseAt=null, transport="";
const isRunning=()=>live && (typeof pendingPacket!=="undefined" && pendingPacket || data).status==="running";
const isNow=()=>isRunning() && following;

function outlookIcon(name) {
  const ns="http://www.w3.org/2000/svg";
  const svg=document.createElementNS(ns,"svg"), path=document.createElementNS(ns,"path");
  svg.setAttribute("viewBox","0 0 24 24");
  svg.setAttribute("aria-hidden","true");
  const cloud="M6 15a4 4 0 1 1 .5-8A5.6 5.6 0 0 1 17 8a3.5 3.5 0 1 1 1 7Z";
  let d;
  if(name==="晴"){
    d="M16.5 12a4.5 4.5 0 1 1-9 0 4.5 4.5 0 1 1 9 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5";
    path.setAttribute("stroke","var(--gold)");
  }else if(/风|龙卷/.test(name)&&!name.includes("雪")){
    d="M3 8h9a3 3 0 1 0-3-3M2 12h17a2.5 2.5 0 1 0-2.5-2.5M5 16h9a2.5 2.5 0 1 1-2.5 2.5";
  }else if(/雾|霾|尘/.test(name))d="M5 6h14M2 10h12m3 0h5M5 14h15M3 18h5m3 0h6";
  else if(/雷/.test(name))d=cloud+"M13 13l-3 5h4l-3 4";
  else if(/雪/.test(name))d="M12 2v20M3.34 7l17.32 10M3.34 17 20.66 7M9 4l3 3 3-3M9 20l3-3 3 3M4 10l3.7-.5L7 6M17 18l-.7-3.5 3.7-.5M4 14l3.7.5L7 18M17 6l-.7 3.5 3.7.5";
  else if(/雹/.test(name))d=cloud+"M7 19h.5M12 21h.5M17 19h.5";
  else if(/雨/.test(name))d=cloud+"M8 18l-1 2m6-2-2 4m7-4-1 2";
  else{d=cloud;path.setAttribute("transform","translate(0 3)");}
  path.setAttribute("d",d);
  svg.append(path);
  return svg;
}

function renderDailyOutlook(p,minute) {
  // k is an absolute island tick. Never advance across a missing day.
  const first=Math.floor(minute/4)*4+4;
  const days=Array.from({length:7},(_,i)=>p.days.find(d=>d?.k===first+4*i));
  if(typeof skyNames==="undefined" || days.some(d=>!d || !Number.isInteger(d.weather) ||
      !skyNames[d.weather] || ![d.low,d.high,d.precip,d.gale,d.snow].every(Number.isFinite)))return false;

  const list=byId("outlookDays"), pad=n=>String(n).padStart(2,"0");
  const dates=days.map(({k})=>{
    const [year,month,day]=islandDateParts(k);
    return {year,day,label:`${pad(month)}月${pad(day)}日`};
  });
  const begin=dates[0], end=dates[6], endYear=begin.year===end.year?"":`${end.year}年`;
  text("outlookTime",`岛历 ${begin.year}年${begin.label} → ${endYear}${end.label}`);
  text("outlookMembers",`${p.members} 次推演`);
  const fields=[["precip","降水"],["gale","强阵风","阵风 ≥ 13.9 m/s"],["snow","积雪增加","积雪净增 ≥ 0.1 cm"]];
  days.forEach((day,i)=>{
    let item=list.children[i];
    if(!item){
      item=document.createElement("li");
      for(const cls of ["dayDate","daySky","dayTemp"]){
        const cell=document.createElement("span");
        cell.className=cls;
        item.append(cell);
      }
      for(const [,label,hint] of fields){
        const cell=document.createElement("span"), key=document.createElement("span");
        cell.className="dayChance";
        cell.title=hint?`${label}概率（${hint}）`:`${label}概率`;
        key.textContent=label;
        cell.append(key,document.createElement("b"));
        item.append(cell);
      }
      list.append(item);
    }
    const [date,sky,temp,...odds]=item.children, stamp=dates[i];
    date.className=stamp.day===1?"dayDate monthStart":"dayDate";
    date.textContent=stamp.label;
    date.title=`岛历 ${stamp.year}年${stamp.label}`;
    const name=skyNames[day.weather];
    if(!document.createElementNS)sky.textContent=name;
    else if(sky.textContent!==name){
      sky.replaceChildren();
      sky.append(outlookIcon(name));
      const label=document.createElement("span");
      label.textContent=name;
      sky.append(label);
    }
    temp.textContent=`${day.low.toFixed(1)} 至 ${day.high.toFixed(1)} °C`;
    fields.forEach(([field],j)=>{
      const value=`${day[field]}%`;
      odds[j].children[1].textContent=value;
      odds[j].style.setProperty("--chance",value);
    });
  });
  return true;
}

function renderOutlook(minute){
  const p=data.forecast, panel=byId("outlook");
  panel.hidden=!(p && p.at<=minute && minute<p.fromTick);
  if(panel.hidden)return;
  const daily=Array.isArray(p.days);
  byId("outlookDaily").hidden=!daily;
  byId("outlookSummary").hidden=daily;
  text("outlookTitle",daily?"岛上七日天气预报":"岛上天气预报");
  if(daily){
    panel.hidden=!renderDailyOutlook(p,minute);
    return;
  }
  const endpoint=k=>{
    const [year,month,day]=islandDateParts(k);
    // Forecast ticks already count island minutes, independent of playback speed.
    const time=hhmmss(islandMoment(k,data.start).clock).slice(0,5);
    return {year,label:`${String(month).padStart(2,"0")}月${String(day).padStart(2,"0")}日 ${time}`};
  };
  const begin=endpoint(p.fromTick), end=endpoint(p.until);
  const endYear=begin.year===end.year?"":`${end.year}年`;
  text("outlookTime",`岛历 ${begin.year}年${begin.label} → ${endYear}${end.label}`);
  text("outlookMembers",`${p.members} 次推演`);
  for(const [id,value] of [["outlookPrecip",p.precip],["outlookGale",p.gale],["outlookSnow",p.snow]]){
    const field=byId(id);
    field.textContent=`${value}%`;
    field.style.setProperty("--chance",field.textContent);
  }
  text("outlookTemp",`${p.low.toFixed(1)} 至 ${p.high.toFixed(1)} °C`);
}
