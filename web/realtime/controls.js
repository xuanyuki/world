const byId = id => document.getElementById(id);
const text = (id, value) => byId(id).textContent = value;
const scene = byId("isle"), range = byId("range"), play = byId("play");
const seasons = ["春", "夏", "秋", "冬"];
const flakeNames = ["", "小雪粒", "飘雪", "鹅毛大雪", "冰针", "雪霰", "风卷雪"];
const animalNames = {crab:"螃蟹", otter:"水獭", dolphin:"海豚", turtle:"海龟", whale:"鲸",
  butterfly:"蝴蝶", firefly:"萤火虫", egret:"白鹭", seal:"海豹", sparrow:"麻雀", dove:"斑鸠"};
const buildNames = {flag:"风旗", boat:"帆船", hut:"第二间木屋", buoy:"浮标"};
const windBands = [.3,1.6,3.4,5.5,8,10.8,13.9,17.2,20.8,24.5,28.5,32.7,37,41.5,46.2,51,56.1];
const windGrade = speed => windBands.findLastIndex(min => speed >= min) + 1;
const rainBands = [[0,7],[.35,8],[2.5,9],[6,10],[14,11],[22,31],[34,28]];
const snowBands = [[0,4],[1,18],[3.5,19],[8,20],[15,33],[24,34]];
function precipitationGrade(weather, rate) {
  if (!rate) return "";
  if (weather===16 || weather===17) return skyNames[weather];
  const bands = [4,18,19,20,21,32,33,34].includes(weather) ? snowBands : rainBands;
  return skyNames[bands.findLast(([min]) => rate >= min)[1]];
}
// speed is the encoding scale for frames/events. Preserve their identifiers
// across a clock migration. Archive volumes still cover 24 wall-clock hours.
function clockIsNew(k,packet=data){
  return Number.isFinite(packet.clockFrom) && k>=packet.clockFrom;
}
function clockTickSeconds(k,packet=data){
  return clockIsNew(k,packet)?15:60/(packet.speed||6);
}
function clockElapsed(k,packet=data){
  const from=packet.clockFrom,legacy=60/(packet.speed||6);
  return clockIsNew(k,packet)?from*legacy+(k-from)*15:k*legacy;
}
function clockTickAt(elapsed,packet=data){
  const from=packet.clockFrom,legacy=60/(packet.speed||6);
  return Number.isFinite(from) && elapsed>=from*legacy ? from+(elapsed-from*legacy)/15 : elapsed/legacy;
}
function clockHour(k,packet=data){
  return clockIsNew(k,packet)?(k%4)*6:(packet.start/3600+8+k/60)%24;
}
function clockTide(k,fallback,packet=data){
  if(!clockIsNew(k,packet) || !packet.tidePhase)return fallback;
  const [a,b]=packet.tidePhase,arc=(k-packet.clockFrom)*Math.PI;
  // The two semidiurnal components slip by two cycles per lunar month.
  return 50+39*Math.sin(a+arc*(1-4/islandSynodicTicks))+7*Math.sin(b+arc);
}
function clockVolumeAt(k,packet=data){return Math.floor(clockElapsed(k,packet)/86400)}
function clockVolumeTick(volume,packet=data){return clockTickAt(volume*86400,packet)}
function clockLabel(k){
  return clockIsNew(k)?span(Math.floor((k%4)*21600)):hhmmss(Math.floor(data.start)+Math.floor(k*60));
}
const seconds = m => Math.round(clockElapsed(m*(data.speed||6)));
const stamp = m => zoneStamp(data.start + seconds(m));
const labelAt = m => stamp(m).slice(5).replace("-","/");
const fileStamp = m => stamp(m).replace(/\D/g,"");
const latestIndex = () => data.frames.length - 1;
const pad = n => String(n).padStart(2, "0");
const span = s => `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
let index = latestIndex(), following = true, playing = false, missed = false;
let moving = !matchMedia("(prefers-reduced-motion: reduce)").matches;
let phase = 0, windPhase = 0, played = 0, loop = null;
let reel=null, pendingPacket=null, frozen=false;
let preferredTheme;
try{preferredTheme=localStorage.getItem("tide.theme")}catch{}
document.documentElement.dataset.mode = ["light","dark"].includes(preferredTheme)
  ? preferredTheme : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
byId("theme").onclick = () => {
  const root = document.documentElement;
  root.dataset.mode = root.dataset.mode === "dark" ? "light" : "dark";
  try{localStorage.setItem("tide.theme",root.dataset.mode)}catch{}
};
if(typeof window!=="undefined")window.addEventListener?.("storage",event=>{
  if(event.key==="tide.theme" && ["light","dark"].includes(event.newValue))
    document.documentElement.dataset.mode=event.newValue;
});
function currentFrame() {
  const f=data.frames[index];
  if(!islandView || islandView.minute!==frameTick(index) || islandView.weather==null || islandView.weather===f[8])return f;
  const view=f.slice();view[8]=islandView.weather;
  return view;
}
function solarTemperature(at,amp){
  const h=clockHour(at);
  const s=Math.max(0,Math.sin((h-6)*Math.PI/12));
  const heat=h>=6 && h<12 ? 2*s*s-1 : Math.cos(Math.PI*((h+12)%24)/18);
  return amp*(s*s-.25+.5*heat);
}
function climateAt(minute) {
  const rows = data.climate;
  const row = rows?.[islandRecordIndex(rows, minute)];
  if (!row) return null;
  const [k,startTemp,rh,wind,pressure,rate,gust,hail,flake,base,ds=0,ice0=0,di=0,amp=0] = row;
  const origin=amp?solarTemperature(k,amp):0;
  const t=amp ? startTemp+(solarTemperature(minute,amp)-origin) : startTemp;
  const amount=(start,change,limit)=>Math.min(limit,Math.max(0,Number((start+(minute-k)*change).toFixed(5))));
  const snow=amount(base,ds,30), ice=amount(ice0,di,1);
  const direction=islandWind(minute,data.habitat?.seed??0,wind);
  const change=(snow===30 && ds>0 || snow===0 && ds<0)?0:ds;
  // The model rounds each rate to 0.00001 cm/min. Dry settling and the
  // background loss of branch ice alone do not produce liquid drops.
  const settling=Math.min(base*.0007,.003), halfUnit=.00001/2;
  const snowMelt=snow>0 && change<0 && (t>0 || -change>settling+halfUnit+Number.EPSILON);
  const iceMelt=ice>0 && di<0 && (t>0 || di<-.0002);
  return {k,t,amp,startTemp,origin,rh,wind,pressure,rate,gust,hail,flake,snow,ice,direction,ds:change,
    thaw:snowMelt || iceMelt};
}
// Packet rows are chronological. A rollover can put two snapshots at one tick.
function islandRecordIndex(rows, minute) {
  let hi = rows.length - 1;
  if (hi < 0 || rows[hi][0] <= minute) return hi;
  let lo = -1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    if (rows[mid][0] <= minute) lo = mid;
    else hi = mid;
  }
  return lo;
}
function habitatAt(minute) {
  const habitat = data.habitat;
  if (!habitat) return;
  const history = habitat.history;
  const snapshot = history?.[islandRecordIndex(history, minute)]?.[1] ?? habitat.builds;
  const builds = Object.fromEntries(Object.entries(snapshot).filter(([,at]) => at <= minute));
  return {seed:habitat.seed, builds};
}
// Events use encoded tick IDs. Compare rounded ticks, including every tie.
function islandRemovalEvent(at, matches) {
  const {events, speed} = data;
  let lo = 0, hi = events.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (Math.round(events[mid][0] * speed) < at) lo = mid + 1;
    else hi = mid;
  }
  for (let i = lo; i < events.length && Math.round(events[i][0] * speed) === at; i++) {
    if (matches(events[i][1])) return true;
  }
  return false;
}
function recentRemovals(minute, habitat) {
  const history = data.habitat?.history;
  if (!history?.length) return [];
  const last = islandRecordIndex(history, minute);
  if (last < 0 || minute - history[last][0] >= 10) return [];
  const removed = new Map();
  for (let i=last; i>=0; i--) {
    const [at, after] = history[i];
    if (minute - at >= 10) break;
    const before = i ? history[i-1][1] : data.habitat.builds;
    for (const [key, builtAt] of Object.entries(before)) {
      if (builtAt < at && !(key in after) && !(key in habitat.builds) && !removed.has(key)) {
        if(key==="boat" && islandRemovalEvent(at,n=>n==="小帆船驶离海湾"))continue;
        const lowered=key==="flag" && islandRemovalEvent(at,n=>n.includes("守塔人将它取下"));
        removed.set(key, lowered?{key,at,lowered:true}:{key,at});
      }
    }
  }
  return [...removed.values()];
}
// A date can have both a keeper and a fisher. Search only once per sample.
function islandPeopleIndex(records, minute) {
  let lo=0, hi=records.length;
  while(lo<hi){
    const mid=(lo+hi)>>>1;
    if(records[mid].at<minute)lo=mid+1;
    else hi=mid;
  }
  return lo;
}
function islandActivities(minute,trip) {
  const rows=data.people;
  if(!rows?.length || minute<data.peopleFrom)return [];
  const first=islandPeopleIndex(rows,minute-minute%4);
  let end=first;
  while(end<rows.length && rows[end].at<=minute && minute<rows[end].until)end++;
  let active=rows.slice(first,end);
  if(trip)active=active.filter(p=>{
    const who=Number(p.kind==="fisher");
    return who!==trip[3] && !(trip[2]===0 && who===(trip[5]&1));
  });
  if(!(minute>=data.mindFrom) || !active.length)return active;
  // Construction can occur at departure or halfway through a trip. Both
  // routes meet at the same work site at 20 s, so the return can change.
  const hill=habitatAt(minute)?.builds.hut!=null;
  return active.map(p=>({...p,home:hill && p.kind==="keeper" ? 1 : 0}));
}
const decisionActions=["rest","inspect","look","lamp","sweep","fish","net","moor"];
const decisionReasons=[
  "天气不适合出门","夜间留在屋里","先恢复体力","趁空闲歇一歇",
  "到林边看看海面","在背风处观察海况","灯塔需要检修","趁风平检查塔身",
  "小路上积了雪","趁早晚鱼群活跃","趁潮位较高下竿","给家里添些鱼",
  "网眼有磨损","潮水高，系紧小船","确认小船系牢","趁夜色晴朗查看塔灯"
];
const crewTeamJobs={
  pairNet:{title:"一起补网",tasks:["帮忙撑网","修补网眼"],need:"渔网磨损"},
  pairRope:{title:"合力加固船缆",tasks:["帮忙牵缆","系稳小船"],need:"系缆需求"},
  pairSnow:{title:"合力清雪",tasks:["铲雪开路","清扫路面"],need:"小路积雪"}
};
const prepJobs={
  prepRope:{kind:"fisher",task:"加固船缆",risk:"gale"},
  prepNet:{kind:"fisher",task:"收起晾网",risk:"precip"},
  prepSnow:{kind:"keeper",task:"备好雪铲和防滑砂",risk:"snow"},
  prepShutter:{kind:"keeper",task:"合上防风板",risk:"gale"}
};
const prepRisks={gale:"强阵风",precip:"降水",snow:"积雪增加"};
function weatherPreparation(p){
  const job=prepJobs[p.action],b=p.prep;
  if(job && job.kind===p.kind && b?.risk===job.risk && b.at===p.at && b.forTick===p.at+4 &&
     Number.isInteger(b.chance) && b.chance>=0 && b.chance<=100)return job;
}
function preparedYesterday(minute,climate){
  const k=minute-minute%4;
  if(climate?.k!==k)return;
  // A volume can start with a pending precaution from the previous one.
  // At the far edge of the rolling window a second rollover can remove
  // both the departure and its carry marker while retaining the result.
  const action=data.carriedPrep?.forTick===k?data.carriedPrep.action:precautionOutcome(k)?.[1];
  if(action)return {action,prep:{forTick:k},gust:climate.gust};
  const people=data.people;
  if(!people?.length)return;
  for(let i=islandPeopleIndex(people,k-4);i<people.length && people[i].at===k-4;i++){
    if(weatherPreparation(people[i]))return {...people[i],gust:climate.gust};
  }
}
function prepForecast(b){
  return `${prepRisks[b.risk]}概率 ${b.chance}%`;
}
// A past outing keeps its original forecast. Verify it only against that
// date's own observations, never the current bulletin or a nearby day.
function hasDateEnd(k){
  if(clockIsNew(k) || k%6!==4 || !data.minutes?.length)return true;
  const minute=(k+2)/6;
  const pos=islandRecordIndex(data.minutes,data.start+60*(minute+1)-.005);
  return pos>=0 && data.minutes[pos][0]>=data.start+60*minute-.005;
}
const accountLabels={energy:"体力",stores:"食物储备",road:"小路积雪",tower:"巡检需求",
  net:"渔网磨损",rope:"系缆需求",watch:"瞭望需求"};
function accountChange(key,before,after){
  return accountLabels[key] && Number.isFinite(before) && Number.isFinite(after) ?
    `${accountLabels[key]} ${before}% → ${after}%`:"";
}
function precautionOutcome(k){
  const results=data.prepResults;
  if(!results?.length)return;
  const row=results[islandRecordIndex(results,k)];
  return row?.[0]===k?row:undefined;
}
function outcomeSummary(row){
  const [,action,value,before,after]=row;
  const what={prepRope:"rope",prepNet:"net",prepShutter:"energy",prepSnow:"road"}[action];
  let observed,hit;
  if(action==="prepSnow"){
    hit=value>=.1;
    observed=hit?`积雪净增 ${Number(value.toFixed(2))} cm`:"积雪净增不足 0.1 cm";
  }else if(action==="prepNet"){
    hit=value>0;
    observed=hit?`观测到降水 ${value} mm/h`:"未见降水";
  }else{
    hit=value>=13.9;
    observed=hit?`实测强阵风 ${value} m/s`:`未见强阵风，阵风 ${value} m/s`;
  }
  const effect=!hit?"未触发防护":before===after?"无需额外防护":accountChange(what,before,after);
  return `${observed} · ${effect}`;
}
function prepObservation(b){
  const rows=data.climate,k=b.forTick;
  if(data.prepResults){
    const result=precautionOutcome(k);
    if(result && prepJobs[result[1]]?.risk===b.risk)return "次日"+outcomeSummary(result);
    if(lastTick(data)<k+3)return data.status==="completed" && k>=clockVolumeTick(data.day+1)
      ?"结果记录在下一卷":"待次日观测";
    return "次日观测不完整，未结算";
  }
  if(!rows?.length || !data.frames?.length || lastTick(data)<k)return "";
  const i=islandRecordIndex(rows,k),day=rows[i],next=rows[i+1];
  if(day?.[0]!==k)return "";
  // The next opening records the settled snow depth. A missing date or a
  // live partial reading cannot establish a net change or rule out rain.
  const complete=next?.[0]===k+4 && lastTick(data)>=k+4 && hasDateEnd(k);
  if(b.risk==="snow"){
    if(!complete || !Number.isFinite(day[9]) || !Number.isFinite(next[9]))return "";
    const gain=Number((next[9]-day[9]).toFixed(5));
    return gain>=.1?`次日积雪净增 ${Number(gain.toFixed(2))} cm`:"次日积雪净增不足 0.1 cm";
  }
  if(b.risk==="precip" && Number.isFinite(day[5])){
    return day[5]>0?"次日观测到降水":complete?"次日未见降水":"";
  }
  if(b.risk==="gale" && Number.isFinite(day[6])){
    return day[6]>=13.9?`次日实测强阵风 ${day[6]} m/s`:complete?"次日未见强阵风":"";
  }
  return "";
}
// A missing catch is an older record. Zero means the fisher returned empty.
function recordedFishing(p){
  return p.kind==="fisher" && p.action==="fish" && Number.isInteger(p.haul) && p.haul>=0 &&
    Number.isInteger(p.stockBefore) && p.stockBefore>=0 && p.stockBefore<=100 &&
    p.stockAfter===Math.min(100,p.stockBefore+p.haul);
}
function fishingResult(p){
  return !p.haul?"空竿":p.stockBefore===100?"钓到鱼，储备已满":"钓到鱼";
}
function islandDecision(minute, outings) {
  const rows=data.decisions;
  if(!(minute>=data.mindFrom) || !rows?.length)return null;
  const row=rows[islandRecordIndex(rows,minute)];
  if(!row || row.length!==11 || row[0]!==minute-minute%4)return null;
  const hill=habitatAt(minute)?.builds.hut!=null;
  // The original decision records intent. A later agreement can replace
  // even a rest day. Keep that day's settlement attached to its actual role.
  outings??=islandActivities(minute);
  function resident(i) {
    const id=row[i], action=decisionActions[id], energy=row[i+4], amount=row[i+6];
    const trip=outings.find(p=>p.kind===crewRoles[i-1]);
    if(trip && weatherPreparation(trip)){
      const b=trip.prep,forecast=`${islandDate(b.forTick)}预报，${prepForecast(b)}`;
      const change=`体力 ${energy}% → ${energy-trip.cost}%`;
      return {action:trip.action,energy,task:prepJobs[trip.action].task,
        load:[change,forecast,prepObservation(b)].filter(Boolean).join(" · ")};
    }
    if(trip && crewTeamJobs[trip.action]){
      const job=crewTeamJobs[trip.action];
      const change=`体力 ${energy}% → ${energy-trip.cost}%`;
      const result=`协作前后，${job.need} ${trip.need}% → ${trip.need-trip.gain}%`;
      return {action:trip.action,energy,task:job.tasks[i-1],load:trip.lead?`${change} · ${result}`:change};
    }
    const topic=[i===1?"巡检需求":"渔网磨损","巡检需求","瞭望需求","巡检需求",
      "小路积雪","储备缺口","渔网磨损","系缆需求"][id];
    const catchRecord=i===2 && id===5 && outings.find(recordedFishing);
    const load=catchRecord ? `${fishingResult(catchRecord)} · 食物储备 ${catchRecord.stockBefore}% → ${catchRecord.stockAfter}%` :
      id===5 ? `食物储备 ${100-amount}%` : `${topic} ${amount}%`;
    return {action,reason:decisionReasons[row[i+2]],energy,load,learned:row[i+8]};
  }
  return {keeper:resident(1),fisher:resident(2),
    home:hill ? "守塔人住山坡木屋，渔民住码头旁的木屋" : "两人合住在码头旁的木屋"};
}
function outingTitle(person) {
  const job=crewTeamJobs[person.action];
  if(job)return person.lead?"守塔人和渔民"+job.title:"";
  const prep=weatherPreparation(person);
  if(prep)return `${tripRoles[crewRoles.indexOf(person.kind)]}${prep.task} · 明日${prepForecast(person.prep)}`;
  if(person.action==="greet")return person.kind==="keeper"?"守塔人和渔民在林边碰面":"";
  if(recordedFishing(person))return "渔民垂钓 · "+fishingResult(person);
  return ({inspect:"守塔人巡检",lamp:"守塔人提灯夜巡",look:"守塔人瞭望",fish:"渔民垂钓",net:"渔民补网",sweep:"守塔人扫雪",moor:"渔民检查缆绳"})[person.action];
}
function observedTownDay(rows,k) {
  if(!(k>=data.servicesFrom) || !rows?.length)return null;
  const row=rows[islandRecordIndex(rows,k)];
  return row?.[0]===k-k%4?row:null;
}
const tripRoles=["守塔人","渔民","东湾镇民"];
const tripPlaces=["灯塔岛","东湾镇","西礁"];
function tripTitle(trip) {
  if(!trip)return "";
  const [,from,to,who,why]=trip;
  const action=["赶集","探亲","就诊",from?"送补给":"采购补给","观察潮池","节日走访"][why];
  return `${tripRoles[who]}乘船到${tripPlaces[to]}${action}`;
}
function fishMealTitle(cook){
  return cook ? tripRoles[crewRoles.indexOf(cook)]+"煮鱼汤" : "";
}
function activityTitle(trip,people,cook){
  return [tripTitle(trip),...people.map(outingTitle),fishMealTitle(cook)].filter(Boolean).join("、");
}
// The daily work ledger remains authoritative. Small gestures, conversations
// and downtime are sampled from the opening record, never the current frame.
// New worlds have resident records from the first island morning.
const residentLifeFrom=0;
const cabinLabels={sleep:"熄灯入睡",nap:"在屋里小憩",shelter:"关窗避风",read:"在窗边写值班记录",
  mend:"在屋里整理渔线",tea:"在窗边喝茶",meal:"在灶边做饭",fishMeal:"在灶边煮鱼汤",porch:"在门前歇脚"};
const crewRoles=["keeper","fisher"];
function recordedRoutine(k){
  const rows=data.routines;
  if(!rows?.length)return;
  const row=rows[islandRecordIndex(rows,k)];
  if(row?.[0]===k)return row;
}
function routineSummary(entry,energy){
  if(!entry)return "";
  const [,end,key,before,after]=entry;
  const energyChange=accountChange("energy",energy,end);
  const effect=key==="energy"?`途中恢复 ${after-before} 点体力`:accountChange(key,before,after);
  return [energyChange,effect].filter(Boolean).join(" · ");
}
function routineTitle(entry,id,trip){
  const task=entry[0],name=tripRoles[id];
  if(task==="visit")return tripTitle(trip);
  if(task==="host")return name+"到栈桥迎接镇民";
  const label=prepJobs[task]?.task??crewTeamJobs[task]?.tasks[id]??
    (task==="greet"?"林边碰面":task==="fishMeal"?"准备鱼汤":cabinLabels[task]);
  return label?name+" · "+label:outingTitle({action:task,kind:crewRoles[id]});
}
function hasRelatedDate(k){
  if(!Number.isSafeInteger(k) || k<0 || k%4)return false;
  const home=dateHome(),day=k/4;
  for(const packet of new Set([data,home])){
    if(!includesDate(packet,day))continue;
    const pos=islandRecordIndex(packet.frames,k/packet.speed);
    if(pos>=0 && frameTick(pos,packet)===k)return true;
    if(firstTick(packet)<=k)return false;
  }
  if(!onlineDates())return false;
  const [low,high]=dateBounds(),volume=clockVolumeAt(k,home);
  return day>=low && day<=high && (home.days?.includes(volume) ||
    volume===clockVolumeAt(home.observedThrough??lastTick(home),home) && volume!==home.day);
}
function relatedDay(button,k,id,label){
  const el=byId(button);
  if(!el)return;
  el.hidden=!label || !hasRelatedDate(k);
  el.textContent=el.hidden?"":`${label} · ${islandDate(k)}`;
  el.onclick=el.hidden?null:()=>{
    linkedResident=id;
    replayDates(k/4,k/4,{place:"main",focus:true});
  };
}
function showPrecautionResult(k){
  const el=byId("precautionEffect");
  if(!el)return;
  const record=k!=null && precautionOutcome(k);
  const action=record?.[1] || (k!=null && preparedYesterday(k,climateAt(k))?.action);
  const job=prepJobs[action];
  el.hidden=!job;
  if(!job){el.textContent="";return}
  const result=record?outcomeSummary(record):lastTick(data)<k+3?"等待今日观测结束":"观测不完整，未结算";
  el.textContent=`昨日${job.task} · ${result}`;
  relatedDay("precautionBack",k-4,crewRoles.indexOf(job.kind),"回看准备");
}
function tripDuty(trip,id){
  if(!trip)return "";
  if(trip[3]===id)return "traveler";
  return trip[2]===0 && id===(trip[5]&1)?"host":"";
}
function residentOpening(k){
  if(k<residentLifeFrom || !(k>=data.mindFrom && k>=data.servicesFrom) || !data.habitat)return;
  const row=data.decisions?.[islandRecordIndex(data.decisions,k)];
  if(!row || row[0]!==k)return;
  const i=islandRecordIndex(data.frames,k/data.speed);
  if(i<0 || frameTick(i)!==k)return;
  const frame=data.frames[i],climate=climateAt(clockIsNew(k)?k+2:k);
  if(!climate || climate.k!==k)return;
  // Opening is midnight on the calendar clock. Use daytime conditions for
  // local activity planning. The actual ledger remains the source of duties.
  const hour=clockIsNew(k)?12:clockHour(k), weather=frame[8],tide=clockIsNew(k)?clockTide(k+2,frame[9]):frame[9];
  const seed=data.habitat.seed, festival=islandAlmanac(k,seed,data.calendar).festival;
  const fair=hour>=6 && hour<=18-4/60 && [0,1,5,6].includes(weather) &&
    climate.wind<7 && climate.gust<9 && climate.rate===0 && !climate.hail;
  return {k,seed,row,hour,climate,weather,tide,festival,fair};
}
function idleTogether(open){
  const {row}=open;
  return row[1]===0 && row[2]===0 && row[3]===3 && row[4]===3 && open.fair;
}
function shoreMeeting(open,recorded=false){
  if(!idleTogether(open) || open.climate.t < -8 || open.climate.t > 34 ||
     open.climate.snow>=3 || Math.min(open.row[5],open.row[6])<55)return "";
  const {k,seed,tide,festival}=open;
  const draw=islandHash(seed,k,0x516c6966)/4294967296;
  if(!recorded && draw>=(festival ? .72 : .42))return "";
  if(festival)return `${festival.name}相约问好`;
  if(tide>=70)return "聊聊涨潮后的泊船处";
  if(tide<=30)return "一起看退潮的礁滩";
  return draw<.21?"交换海况消息":"在林边聊家常";
}
function cabinActivity(open,id,token){
  const {row,hour,climate,festival}=open, reason=row[3+id],energy=row[5+id];
  const night=hour<5.5 || hour>=22, windy=climate.gust>=10.8 || climate.hail>0 || climate.rate>=2.5;
  // The daily decision has already settled fatigue. Avoid sending anyone
  // outside on a blocked day, even if the last cloud is just clearing.
  if(night)return "sleep";
  if(reason===0 && windy && token%5<3)return "shelter";
  if(energy<30 || reason===2 && token%4!==0)return "nap";
  const meal=(hour>=6 && hour<8 || hour>=11.5 && hour<13 || hour>=17 && hour<19.5);
  if(meal && token%5<3)return "meal";
  if(festival && token%3===0)return "tea";
  return token%7<2?"tea":token%7===2?"nap":id?"mend":"read";
}
function dailyResidentLife(minute,people,services,trip){
  const k=minute-minute%4, open=residentOpening(k);
  if(!services || !data.habitat)return;
  const routine=recordedRoutine(k);
  const cook=!trip && typeof fishMealAt==="function" && fishMealAt(k);
  // A clipped day can retain recorded work and meals. Do not infer missing
  // walks, indoor schedules or town activities from a later frame.
  if(!open && !cook && !routine){
    const pair=!trip && people.length===2 && people[0].action===people[1].action && crewTeamJobs[people[0].action];
    if(!pair && !people.some(recordedFishing) && !people.some(weatherPreparation))return;
  }
  const seed=data.habitat.seed, home=Number(habitatAt(minute)?.builds.hut!=null);
  const tokens=crewRoles.map((_,id)=>islandHash(seed,k,0x43414230+id)||1);
  const chat=!cook && !trip && !people.length && (routine ?
    routine[1][0]==="greet" && (open && shoreMeeting(open,true) || "交换海况消息") : open && shoreMeeting(open));
  const outings=chat?crewRoles.map((kind,id)=>({kind,home:id?0:home,seed:tokens[id],
    action:"greet",at:k,until:k+4,life:true})):people.map(p=>({...p,life:true}));
  const rooms=crewRoles.map((kind,id)=>{
    if(!open && !routine && kind!==cook)return null;
    if(tripDuty(trip,id) || open?.row[1+id] || outings.some(p=>p.kind===kind))return null;
    const task=routine?.[id+1][0] ?? (kind===cook?"fishMeal":cabinActivity(open,id,tokens[id]));
    return cabinLabels[task]?{kind,home:id?0:home,task,seed:tokens[id]}:null;
  });
  if(!routine && !cook && rooms.every(Boolean) && !trip && idleTogether(open) && open.climate.t>=1 &&
      open.climate.t<33 && open.climate.snow<1 && tokens[0]%5<3)rooms[tokens[1]&1].task="porch";
  if(!routine && !home && rooms.every(r=>r?.task==="meal" || r?.task==="fishMeal")){
    const other=cook?rooms.find(r=>r.task==="meal"):rooms[tokens[1]&1];
    other.task="tea";
  }
  const harbor=open && typeof observedHarbor==="function"?observedHarbor(k):null;
  const hour=clockIsNew(k)?clockHour(minute):open?.hour;
  const asleep=clockIsNew(k) && (hour<6 || hour>=18);
  const town=harbor && planEastLife({...open,hour,row:harbor,services,trip:asleep?null:trip});
  if(asleep && town){town.actors=[];town.summary="闭户休息"}
  return {k,rooms,outings,chat,town,quiet:roomSummary(rooms),cook,routine};
}
function roomSummary(rooms){
  return rooms[0] && rooms[0].task===rooms[1]?.task?"两人"+cabinLabels[rooms[0].task]:
    rooms.map((p,id)=>p?tripRoles[id]+cabinLabels[p.task]:"").filter(Boolean).join("、");
}
function previousActivity(minute){
  const start=minute-minute%4;
  const previous=data.people?.[islandPeopleIndex(data.people,start)-1];
  const trip=data.visits?.length && data.visits[islandRecordIndex(data.visits,start-1)];
  const meal=data.meals?.length && data.meals[islandRecordIndex(data.meals,start-1)];
  const at=Math.max(trip?.[0]??-1,previous?.at??-1,meal?.[0]??-1);
  const sailing=trip?.[0]===at?trip:null;
  // A walk on a rest day is not a paid outing or a new journal entry.
  if(start>residentLifeFrom && data.decisions?.length){
    for(let i=islandRecordIndex(data.decisions,start-1);i>=0;i--){
      const r=data.decisions[i],k=r[0];
      if(k<residentLifeFrom || k<=at)break;
      if(r[3]!==3 || r[4]!==3)continue;
      const record=recordedRoutine(k);
      if(record){
        if(record[1][0]==="greet")return {at:k,title:"守塔人和渔民在林边碰面",place:"main"};
        continue;
      }
      const open=residentOpening(k);
      if(open && shoreMeeting(open) && observedTownDay(data.services,k))
        return {at:k,title:"守塔人和渔民在林边碰面",place:"main"};
    }
  }
  if(at>=0){
    const cook=meal?.[0]===at && crewRoles[meal[1]];
    return {at,title:activityTitle(sailing,islandActivities(at,sailing),cook),place:sailing?"all":"main"};
  }
}
function islandState(f, includeRemovals = true, tick) {
  const moment = islandMoment(tick==null ? f[0] : tick/data.speed, data.start, data.speed);
  const {minute} = moment, habitat = habitatAt(minute), climate = climateAt(minute);
  const removed = includeRemovals ? recentRemovals(minute, habitat) : [];
  const active = event => event.at <= minute && minute < event.until;
  const hour = clockHour(minute), calendarClock=clockIsNew(minute);
  const daytime=hour>=6 && hour<18;
  const weather=calendarClock && !daytime && f[8]===15 ? 2 : f[8];
  const animals = visibleIslandAnimals(data.animals,minute,hour,weather,climate,data);
  const vessels = data.vessels?.filter(active) ?? [];
  const show = visibleSkyEvent(data.shows?.find(active),weather,minute);
  const calendar=data.calendar;
  const {festival,lunar,term}=islandAlmanac(minute,habitat?.seed,calendar,show);
  const species = new Map();
  for (const tree of forestSpecies(islandLayout(habitat?.seed), f[6])) {
    species.set(tree, (species.get(tree) ?? 0) + 1);
  }
  const flora = [...species].map(([name,n]) => `${name} ${n}`).join("、");
  const fauna = [`海鸥 ${f[7]}`, ...animals.map(a => `${animalNames[a.kind]} ${a.count}`)].join("、");
  const grade = climate ? precipitationGrade(weather, climate.rate) : "";
  const visit=observedTownDay(data.visits,minute),services=observedTownDay(data.services,minute);
  const recorded=islandActivities(minute,visit);
  const life=dailyResidentLife(minute,recorded,services,visit);
  // The ledger covers the whole day, even while everybody is asleep. Only
  // the current shift is allowed on the paths, on the ferry, or at the pier.
  const outings=life?.outings??recorded, trip=!calendarClock || daytime ? visit : null;
  const people=!calendarClock?outings:outings.filter(p=>p.action==="lamp"?hour>=18:daytime);
  if(life && calendarClock){
    life.outings=people;
    if(!daytime){life.cook=null;life.chat=null}
    for(const [id,kind] of crewRoles.entries()){
      if(people.some(p=>p.kind===kind) || tripDuty(trip,id))continue;
      if(daytime && !outings.some(p=>p.kind===kind && p.action==="lamp"))continue;
      life.rooms[id]={kind,home:Number(!id && habitat.builds.hut!=null),task:daytime?"tea":"sleep",
        seed:islandHash(habitat.seed,life.k,0x43414230+id)||1};
    }
    life.quiet=roomSummary(life.rooms);
  }
  return {...moment, climate, habitat, removed, animals, vessels, show, festival, lunar, term, calendar, grade, flora, fauna,
    weather,tide:f[9],trip,services,people,outings,life,precaution:preparedYesterday(minute,climate)};
}
function speciesList(id, value) {
  const node=byId(id), names=value || "无";
  if(node.textContent===names)return;
  node.replaceChildren(...names.match(/[^、]+、?/g).map(label=>{
    const item=document.createElement("span");
    item.textContent=label;
    return item;
  }));
}
function updatePeopleDecision(minute, visible, life) {
  if(typeof updateCrewHistory==="function")updateCrewHistory(minute,visible);
  const toggle = byId('peopleDecision'), panel = byId('peopleDecisionPanel');
  if (!toggle || !panel) return;
  const decision = visible && typeof islandDecision === 'function' && islandDecision(minute,life?.outings);
  const k=minute-minute%4;
  relatedDay("precautionBack");
  showPrecautionResult(decision?k:null);
  for(const role of crewRoles){
    relatedDay(role+"Related");
    const follow=byId(role+"Follow");
    if(follow)follow.hidden=!life;
    if(!life && byId(role+"Step"))text(role+"Step","");
  }
  const expand = open => {
    panel.hidden = !open;
    toggle.setAttribute?.('aria-expanded', String(open));
  };
  if (!decision?.keeper || !decision.fisher) {
    if (toggle.hidden === false) {
      expand(false);
      for (const role of ['keeper', 'fisher']) {
        text(role + 'Choice', '');
        text(role + 'Condition', '');
      }
    }
    panel.hidden = true;
    toggle.hidden = true;
    if(byId("peopleHome"))text("peopleHome","");
    return;
  }
  if (!toggle.onclick) {
    expand(false);
    toggle.onclick = () => {
      if(toggle.hidden)return;
      expand(panel.hidden);
      if(!panel.hidden)syncResidentPanel();
    };
  }
  toggle.hidden = false;
  if(byId("peopleHome"))text("peopleHome",decision.home || "");
  const trip=observedTownDay(data.visits,minute);
  for (const [id,role] of crewRoles.entries()) {
    const person=decision[role],entry=life?.routine?.[id+1];
    const settled=routineSummary(entry,person.energy);
    const outing=life?.outings?.find(p=>p.kind===role);
    const resting=life?.rooms?.[id];
    if(clockIsNew(minute) && resting && (minute%4===0 || minute%4===3 || person.action==="lamp")){
      text(role+"Choice",tripRoles[id]+" · "+cabinLabels[resting.task]);
      text(role+"Condition",settled || `日初体力 ${person.energy}%`);
      continue;
    }
    if(tripDuty(trip,id)){
      text(role+'Choice',trip[3]===id?tripTitle(trip):tripRoles[id]+"到栈桥迎接镇民");
      const duty=trip[3]===id?"当日往返":"留岛接待";
      text(role+'Condition',`${settled||`出发前体力 ${person.energy}%`} · ${duty}`);
      continue;
    }
    if(person.task){
      text(role+"Choice",tripRoles[id]+" · "+person.task);
      let details=person.load;
      if(outing && weatherPreparation(outing)){
        relatedDay(role+"Related",outing.prep.forTick,id,"查看次日");
        if(entry)details=[settled,`${islandDate(outing.prep.forTick)}预报，${prepForecast(outing.prep)}`,
          prepObservation(outing.prep)].filter(Boolean).join(" · ");
      }else if(entry){
        details=settled+(outing?.lead && outing.need!==entry[3]?` · 其中协作减少 ${outing.gain} 点`:"");
      }
      text(role+"Condition",details);
      continue;
    }
    const room=life?.rooms?.[id];
    if(room?.task==="fishMeal" || entry?.[0]==="fishMeal"){
      const meal=data.meals?.[islandRecordIndex(data.meals,k)];
      const source=meal?.[0]===k && meal[1]===id?meal[2]:undefined;
      text(role+"Choice",tripRoles[id]+" · 准备鱼汤");
      text(role+"Condition",(settled||`体力 ${person.energy}%`)+(source!=null?` · 用的是${islandDate(source)}的渔获`:""));
      relatedDay(role+"Related",source,1,"回看垂钓");
      continue;
    }
    const fishing=outing && recordedFishing(outing);
    if(fishing && outing.haul){
      const meal=data.meals?.find(row=>row[2]===k);
      if(meal)relatedDay(role+"Related",meal[0],meal[1],"回看煮鱼汤");
    }
    const title = person.action === 'rest' ? tripRoles[id]+'休息' : outingTitle({...person,kind:role});
    text(role + 'Choice', entry?routineTitle(entry,id,trip)+(entry[0]==="greet"?"":" · "+person.reason):
      life?.chat?tripRoles[id]+" · 林边碰面":
      (room?tripRoles[id]:title) + ' · ' + person.reason);
    const attempts=Number.isInteger(person.learned) ? `同类情形下已选 ${person.learned} 次` : "";
    const details=entry?(fishing?[accountChange("energy",person.energy,entry[1]),person.load]:[settled]):
      ['体力 ' + person.energy + '%',person.load];
    text(role + 'Condition', [...details,entry?.[0]==="greet"?"":attempts].filter(Boolean).join(' · '));
  }
}
// A single optional camera lock. It only changes this tab's viewport.
let watchedPerson=-1;
// A shared replay link can name one resident. Apply it once, after the
// camera exists and (for an archived day) the correct packet has loaded.
let linkedResident=typeof location==="undefined" || !location.search ? -1 :
  crewRoles.indexOf(new URLSearchParams(location.search).get("follow"));
function followLinkedResident(){
  if(linkedResident<0 || !islandCamera || reel?.loading)return;
  const id=linkedResident;
  linkedResident=-1;
  if(!reel?.error && islandView?.life && activePlace==="main" && watchedPerson!==id)toggleResident(id);
}
function releaseResident(){
  if(watchedPerson<0)return;
  byId(crewRoles[watchedPerson]+"Follow").setAttribute("aria-pressed","false");
  watchedPerson=-1;
  byId("stopWatching").hidden=true;
  byId("season").hidden=false;
}
function toggleResident(id){
  const off=watchedPerson===id;
  releaseResident();
  if(off){islandCamera?.focus("main",true);return}
  if(!islandView?.life || !islandCamera?.view || activePlace!=="main")return;
  watchedPerson=id;
  byId(crewRoles[id]+"Follow").setAttribute("aria-pressed","true");
  byId("stopWatching").hidden=false;
  byId("season").hidden=true;
  paint(true);
  scene.parentElement.scrollIntoView?.({block:"nearest",behavior:"instant"});
}
for(const [i,role] of crewRoles.entries()){
  const btn=byId(role+"Follow");
  if(btn)btn.onclick=()=>toggleResident(i);
}
if(byId("stopWatching"))byId("stopWatching").onclick=()=>toggleResident(watchedPerson);
const sailSteps={approach:"走向栈桥",board:"登船",outbound:"乘船出发",land:"靠岸",
  meet:"走上岸",talk:"交谈",leave:"道别",reboard:"登船返程",inbound:"乘船返航",
  disembark:"下船",home:"离开栈桥"};
const welcomeSteps={approach:"沿小路去接船",welcome:"挥手迎接",farewell:"挥手送别",home:"送客后回家"};
const visitSteps=["挑选果蔬","握手叙旧","核对诊单","交接补给","俯身看潮池","挥手送祝福"];
function cabinStep(room,seconds){
  if(room.task==="fishMeal" && seconds>26)return "盛起热鱼汤";
  if(room.task==="porch"){
    const t=Math.min(seconds,40-seconds);
    if(t<4)return seconds<20?"推门出屋":"回到屋里";
    if(t>4.25 && t<9.75)return "在门前伸展双臂";
    if(t>10 && Math.sin((seconds+((room.seed>>>8)&127)/40)*.98)>.26)return "抬手遮光远眺";
  }
  if(room.task==="shelter" && seconds>1+((room.seed&255)/64)*.3)return "关好窗，在屋里避风";
  return cabinLabels[room.task];
}
// Track native frame arrivals only. Heartbeats, duplicate packets and the
// rolling array index must never restart the current six-hour interval.
let liveSceneClock=null;
// Keep complete snapshots together so the calendar, journal and scene switch
// on the same boundary. The transport continues decoding against its own base.
const earlyFrames=[];
let frameTimer=null, presentingFrame=null;
function presentFrame(entry){
  presentingFrame=entry;
  try{takePacket(entry.packet)}finally{presentingFrame=null}
}
function flushEarlyFrames(){
  if(!earlyFrames.length)return;
  clearTimeout(frameTimer);
  frameTimer=null;
  const newest=earlyFrames.at(-1);
  earlyFrames.length=0;
  presentFrame(newest);
}
function remainingFrameSeconds(){
  const c=liveSceneClock;
  return (c.k+1-liveSceneTick(c.k))*clockTickSeconds(c.k);
}
function scheduleFrame(remaining){
  const c=liveSceneClock;
  // Only accelerate once the next observation exists. Stop just short of
  // the boundary even if the browser runs the timer late.
  c.bridge={tick:c.tick,start:performance.now()};
  frameTimer=setTimeout(()=>{
    frameTimer=null;
    presentFrame(earlyFrames.shift());
    if(!earlyFrames.length)return;
    if(document.hidden || !inView || !moving || liveSceneClock?.k+1!==earlyFrames[0].k)return flushEarlyFrames();
    scheduleFrame(remainingFrameSeconds());
  },remaining*1000/1.5);
}
function deferLiveFrame(next){
  if(presentingFrame || !live || !isNow() || next.last<data.last)return false;
  const tail=earlyFrames.at(-1),c=liveSceneClock;
  if(tail && next.last<tail.packet.last)return true;
  const k=lastTick(next);
  if(!moving || document.hidden || !inView || next.status!=="running" ||
     !c || c.k!==lastTick(data) || c.from!==next.clockFrom || c.start!==next.start ||
     k>c.k+2 || (tail && k<tail.k) || (!tail && k!==c.k+1)){
    if(tail)flushEarlyFrames();
    return false;
  }
  if(tail && k===tail.k){
    tail.packet=next;
    return true;
  }
  const remaining=tail?0:remainingFrameSeconds();
  if(!tail && remaining<=.35)return false;
  earlyFrames.push({k,packet:next,received:Date.now()/1000});
  if(!tail)scheduleFrame(remaining);
  return true;
}
function liveSceneTick(k){
  const age=Date.now()/1000-data.start-clockElapsed(k), step=clockTickSeconds(k);
  let c=liveSceneClock;
  const sameWorld=c && c.start===data.start && c.from===data.clockFrom;
  if(!moving)return sameWorld && c.k===k?c.tick:k;
  if(!sameWorld || c.k!==k){
    // Never train on a partial join. Bound the estimate to half a tick
    // and respond promptly when the transport starts delivering earlier.
    const receipt=presentingFrame?.k===k ? presentingFrame.received-data.start-clockElapsed(k) : age;
    const adjacent=sameWorld && c.k+1===k && receipt<step;
    const sample=Math.max(0,Math.min(step/2,receipt));
    const lag=adjacent ? Math.min(sample,.75*(c.lag??sample)+.25*sample) : null;
    // Bound catch-up without skipping the beginning of an adjacent frame.
    const delay=lag??Math.min(sample,step/3);
    const begin=adjacent?Math.max(0,age):sample;
    const offset=adjacent?0:begin;
    liveSceneClock=c={start:data.start,from:data.clockFrom,k,lag,begin,offset,
      rate:(step-offset)/Math.max(step/1.5,step+delay-begin),tick:k};
  }
  if(c.bridge)return c.tick=Math.max(c.tick,Math.min(k+.999999,
    c.bridge.tick+(performance.now()-c.bridge.start)*1.5/(1000*step)));
  // Ease the final half-second into a finite hold while waiting for evidence.
  const position=c.offset+Math.max(0,age-c.begin)*c.rate;
  const left=step-position;
  const seconds=left>=.5?position:step-.5*Math.exp(2*left-1);
  return c.tick=Math.max(c.tick,k+Math.min(.999999,seconds/step));
}
function sceneTick(){
  const k=islandView.minute;
  if(reel)return reel.tick;
  if(clockIsNew(k) && isNow())return liveSceneTick(k);
  if(!moving || !isNow())return k;
  return Math.max(k,Math.min(k+.999999,clockTickAt(Date.now()/1000-data.start)));
}
// The drawing routines have a fixed 40-second departure-to-return path.
function shiftSeconds(tick){
  const pos=tick%4;
  return pos>=3?(pos-3)*40:Math.max(0,pos-1)*20;
}
function residentSeconds(tick=sceneTick()){
  const {minute,life,outingSeconds}=islandView;
  if(clockIsNew(minute))return shiftSeconds(tick);
  const age=reel?clockElapsed(reel.tick)-clockElapsed(life.k):
    !moving && outingSeconds!=null?outingSeconds:
    isNow()?Date.now()/1000-data.start-clockElapsed(life.k):clockElapsed(minute)-clockElapsed(life.k);
  return Math.min(40,Math.max(0,age));
}
function residentExchange(tide,seconds){
  const {trip,life,habitat}=islandView;
  if(!trip || !life)return;
  const host=trip[2]===2?null:trip[2]===1?2:trip[5]&1;
  const options={life:true,tide,host};
  if(trip[2]===0){
    const hill=host===0 && habitat.builds.hut!=null, home=Number(hill);
    const shift=islandLayout(habitat.seed).huts[home].shift;
    options.hostDoor=[(hill?369:284)+shift,hill?161:163];
    options.residentDock=life.outings.some(p=>p.kind==="fisher" && ["net","fish","moor","prepNet","prepRope"].includes(p.action));
  }
  const at=clockIsNew(life.k)?life.k+seconds/10:reel?.tick??life.k+seconds*data.speed/60;
  return {options,state:IslandExchange.locate(trip,at,options)};
}
function residentPoses(tide,seconds,exchange,snow,follow){
  const {life,habitat,people,trip}=islandView;
  const layout=islandLayout(habitat.seed);
  const poses=people.map(person=>islandPersonPose(person,seconds,layout,184+(50-tide)*.14,snow>.3));
  const set=(id,value)=>{
    const el=byId(id);
    if(el && el.textContent!==value)el.textContent=value;
  };
  for(let i=0;i<2;i++){
    const role=crewRoles[i], room=life.rooms[i], duty=tripDuty(trip,i);
    const job=life.outings.findIndex(p=>p.kind===role);
    const pose=poses?.[job];
    const hill=room?.home??life.outings[job]?.home??Number(!i && habitat.builds.hut!=null);
    let x=(hill?381:296)+layout.huts[hill].shift,y=hill?150:152;
    let label;
    if(duty){
      const host=duty==="host",visitor=host?exchange?.state?.peer:exchange?.state?.traveler;
      const step=host?visitor?.step:exchange?.state?.stage;
      label=step==="talk"?visitSteps[trip[4]]:(host?welcomeSteps:sailSteps)[step];
      if(host && (!visitor || visitor.alpha<.06))label=seconds<20?"准备出门接船":"送客回到家中";
      if(visitor){x=visitor.x;y=visitor.y-7}
      else if(host){x-=12;y+=4}
      else{x=148;y=167}
      if(!label)label=seconds<20?"准备登船":"离开栈桥";
    }else if(room){
      label=cabinStep(room,seconds);
    }else if(pose){
      x=pose.x;y=pose.y-6;
      label=pose.alpha<.06?(seconds<20?"准备出门":"回到家中"):
        pose.job==="greet" && pose.stage===2?life.chat:islandWorkStep(pose);
    }else{
      x-=12;y+=5;
      label=seconds<20?"准备出门":"回到家中";
    }
    const p=life.outings[job];
    if(seconds<2 && p && weatherPreparation(p))label=`明日${prepForecast(p.prep)}`;
    set(role+"Step",label);
    if(follow && watchedPerson===i){
      islandCamera.watch(x,y);
      set("watchStep",`${tripRoles[i]} · ${label}`);
    }
  }
  return poses;
}
// Keep text in an open decision panel current when a phone has scrolled
// the canvas off screen. Reuse the clock, without running another paint loop.
function syncResidentPanel(){
  if(inView || document.hidden || !islandView?.life || byId("peopleDecisionPanel")?.hidden ||
    typeof activePlace==="undefined" || activePlace!=="main" || (reel && !Number.isFinite(reel.tick)))return;
  const tick=sceneTick(),seconds=residentSeconds(tick),tide=clockTide(tick,currentFrame()[9]);
  residentPoses(tide,seconds,residentExchange(tide,seconds),0,false);
}
function islandSkyHighlights(packet) {
  const {shows, frames, speed = 1} = packet ?? {};
  if (!Array.isArray(shows) || !shows.length || !Array.isArray(frames) ||
      !frames.length || !Number.isFinite(speed) || speed <= 0) return [];

  const tick = i => Math.round(frames[i][0] * speed);
  function lowerBound(k) {
    let lo = 0, hi = frames.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (tick(mid) < k) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  // islandState uses the first active show, even when weather hides it.
  // Skip previously claimed frame ranges in packet order, including old overlaps.
  const skip = new Map(), picks = [];
  function nextFree(i) {
    let j = i;
    while (skip.has(j)) j = skip.get(j);
    while (i !== j) {
      const next = skip.get(i);
      skip.set(i, j);
      i = next;
    }
    return j;
  }
  for (const show of shows) {
    if (!show) continue;
    const {at, until, kind, title} = show;
    if (!Number.isFinite(at) || !Number.isFinite(until) || until <= at) continue;
    const first = lowerBound(at), end = lowerBound(until);
    let best = null, distance = Infinity;
    for (let i = nextFree(first); i < end; i = nextFree(i + 1)) {
      skip.set(i, end);
      const k = tick(i), code = frames[i][8];
      if (!Number.isInteger(code) || code < 0 || !visibleSkyEvent(show, code, k)) continue;
      // At onset these effects have zero opacity or coverage. A one-tick star uses mid-flight.
      if (k === at && !(clockIsNew(k,packet) && until===at+1) && (kind === 'halo' || kind === 'rainbow' ||
          kind === 'solar' || kind === 'lunar' ||
          (kind === 'shooting' && until - at !== 1))) continue;
      const delta = Math.abs(2 * k - at - until);
      if (delta <= distance) {
        distance = delta;
        best = {index: i, k, at, kind, title};
      }
    }
    if (best) picks.push(best);
  }
  return picks.sort((a, b) => b.index - a.index);
}
// Keep keys tied to the actual phenomenon while the rolling window shifts.
function installSkyReview() {
  const menu=byId('skyReview');
  if(!menu)return ()=>{};
  let frames,shows,speed,signature='',painted='',entries=new Map();
  function draw(){
    if(signature===painted)return;
    const option=(value,label)=>{
      const el=document.createElement('option');
      el.value=value;el.textContent=label;return el;
    };
    menu.replaceChildren();
    menu.hidden=entries.size===0;
    if(entries.size){
      const header=option('',`回看 · ${entries.size}`);
      header.disabled=true;menu.append(header);
      for(const [key,p] of entries){
        const [y,m,d]=islandDateParts(p.k);
        menu.append(option(key,`${p.title} · 岛历${y}年${pad(m)}月${pad(d)}日`));
      }
      menu.value='';
    }
    painted=signature;
  }
  menu.onblur=draw;
  menu.onchange=()=>{
    const chosen=entries.get(menu.value);
    menu.value='';draw();
    if(!chosen)return;
    const note=data.events.find(([m,body])=>Math.round(m*data.speed)===chosen.k && body.includes(chosen.title));
    if(clockIsNew(chosen.k)){
      const day=dayOf(chosen.k),offset=chosen.k%4;
      return replayDates(day,day,{cue:chosen.k,note:note?.[1]??chosen.title,place:"main",offset});
    }
    jumpToMinute(chosen.k/data.speed,{content:note?.[1]??chosen.title},"main");
  };
  return ()=>{
    if(frames===data.frames && shows===data.shows && speed===data.speed)return;
    ({frames,shows,speed}=data);
    entries=new Map(islandSkyHighlights(data).map(p=>[p.at+'/'+p.kind,p]));
    signature=Array.from(entries,([id,p])=>`${id}:${p.k}:${p.title}`).join('|');
    if(document.activeElement!==menu)draw();
  };
}
const syncSkyReview=installSkyReview();
function updateIslandReadings(f, state) {
  const {minute, climate:c, show, grade, flora, fauna} = state;
  text("islandDate", islandDate(minute));
  byId("lunarInfo").hidden=!state.lunar;
  if(state.lunar){
    text("lunarDate",state.lunar.label);
    text("moonName",state.lunar.phaseName);
    text("solarTerm",state.term.name);
    const p=state.lunar.full ? .5 : state.lunar.phase;
    const cx=6*Math.cos(2*Math.PI*p), right=p<=.5;
    const arc=`A6 6 0 0 ${+right} 8 14`;
    const end=Math.abs(cx)<.01?"L8 2":`A${Math.abs(cx).toFixed(2)} 6 0 0 ${+(right===(cx<0))} 8 2`;
    byId("moonLight").setAttribute("d",`M8 2${arc}${end}Z`);
  }
  renderOutlook(minute);
  byId("weatherGrid").hidden = !c;
  state.temperatureLabel=c?.t.toFixed(1);
  number("temperature", state.temperatureLabel, "°C");
  number("humidity", c?.rh, "%");
  number("pressure", c?.pressure.toFixed(1), "hPa");
  for (const key of ["wind","gust"]) {
    number(key, c ? `${windGrade(c[key])} 级` : null, c ? `${c[key].toFixed(1)} m/s` : "");
  }
  number("rain", grade || c?.rate, grade ? `${c.rate} mm/h` : "mm/h");
  text("flake", c ? flakeNames[c.flake] || "无" : "");
  number("direction",c?.direction.name,c?.direction.degree==null?"":`${c.direction.degree}°`);
  const depth=c?.snow;
  number("snow",depth>0 && depth<.001?"<0.001":c?Number(depth.toFixed(3)):null,"cm");
  number("snowDelta",c ? (c.ds>0?"+":"")+Number((c.ds*(clockIsNew(minute)?1/6:60)).toFixed(3)) : null,"cm/h");
  number("branchIce",c ? Number((c.ice*100).toFixed(1)) : null,"%");
  number("hail", c?.hail, "mm");
  speciesList("species",flora);
  speciesList("animals",fauna);
  const peopleRow=byId("peopleRow");
  if(peopleRow){
    const active=state.people;
    peopleRow.hidden=!(minute>=data.peopleFrom);
    updatePeopleDecision(minute, !peopleRow.hidden, state.life);
    if(!peopleRow.hidden){
      text("peopleActivity",activityTitle(state.trip,active,state.life?.cook) || state.life?.quiet || "无人外出");
      const back=byId("peopleBack");
      const previous=previousActivity(minute);
      back.hidden=!previous || previous.at<Math.round(data.frames[0][0]*data.speed);
      if(!back.hidden)back.title=`${islandDate(previous.at)} · ${previous.title}`;
    }
  }
  text("skyShow", show?.title || "无");
  syncSkyReview();
  byId("islandPlayer")?.classList?.toggle("reviewSky",!!show && !following);
  text("bloom", `花朵 ${f[10]}`);
  text("moisture", `土壤湿度 ${f[11]}%`);
  text("seeds", `种子 ${f[12]}`);
}
// Only interpolate the waterline in a running live view. A seek or paused
// picture always uses the exact recorded height, including in image exports.
let islandView, tideTween = null, lastHeight;
// A storm changes the recorded stocks once. The short animation between
// samples must not restart on telemetry pulses or invent losses across a gap.
function impactAt(f, next) {
  const {minute,climate,removed}=next;
  const at=removed[0]?.at ?? minute-minute%10;
  if (islandView?.impact?.at===at && minute>=islandView.minute && minute-at<10) {
    return islandView.impact;
  }
  const gale=climate && (climate.gust>=20.8 || [26,30,32,34].includes(f[8]));
  const surge=climate && f[9]>=78 && climate.wind>=9;
  const hail=f[8]===14;
  const prev=data.frames[index-1];
  let trees=0, flowers=0, birds=0;
  if (climate && minute===at && prev && at-Math.round(prev[0]*data.speed)<=5) {
    if (gale || hail || surge) {
      trees=Math.max(0,prev[6]-f[6]);
      flowers=Math.max(0,prev[10]-f[10]);
    }
    if (gale || hail || climate.rate>=10) birds=Math.max(0,prev[7]-f[7]);
  }
  if (!removed.length && !trees && !flowers && !birds) return null;
  return {at,trees,flowers,birds,stamp:performance.now(),seconds:(clockElapsed(minute)-clockElapsed(at))};
}
function animatedImpact() {
  const impact=islandView.impact;
  if (!moving || !impact) return null;
  if(reel)return {...impact,seconds:Math.max(0,(clockElapsed(reel.tick)-clockElapsed(impact.at)))};
  const recorded=(clockElapsed(islandView.minute)-clockElapsed(impact.at));
  const now=performance.now();
  const elapsed=(now-impact.stamp)/1000;
  impact.seconds=Math.min(clockElapsed(impact.at+10)-clockElapsed(impact.at),Math.max(recorded,impact.seconds+elapsed));
  impact.stamp=now;
  return impact;
}
function waterHeight(now) {
  if (!tideTween) return lastHeight;
  const {from, start} = tideTween;
  const p = Math.min(1, (now - start) / 3000);
  if (p === 1) tideTween = null;
  return from + (lastHeight - from) * p * p * (3 - 2 * p);
}
function prepareIsland(f) {
  const next = islandState(f,true,reel?.sample);
  if(!next.life && watchedPerson>=0){
    releaseResident();
    islandCamera?.focus("main");
  }
  if (clockIsNew(next.minute) || !moving || !isNow() || document.hidden || !islandView || next.minute < islandView.minute
      || next.minute - islandView.minute > 5) tideTween = null;
  else if (lastHeight !== f[9]) {
    const now = performance.now();
    tideTween = {from:waterHeight(now), start:now};
  }
  lastHeight = f[9];
  next.impact=impactAt(f,next);
  next.frameStart = islandView?.minute === next.minute ? islandView.frameStart : performance.now();
  if(next.trip && islandView?.trip?.[0]===next.trip[0])next.exchangeTick=islandView.exchangeTick;
  const outing=next.people[0];
  if(next.life && next.life.k===islandView?.life?.k)next.outingSeconds=islandView.outingSeconds;
  if(outing && islandView?.people?.[0]?.at===outing.at)next.outingSeconds=islandView.outingSeconds;
  if(outing && !clockIsNew(next.minute) && isNow()){
    // Keep progress continuous through telemetry refreshes, re-entry and late samples.
    next.outingStart=islandView?.people?.[0]?.at===outing.at && islandView.outingStart!=null
      ? islandView.outingStart : performance.now()-Math.max(0,Date.now()-1000*(data.start+clockElapsed(outing.at)));
  }
  next.pod = next.animals?.find(a=>a.brief && a.kind==="dolphin" && a.at===next.minute);
  const vessel=next.vessels?.[0];
  if(vessel){
    const same=islandView?.vessels?.[0]?.at===vessel.at;
    // Keep one clock for the whole voyage, even across weather and date frames.
    // Seeking explicitly clears islandView, so the same journal row can be replayed.
    if(isNow()){
      next.passageStart=same && islandView.passageStart!=null ? islandView.passageStart
        : performance.now()-Math.max(0,Date.now()-Math.round(1000*(data.start+clockElapsed(vessel.at))));
      if(same)next.passageProgress=islandView.passageProgress;
    }else if(same && islandView.crossing){
      next.crossing=islandView.crossing;
    }
  }
  if(!vessel && isNow() && next.minute>=data.harborFrom){
    const recentShip=data.vessels?.findLast(v=>v.at<=next.minute);
    if(recentShip){
      const age=Date.now()/1000-data.start-clockElapsed(recentShip.at);
      if(age>=recentShip.seconds && age<recentShip.seconds+3){
        next.chartShip=recentShip;
        next.passageStart=performance.now()-age*1000;
      }
    }
  }
  islandView = next;
  updateIslandReadings(f, next);
  if(typeof syncPlace==="function")syncPlace();
  syncResidentPanel();
}
const smallScreen = matchMedia("(max-width: 850px), (pointer: coarse)");
let inView = true, paintCost = 0, drift = 0, passageExpiry;
let lightTween = null, recordedWeather;
function islandPaintClimate(from, to, amount) {
  if (!from || !to || amount >= 1) return to;
  if (amount <= 0) return from;
  const mix = (a, b) => a + (b - a) * amount;
  const a = from.direction, b = to.direction;
  // Interpolate the projected wind, including the zero vector in a calm.
  const direction = a && b ? {x:mix(a.x,b.x), y:mix(a.y??0,b.y??0)} : b;
  return {...to, direction, wind:mix(from.wind,to.wind), gust:mix(from.gust,to.gust),
    rate:mix(from.rate,to.rate), hail:mix(from.hail??0,to.hail??0),
    snow:mix(from.snow??0,to.snow??0), ice:mix(from.ice??0,to.ice??0)};
}
function paint(exact = false, step = 0) {
  if (!islandView || (reel && !Number.isFinite(reel.tick)) || (!exact && (document.hidden || !inView))) return;
  const now = performance.now(), lite = smallScreen.matches;
  const {climate:observed,show,animals,habitat,removed} = islandView;
  const f = data.frames[index];
  const tick=sceneTick(), calendarClock=clockIsNew(tick);
  const frame = calendarClock || (tideTween && !exact) || (reel && !frozen && index<reel.end) ? f.slice() : f;
  if(calendarClock){
    frame[8]=islandView.weather;
    frame[9]=clockTide(tick,f[9]);
    islandView.tide=Math.round(frame[9]);
    const level=`潮位 ${islandView.tide}%`;
    if(byId("tide").textContent!==level)text("tide",level);
    if(!reel){
      const label=`岛上 ${clockLabel(tick)}`;
      if(byId("islandClock").textContent!==label)text("islandClock",label);
    }
  }else if (frame !== f) {
    if(reel){
      const a=frameTick(index),b=frameTick(index+1);
      if(b>a)frame[9]+=(data.frames[index+1][9]-f[9])*Math.max(0,Math.min(1,(reel.tick-a)/(b-a)));
    }else frame[9]=waterHeight(now);
  }
  const blend = !reel && !exact && moving && isNow() && lightTween;
  if (!exact && !blend && lightTween?.weatherDuration) lightTween = null;
  const progress = blend ? Math.min(1,(now - blend.start) / blend.duration) : 1;
  const ease = progress * progress * (3 - 2 * progress);
  const lightMinute = calendarClock ? tick : reel?.tick ?? (blend ? blend.from + (islandView.minute - blend.from) * ease : islandView.minute);
  const liveMotion = !exact && moving && isNow();
  const elapsed = Math.max(0, now - islandView.frameStart);
  const {people,life}=islandView;
  // A resident's whole departure, visit and return use the same day clock.
  let outingSeconds=20;
  if(life || calendarClock){
    islandView.outingSeconds=outingSeconds=residentSeconds(tick);
  }else if(people?.length){
    if(reel){
      outingSeconds=(clockElapsed(reel.tick)-clockElapsed(people[0].at));
    }else if(!moving && islandView.outingSeconds!=null){
      outingSeconds=islandView.outingSeconds;
    }else if(isNow() && moving && islandView.outingStart!=null){
      outingSeconds=Math.max(0,(now-islandView.outingStart)/1000);
    }else if(!isNow() && moving){
      outingSeconds=(20+elapsed/1000)%40;
    }
    islandView.outingSeconds=outingSeconds;
  }
  const fraction = calendarClock ? tick-islandView.minute : liveMotion ? Math.min(1,elapsed*data.speed/60000) : 0;
  const {pod}=islandView;
  const faunaMinute = calendarClock ? tick : reel?.tick ?? (!liveMotion && pod ? pod.at + (pod.until - pod.at)*.45 : islandView.minute + fraction);
  // A one-tick eclipse has zero coverage on its opening edge. Only the
  // sky uses the midpoint in a still image. All records keep the exact tick.
  const singleStill=calendarClock && tick===islandView.minute && show && show.until===show.at+1 &&
    (frozen || (!reel && (!moving || !isNow())));
  const skyMinute=singleStill?show.at+.5:calendarClock?tick:reel?.tick??
    (liveMotion && show && show.at>=data.dailyWeatherFrom?islandView.minute+fraction:lightMinute);
  const shootingProgress=calendarClock && show?skyMinute-show.at:reel && show?reel.tick-show.at:liveMotion?fraction:.5;
  const ship=islandView.vessels?.[0];
  // At 37% a still panoramic vessel is in open water to either side of the
  // lighthouse, clear of the central shore even for the rear shipping lane.
  let passageProgress=islandView.harbor ? .37 : .18;
  if(ship && (reel || calendarClock)){
    passageProgress=Math.min(1,Math.max(0,(clockElapsed(tick)-clockElapsed(ship.at))/ship.seconds));
    islandView.passageProgress=passageProgress;
  }else if(ship && isNow()){
    const age=Math.max(0,now-islandView.passageStart);
    if(moving || age>=ship.seconds*1000)passageProgress=Math.min(1,age/(ship.seconds*1000));
    else passageProgress=islandView.passageProgress??passageProgress;
    islandView.passageProgress=passageProgress;
    if(!moving && !exact && passageProgress<1){
      clearTimeout(passageExpiry);
      passageExpiry=setTimeout(()=>paint(),Math.ceil(ship.seconds*1000-age));
    }
  }else if(ship){
    const mode="manual", duration=ship.seconds*1000;
    const clock=islandView.crossing??={progress:0,elapsed:0,stamp:now,mode};
    if(clock.mode!==mode){
      clock.mode=mode;
      clock.elapsed=clock.progress*duration;
      clock.stamp=now;
    }
    if(moving && !exact){
      clock.elapsed+=Math.max(0,now-clock.stamp);
      clock.progress=Math.min(1,clock.elapsed/duration);
      clock.stamp=now;
      clock.started=true;
    }
    if(clock.started)passageProgress=clock.progress;
  }
  const vessels=ship && passageProgress<1 ? islandView.vessels : [];
  const transition=reel && !frozen && reel.offset<.35 && reel.transition;
  const priorWeather = transition ? transition.weather : blend ? blend.weather : frame[8];
  // The normal light clock can finish before a new air mass has settled.
  const timedWeather = blend?.weatherDuration && Number.isFinite(data.dailyWeatherFrom)
    && islandView.minute >= data.dailyWeatherFrom;
  const p = transition ? reel.offset/.35 : timedWeather ? Math.min(1,Math.max(0,(now-blend.start)/blend.weatherDuration)) : 1;
  const weatherBlend = transition || timedWeather ? p*p*(3-2*p) : priorWeather === frame[8] ? 1 : ease;
  const dayBlend = p < 1;
  const priorClimate=transition ? transition.climate : blend?.climate;
  let climate = dayBlend ? islandPaintClimate(priorClimate, observed, weatherBlend) : observed;
  if(calendarClock && observed){
    // Only solar heating varies within an observation. Keep the sampled
    // weather, snow and thaw flags, including the existing wind transition.
    const t=observed.amp ? observed.startTemp+
      (solarTemperature(skyMinute,observed.amp)-observed.origin) : observed.t;
    if(climate.t!==t)climate={...climate,t};
    const label=t.toFixed(1);
    if(islandView.temperatureLabel!==label){
      islandView.temperatureLabel=label;
      number("temperature",label,"°C");
    }
  }
  if (blend && progress === 1 && !dayBlend) lightTween = null;
  // Only the animation loop supplies a step. Pulses, exports and repaints never move the clouds.
  if (step) {
    const wind = step * (1 + Math.min(2, (climate?.wind ?? 0) / 10));
    windPhase += wind;
    drift += wind * (climate?.direction?.x ?? 1);
  }
  const place=typeof activePlace==="undefined"?"main":activePlace;
  const {trip,services}=islandView;
  if(trip){
    // Date positions, including late joins and a paused day, use one absolute clock.
    islandView.exchangeTick=calendarClock?trip[0]+outingSeconds/10:reel?.tick??(life?life.k+outingSeconds*data.speed/60:
      !moving && islandView.exchangeTick!=null?islandView.exchangeTick:
      isNow()?Math.max(trip[0],Math.min(trip[0]+4,clockTickAt(Date.now()/1000-data.start))):islandView.minute);
  }
  // During a flight the camera's animation frames already paint the landscape.
  if(step && typeof islandCamera!=="undefined" && islandCamera?.flying)return;
  if(place==="map" && islandView.harbor){
    const vessel=ship||islandView.chartShip;
    const position=ship?passageProgress:1;
    const extra=!vessel||position<1 ? 0 : reel?Math.max(0,(clockElapsed(reel.tick)-clockElapsed(vessel.at))-vessel.seconds)
      : isNow()?Math.max(0,(now-islandView.passageStart)/1000-vessel.seconds)
      : islandView.crossing?.mode==="manual"?Math.max(0,islandView.crossing.elapsed/1000-vessel.seconds):4;
    islandChart.draw(scene,{seed:habitat.seed,tide:frame[9],minute:islandView.minute,row:islandView.harbor,panorama:true,
      ship:vessel,progress:position,extra,lite,force:exact||!step,trip,exchangeTick:islandView.exchangeTick});
  }else{
    const visualTime=reel ? reel.phase : phase;
    const windTime=reel ? reel.wind : windPhase;
    const exchange=trip && life?residentExchange(frame[9],outingSeconds):undefined;
    const crewPoses=life && place==="main"?
      residentPoses(frame[9],outingSeconds,exchange,climate?.snow,true):undefined;
    const riverSeconds=clockElapsed(tick);
    paintIsland(scene, frame, data.start, visualTime, data.speed, windTime, habitat,
              {place,harbor:islandView.harbor,camera:islandView.harbor && typeof islandCamera!=="undefined" && islandCamera?.view,
               crewPoses,rooms:life?.rooms,townLife:life?.town,lifeSeconds:outingSeconds,riverSeconds,
               precaution:islandView.precaution,
               climate,show,animals,removed,people,outingSeconds,impact:animatedImpact(),still:!moving,replayTick:reel?.tick,
               calendar:islandView.calendar,lunar:islandView.lunar,festival:islandView.festival,
               trip,services,exchange,exchangeTick:islandView.exchangeTick,
               lite,drift:reel?reel.drift:drift,lightMinute,skyMinute,faunaMinute,shootingProgress,vessels,passageProgress,priorWeather,weatherBlend,
               dayBlend,priorShow:timedWeather && progress===1 ? undefined : blend?.show,priorClimate});
  }
  if (lite) paintCost = paintCost * .75 + (performance.now() - now) * .25;
}
function toggleMotion(redraw = !moving) {
  if(!moving || document.hidden || !inView)flushEarlyFrames();
  if(liveSceneClock && !reel && isNow() && liveSceneClock.k!==islandView?.minute)liveSceneClock=null;
  if (passageExpiry!=null) {clearTimeout(passageExpiry);passageExpiry=null;}
  if (loop !== null) clearInterval(loop);
  loop = null;
  lightTween = tideTween = null;
  if (!islandView) return;
  if(islandView.crossing)islandView.crossing.stamp=performance.now();
  if (islandView.impact) islandView.impact.stamp=performance.now();
  byId("still").style.display = moving ? "none" : "";
  const button = byId("motion");
  button.setAttribute("aria-pressed",String(frozen));
  button.setAttribute("aria-label",button.title = frozen ? "退出定格，恢复连续画面" : "暂停画面，回放时每天只看末帧");
  if(reel)reel.last=performance.now();
  if (document.hidden || !inView) return;
  if (redraw) paint();
  if (!moving || reel) return;
  // Leave mobile devices time for touch input between paints. Advance the
  // animation by elapsed time, independent of the chosen frame interval.
  const interval = () => smallScreen.matches ? Math.max(67, Math.min(125, Math.ceil(paintCost * 3))) : 50;
  let last = performance.now(), delay = interval();
  function animate() {
    const now = performance.now(), dt = (now - last) / 1000 * (data.speed ?? 1);
    last = now;
    if (document.hidden || !inView) return;
    phase += dt;
    paint(false, dt);
    const next = interval();
    if (Math.abs(delay - next) >= 6) {
      clearInterval(loop);
      delay = next;
      loop = setInterval(animate, delay);
    }
  }
  loop = setInterval(animate, delay);
}
if (typeof IntersectionObserver !== "undefined") {
  new IntersectionObserver(entries => {
    const visible = entries.at(-1).isIntersecting;
    if (visible === inView) return;
    inView = visible;
    toggleMotion(true);
  }).observe(scene);
}
smallScreen.addEventListener?.("change", () => toggleMotion(true));
let whenTimer = null, whenSecond, whenLogFrame, whenPageHidden = false;
function syncTimelineClock() {
  if (whenTimer !== null) {
    clearTimeout(whenTimer);
    whenTimer = null;
  }
  if (document.hidden || whenPageHidden || (reel && !Number.isFinite(reel.tick))) return;
  const minute = data.frames[index][0];
  if (whenLogFrame !== minute) whenLogFrame = null;
  const pulse = whenLogFrame == null && isNow() ? pulseAt : null;
  const now = Date.now();
  // Match the seven-second pulse window. Neither a pulse nor a frame refresh
  // should put the sample's timestamp back over a fresh wall-clock reading.
  const age = pulse != null ? now - pulse * 1000 : Infinity;
  const ticking = !missed && Math.abs(age) <= 7000;
  const second = reel ? Math.floor(data.start)+Math.floor(clockElapsed(reel.tick))
    : ticking ? Math.floor(now / 1000) : pulse ?? data.start + seconds(minute);
  if (whenSecond !== second) {
    if(ticking && !inView && !reel)syncResidentPanel();
    const label = zoneStamp(second);
    number("when", label.slice(-8), label.slice(5,10).replace("-","/") + " 北京时间");
    whenSecond = second;
  }
  if (ticking) {
    const delay = Math.min(1000 - now % 1000, Math.floor(7000 - age) + 1);
    whenTimer = setTimeout(syncTimelineClock, delay);
  }
}
document.addEventListener?.("visibilitychange", () => {
  syncTimelineClock();
  toggleMotion(true);
});
if (typeof window !== "undefined") {
  window.addEventListener?.("pagehide", () => { whenPageHidden = true; syncTimelineClock(); });
  window.addEventListener?.("pageshow", () => { whenPageHidden = false; syncTimelineClock(); });
}
byId("motion").onclick = () => {
  if(!reel && !moving && !frozen){moving=true;toggleMotion(true);return}
  switchFreeze(!frozen);
};
function number(id, v, unit = "") {
  const b = byId(id);
  b.textContent = v ?? "";
  if (unit && v != null) {
    const small = document.createElement("small");
    small.textContent = unit;
    b.append(small);
  }
}
function liveIsStale(){
  return isNow() && (missed || pulseAt==null || Date.now()/1000-pulseAt>7);
}
function updateStatus() {
  const status = byId("status");
  const stale=liveIsStale(), waiting=pulseAt!=null || missed;
  const review=!following || frozen || playing || !!reel;
  const archive=!live && onlineDates();
  const label = reel ? (reel.loading?"读档中":reel.error?"读档失败":reel.done?"回放结束":!playing?"已暂停":reel.wait?"等待记录":frozen?"定格回放":"回放中")
    : !following?"回看中":({completed:"已封存",stopped:"已停止",low_disk:"存档空间不足",incomplete:"观测中断"})[data.status]
    || (stale ? (waiting?"等待更新":"正在连接") : !live ? "离线快照" : frozen?"画面定格":"实时观测");
  if(status.textContent!==label)status.textContent=label;
  status.classList.toggle("warn",stale || !!reel?.error || ["stopped","low_disk","incomplete"].includes(data.status));
  status.classList.toggle("review",review || !isNow());
  status.title = isNow() && !stale ? `${transport} · ${hhmmss(pulseAt)}` : "";

  const button=byId("latest"), caption=byId("nowText");
  const mode=archive || (isRunning() && review)?"return":!isRunning()?"end":
    stale?(waiting?"retry":"connect"):"live";
  const name={return:"回到实时",end:"末帧",retry:"等待更新",connect:"连接中",live:"实时"}[mode];
  if(caption.textContent===name)return;
  const hint={return:"回到实时并跟随新记录",end:"跳到最后一帧",retry:"等待更新，点击重新连接",
    connect:"连接中，点击重试",live:"实时观测，跟随最新记录"}[mode];
  caption.textContent=name;
  button.setAttribute("data-mode",mode);
  button.setAttribute("aria-label",hint);
  button.title=`${hint}（画布按 L）`;
}
// One island date is four world ticks. Packet frame positions are sparse and
// may change with each live update. Keep the playhead in absolute tick units.
const dayOf=k=>Math.floor(k/4);
const frameTick=(i,packet=data)=>Math.round(packet.frames[i][0]*packet.speed);
const firstTick=packet=>frameTick(0,packet);
const lastTick=packet=>frameTick(packet.frames.length-1,packet);
// A container may restart halfway through a date. Its first observation
// can be tick 2 of that date, with no available opening tick.
const includesDate=(packet,day)=>firstTick(packet)<day*4+4 && lastTick(packet)>=day*4;
const dateBrief=d=>islandDateParts(4*d).map((v,i)=>i?pad(v):v).join("/");
const dateHome=()=>pendingPacket??data;
const onlineDates=()=>typeof location!=="undefined" && /^https?:$/.test(location.protocol) &&
  (live || Array.isArray(dateHome().days));
const dateBounds=()=>{
  const p=dateHome(), volumes=onlineDates()?p.days:null;
  return [volumes?.length ? Math.min(dayOf(clockVolumeTick(volumes[0],p)),dayOf(firstTick(p))) : dayOf(firstTick(p)),
    dayOf(p.observedThrough??lastTick(p))];
};
const playRates=[.25,.5,1,2,4,8,16,32];
const validRate=n=>playRates.includes(+n)?+n:4;
let rate=4;
try{rate=validRate(localStorage.getItem("tide.replayRate"))}catch{}
function changeRate(n){
  rate=validRate(n);
  if(reel){
    reel.last=performance.now();
    reel.labelKey=null;
    replayPosition();
  }else if(playing && !data.dailyFrames)setPlaying(true);
  syncRateTitle();
  try{localStorage.setItem("tide.replayRate",String(rate))}catch{}
}
function syncRateTitle(){
  const speed=byId("replaySpeed");
  if(!speed)return;
  const unit=frozen?1:clockTickSeconds(reel?reel.day*4:data.frames[index]?frameTick(index):0);
  speed.value=String(rate);
  speed.title=`回放倍速 · 每天 ${Number((4*unit/rate).toFixed(3))} 秒`;
}
function installIslandDayNav(){
  const nav=byId("dayNav");
  if(!nav)return {sync(){}};
  const button=byId("pickDates"),dialog=byId("dateDialog"),speed=byId("replaySpeed");
  const nodes=prefix=>["Year","Month","Date"].map(part=>byId(prefix+part));
  const current=nodes("day"),from=nodes("from"),to=nodes("to");
  const read=([y,m,d])=>(+y.value-1)*360+(+m.value-1)*30+(+d.value-1);
  const here=()=>reel?.day??dayOf(frameTick(index));
  function fill(select,lo,hi,n,unit){
    const key=lo+"-"+hi;
    if(select.dataset.dates!==key){
      select.dataset.dates=key;
      select.replaceChildren();
      for(let i=lo;i<=hi;i++){
        const o=document.createElement("option");
        o.value=String(i);o.textContent=(unit==="年"?i:pad(i))+unit;select.append(o);
      }
    }
    select.value=String(Math.max(lo,Math.min(hi,n)));
  }
  function dates(fields,d){
    const [y,m,date]=fields,[low,high]=dateBounds();
    const [y0,m0,d0]=islandDateParts(low*4),[y1,m1,d1]=islandDateParts(high*4);
    const [yr,mo,dy]=d==null?fields.map(s=>Number(s.value)):islandDateParts(d*4);
    fill(y,y0,y1,yr,"年");
    fill(m,+y.value===y0?m0:1,+y.value===y1?m1:12,mo,"月");
    fill(date,+y.value===y0 && +m.value===m0?d0:1,+y.value===y1 && +m.value===m1?d1:30,dy,"日");
  }
  const prev=byId("dayPrev"),next=byId("dayNext");
  function sync(){
    const [lo,hi]=dateBounds();
    nav.hidden=!data.dailyFrames || lo>hi;
    if(nav.hidden)return;
    const d=here();
    dates(current,d);
    prev.disabled=d<=lo;next.disabled=d>=hi;
    if(d<lo)current[2].value="";
  }
  for(const select of current)select.onchange=()=>{
    dates(current);const d=read(current);replayDates(d,d);
  };
  prev.onclick=()=>replayDates(here()-1,here()-1);
  next.onclick=()=>replayDates(here()+1,here()+1);
  if(speed){
    changeRate(rate);
    speed.onchange=()=>changeRate(speed.value);
  }
  if(button && dialog){
    const form=byId("pickForm"),pickSpeed=byId("dateSpeed"),still=byId("useStill");
    let multiple=false,resume=false;
    function check(){
      const a=read(from),b=multiple?read(to):a,n=b-a+1;
      const perDay=d=>Number(((still.checked?4:4*clockTickSeconds(d*4,dateHome()))/validRate(pickSpeed.value)).toFixed(3));
      const unit=perDay(a)===perDay(b)?perDay(a):`${perDay(a)} → ${perDay(b)}`;
      const bad=b<a;
      const summary=byId("dateSummary");
      summary.classList.toggle("warn",bad);
      summary.textContent=bad?"结束日不能早于开始日":`${n} 天 · 每天 ${unit} 秒`;
      byId("startDates").disabled=bad;
    }
    function chooseRange(value){
      multiple=value;
      byId("oneDate").setAttribute("aria-pressed",String(!value));
      byId("manyDates").setAttribute("aria-pressed",String(value));
      byId("dateTo").hidden=!value;
      text("fromLabel",value?"开始日":"播放日");
      check();
    }
    button.onclick=()=>{
      resume=playing;
      if(resume)setPlaying(false);
      const [lo,hi]=dateBounds();
      const first=reel?.from??Math.max(lo,here());
      dates(from,first);dates(to,reel?.to??Math.min(first+6,hi));
      pickSpeed.innerHTML=speed.innerHTML;
      pickSpeed.value=String(rate);still.checked=frozen;
      chooseRange(!!reel && reel.from!==reel.to);
      dialog.showModal();
    };
    byId("closeDates").onclick=()=>dialog.close();
    dialog.onclose=()=>{if(resume && reel && !reel.done)setPlaying(true);resume=false;};
    byId("oneDate").onclick=()=>chooseRange(false);
    byId("manyDates").onclick=()=>chooseRange(true);
    for(const group of [from,to])for(const field of group)field.onchange=()=>{dates(group);check()};
    still.onchange=pickSpeed.onchange=check;
    form.onsubmit=e=>{
      e.preventDefault();
      const a=read(from),b=multiple?read(to):a;
      if(a>b)return check();
      resume=false;dialog.close();
      frozen=still.checked;moving=!frozen;
      changeRate(pickSpeed.value);
      replayDates(a,b,{focus:true});
    };
  }
  return {sync};
}
const islandDayNav=installIslandDayNav();

// Retain only the visible volume and the latest live packet. Incoming SSE
// deltas must not replace a selected day's transient tail or restart its clock.
function holdLivePacket(next){
  if(!reel || !live)return deferLiveFrame(next);
  if(next.last<pendingPacket.last)return true;
  const old=pendingPacket;
  pendingPacket=next;
  nextStateSync=Date.now()+10000;
  if(next.status!=="running")stopStream();
  if(next.events.length!==old.events.length || next.day!==old.day ||
     next.events.at(-1)?.[0]!==old.events.at(-1)?.[0]){
    if(logState.remote && logState.page===1 && !logBusy())loadJournal(1,{},true);
    else logState.refresh=true;
  }else retryJournalOnData();
  if(reel.partial && playing && !frozen && !reel.loading && lastTick(next)>lastTick(data)){
    const d=reel.day;
    if(includesDate(next,d)){
      data=next;
      locateDay(reel,d,reel.offset,false);
      return true;
    }
  }
  islandDayNav.sync();
  return true;
}
function replayLabel(){
  const action=playing?"暂停回放":reel?.done?"重新播放":reel?"继续回放":
    frozen?"定格回放，每天只看末帧":"按日快放";
  play.setAttribute("aria-label",action);
  play.title=`${action}（画布按空格）`;
  play.classList.toggle("playing",playing);
  const info=byId("replayInfo");
  if(!info)return;
  info.hidden=!reel;
  if(!reel){
    byId("cueMarks")?.replaceChildren();
    return;
  }
  const r=reel;
  text("playKind",r.error?"无法回放":r.loading?"正在读取":r.done?(r.partial?"已到最新记录":"回放结束"):
    (frozen?"定格":"回放")+(playing?(r.wait?" · 等待记录":""):" · 已暂停"));
  if(r.error || r.loading){
    byId("cueJump").hidden=true;
    text("cueText",r.error||dateBrief(r.day));
    return;
  }
  const active=r.notes.filter(([k])=>k<=r.tick).at(-1)?.[0];
  const offset=k=>span(Math.round(clockElapsed(k)-clockElapsed(r.day*4))).slice(-5);
  const here=r.notes.filter(([k,s])=>k===active && !(k===r.cue && s===r.note)).map(([,s])=>s).join("、");
  const tag=r.note?`所选 ${offset(r.cue)}  ${r.note}`:"";
  const current=here?`${offset(active)}  ${here}`:"";
  const labels=[r.skipped?`跳过 ${r.skipped} 天缺测`:"",r.incomplete?"仅回放有记录的时段":"",tag,current].filter(Boolean);
  const upcoming=r.notes.find(([k])=>k>r.tick);
  const hint=labels.join("　·　") || (upcoming?`下一条 ${offset(upcoming[0])}  ${upcoming[1]}`:
    r.partial?"当日记录尚未结束":frozen?"每天只显示最后一帧":"当天没有日志");
  byId("cueText").title=hint;
  text("cueText",hint);
  byId("cueJump").hidden=r.cue==null || r.cue===frameTick(r.first) || frozen;
}
function replayPosition(){
  const r=reel;
  if(!r || r.loading || r.error)return;
  const n=r.to-r.from+1,one=n===1;
  const pos=r.day-r.from+(r.done&&(!r.partial||frozen)?1:r.offset/4);
  const length=4*clockTickSeconds(r.day*4);
  const sec=Math.floor(r.offset*(frozen?1:clockTickSeconds(r.day*4))+1e-6);
  const label=one?(frozen?"当天末帧":r.wait?"等待记录":"当日进度"):
    `第 ${r.day-r.from+1} / ${n} 天`;
  const fraction=Math.max(0,Math.min(1,pos/n));
  range.max=n*400;
  range.value=Math.round(pos*400);
  range.style.setProperty("--portion",`${fraction*100}%`);
  range.setAttribute("aria-label",one?"当天回放进度":"日期范围回放进度");
  const time=clockLabel(r.tick);
  const stampKey=`${r.day}/${time}/${label}/${sec}`;
  if(r.labelKey===stampKey)return;
  r.labelKey=stampKey;
  text("begin",one?span(sec).slice(-5):dateBrief(r.from));
  text("end",one?span(frozen?4:length).slice(-5):dateBrief(r.to));
  text("span",label);
  text("islandClock",`岛上 ${time}`);
  text("cycle",`第 ${Math.floor(r.sample/1440)+1} 轮 · ${frozen?"定格 ":""}${rate}×`);
  range.setAttribute("aria-valuetext",`${islandDate(r.sample)}，${label}，${time}`);
  syncTimelineClock();
}
function dayMarks(r){
  const marks=byId("cueMarks");
  if(!marks)return;
  marks.replaceChildren();
  if(r.from!==r.to || frozen)return;
  const ticks=new Set(r.notes.map(([k])=>k));
  if(r.cue!=null)ticks.add(r.cue);
  for(const k of ticks){
    const pin=document.createElement("i");
    pin.style.left=(k-4*r.day)*25+"%";
    if(k===r.cue)pin.className="chosen";
    marks.append(pin);
  }
}
function showReplay(r,force=false){
  const start=r.day*4;
  const t=frozen?frameTick(r.end):start+Math.min(r.until-.000001,r.offset);
  const sample=Math.floor(t);
  const target=frozen?r.end:Math.min(r.end,Math.max(r.first,islandRecordIndex(data.frames,sample/data.speed)));
  const changed=force || r.sample!==sample || index!==target;
  r.tick=t;r.sample=sample;
  index=target;
  if(changed){
    r.labelKey=null;
    refreshFrame();
  }else{
    replayPosition();
    if(!frozen)paint();
  }
}
function replayFailure(r,message){
  if(r!==reel)return;
  linkedResident=-1;
  r.loading=false;r.error=message;
  setPlaying(false);
}
function missingDate(r,day,next,focus){
  if(next>day && next<=r.to){
    r.skipped+=next-day;
    return enterDay(next,0,focus);
  }
  return replayFailure(r,`${dateBrief(day)} 未观测，请另选日期`);
}
function locateDay(r,day,offset=0,focus=false){
  const a=4*day;
  const first=islandRecordIndex(data.frames,(a-1)/data.speed)+1;
  const end=islandRecordIndex(data.frames,(a+3)/data.speed);
  if(end<first){
    const next=first<data.frames.length?dayOf(frameTick(first)):null;
    return missingDate(r,day,next,focus);
  }
  const notes=[];
  let lo=0,hi=data.events.length;
  while(lo<hi){
    const mid=(lo+hi)>>>1;
    if(Math.round(data.events[mid][0]*data.speed)<a)lo=mid+1;
    else hi=mid;
  }
  for(let i=lo;i<data.events.length;i++){
    const [m,body]=data.events[i];
    const k=Math.round(m*data.speed);
    if(k>=a+4)break;
    if(k>=a)notes.push([k,body]);
  }
  const partial=lastTick(data)<a+4 && data.status!=="completed";
  const begin=frameTick(first)-a;
  // A four-tick island date straddles a six-tick sample every third day.
  // The service deliberately omits unsampled minutes while stopped.
  const until=!partial && !hasDateEnd(a)?2:4;
  Object.assign(r,{day,first,end,notes,partial,until,incomplete:begin>0||until<4,
    wait:false,loading:false,error:"",last:performance.now()});
  r.offset=Math.min(frozen?offset:Math.max(begin,offset),replayLimit(r));
  if(r.cue!=null){
    const at=notes.filter(([k])=>k===r.cue);
    const found=at.find(([,body])=>body===r.note)??at.find(([,body])=>placeForNote(body)===r.place)??at[0];
    // Most work and meals do not create journal notes. Preserve a verified
    // selection even when an unrelated event shares its opening tick.
    if(typeof crewReviewNote==="function" && crewReviewNote(r.cue,r.note))r.place="main";
    else r.note=found?.[1]??data.shows?.find(e=>e.at<=r.cue && r.cue<e.until)?.title;
    if(!r.place)r.place=placeForNote(r.note);
    if(focus && linkedResident<0 && r.place==="main" && r.note?.startsWith("人物 · ")){
      const person=islandActivities(r.cue).find(p=>p.lead ||
        (weatherPreparation(p) && r.note.startsWith("人物 · 明日")) ||
        (recordedFishing(p) && r.note.includes("满载而归")));
      if(person)linkedResident=crewRoles.indexOf(person.kind);
    }
    if(r.place==="all" && (!(a>=data.harborFrom) ||
       !(observedTownDay(data.visits,r.cue) || data.vessels?.some(v=>v.at===r.cue))))r.place="main";
  }
  if(focus && r.place && typeof choosePlace==="function")choosePlace(r.place);
  if(focus || dayOf(islandView?.minute)!==day)islandView=null;
  dayMarks(r);
  showReplay(r,true);
  if(focus){
    const reset=byId("zoomReset");
    if(r.place && r.place!=="all" && reset && !reset.disabled)reset.click?.();
    followLinkedResident();
    scene.focus?.({preventScroll:true});
    scene.parentElement?.scrollIntoView?.({block:"nearest",behavior:"instant"});
  }
}
function enterDay(day,offset=0,focus=false,continuous=false){
  const r=reel,a=day*4,volume=clockVolumeAt(a,dateHome());
  r.request?.abort();r.request=null;
  r.transition=continuous && !frozen && islandView ?
    {weather:recordedWeather,climate:islandView.climate}:null;
  r.day=day;r.error="";r.done=false;
  const home=dateHome();
  const contains=p=>includesDate(p,day) &&
    (firstTick(p)<=a || p.day===volume || !home.days?.includes(volume));
  function display(packet){
    const changed=data!==packet;
    data=packet;
    if(changed)index=0;
    locateDay(r,day,offset,focus);
    if(changed){
      if(!live){logState.page=1; journal()}
      else dayPicker();
    }
  }
  if(contains(data) || contains(home)){
    return display(!contains(data) || (contains(home) && lastTick(home)>lastTick(data)) ? home : data);
  }
  if(!onlineDates())return replayFailure(r,"此离线文件中没有该日记录");
  const current=clockVolumeAt(home.observedThrough??lastTick(home),home);
  const archived=home.days?.includes(volume);
  if(!archived && volume<current){
    const next=home.days?.find(n=>n>volume)??current;
    return missingDate(r,day,dayOf(clockVolumeTick(next,home)),focus);
  }
  const url=archived?`/day/${volume}.json`:"/state.json";
  const request=r.request=new AbortController();
  r.loading=true;replayLabel();updateStatus();
  const timer=setTimeout(()=>request.abort(),12000);
  fetchData(url,request.signal).then(packet=>{
    if(reel!==r || r.request!==request)return;
    if(!packet?.frames?.length || packet.speed!==home.speed || packet.start!==home.start)
      throw Error("missing day");
    if(!includesDate(packet,day)){
      const next=a<firstTick(packet)?dayOf(firstTick(packet)):dayOf(clockVolumeTick(volume+1,home));
      return missingDate(r,day,next,focus);
    }
    display(packet);
  }).catch(()=>{
    if(reel===r && r.request===request)replayFailure(r,`${dateBrief(day)} 读档失败，可从头重试`);
  }).finally(()=>clearTimeout(timer));
}
function replayLimit(r){
  if(frozen)return 4;
  if(!r.partial)return r.until;
  const observed=lastTick(data);
  const fraction=live?Math.min(.99999,Math.max(0,clockTickAt(Date.now()/1000-data.start)-observed)):0;
  return Math.min(4,Math.max(0,observed-r.day*4+fraction));
}
function advanceReplay(now=performance.now()){
  const r=reel;
  if(!playing || !r || r.loading || r.error || r.done)return;
  const dt=Math.max(0,now-r.last);r.last=now;
  if(document.hidden || whenPageHidden || !inView)return;
  // One rate applies to the whole selection, including storms and short visits.
  // Still mode shows exactly one stored end frame per date, even on slow phones.
  const unit=frozen?1:clockTickSeconds(r.day*4);
  const step=dt*rate/unit/1000;
  const limit=replayLimit(r);
  const next=r.offset+step;
  if(!frozen && moving && r.offset<limit){
    // A short weather animation stays legible at 32×. Celestial and vessel
    // paths, unlike decorative wind and ripples, follow the absolute playhead.
    const delta=Math.min(dt,250)/1000*data.speed*Math.min(1.6,Math.sqrt(rate));
    const wind=delta*(1+Math.min(2,(islandView?.climate?.wind??0)/10));
    r.phase+=delta;r.wind+=wind;r.drift+=wind*(islandView?.climate?.direction?.x??1);
  }
  const wait=r.partial && !frozen && next>=limit && isRunning();
  if(r.wait!==wait){r.wait=wait;replayLabel();updateStatus()}
  if(next>=limit && !wait){
    if(!r.partial && r.day<r.to){
      r.skipped=0;
      const nextUnit=frozen?1:clockTickSeconds((r.day+1)*4,dateHome());
      enterDay(r.day+1,Math.min((next-limit)*unit/nextUnit,3.999),false,true);
      if(!r.loading)r.last=now;
      return;
    }
    r.offset=limit;r.done=true;
    setPlaying(false);
    showReplay(r);
    return;
  }
  const before=r.offset;
  r.offset=Math.min(next,limit);
  if(before!==r.offset)showReplay(r);
}
function setPlaying(value){
  if(played)clearInterval(played);
  played=0;
  if(value && !reel){
    // Older exported files lack daily boundaries. Visit every saved frame at
    // the selected speed, without giving individual events extra time.
    if(!data.dailyFrames){
      if(following || index===latestIndex())seek(0,true,true);
      playing=true;
      played=setInterval(()=>{
        if(document.hidden || whenPageHidden || !inView)return;
        if(index<latestIndex()){index++;refreshFrame()}
        if(index===latestIndex())setPlaying(false);
      },1000/rate);
      replayLabel();updateStatus();return;
    }
    const first=dayOf(firstTick(data));
    const from=following || index===latestIndex()?first:Math.max(first,dayOf(frameTick(index)));
    return replayDates(from,dayOf(lastTick(data)));
  }
  if(value && (reel.done || reel.error))return restartReplay();
  playing=!!value;
  if(playing){
    if(reel.partial && !frozen && !reel.loading && lastTick(dateHome())>lastTick(data) &&
       includesDate(dateHome(),reel.day))enterDay(reel.day,reel.offset);
    reel.last=performance.now();
    played=setInterval(()=>advanceReplay(),frozen?45:smallScreen.matches?Math.max(67,Math.min(120,paintCost*3)):50);
  }
  replayLabel();updateStatus();
}
function replayDates(from,to,{cue,note,place,focus=true,offset=0}={}){
  if(!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from<0 || to<from)return;
  flushEarlyFrames();
  reel?.request?.abort();
  if(cue!=null && frozen){frozen=false;moving=true;changeRate(rate)}
  pendingPacket??=data;
  following=false;whenLogFrame=null;selectedLog=null;
  if(loop!==null)clearInterval(loop);
  loop=null;
  clearTimeout(passageExpiry);passageExpiry=null;
  lightTween=tideTween=null;
  reel={from,to,day:from,offset:0,phase:0,wind:0,drift:0,skipped:0,loading:true,done:false,place,cue,note,last:performance.now(),notes:[]};
  setPlaying(true);
  enterDay(from,offset,focus);
  toggleMotion(true);
}
function restartReplay(){
  if(!reel)return;
  const {from,to,cue,note,place}=reel;
  replayDates(from,to,{cue:frozen?undefined:cue,note:frozen?undefined:note,place});
}
function switchFreeze(on){
  frozen=on;moving=!on;
  changeRate(rate);
  if(reel && !reel.loading && !reel.error){
    const run=playing;
    const d=reel.day;
    reel.done=false;
    enterDay(d);
    if(run && !reel.error)setPlaying(true);
  }
  toggleMotion(true);
  updateStatus();
}
function leaveReplay(){
  if(!reel)return;
  reel.request?.abort();
  reel=null;playing=false;
  if(played)clearInterval(played);
  played=0;
  data=pendingPacket;pendingPacket=null;
  index=latestIndex();islandView=null;
  range.setAttribute("aria-label","选择观测时刻");
  replayLabel();
  journal();
}
function seek(i,replay=false,fromBar=false){
  const was=!!reel;
  if(was)leaveReplay();
  else if(playing)setPlaying(false);
  whenLogFrame = !fromBar && typeof selectedLog !== "undefined" ? selectedLog?.frame : null;
  islandView=null;
  index=Math.min(latestIndex(),Math.max(0,i));following=!replay && index===latestIndex();
  refreshFrame();
  flushEarlyFrames();
  if(was)toggleMotion(true);
}
play.onclick=()=>setPlaying(!playing);
range.oninput=()=>{
  if(!reel)return seek(Number(range.value),false,true);
  const value=Number(range.value)/400;
  const d=Math.min(reel.to,reel.from+Math.floor(value));
  setPlaying(false);
  enterDay(d,Math.min(4,(value-(d-reel.from))*4));
};
if(byId("restartDay"))byId("restartDay").onclick=restartReplay;
if(byId("cueJump"))byId("cueJump").onclick=()=>{
  if(!reel || reel.cue==null || frozen)return;
  enterDay(reel.day,reel.cue-reel.day*4);
  if(!reel.error)setPlaying(true);
};
byId("latest").onclick=()=>{
  if(!live && onlineDates()){location.assign("/");return}
  flushEarlyFrames();
  // A cancelled archive request must not apply its camera cue to a later replay.
  linkedResident=-1;
  selectedLog=null;
  const thaw=isRunning() && frozen, wasReplaying=!!reel;
  if(thaw){
    frozen=false;
    moving=!matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  seek(dateHome().frames.length-1,false,true);
  if(thaw){
    changeRate(rate);
    if(!wasReplaying)toggleMotion();
  }
  if(typeof connect==="function" && liveIsStale())connect();
  if(onlineDates() && typeof history!=="undefined" && location.search){
    const url=new URL(location.href);
    url.searchParams.delete("minute");url.searchParams.delete("note");url.searchParams.delete("follow");
    history.replaceState(history.state,"",url);
  }
};
if(byId("peopleBack"))byId("peopleBack").onclick=()=>{
  const minute=islandView.minute;
  const previous=previousActivity(minute);
  if(previous){
    const day=dayOf(previous.at),lamp=islandActivities(previous.at).some(p=>p.action==="lamp");
    const offset=clockIsNew(previous.at)?(lamp && previous.place==="main"?3:1):0;
    replayDates(day,day,{place:previous.place,offset});
  }
};

function refreshFrame(pulse = false) {
  if (!pulse){islandDayNav.sync();syncRateTitle()}
  const f = data.frames[index], m = f[0];
  syncTimelineClock();
  updateStatus();
  if(!reel){
    const behind=Math.max(0,seconds(data.frames.at(-1)[0])-seconds(m));
    const elapsed=isNow() && pulseAt!=null ? Math.max(0, Math.floor(pulseAt-data.start)) : seconds(m);
    const progress=following?`已观测 ${span(elapsed)}`:`${live?"距最新":"距末帧"} ${span(behind)}`;
    text("span",progress);
    byId("span").classList.toggle("behind",!following);
  }
  if (pulse && islandView) return;
  const previous = islandView?.minute,previousShow=islandView?.show,previousClimate=islandView?.climate;
  prepareIsland(f);
  markJournal(m);
  const {minute,cycle,season}=islandView;
  const dailyWeather = Number.isFinite(data.dailyWeatherFrom) && minute >= data.dailyWeatherFrom;
  if (reel || !moving || !inView || document.hidden || previous == null || previous > minute ||
      !isNow() || minute - previous > 5) {
    lightTween = null;
  } else if (minute !== previous) {
    const duration = 2000;
    const newWeather = Math.floor(previous/4) !== Math.floor(minute/4) || minute === data.dailyWeatherFrom ||
      recordedWeather !== islandView.weather || previousClimate?.k !== islandView.climate?.k;
    const weatherDuration = dailyWeather ? (newWeather ? 4000 : duration) : 0;
    lightTween = {from:previous, weather:recordedWeather, show:previousShow, climate:previousClimate,
      start:performance.now(), duration, weatherDuration};
  }
  recordedWeather = islandView.weather;
  if(typeof syncPlace!=="function")text("season",[seasons[season],skyNames[islandView.weather],islandView.festival?.name,islandView.show?.title].filter(Boolean).join(" · "));
  text("cycle",`第 ${cycle} 轮 · ${clockIsNew(minute)?1440:data.speed ?? 1}×`);
  text("islandClock",`岛上 ${clockLabel(minute)}`);
  text("tide",`潮位 ${f[9]}%`);
  if(reel){
    byId("span").classList.toggle("behind",false);
    replayPosition();
  }else{
    text("begin",labelAt(data.frames[0][0]));text("end",labelAt(data.frames.at(-1)[0]));
    range.max = latestIndex();
    range.value = index;
    range.style.setProperty("--portion",`${100*index/Math.max(1,latestIndex())}%`);
    range.setAttribute("aria-valuetext",following?labelAt(m):`${labelAt(m)}，${byId("span").textContent}`);
  }
  play.disabled=!reel && !data.dailyFrames && latestIndex()===0;
  replayLabel();
  paint();
}
function dayPicker(){
  const picker=byId("days"), days=data.days ?? [];
  picker.hidden=!days.length;
  if (picker.hidden) return;
  const selected=days.includes(data.day)?String(data.day):"";
  const key=selected+"|"+days.join(",");
  if(picker.dataset.days===key)return;
  picker.dataset.days=key;
  picker.replaceChildren();
  const add=(id,caption)=>{
    const option=document.createElement("option");
    option.value=id;option.textContent=caption;picker.append(option);
  };
  picker.title="切换实况与历史分卷，每卷记录从开服起算的 24 个现实小时";
  picker.setAttribute("aria-label","切换实况与历史分卷，每卷为现实 24 小时");
  add("","实况 · 近24小时");
  for(const d of days.slice().sort((a,b)=>b-a)){
    add(String(d),`历史第 ${d+1} 卷 · ${zoneStamp(data.start+d*86400).slice(0,10)}`);
  }
  picker.value=selected;
  picker.onchange=()=>{location.href=picker.value===""?"/":"/day/"+picker.value;};
}
function download(url,name){
  const a=document.createElement("a");a.download=name;a.href=url;a.click();
}
byId("save").onclick=()=>{
  paint(true);
  const c=document.createElement("canvas");c.width=1920;c.height=744;
  const ctx=c.getContext("2d");ctx.imageSmoothingEnabled=false;
  ctx.drawImage(scene,0,0,1920,744);
  download(c.toDataURL("image/png"),`潮汐岛_${fileStamp(data.frames[index][0])}.png`);
};
function replayCSV(){
  const routineColumns=data.routines?.length?["守塔人实际行动","守塔人体力与结果","渔民实际行动","渔民体力与结果",
    "东湾镇转出粮食份数","昨日准备","今日防护结果"]:[];
  const prepColumns=data.people?.some(weatherPreparation)?
    ["天气准备","准备消耗体力%","预报目标岛历","预报项目","预报概率%","次日实测"]:[];
  const fishingColumns=Number.isFinite(data.catchFrom) || data.meals?.length || data.people?.some(recordedFishing) ?
    ["垂钓结果","垂钓前食物储备%","垂钓后食物储备%","鱼汤掌勺","鱼获来源岛历"]: [];
  const servicesColumns=data.services?.length?["医疗等级","鱼市棚","粮仓附楼","接诊人次","候诊人次","互助工时","新增需求人次","跨岛往来"]:[];
  const townColumns=data.harbor?.length ? ["群岛结算日","山地针叶林","河谷阔叶林","湿地植被","沙丘植被","西礁植被","潮滩生物","日初露滩","鱼群指数","东湾住户","住房","受损房屋","存粮","收粮","渔获","食用","净售出","损耗","钱币","木料","择伐","修复","净建房","出海船数","开市摊数","灾害等级"] : [];
  const csv=["北京时间,已过秒数,岛上时间,轮次,季节,树木,海鸥,模拟天气,模拟潮位百分比,花朵,模拟土壤湿度,种子,岛上活动"
    +",岛历,气温°C,相对湿度%,气压hPa,风速m/s,风力级别,阵风m/s,阵风级别,降水强度mm/h,降水等级,雪形,积雪cm,雹径mm,树种,动物,天象,岛上设施,风向,风向角度,节日,农历,月相,节气"
    +(townColumns.length?","+townColumns.join(","):"")+(servicesColumns.length?","+servicesColumns.join(","):"")
    +(routineColumns.length?","+routineColumns.join(","):"")
    +(prepColumns.length?","+prepColumns.join(","):"")
    +(fishingColumns.length?","+fishingColumns.join(","):"")];
  for(const f of data.frames){
    // The CSV uses the inventory but has no removal animation.
    const {minute,clock,cycle,season,climate:c,grade,flora,fauna,show,habitat,festival,vessels,lunar,term,outings,people,weather}=islandState(f, false);
    const activity=[typeof visitorNames==="function"?visitorNames(f[0]):"",...vessels.map(v=>v.title),...people.map(outingTitle)].filter(Boolean).join("、");
    const structures=habitat ? Object.keys(habitat.builds).map(key=>buildNames[key]).join("、") : "";
    // Include each daily ledger only once, even when a day has many readings.
    const town=townColumns.length && minute%4===0 ? observedHarbor(minute) : null;
    const services=town && observedTownDay(data.services,minute);
    const prep=minute%4===0 && outings.find(weatherPreparation);
    const fishing=minute%4===0 && outings.find(recordedFishing);
    const meal=minute%4===0 && data.meals?.[islandRecordIndex(data.meals,minute)];
    const soup=meal?.[0]===minute;
    const routine=minute%4===0 && recordedRoutine(minute);
    const decision=routine && observedTownDay(data.decisions,minute);
    const result=minute%4===0 && precautionOutcome(minute);
    const duties=routine?crewRoles.flatMap((_,id)=>[
      routineTitle(routine[id+1],id,observedTownDay(data.visits,minute)),
      routineSummary(routine[id+1],decision?.[5+id])]):["","","",""];
    csv.push([stamp(f[0]),seconds(f[0]),clockIsNew(minute)?clockLabel(minute):zoneStamp(clock),cycle,seasons[season],
      f[6],f[7],skyNames[weather],...f.slice(9,13),activity,
      islandDate(minute),c && Number(c.t.toFixed(1)),c?.rh,c?.pressure,c?.wind,c && windGrade(c.wind),c?.gust,c && windGrade(c.gust),
      c?.rate,grade,c && flakeNames[c.flake],c?.snow,c?.hail,flora,fauna,show?.title,structures,
      c?.direction.name,c?.direction.degree,festival?.name,lunar?.label,lunar?.phaseName,term?.name,
      ...(town?[islandDate(minute),...town.slice(1)]:townColumns.map(()=>"")),
      ...(services?[...services.slice(1),tripTitle(observedTownDay(data.visits,minute))]:servicesColumns.map(()=>"")),
      ...(routineColumns.length?[...duties,routine?townTransferPortions(routine):"",
        result?prepJobs[result[1]].task:"",result?outcomeSummary(result):""]:[]),
      ...(prep?[prepJobs[prep.action].task,prep.cost,islandDate(prep.prep.forTick),prepRisks[prep.prep.risk],
        prep.prep.chance,prepObservation(prep.prep)]:prepColumns.map(()=>"")),
      ...(fishingColumns.length?[fishing?fishingResult(fishing):"",fishing?.stockBefore,fishing?.stockAfter,
        soup?tripRoles[meal[1]]:"",soup?islandDate(meal[2]):""]:[])].join(","));
  }
  return "\uFEFF"+csv.join("\r\n");
}
byId("csv").onclick=()=>{
  const url=URL.createObjectURL(new Blob([replayCSV()],{type:"text/csv;charset=utf-8"}));
  download(url,`潮汐岛_回放_${fileStamp(data.frames[0][0])}.csv`);setTimeout(()=>URL.revokeObjectURL(url),3000);
};
