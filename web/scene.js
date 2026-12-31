function islandMoment(elapsed, start, speed = 1) {
  const minute = Math.round(elapsed * speed);
  // hhmmss adds UTC+8. Supply island midnight in that same coordinate system.
  const calendarClock=typeof clockIsNew==="function" && clockIsNew(minute);
  const clock=calendarClock ? (minute%4)*21600-28800 : start+minute*60;
  return {
    minute, cycle: Math.floor(minute / 1440) + 1,
    season: Math.floor((minute % 1440) / 360), clock
  };
}
// These streams never consume layout, ecology or atmospheric random numbers.
function islandHash(seed,index,salt) {
  let v=(seed ^ Math.imul(index+1,0x9e3779b9) ^ salt)>>>0;
  v=Math.imul(v^(v>>>16),0x7feb352d);
  v=Math.imul(v^(v>>>15),0x846ca68b);
  return (v^(v>>>16))>>>0;
}
// k and anchor are ticks. The phase follows the instant, the date follows the whole island day.
const islandSynodicTicks = 118.12236;
function islandMoonPhase(k, anchor) {
  const turns = (k - anchor) / islandSynodicTicks;
  const phase = turns - Math.floor(turns);
  return phase === 1 ? 0 : phase;
}

// The Moon transits about 12 island hours after the Sun at full moon,
// six hours later at first quarter and six hours earlier at last quarter.
// Wrap the hour angle below the horizon, never at midnight in the visible sky.
function islandMoonPath(hour, phase) {
  const angle = (hour - 24*phase + 24) % 24 - 12;
  return {
    x:320 + Math.round(236*angle/6),
    elevation:Math.abs(angle)<6 ? .84*Math.cos(angle*Math.PI/12) : 0
  };
}

const islandLunar = (() => {
  const phases = ["朔月", "蛾眉月", "上弦月", "盈凸月", "满月", "亏凸月", "下弦月", "残月"];
  const months = ["正", "二", "三", "四", "五", "六", "七", "八", "九", "十", "十一", "腊"];
  const days = [
    "初一", "初二", "初三", "初四", "初五", "初六", "初七", "初八", "初九", "初十",
    "十一", "十二", "十三", "十四", "十五", "十六", "十七", "十八", "十九", "二十",
    "廿一", "廿二", "廿三", "廿四", "廿五", "廿六", "廿七", "廿八", "廿九", "三十"
  ];

  // One lunation is exactly 2,953,059 of these units. Only the whole units
  // of the anchor affect which side of midnight a conjunction falls on.
  const tickUnits = 25000, dayUnits = 4 * tickUnits;
  const moonUnits = Math.round(islandSynodicTicks * tickUnits);
  function dateAt(d, anchor) {
    // Compare back in ticks to avoid flooring an exact boundary one unit early.
    const nearest = Math.round(anchor * tickUnits);
    const epoch = nearest / tickUnits > anchor ? nearest - 1 : nearest;
    const n = Math.floor(((d + 1) * dayUnits - 1 - epoch) / moonUnits);
    const moon = epoch + n * moonUnits;
    const start = Math.floor(moon / dayUnits);
    const end = Math.floor((moon + moonUnits) / dayUnits);

    // Principal terms fall on days 15 + 30*i. A 29/30-day month holds at most
    // one. In a 13-month solstice span the sole empty month repeats its predecessor.
    const term = Math.floor((end - 1 - 15) / 30);
    const leap = 15 + 30 * term < start;
    const spring = Math.floor(term / 12); // Rain Water (i=0) names month 1, winter solstice (i=10) month 11.
    const month = term - 12 * spring + 1, day = d - start + 1;
    const label = `农历 ${leap ? "闰" : ""}${months[month - 1]}月${days[day - 1]}`;
    return { d, anchor, year: spring + 1, month, day, leap, length: end - start, label };
  }

  let last;
  return function islandLunar(k, anchor) {
    const d = Math.floor(k / 4);
    if (!last || last.d !== d || last.anchor !== anchor) last = dateAt(d, anchor);
    const { year, month, day, leap, length, label } = last;
    const phase = islandMoonPhase(k, anchor);
    const phaseName = phases[Math.floor(phase * 8 + 0.5) % 8];
    return { year, month, day, leap, length, phase, phaseName, label };
  };
})();

const islandTermNames=[
  "立春","雨水","惊蛰","春分","清明","谷雨",
  "立夏","小满","芒种","夏至","小暑","大暑",
  "立秋","处暑","白露","秋分","寒露","霜降",
  "立冬","小雪","大雪","冬至","小寒","大寒"
];
function islandSolarTerm(k) {
  const date=Math.floor(k/4)-360*Math.floor(k/1440);
  const index=Math.floor(date/15);
  return {name:islandTermNames[index],index,longitude:(315+15*index)%360,day:date%15+1};
}

const islandLunarFeasts={
  101:["spring","春节"],115:["lantern","元宵"],505:["dragon","端午"],
  707:["weave","七夕"],815:["moon","中秋"]
};
// Island month, first day, charm, label, duration in whole island days.
const islandFixedFeasts=[
  [3,12,"arbor","植树节",1],[4,15,"splash","傣族泼水节",3],
  [7,15,"naadam","蒙古族那达慕",3],[9,15,"harvest","佤族新米节",1],
  [10,1,"nation","国庆",1],[10,30,"pumpkin","万圣夜",1],[12,25,"christmas","圣诞",1]
];
function islandCalendarFestival(k,seed,lunar,anchor) {
  const today=Math.floor(k/4), date=today-360*Math.floor(today/360);
  const term=date%15===0?islandTermNames[date/15]:null;
  function feast(kind,name,start=today) {
    const year=Math.floor(start/360), day=start-year*360;
    return {kind,name,seed:islandHash(seed,year,0x55234000+day)};
  }

  // Use the next civil date under the same fixed-point calendar, including leap Decembers.
  if(lunar?.month===12 && lunar.day===lunar.length &&
      (anchor===undefined || islandLunar((today+1)*4,anchor).month===1))
    return feast("spring","除夕",today+1);
  const lunarDate=lunar && !lunar.leap?lunar.month*100+lunar.day:0;
  const traditional=islandLunarFeasts[lunarDate];
  if(traditional)return feast(...traditional);

  if(term==="清明")return feast("qingming",term);
  if(term==="冬至")return feast("solstice",term);
  if(lunarDate===303)return feast("embroider","壮族三月三");
  if(lunarDate===624)return feast("torch","彝族火把节");
  if(term==="立秋")return feast("autumnDrum","苗族赶秋节");

  for(const [month,day,kind,name,duration] of islandFixedFeasts){
    const offset=date-((month-1)*30+day-1);
    if(offset>=0 && offset<duration)return feast(kind,name,today-offset);
  }
  return null;
}

// Force a circular disc for the two full-moon dates. The unrounded
// astronomical phase still determines the next new moon and eclipses.
function islandAlmanac(minute,seed,calendar,show=null) {
  if(!calendar || minute<calendar.from)
    return {festival:islandFestival(minute,seed),lunar:null,term:null};
  const lunar=islandLunar(minute,calendar.anchor);
  const festival=islandCalendarFestival(minute,seed,lunar,calendar.anchor);
  // Composite the shadow over a full disc even when contacts straddle a date boundary.
  const eclipsed=show?.kind==="lunar" && show.at<=minute && minute<show.until;
  lunar.full=lunar.day===15 || lunar.day===16 || eclipsed;
  if(lunar.full)lunar.phaseName="满月";
  else if(lunar.phaseName==="满月")lunar.phaseName=lunar.phase<.5?"盈凸月":"亏凸月";
  return {lunar,term:islandSolarTerm(minute),festival};
}
const islandFeasts=[
  [1,1,"spring","春节"],[1,15,"lantern","元宵"],[3,12,"arbor","植树节"],
  [4,5,"qingming","清明"],[5,5,"dragon","端午"],[7,7,"weave","七夕"],
  [8,15,"moon","中秋"],[10,1,"nation","国庆"],[10,30,"pumpkin","万圣夜"],
  [12,7,"snow","大雪"],[12,21,"solstice","冬至"],[12,25,"christmas","圣诞"]
];
function islandFestival(minute,seed=0) {
  const day=Math.floor(minute/4)%360, year=Math.floor(minute/1440);
  for(const [m,d,kind,name] of islandFeasts){
    const date=(m-1)*30+d-1;
    const delta=day-date-(date===0&&day>=358?360:0);
    if(delta < -2 || delta > 1)continue;
    const rollover=date===0&&delta<0;
    return {kind,name:rollover?"除夕":name,seed:islandHash(seed,year+Number(rollover),0x55234000+date)};
  }
  return null;
}
const compassNames=["北","北东北","东北","东东北","东","东东南","东南","南东南",
  "南","南西南","西南","西西南","西","西西北","西北","北西北"];
function islandWind(minute,seed,speed) {
  if(speed<.3)return {degree:null,name:"静风",x:0,y:0};
  const stride=120, i=Math.floor(minute/stride), p=minute/stride-i;
  const bearing=n=>islandHash(seed,n,0x27496b13)*360/4294967296;
  const a=bearing(i), arc=(bearing(i+1)-a+540)%360-180;
  const degrees=(a+arc*p*p*(3-2*p)+12*Math.sin(minute*.031+seed%360)+360)%360;
  const degree=Math.round(degrees)%360,rad=degrees*Math.PI/180;
  return {degree,name:compassNames[Math.round(degree/22.5)%16]+"风",x:-Math.sin(rad),y:Math.cos(rad)};
}
function visibleSkyEvent(show,weather,minute){
  return show && minute>=show.at && minute<show.until && (weather<=1 || show.optics) ? show : null;
}
// A layout depends only on the saved seed. Trees, weather and construction can
// vary independently without rerolling earlier parts of the scene.
// Geometry depends only on the layout. Keep it separate from saved and replayed state.
const islandRidgeCache = new WeakMap();
const islandHexBytes = Array.from({length:256}, (_,i)=>i.toString(16).padStart(2,"0"));
const islandCloudLobes = [[.12, .1], [.3, .17], [.47, .245], [.59, .22], [.76, .14], [.89, .07]];
let cachedLayout;
function islandLayout(seed = 0) {
  if(cachedLayout?.seed===seed)return cachedLayout;
  let state=seed;
  const random=()=>{
    state=(state+0x6d2b79f5)>>>0;
    let n=Math.imul(state^(state>>>15),state|1);
    n^=n+Math.imul(n^(n>>>7),n|61);
    return ((n^(n>>>14))>>>0)/4294967296;
  };
  const jitter=n=>seed?Math.floor(random()*(2*n+1))-n:0;
  const pick=values=>values[seed?Math.floor(random()*values.length):0];
  const sites=[[254,161,36],[273,153,25],[297,146,36],[315,143,27],[393,145,24],
    [410,155,28],[229,167,22],[239,162,23],[333,137,18],[281,151,35],[400,156,29],[380,141,24],
    [264,163,22],[287,151,19],[307,151,22],[420,162,20],[320,145,32],[245,164,24],
    [388,147,30],[373,152,21],[219,168,17],[346,151,16],[413,163,23],[295,159,16],
    [257,166,20],[383,153,17],[427,164,19],[278,160,17],[235,170,14],[324,152,18],
    [402,163,19],[254,168,19]].map(([x,y,h],i)=>[
      x+jitter(2),y,h+jitter(3),seed?random()<.45:i%3===0||i%5===3,
      seed?Math.floor(random()*6):i+Math.floor(i/3)
    ]);
  if(seed){
    for(let i=sites.length-1;i>0;i--){
      const j=Math.floor(random()*(i+1));
      [sites[i],sites[j]]=[sites[j],sites[i]];
    }
    // Keep the first two trees clear of the houses on both slopes.
    const left=sites.findIndex(([x])=>x<272);
    [sites[0],sites[left]]=[sites[left],sites[0]];
    const right=sites.findIndex(([x])=>x>402);
    [sites[1],sites[right]]=[sites[right],sites[1]];
  }
  const clouds=[[-45,61,138,.64],[115,84,65,.69],[460,52,106,.77],
    [538,100,174,.82],[23,103,88,.86],[399,89,51,.55],[204,34,38,.5]]
    .map(([x,y,w,scale])=>[x+jitter(72),y+jitter(10),w+jitter(Math.floor(w*.13)),scale+jitter(9)/100]);
  // Retire the original four rock pairs without changing the seeded sequence
  // of roof colours, boat trim and blossoms on existing islands.
  if(seed)for(let i=0;i<28;i++)random();
  const huts=[0,1].map(()=>({
    roof:pick(["#dc5440","#43899a","#c88348","#b45b4e","#5d9180"]),
    plaster:pick(["#fff1c7","#f8dbb1","#d8eee4","#ffe6ce"]),
    trim:pick(["#985f3f","#398075","#335f80","#9d5647"]),
    smoke:seed?random():0,
    shift:jitter(4)
  }));
  const boats=[0,1].map(()=>({
    stripe:pick(["#dc5440","#308587","#fba94a","#4673a2","#ab4c63"]),
    sail:pick(["#ffaf65","#aad9d7","#f28f80","#f5d172"])
  }));
  const petals=Array.from({length:40},(_,i)=>seed?
    pick(["#fff4b5","#f79687","#ffd268","#fde9ef","#c3a0ee"]):i%2?"#fff4b5":"#f79687");
  const layout={seed,sites,clouds,huts,boats,petals,birdX:jitter(70),birdY:jitter(7)};
  changeLandscape(layout);
  cachedLayout=layout;
  return cachedLayout;
}
function gullPosition(layout,i,minute,phase,escape=0){
  // Glide in a continuous oval. Each bird banks back near the edge of its range.
  const angle=layout.birdX*.021+i*2.4+minute*.002+phase*(.012+i*.00054);
  const x=318+(202+i%3*24)*Math.sin(angle)+12*Math.sin(angle*2+i)+escape*(i%2?92:-92);
  const base=49+layout.birdY+(i*19)%42+Math.cos(angle)*9+Math.sin(phase*.23+i*5)*3;
  const edge=Math.max(0,Math.min(1,(98-Math.abs(x-357))/71));
  const climb=edge*edge*(3-2*edge);
  const above=11+(i*5)%18+Math.sin(angle*2+i)*2;
  return {x:Math.round(x),y:Math.round(base+(above-base)*climb-125*escape*escape)};
}
function paintSkyLanterns({c,rect,ellipse,day,phase,still,lite,wind,weather,climate,
                           priorWeather,weatherBlend,sunX,sunY,discAlpha},seed,priorClimate){
  const smooth=v=>{v=Math.max(0,Math.min(1,v));return v*v*(3-2*v);};
  function visibility(w,air){
    if([9,10,11,12,13,14,16,17,19,20,21,25,26,27,28,30,31,32,33,34].includes(w))return 0;
    const breeze=Math.max((air?.wind??4)/19,(air?.gust??7)/32);
    const mist=[2,4,7,8,15,18,29].includes(w) ? .52 : w===3 ? .75 : 1;
    return mist*smooth((.69-breeze)/.25);
  }
  let clear=visibility(weather,climate);
  if(weatherBlend<1)clear=clear*weatherBlend+visibility(priorWeather,priorClimate)*(1-weatherBlend);
  if(!clear)return;

  // Opposite starts within each pair keep lights aloft even on the first still
  // of a four-tick festival. Only the smaller, distant lights are optional.
  const t=still?0:phase/6,night=1-day,alpha=c.globalAlpha;
  const sample=(i,salt)=>islandHash(seed,i,salt)/4294967296;
  const count=lite?8:10+islandHash(seed,0,0x6ce33291)%5;
  const breeze=Math.min(1,(climate?.wind??4)/12);
  const flights=[],centres=[92,235,455,560];
  // Thin by pairs in drizzle, retaining both banks and both stages of ascent.
  const priority=[4,0,2,6,5,1,3,7];
  for(let i=0;i<count;i++){
    const amount=smooth(count*clear-(priority[i]??i));
    if(!amount)continue;
    const far=i>=8,pair=far?islandHash(seed,i,0x7db613fd)%4:i%4,group=far?i:pair;
    const cycle=t/(34+sample(group,0xadbbfa31)*15)+sample(group,0x28c74183)
      +(i>=4&&!far ? .44+.12*sample(i,0x195cae14) : 0);
    const turn=Math.floor(cycle),p=cycle-turn;
    const id=turn*16+i,angle=sample(id,0x5a78bc31)*Math.PI*2;
    const side=(sample(pair,0x14bc3a07)<.5?-1:1)*(i<4?1:-1);
    const span=pair<2?137:100;
    const dx=far?sample(id,0x54d32fb8)-.5:side*(.13+.25*sample(id,0x54d32fb8));
    const x=Math.round(centres[pair]+span*dx+wind.x*(p-.5)*(21+38*breeze)+1.6*Math.sin(angle+t*.47));
    const y=Math.round(115-113*p+(wind.y??0)*breeze*(p-.5)*8+1.2*Math.sin(angle+t*.38));
    const r=far?2:3+((i+Math.floor(i/4)+(seed&1))&1);
    let a=amount*(.55+.45*clear)*smooth(Math.min(p,1-p)*9)*smooth((Math.abs(x-357)-38)/15);
    a*=smooth(Math.min(x,640-x)/12);
    if(discAlpha>0)a*=smooth((Math.hypot(x-sunX,y-sunY)-34)/13);
    for(const other of flights){
      const gap=Math.hypot(x-other.x,y-other.y)-r-other.r;
      if(gap<14)a*=1-smooth(other.a*2)*smooth((14-gap)/9);
    }
    if(a>.006)flights.push({x,y,r,a:a*(far ? .72 : .97),angle,red:sample(id,0xeb65c02b)<.55});
  }
  // Far to near. A rounded paper crown narrows to a bamboo hoop and an open flame.
  for(let i=flights.length-1;i>=0;i--){
    const {x,y,r,a,angle,red}=flights[i],w=2*r-1;
    const flame=.84+.1*Math.sin(t*3.1+angle)+.06*Math.sin(t*5.7-angle);
    if(night>.01){
      const glow=alpha*a*night*flame;
      if(!lite){
        c.globalAlpha=glow*.10;
        ellipse(x,y+1,3*r,3*r,"#ff8135");
      }
      c.globalAlpha=glow*.24;
      ellipse(x,y+1,2*r,2*r,"#ffad46");
    }
    c.globalAlpha=alpha*a;
    const edge=day>.7?"#9a312a":"#c24027",paper=red?"#f45329":"#ff802e";
    rect(x-r+1,y-r-1,w,1,edge);
    rect(x-r,y-r,w+2,r+2,edge);
    rect(x-r+1,y-r,w,r+2,paper);
    rect(x-r+1,y+2,w,r,edge);
    rect(x-r+2,y+2,w-2,r-1,paper);
    rect(x-r+2,y-r+1,w-2,r+2,red?"#ff8a32":"#ffac39");
    if(r>2){
      rect(x-r+1,y-r+1,1,r+1,"#ffbd58");
      rect(x-r+2,y-r,w-2,1,"#ff9b4b");
      rect(x-1,y,3,r,red?"#ffbe3d":"#ffda60");
    }
    rect(x-r+2,y+r,w-2,1,"#732e26");
    rect(x,y+r-2,1,flame>.85?3:2,"#fffac0");
    rect(x,y+r+1,1,1,"#ffb638");
  }
  c.globalAlpha=alpha;
}

// Cache only the two transparent coast layers. No world-size backing store.
const shoreLayers=new WeakMap();
function paintArchipelagoCoasts(canvas,c,view,options){
  let layers=shoreLayers.get(canvas);
  if(!layers){layers={};shoreLayers.set(canvas,layers)}
  const radius=320/view.z;
  for(const id of ["west","east"]){
    const east=id==="east", size=east?1:.86;
    const cx=shorePoints[id];
    if(Math.abs(cx-view.x)>radius+(east?320:283)*size)continue;
    const layer=layers[id]??=document.createElement("canvas");
    if(layer.width!==640 || layer.height!==248){layer.width=640;layer.height=248}
    if(east){
      const localX=view.x-cx+320;
      const riverVisible=localX+radius>=61 && localX-radius<=222 &&
        view.y+124/view.z>=104 && view.y-124/view.z<=221;
      paintEastTown(layer,{...options,riverVisible:riverVisible && options.riverVisible!==false});
    }else paintWestReef(layer,options);
    c.drawImage(layer,cx-size*320,east?0:45,size*640,size*248);
  }
}
function paintIsland(canvas, frame, start, phase = 0, speed = 1, windPhase = phase, habitat, context = {}) {
  const screen=canvas.getContext("2d"), W = 640, H = 248;
  let c=screen;
  const [elapsed, , , , , , nTree, nBird, weather, tide, flowers] = frame;
  const {climate=null, animals=[], removed=[], still=false,lite=false} = context;
  const impact=still?null:context.impact;
  if(still)phase=windPhase=0;
  const {minute, season} = islandMoment(elapsed, start, speed);
  const layout=islandLayout(habitat?.seed);
  const lightMinute=context.lightMinute??context.replayTick??minute;
  const calendarClock=typeof clockIsNew==="function" && clockIsNew(lightMinute);
  const hour=calendarClock ? clockHour(lightMinute) : (((start+lightMinute*60)/3600+8)%24+24)%24;
  // Only the old coast backgrounds use quarter-tick daylight buckets.
  const coastTime=calendarClock ? {minute:lightMinute,hour} : {minute:Math.round(lightMinute*4)/4};
  const riverSeconds=context.riverSeconds??(calendarClock ? clockElapsed(lightMinute) :
    context.replayTick!=null ? context.replayTick*60/speed : phase/speed);
  const priorWeather=context.priorWeather??weather, weatherBlend=still?1:context.weatherBlend??1;
  const between=fn=>{
    const to=fn(weather);
    if(weatherBlend===1 || priorWeather===weather)return to;
    const from=fn(priorWeather);
    // Equal cloud counts must stay integral. A rounded-up 7 would request an eighth cloud.
    return from===to ? to : from*(1-weatherBlend)+to*weatherBlend;
  };
  const wind=climate?.direction??(climate?islandWind(minute,layout.seed,climate.wind):{x:1,y:0});
  const drift=still?0:context.drift??windPhase*wind.x;
  const {festival,lunar}=context.festival!==undefined?context:islandAlmanac(minute,layout.seed,context.calendar,context.show);
  const wrap=(v,n)=>v-Math.floor(v/n)*n;
  const builds=habitat?habitat.builds:{flag:180,boat:360,hut:540,buoy:900};
  const built=key=>builds[key]!==undefined && minute>=builds[key];
  const traces={};
  for(const {key,at,lowered} of removed){
    if(lowered && (still || minute>at || !impact))continue;
    const age=impact?.at!==at ? minute-at : calendarClock ?
      clockTickAt(clockElapsed(at)+impact.seconds)-at : impact.seconds*speed/60;
    if(age>=0 && age<10 && !built(key))traces[key]=age/10;
  }
  const clamp = x => Math.min(1, Math.max(0, x));
  const smooth=x=>{x=clamp(x);return x*x*(3-2*x);};
  const sunlight = Math.sin((hour - 6) * Math.PI / 12);
  const night = hour < 6 || hour >= 18;
  const instantStar=context.show?.kind==="shooting" && context.show.until-context.show.at===1;
  const previous=context.priorShow;
  const skyMinute=context.skyMinute??context.replayTick??lightMinute;
  const show = instantStar ? context.show : visibleSkyEvent(context.show,weather,skyMinute) ??
    (previous?.kind==="shooting" && previous.until-previous.at===1 ? null :
      visibleSkyEvent(previous,priorWeather,lightMinute));
  // Only a frozen lunar eclipse needs its mid-event position. The Sun always
  // follows the island clock, independent of event previews and animation time.
  const moonTick=calendarClock && show?.kind==="lunar" ? skyMinute : lightMinute;
  const shift=layout.seed%4*30 + 10 + 5*(Math.floor(layout.seed/4)%3);
  const phaseAtMoon=lunar && Number.isFinite(context.calendar?.anchor)
    ? islandMoonPhase(moonTick,context.calendar.anchor)
    : lunar?.phase ?? (lunar?.full || show?.kind==="lunar" ? .5 : wrap(moonTick-shift,120)/120);
  // The full-disc convention on lunar dates 15 and 16 affects illumination
  // only. Snapping the orbit to full moon here would make it jump at midnight.
  const moon=lunar?.full || festival?.kind==="moon" || show?.kind==="lunar" ? .5 : phaseAtMoon;
  const moonHour=moonTick===lightMinute ? hour : clockHour(moonTick);
  // A legacy island date spanned only four minutes of the old sky cycle.
  // Keep that projection for the recorded positions of historical eclipses.
  const moonPath=calendarClock ? islandMoonPath(moonHour,phaseAtMoon) :
    {x:103+Math.round(434*((hour+6)%24)/12),elevation:Math.max(0,-sunlight)};
  const moonVisibility=smooth(moonPath.elevation/.14)*smooth((.5-.5*Math.cos(2*Math.PI*moon)-.02)/.06);
  const radiance = skyLightRatio({minute:skyMinute,night,moon,show});
  const daylight = smooth((sunlight+.25)*1.96), dusk = smooth(1-Math.abs(sunlight)*2.35);
  // Occlusion is an area fraction. Compress the exposure change so a partial
  // eclipse dims the landscape without turning midday into another twilight.
  const moonlight=night ? moonVisibility*radiance*smooth(-sunlight*5) : 0;
  const day = night ? daylight+.064*moonlight*(1-daylight) : daylight*(.15+.85*radiance**.4);
  // Share solar darkening with the coast caches, leaving ordinary days untouched.
  const eclipseDay = !night && radiance<1 ? Math.round(day*80)/80 : undefined;
  const haze = [0,.08,.41,.4,.49,.23,.48,.36,.48,.57,.66,.75,.65,.83,.69,.12,
    .57,.56,.59,.66,.72,.55,.17,.27,.29,.27,.83,.61,.88,.53,.79,.8,.77,.76,.85];
  const grey=between(w=>haze[w]);
  const dayBlend = context.dayBlend && weatherBlend < 1;
  const weatherValue = dayBlend ? between : fn=>fn(weather);
  const gust = climate ? clamp(Math.max(climate.wind/19,climate.gust/32)) :
    weatherValue(w=>[10,11,13,20,21,25,26,28,30,31,32,34].includes(w) ? .82 : .24);
  const swell = Math.max(clamp((gust-.34)/.66), weatherValue(w=>
    [26,30].includes(w) ? .92 : [13,28,31,32,34].includes(w) ? .63 :
    [11,12,14,20,21,25,27,33].includes(w) ? .37 : 0));
  const rain = weatherValue(w=>Number([2,7,8,9,10,11,12,13,14,15,16,17,26,27,28,30,31].includes(w)));
  const hailWeight = weatherValue(w=>Number(w===14));
  const rainPower = rain ? clamp((climate?.rate??2)/15) : 0;
  const depth = climate?.snow ?? 0;
  const snow = depth>0, cover = Math.min(1,Math.sqrt(depth/5));
  let seed = 9083 ^ layout.seed;
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  // Preserve the original arithmetic and even out-of-range channel formatting.
  const channel = n => islandHexBytes[n] ?? n.toString(16).padStart(2,"0");
  const mix = (hex1, hex2, f) => {
    const x = parseInt(hex1.slice(1), 16), y = parseInt(hex2.slice(1), 16), g = 1 - f;
    return "#" + channel(Math.round(((x >> 16) & 255)*g + ((y >> 16) & 255)*f)) +
      channel(Math.round(((x >> 8) & 255)*g + ((y >> 8) & 255)*f)) +
      channel(Math.round((x & 255)*g + (y & 255)*f));
  };
  const litRatio = .12 + .88 * day*(1-grey*.28), airTint = mix("#354566","#93a7b2",day);
  const light = (a, b = "#152d47") => mix(b, a, litRatio);
  const air = (a, b, d) => mix(mix(mix(b, a, day), d, dusk),airTint,grey);
  // Ease through each seasonal boundary over a two-hour interval.
  const local = minute%360;
  const next = (season+(local<180?3:1))%4;
  const blend = clamp((Math.abs(local-180)-120)/120);
  const seasonal = (...tones) => mix(tones[season],tones[next],blend*blend*(3-2*blend));
  const rect = (x, y, w, h, fill) => {
    c.fillStyle = fill;
    c.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  };
  // Set the colour per shape. A layer can restore a different fillStyle between calls.
  // Join only on the mobile pixel grid. Rotating storm debris needs separate pixel edges.
  const joinPixels = typeof context !== "undefined" && context.lite && !context.impact;
  const ellipse = (x, y, rx, ry, color) => {
    let half, top, rows = 0;
    for (let i = -ry; i <= ry; i++) {
      const width = Math.round(rx * Math.sqrt(Math.max(0, 1 - i * i / (ry * ry + .1))));
      const row = Math.round(y + i);
      if (joinPixels && width === half && row === top + rows) {
        rows++;
        continue;
      }
      if (rows) c.fillRect(Math.round(x - half), top, half * 2 + 1, rows);
      else c.fillStyle = color;
      half = width; top = row; rows = 1;
    }
    if (rows) c.fillRect(Math.round(x - half), top, half * 2 + 1, rows);
  };
  const line = (x0, y0, x1, y1, color, size = 1) => {
    const dx = x1 - x0, dy = y1 - y0, d = Math.max(1, Math.abs(dx), Math.abs(dy));
    c.fillStyle = color;
    if (!joinPixels || size !== 1) {
      const side = Math.round(size);
      for (let j = 0; j <= d; j++)
        c.fillRect(Math.round(x0 + dx * j / d), Math.round(y0 + dy * j / d), side, side);
      return;
    }
    // Join only neighbours. Repeated or overlapping samples must blend again.
    let x = Math.round(x0), y = Math.round(y0), w = 1, h = 1;
    for (let j = 1; j <= d; j++) {
      const u = Math.round(x0 + dx * j / d), v = Math.round(y0 + dy * j / d);
      if (h === 1 && v === y && (u === x - 1 || u === x + w)) {
        x = Math.min(x, u); w++;
      } else if (w === 1 && u === x && (v === y - 1 || v === y + h)) {
        y = Math.min(y, v); h++;
      } else {
        c.fillRect(x, y, w, h);
        x = u; y = v; w = h = 1;
      }
    }
    c.fillRect(x, y, w, h);
  };
  // One scratch array per frame. Most scanlines have just two intersections.
  const edges = [];
  const poly = (points, color) => {
    const len = points.length;
    let top = Infinity, bottom = -Infinity, painted = false;
    for (let i = 0; i < len; i++) {
      const y = points[i][1];
      top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
    let left, first, width, rows = 0;
    for (let y = top; y < bottom; y++) {
      let count = 0;
      for (let i = 0; i < len; i++) {
        const a = points[i], b = points[i+1 === len ? 0 : i+1];
        const y0 = a[1], y1 = b[1];
        if (!((y0 <= y && y1 > y) || (y1 <= y && y0 > y))) continue;
        const x = a[0] + (y - y0) * (b[0] - a[0]) / (y1 - y0);
        let j = count++;
        while (j && edges[j-1] > x) { edges[j] = edges[j-1]; j--; }
        edges[j] = x;
      }
      for (let i = 1; i < count; i += 2) {
        if (!painted) { c.fillStyle = color; painted = true; }
        const x = Math.round(edges[i-1]), row = Math.round(y);
        const w = Math.round(Math.max(1, edges[i] - edges[i-1] + 1));
        if (joinPixels && left === x && width === w && row === first + rows) {
          rows++;
        } else {
          if (rows) c.fillRect(left, first, width, rows);
          left = x; first = row; width = w; rows = 1;
        }
      }
    }
    if (rows) c.fillRect(left, first, width, rows);
  };
  c.imageSmoothingEnabled = false;
  const view=context.camera;
  // A scaled scanline can straddle two rows. Back its lower edge with the
  // current colour so partial coverage never reveals an earlier frame.
  const overlap=view?.z>1?1:0;
  const neighbor=!view && context.harbor && (context.place==="east" || context.place==="west");
  if(view){
    c.save();
    if(view.z>1){
      c.translate(320-view.skyX*view.z,124-view.y*view.z);
      c.scale(view.z,view.z);
    }
  }
  if(!neighbor){
    const top = air(seasonal("#71c3df","#50afde","#619dc8","#86b2cf"), "#101937", "#865981");
    const horizon = air("#ffe9bc", "#5f7791", "#ffb076");
    const band = air(seasonal("#caf1eb","#a8e8ee","#f0d8ad","#dbe7eb"), "#354674", "#ec8e82");
    for (let y = 0; y < 148; y += 2)
      rect(0, y, W, 2+overlap, y < 103 ? mix(top, band, y / 103) : mix(band, horizon, (y - 103) / 45));
    const starlight=night ? 1-day : 1-Math.min(daylight,smooth(day/.6));
    if (starlight > 0) {
      c.globalAlpha = starlight * (1 - grey);
      for (let i = 0; i < (lite?96:180); i++) {
        const x = rand() * W, y = rand() * 123;
        rect(x, y, i % 9 ? 1 : 2, 1, i % 4 ? "#daebff" : "#99badc");
        if (i % 19 === 1) {
          rect(x - 1, y, 3, 1, "#f6dfb6"); rect(x, y - 1, 1, 3, "#f6dfb6");
        }
      }
      c.globalAlpha = 1;
    }
  }
  // Keep just one signed solar arc from 06:00 to 18:00. The sky painter's
  // primary disc is the Sun by day and the independently orbiting Moon at night.
  const elevation=night ? moonPath.elevation : Math.max(0,sunlight);
  const sunX=night ? moonPath.x : 103+Math.round(434*(hour-6)/12);
  const sunY=Math.round(141-122*elevation);
  const solar=night ? "#deefff" : "#fffad4";
  const clearSky=smooth((.49-grey)/.13);
  const moonAlpha=moonVisibility*clearSky*(moonHour===hour ? 1-.64*daylight : 1);
  const discAlpha=night ? moonAlpha : smooth(elevation/.14)*clearSky;
  const companionMoon=!night && calendarClock && moonAlpha>0 && show?.kind!=="solar"
    ? {x:moonPath.x,y:Math.round(141-122*moonPath.elevation),alpha:moonAlpha} : null;
  const reflection=night ? moonlight*clearSky*.54 : discAlpha*radiance;
  const glow=Math.round(reflection*12)/12;
  const sky = {c,W,H,rect,ellipse,line,poly,mix,light,day,phase,minute,seed:layout.seed,
    weather,climate,gust,still,wind,lite,grey,priorWeather,weatherBlend,opticsEnabled:true};
  const skyView={...sky,solar,sunX,sunY,night,moon,show,discAlpha,companionMoon,moonVisibility,
    minute:instantStar && (!calendarClock || context.skyMinute==null) ? show.at+(context.shootingProgress??.5) : skyMinute};
  if(neighbor){
    const east=context.place==="east", quant=lite?12:24;
    const mask=(east?paintEastTown:paintWestReef)(canvas,{row:context.harbor,seed:layout.seed,
      ...coastTime,phase,start,tide,weather,climate,lite,still,festival,priorWeather,weatherBlend,eclipseDay,
      services:context.services,trip:context.trip,townLife:context.townLife,lifeSeconds:context.lifeSeconds,riverSeconds,
      sunX,glow,atmosphere:Math.round(grey*quant)/quant});
    if(discAlpha||companionMoon||show){
      c.save();
      if(mask)c.clip(mask);
      else{c.beginPath();c.rect(0,0,W,east?46:89);c.clip()}
      const horizon=east?74:94;
      const reducedSky={...skyView,sunY:Math.round(horizon-(horizon-20)*elevation)};
      if(companionMoon)reducedSky.companionMoon={...companionMoon,y:Math.round(horizon-(horizon-20)*moonPath.elevation)};
      paintSkyArt(reducedSky);
      if(show?.kind==="rainbow"){c.scale(1,horizon/140);paintOptics(skyView)}
      else if(show?.kind==="halo")paintOptics(reducedSky);
      c.restore();
    }
    weatherLayer(paintWeather);
    return;
  }
  if(discAlpha || companionMoon || show)paintSkyArt(skyView);
  function weatherLayer(paintLayer){
    // Keep one seeded particle field when only its rate or wind changes.
    // A different crystal habit needs both shapes, even with the same weather code.
    const prior = context.priorClimate;
    const changingFlake = dayBlend && paintLayer===paintWeather && prior && climate && prior.flake!==climate.flake;
    if(dayBlend && priorWeather===weather && !changingFlake){
      paintLayer(sky);
      return;
    }
    if(weatherBlend<1)paintLayer({...sky,weather:priorWeather,opacity:1-weatherBlend,
      climate:changingFlake ? {...climate,flake:prior.flake} : dayBlend ? climate : prior??climate});
    if(weatherBlend>0)paintLayer(weatherBlend===1?sky:{...sky,opacity:weatherBlend});
  }
  seed = 202612 ^ layout.seed;
  const cloudLight = air("#fffbe6", "#6b7899", "#ffce9b");
  const cloudLow = air("#cfebec", "#465981", "#dd8c85");
  function cloud(x, y, w, scale) {
    x = Math.floor(x); y = Math.floor(y);
    let last;
    for (const [dx, r] of islandCloudLobes) {
      const b = Math.round(w * r), cx = x + Math.round(w * dx);
      const hh = Math.round(b * scale);
      for (let h = 0; h < hh; h += 2) {
        const a = Math.round(b * Math.sqrt(1 - (h / hh) ** 2));
        const colour = h < hh * .24 ? cloudLow : cloudLight;
        if (colour !== last) c.fillStyle = last = colour;
        c.fillRect(cx - a, y - h, a * 2, 2);
      }
    }
    rect(x, y, w, 2, cloudLow);
    rect(x + 7, y + 3, w * .65, 1, cloudLow);
    rect(x + w * .8, y + 4, w * .42, 1, cloudLight);
  }
  const cloudCount = between(w=>w===0 ? 3 : w===1 ? 5 : 7);
  for (let i=0;i<cloudCount;i++) {
    const [x,y,w,scale]=layout.clouds[i];
    const left=wrap(x+245+drift*.54+lightMinute*.11-((view?.x??320)-320)*.09,895)-245;
    const aligned=left<sunX+32 && left+w>sunX-32 && Math.abs(y-sunY)<65;
    c.globalAlpha = clamp(cloudCount-i)*(show && aligned ? .10 : show ? .26 : between(w=>w===0?.59:.87));
    cloud(left,y,w,scale);
  }
  const smallClouds=between(w=>w===0?4:w===1?7:12)*(lite?.55:1);
  for(let j=0;j<smallClouds;j++){
    c.globalAlpha=(show ? .21 : .79)*clamp(smallClouds-j);
    cloud(wrap(rand()*920+drift*.3,920)-150,110+rand()*22,30+rand()*100,.53);
  }
  if(grey>.35){
    seed = 831930 ^ layout.seed;
    const heavy=air("#8ea4b2","#2f405e","#956f7e");
    c.globalAlpha=(.27+grey*.4)*smooth((grey-.35)*7);
    for(let j=0;j<10;j++){
      const x=wrap(j*93+drift*.71,930)-135;
      const y=6+Math.round(rand()*18);
      const cloudHeight=23+Math.round(rand()*12);
      ellipse(x,y,85,cloudHeight,heavy);
      if(!lite)ellipse(x+35,y+13,39,Math.floor(cloudHeight*.65),heavy);
    }
  }
  c.globalAlpha = 1;
  weatherLayer(paintStormSky);
  if(show?.optics)paintOptics(skyView);
  if(festival?.kind==="lantern")paintSkyLanterns(skyView,festival.seed,context.priorClimate);
  const sea = 140;
  seed = 62073 ^ layout.seed;
  const slopes=[
    seasonal("#a6d2c8","#87c4cb","#d7b994","#b8ced4"),
    seasonal("#80b9aa","#59a7a8","#a98773","#93aab8"),
    seasonal("#548f86","#317e82","#806562","#617f97")
  ];
  const summit=light("#e6f0ed","#758ca4");
  // The local RNG is reseeded before the sea. Restore its exact end state on hits.
  let ridge = islandRidgeCache.get(layout);
  if (!ridge) {
    const heights = new Uint16Array(3 * W / 2);
    for (let k = 0; k < 3; k++) {
      let n = 0;
      for (let x = 0; x < W; x += 2) {
        n = n * .85 + (rand() - .5) * 2.7;
        const height = Math.max(0, Math.round((Math.sin(x * .043 + k) * 5 + Math.sin(x * .017 + k * 2) * 8 +
          Math.sin(x * .088) * 2 + n + 10 - 5 * k) * (.32 + Math.pow(Math.abs(x - 320) / 310, 2) * 1.24)));
        heights[(k*W+x)/2] = height;
      }
    }
    ridge = {heights, endSeed:seed};
    islandRidgeCache.set(layout,ridge);
  } else seed = ridge.endSeed;
  for (let k = 0; k < 3; k++) {
    const col = air(mix(slopes[k],"#d5e0e4",cover*.33),
      ["#405379", "#33456a", "#24395c"][k], ["#b77980", "#96677b", "#765577"][k]);
    let last;
    const base = k*W/2;
    for (let x = 0; x < W;) {
      const startX = x, height = ridge.heights[base+x/2];
      x += 2;
      if (!height) continue;
      if (joinPixels) while (x < W && ridge.heights[base+x/2] === height) x += 2;
      if (last !== col) c.fillStyle = last = col;
      c.fillRect(startX,sea-height,x-startX,height+1);
      if (snow && height>25-cover*10+k*5) {
        c.fillStyle = last = summit;
        c.fillRect(startX,sea-height,x-startX,Math.round(1+cover*(height-12)*.19));
      }
    }
  }
  const far = air(seasonal("#6cced1","#58d5dc","#76b7bf","#94bfd1"), "#385983", "#cd8c88");
  const near = air(seasonal("#197f97","#087795","#226780","#365c7f"), "#102744", "#433a61");
  const glitter = air(seasonal("#def9ea","#d8fff8","#ffe6be","#e2f6ff"), "#7389a4", "#ffd4a1");
  for (let y = sea; y < H; y++) rect(0, y, W, 1+overlap, mix(far, near, Math.pow((y - sea) / (H - sea), .7)));
  rect(0, sea, W, 1, glitter);
  seed = 4321 ^ layout.seed;
  const shine = tone => reflection===1 ? solar : mix(tone,solar,reflection);
  const brightGlitter = reflection>0 ? shine(glitter) : glitter;
  const brightNear = reflection>0 ? shine(near) : near;
  let seaFill;
  for (let j = 0; j < (lite?510:1360); j++) {
    const x = rand() * W, y = sea + Math.floor(rand() * 110), f = (y - sea) / 108;
    const w = 1 + rand() * (5 + 14 * f);
    const xx = wrap(x + 16 + Math.sin(phase * .77 + j * 1.2) * (1 + 2 * f + gust*3)
      -((view?.x??320)-320)*(.13+.47*f),660)-16;
    const reflect = Math.abs(xx - sunX) < 12 + rand() * (8 + 48 * f);
    const alpha = rand() * .29 + .06;
    const glint=reflect ? reflection : 0;
    c.globalAlpha = alpha*(1-glint)+glint*.74*(1-grey);
    const tone = j % 4 ? (reflect ? brightGlitter : glitter) : (reflect ? brightNear : near);
    if (tone !== seaFill) c.fillStyle = seaFill = tone;
    c.fillRect(Math.round(xx),y,Math.round(w),1);
    if(gust>.46 && j%13===0) {
      c.globalAlpha=gust*.57;
      if (seaFill !== glitter) c.fillStyle = seaFill = glitter;
      c.fillRect(Math.round(xx+2),y-1,Math.round(w*.59),1);
      c.fillRect(Math.round(xx+4),y-2,Math.round(w*.24),1);
    }
  }
  c.globalAlpha = 1;
  const ink = light("#273f50", "#091828"), stone = light("#52727a"), edge = light("#8c9990");
  const foam = light("#edffe5", "#6992a3");
  const turf = light(mix(seasonal("#8cbd59","#61a34d","#cc9242","#989277"),"#dce6dd",cover),"#416576");
  const turfDark = light(mix(seasonal("#467751","#2c6a40","#995637","#525e58"),"#91aeba",cover),"#244453");
  const turfLight = light(mix(seasonal("#cddd74","#bad85f","#f5c45d","#b5b797"),"#f9fbec",cover),"#617f8b");
  const red = light("#dc5440", "#884656"), roofShade = light("#923747", "#4d2d43");
  const cream = light("#fff1c7", "#91a9ba"), wallShade = light("#beccc0", "#576d87");
  const wood = light("#985f3f"), board = light("#d39b5e");
  const lamps = smooth((.75-day)/.39);
  const fire = mix("#634e40","#ffcf6a",lamps);
  const offset = (50-tide)*.14, waterLine=184+offset;
  const landscape = {...sky,layout,waterLine,offset,season,snow,depth,windPhase,ink,stone,
    festival,ice:climate?.ice??0,thaw:climate?.thaw??false,
    edge,foam,turf,turfDark,turfLight,near,glitter};
  // A travelling wave drives the boats, mooring and shore impact in phase.
  const waveAt=(x,y)=>Math.sin(phase*.59-x*.098-y*.021)
    +.36*Math.sin(phase*.91-x*.157+y*.054);
  const spray=mix(foam,"#effaff",.35);
  function breaker(x,y,size,force){
    const energy=swell*force;
    if(energy<.08)return;
    const crest=Math.round(size*energy), foot=Math.round(size*.83);
    x=Math.round(x); y=Math.round(y);
    c.globalAlpha=.46+.44*energy;
    poly([[x-foot,y+1],[x-foot*.42,y-crest*.18],[x-2,y-crest*.76],[x+3,y-crest],
      [x+8,y-crest+1],[x+10,y-crest+4],[x+6,y-crest+3],[x+4,y-crest*.5],
      [x+foot,y+2],[x-4,y+3]],mix(near,glitter,.57));
    line(x-foot,y,x-foot*.42,y-crest*.18,foam);
    line(x-foot*.42,y-crest*.18,x-2,y-crest*.72,foam,2);
    line(x-2,y-crest*.72,x+3,y-crest,spray,2);
    rect(x+3,y-crest,5,2,spray);rect(x+7,y-crest+2,3,2,foam);
    rect(x-foot+4,y+1,foot+4,1,glitter);
    for(let j=0;j<(lite?4:9);j++){
      const p=(phase*.41+j*.618+x*.01)%1;
      const h=(4+crest)*(.4+(j%3)*.21);
      c.globalAlpha=energy*(1-p*.72);
      rect(x-3+j%6+wind.x*p*(9+swell*11),y-crest*.65-h*4*p*(1-p)+wind.y*p*4,j%3?1:2,1,spray);
    }
    c.globalAlpha=1;
  }
  if(swell){
    for(let j=0;j<(lite?10:24);j++){
      const y=166+(j*43)%78, x=(j*153+phase*6.02)%710-35;
      const energy=.55+.39*Math.sin(phase*.43+j*1.5);
      breaker(x,y,6+(y-166)*.075,energy);
    }
  }
  // Both layers of a transit live in the same coordinates as the coastlines,
  // independent of which island the camera is looking at.
  const passage=context.vessels?.[0] && {...landscape,vessels:context.vessels,panorama:!!view,
    passageProgress:context.passageProgress,
    rear:context.vessels[0].kind==="liner" || islandHash(context.vessels[0].seed,0,0x524f5554)<.35*4294967296};
  if(view){
    c.restore();c.save();
    c.translate(Math.round(320-view.x*view.z),Math.round(124-view.y*view.z));
    c.scale(view.z,view.z);
  }
  if(passage?.rear)paintVessels(passage);
  if(view){
    const quant=lite?12:24;
    paintArchipelagoCoasts(canvas,c,view,{panorama:true,row:context.harbor,seed:layout.seed,
      ...coastTime,phase,start,tide,weather,climate,lite,still,festival,priorWeather,weatherBlend,eclipseDay,
      services:context.services,trip:context.trip,townLife:context.townLife,lifeSeconds:context.lifeSeconds,riverSeconds,
      sunX,glow,atmosphere:Math.round(grey*quant)/quant});
  }
  let castAdrift;
  if(!view || Math.abs(view.x-320)<=320/view.z+480){
  // Rasterize the main island on its native pixel grid before a fractional
  // zoom. Otherwise each tiny solid rectangle blends into the water below.
  // The gutter carries bow waves, birds and the moving light past the pier.
  if(view && !Number.isInteger(view.z)){
    const layers=shoreLayers.get(canvas);
    if(!layers.main){
      layers.main=document.createElement("canvas");
      layers.main.width=960;layers.main.height=312;
    }
    c=landscape.c=layers.main.getContext("2d");
    c.setTransform(1,0,0,1,160,32);
    c.clearRect(-160,-32,960,312);
    c.globalAlpha=1;
    c.imageSmoothingEnabled=false;
  }
  // Keep eight pixels of padding around the ground and render impacts
  // unconditionally. Waves, beacons, birds and visitors still travel beyond it.
  const shoreVisible=!view || !!impact || Math.abs(view.x-320)<=320/view.z+328;
  // Apply each stepped shore mask to one composite, keeping the moving
  // water and spray outside the mask. Reuse storage, never old pixels.
  if(shoreVisible && lite && view){
    const layers=shoreLayers.get(canvas);
    if(!layers.shore){
      const tile=document.createElement("canvas");
      tile.width=368;tile.height=88;
      layers.shore=tile.getContext("2d");
    }
    landscape.shoreBatch=draw=>{
      const target=c;
      c=layers.shore;
      c.setTransform(1,0,0,1,-136,-120);
      c.clearRect(136,120,368,88);
      try{draw()}finally{c=target}
      c.drawImage(layers.shore.canvas,136,120);
    };
  }
  if(shoreVisible)paintShore(landscape);
  if(swell){
    for(const [x,y] of [[157,-2],[210,1],[276,4],[347,3],[434,2],[479,-2]]){
      breaker(x,waterLine+y,13+4*swell,clamp(.42-waveAt(x,waterLine)*.55));
    }
    for(const [x,y,w] of layout.rocks)
      breaker(x-w,y+offset,8,clamp(.35-waveAt(x,y)*.54));
  }
  if(shoreVisible)paintForest({...landscape,nTree,wood,cream,impact});
  seed=73919^layout.seed;
  const bloomTint=seasonal("#ffb3bf","#ffed9b","#ff9351","#bee1ed");
  const meadows=[[207,164,49],[407,163,35],[257,157,15],[444,167,22],[317,167,28]];
  const blown=impact && impact.seconds<7 ? impact.flowers : 0;
  for(let j=0;j<flowers+blown;j++){
    const [x0,base,width]=meadows[j%meadows.length];
    const x=x0+Math.floor(rand()*width),y=base+Math.floor(rand()*4);
    const bend=Math.round(wind.x*gust*(1+Math.sin(windPhase*.45+x*.12)));
    if(j<flowers && depth>.6+((x*17+y*11)%33)*.19)continue;
    const petal=light(mix(layout.petals[j%layout.petals.length],bloomTint,.46));
    if(j>=flowers){
      const p=clamp((impact.seconds-(j%5)*.25)/(3.2+j%3));
      const u=x+bend+wind.x*p*(35+gust*46), v=y-4*p*(1-p)*(9+(j%4)*5)+8*p*p+wind.y*p*15;
      c.globalAlpha=clamp((1-p)*3);
      rect(u,v,2,1,petal);
      rect(u+Math.sin(j+p*19)*p*8,v-p*4,1,2,cream);
      rect(u+5*p,v+Math.cos(j+p*14)*p*7,1,1,petal);
      c.globalAlpha=1;
      continue;
    }
    line(x,y+2,x+bend,y,turfDark);
    rect(x+bend-1,y,3,1,petal);
    if(j%3===0)rect(x+bend,y-1,1,1,cream);
  }
  function charm(x,y,variant,towerSide=0){
    const sway=Math.round(wind.x*(1.5+gust*2+.9*Math.sin(windPhase*.49+x)));
    line(x,y,x+sway,y+3,wood);
    paintFestivalCharm(landscape,festival.kind,x+sway,y+9,(festival.seed+variant)&3,towerSide);
  }
  // Sample once for both the doorway and the later foreground pass, even on replay seeks.
  const people=context.people, seconds=context.outingSeconds??20;
  const poses=context.crewPoses??(people?.length ? new Array(people.length) : null);
  if(poses && !context.crewPoses)for(let i=0;i<people.length;i++){
    const outing=people[i];
    if(minute<outing.at || minute>=outing.until)continue;
    poses[i]=islandPersonPose(outing,seconds,layout,waterLine,depth>.3);
  }
  function hut(x,y,home) {
    const style=layout.huts[home];
    x+=style.shift;
    const roof=light(style.roof,"#6e4558"), plaster=light(style.plaster,"#91a9ba");
    const trim=light(style.trim);
    rect(x-19,y-14,37,15,ink);rect(x-18,y-13,34,13,mix(plaster,wallShade,.84));
    rect(x-18,y-13,14,13,plaster);rect(x+8,y-26,4,12,ink);
    poly([[x-19,y-13],[x-12,y-24],[x-4,y-13]],plaster);
    poly([[x-12,y-23],[x+11,y-23],[x+20,y-12],[x-4,y-12]],mix(roof,ink,.42));
    poly([[x-12,y-24],[x+11,y-24],[x+17,y-15],[x-5,y-15]],roof);
    const tile=mix(roof,ink,.2);
    for(let j=0;j<3;j++){
      const xx=x-10+2*j,yy=y-22+3*j;
      rect(xx,yy,22,1,tile);
      for(let i=j%2;i<6;i+=2)rect(xx+4*i,yy-1,1,1,tile);
    }
    line(x-21,y-13,x-12,y-25,roof,2); line(x-12,y-25,x+11,y-25,depth>.12?summit:board,2);
    if(depth>.12) {
      const apron=Math.round(1+Math.min(9,depth*.65));
      poly([[x-11,y-24],[x+11,y-24],[x+11+apron*.66,y-24+apron],[x-11+apron*.7,y-24+apron]],summit);
      line(x-20,y-14,x-12,y-24,summit);
      if(swell)for(let j=0;j<12;j++){
        const p=(phase*.27+j*.618+style.smoke)%1;
        c.globalAlpha=cover*(1-p);
        rect(x-11+j*2+wind.x*p*(6+19*swell),y-25-7*Math.sin(p*Math.PI)+j%3,1+j%3,1,summit);
        if(j%3===0)rect(x-10+j*2+wind.x*7*p,y-24+5*p,4,1,cream);
      }
      c.globalAlpha=1;
    }
    let opening=0;
    if(poses)for(let i=0;i<poses.length;i++){
      const p=poses[i];
      if(!p || people[i].home!==home || p.action!=="walk")continue;
      const dx=p.x-(x-12), dy=p.y-y, d2=dx*dx+dy*dy;
      if(d2>=49)continue;
      // Follow the person's fade at the sill, then ease shut within seven pixels.
      opening=Math.max(opening,smooth(p.alpha*3)*smooth((7-Math.sqrt(d2))/4));
    }
    const host=context.exchange?.state?.peer;
    if(host?.walking && host.step && context.exchange.options.hostDoor?.[0]===x-12){
      const radius=Math.hypot(host.x-(x-12),host.y-y);
      if(radius<7)opening=Math.max(opening,smooth(host.alpha*3)*smooth((7-radius)/4));
    }
    const gap=Math.round(4*opening), leaf=5-gap;
    if(gap){
      rect(x-14+leaf,y-9,gap,8,ink);
      rect(x-14+leaf,y-8,gap,7,mix(ink,fire,.42+.19*opening));
    }
    // Fixed left hinge. The handle follows the free edge as the leaf turns inward.
    rect(x-14,y-9,leaf,9,trim);
    rect(x-14,y-10,5,1,wood);
    if(leaf>1)rect(x-14+Math.round((leaf-1)*.75),y-5,1,1,board);
    rect(x-15,y-1,7,1,stone);rect(x-17,y,11,1,edge);
    for(const xx of [x+1,x+10]){
      rect(xx,y-10,5,6,ink);rect(xx+1,y-9,3,4,fire);
      rect(xx+2,y-9,1,4,trim);rect(xx-1,y-4,7,1,wood);
    }
    if(context.rooms)paintCabinLife(landscape,x,y,home,context.rooms,context.lifeSeconds??20);
    if(festival){
      // Leave the swinging door clear, including the New Year couplets.
      const peg=x-(festival.kind==="spring"?4:5);
      const sway=Math.round(wind.x*(.35+.3*gust+.35*Math.sin(windPhase*.49+x)));
      paintHutCharm(landscape,festival.kind,peg,y-11,sway,(festival.seed+(home===0?0:2))&3);
      if(festival.kind==="spring"){
        for(const u of [-16,-8]){
          rect(x+u,y-10,2,9,red);
          for(let j=0;j<3;j++)rect(x+u,y-9+j*3,1,1,"#ffd369");
        }
        rect(x-16,y-12,10,2,red);rect(x-13,y-12,4,1,"#ffcf56");
      }
    }
    if(climate?.ice>.04 || climate?.thaw && depth>0){
      for(let i=0;i<5;i++){
        const u=x-3+i*5,len=Math.round(climate.ice*(3+(i*3)%5));
        if(len)rect(u,y-12,1,len,summit);
        if(climate.thaw){
          const p=(phase*.13+i*.37)%1;
          if(p<.7)rect(u+wind.x*p,y-12+len+15*p*p,1,2,glitter);
        }
      }
    }
    // The roof follows the same rain/hail mix as the foreground.
    if(rain)for(let kind=0;kind<=1;kind++){
      const hail=kind===1, opacity=hail ? hailWeight : rain-hailWeight;
      if(opacity<=0)continue;
      const radius=1+Math.round((climate?.hail??0)/45);
      for(let j=0;j<3+rainPower*6;j++){
        const p=(phase*(hail?.37:.22)+j*.613+style.smoke)%1;
        const u=(j*13)%21;
        const xx=x-10+u, yy=y-24;
        c.globalAlpha=opacity*(.32+.5*rainPower);
        if(hail){
          const base=j%7;
          rect(xx+base*.65+p*(5+wind.x*(2+swell*9)),yy+base-(5+radius*2)*4*p*(1-p)+p*5,
            radius,radius,spray);
          if(p<.23)line(xx+base*.65-3,yy+base-2,xx+base*.65,yy+base,spray);
        }else if(p<.72){
          line(xx+p*8,yy+p*10,xx+p*8+2,yy+p*10+3,glitter);
        }else{
          const drop=(p-.72)/.28;
          rect(xx+7+drop*wind.x*gust*4,y-14+drop*drop*13,1,2,spray);
        }
      }
      c.globalAlpha=1;
    }
    for(let j=0;j<4;j++){
      const p=(phase*.17+j/4+style.smoke)%1;
      c.globalAlpha=(1-p)*.52;
      ellipse(x+9+Math.round(wind.x*(4+gust*26)*p),y-29-Math.round((15-gust*8-wind.y*gust*4)*p),2+Math.round(p*3),2,cream);
    }
    c.globalAlpha=1;
  }
  hut(296,163,0);
  if(built("hut"))hut(381,161,1);
  else if(traces.hut!=null){
    const x=381+layout.huts[1].shift, age=traces.hut;
    c.globalAlpha=1-age*.67;
    ellipse(x,159,19,4,stone);
    rect(x-18,157,36,4,ink);
    for(let j=0;j<6;j++)rect(x-17+j*6,158,5,2,edge);
    line(x-15,156,x-4,152,wood,2);line(x-5,155,x+12,156,board,2);
    rect(x+1,154,9,2,roofShade);rect(x-15,151,2,6,wood);
    if(impact && impact.seconds<7 && (climate?.gust>=28 || weather===30)){
      const sec=impact.seconds, collapse=clamp((sec-.65)/1.5);
      const roof=light(layout.huts[1].roof,"#6e4558");
      const h=Math.round(15*(1-collapse*collapse));
      if(h>0){
        rect(x-18,161-h,35,h,wallShade);
        rect(x-17,161-h,13,h,cream);
        for(const dx of [-13,0,9])rect(x+dx,161-h*.65,5,Math.ceil(h*.55),ink);
        line(x-17,161-h,x+17,161-h,board,2);
      }
      // The two roof sections tear away at the ridge, each rotating about
      // its own centre of mass before falling into the spray.
      for(let i=0;i<2;i++){
        const p=clamp((sec-i*.38)/(3.4+i*.55));
        c.save();
        c.globalAlpha=clamp(3*(1-p));
        c.translate(Math.round(x-9+i*18+wind.x*(54+i*17)*p),
                    Math.round(142-(107+i*25)*p*(1-p)+(21+wind.y*16)*p*p));
        c.rotate((i?1:-1)*p*(4.3+2*i));
        poly([[-9,-6],[8,-6],[13,5],[-4,5]],roof);
        line(-9,-6,8,-6,board,2);line(-4,4,12,4,ink,2);
        line(-5,-3,0,4,roofShade);
        c.restore();
      }
      for(let j=0;j<12;j++){
        const p=clamp((sec-.14*j)/(2+j%4));
        const u=x-16+(j*7)%29+wind.x*p*(21+6*(j%5)), v=146+14*p*p-(9+5*(j%4))*p*(1-p)*4;
        c.globalAlpha=clamp(3*(1-p));
        line(u,v,u+Math.cos(p*15+j)*4,v+Math.sin(p*15+j)*4,j%2?board:roofShade,2);
      }
    }
    for(let j=0;j<5;j++){
      const p=(phase*.15+j*.24)%1;
      c.globalAlpha=.37*(1-age)*(1-p);
      ellipse(x-14+j*7+Math.round(12*p*wind.x),154-Math.round(8*p),4,2,wallShade);
    }
    c.globalAlpha=1;
  }
  const X=357, Y=130;
  // At fractional zoom the tower is rasterized offscreen. Alpha, gradients and
  // the pixel brushes must all target that same surface on both passes.
  paintBeacon({...landscape,X,Y,behind:true});
  // Masonry tower with alternating painted bands, gallery and Fresnel lantern.
  {
    // sunX tracks the moon after sunset. The disc fades before the sky wraps.
    const sun=night ? 0 : day*discAlpha*(1-grey);
    const oblique=sun*(1-smooth((sunlight-.84)/.16));
    const left=oblique*smooth((X-sunX)/88), right=oblique*smooth((sunX-X)/88);
    const high=sun-left-right, warm=dusk*sun;

    // Keep the pixels of each facet fixed as the light crosses the tower.
    function finish(shade,paint,shine){
      function facet(lit,away){
        const tone=mix(shade,paint,.34+.66*lit-.34*away+.18*high);
        return {tone,rim:mix(tone,shine,lit+.16*high),brick:mix(tone,paint,.52)};
      }
      return {left:facet(left,right),right:facet(right,left),
        front:mix(shade,paint,.56+.21*sun+.23*high)};
    }
    const white=finish(wallShade,mix(cream,"#ffb279",.64*warm),mix("#fff9e5","#ffda94",warm));
    const tile=finish(roofShade,mix(red,"#f46638",warm),mix("#f88759","#ffb560",warm));
    rect(X-18,Y-2,37,5,ink);rect(X-16,Y-4,33,4,edge);
    for(let row=0;row<53;){
      const w=8+Math.floor(row*.118), y=Y-56+row, mid=Math.round(w/3);
      const band=(row>=10&&row<=20)||(row>=35&&row<=44) ? tile : white;
      // Adjacent courses share geometry and lighting. Keep individual bricks on top.
      let end=row+1;
      if(joinPixels){
        while(end<53 && 8+Math.floor(end*.118)===w &&
          ((end>=10&&end<=20)||(end>=35&&end<=44))===(band===tile))end++;
      }
      const rows=end-row;
      rect(X-w-1,y,2*w+3,rows,ink);
      rect(X-w,y,w-mid,rows,band.left.tone);
      rect(X-mid,y,2*mid+1,rows,band.front);
      rect(X+mid+1,y,w-mid,rows,band.right.tone);
      rect(X-w+2,y,2,rows,band.left.rim);rect(X+w-3,y,2,rows,band.right.rim);
      for(;row<end;row++){
        if(row%5===3)rect(X+mid+1+row%2,Y-56+row,2+row%3,1,band.right.brick);
        if(row%5===1)rect(X-mid-3-row%3,Y-56+row,2+row%3,1,band.left.brick);
      }
    }
    for(let j=0;j<3;j++){
      const y=Y-52+j*13;
      rect(X-3,y,4,6,ink);rect(X-2,y+1,2,4,mix(stone,"#ffdd87",lamps));
    }
    rect(X-4,Y-14,8,11,ink);rect(X-3,Y-13,6,10,wood);rect(X+1,Y-10,1,1,cream);
    rect(X-13,Y-60,27,4,ink);rect(X-11,Y-56,23,2,wood);

    // Cool glass and an unlit lens. Only paintBeacon draws the luminous core.
    rect(X-8,Y-74,17,14,ink);
    const glass=light("#72afc1","#24415b"), skyTint=light("#d4f4f1","#63839b");
    for(const dir of [-1,1]){
      const lit=dir<0 ? left : right;
      const pane=mix(mix(glass,skyTint,.56*lit+.18*high),"#ac6331",lamps*.78);
      rect(X+(dir<0?-6:1),Y-73,6,12,pane);
      rect(X+5*dir,Y-72,1,5,mix(pane,skyTint,.12+.88*lit+.38*high));
    }
    const lens=mix(light("#467c94","#283d55"),"#c5813e",lamps);
    rect(X-3,Y-71,7,8,lens);
    rect(X-2,Y-70,5,6,mix(lens,glass,.45*(1-lamps)));
    rect(X,Y-73,1,12,ink);
    for(let dx=-12;dx<=12;dx+=4)rect(X+dx,Y-65,1,6,ink);
    rect(X-13,Y-66,27,1,ink);rect(X-11,Y-75,23,2,ink);
    poly([[X-10,Y-75],[X,Y-84],[X+10,Y-75]],tile.right.tone);
    poly([[X-10,Y-75],[X,Y-84],[X,Y-75]],tile.left.tone);
    poly([[X-4,Y-75],[X,Y-84],[X+4,Y-75]],tile.front);
    line(X-2,Y-81,X-7,Y-76,tile.left.rim);
    line(X+2,Y-81,X+7,Y-76,tile.right.rim);
    rect(X,Y-90,1,8,ink);rect(X-1,Y-90,3,2,board);
  }
  const side=wind.x<0?-1:1;
  if(built("flag")) {
    const len=Math.round((11+7*gust+swell*(3+Math.sin(phase*2)))*(.36+.64*Math.abs(wind.x)));
    const highlight=light("#ff9160");
    for(let j=1;j<=len;j++){
      const u=j/len, wave=Math.sin(windPhase*.89-u*(6+5*swell));
      const snap=Math.sin(phase*2.17-u*10)*swell*2.5;
      const top=Y-89+Math.round(u*(wind.y*gust*5+3.7*(1-gust)+wave*(1.2+gust+swell)+snap));
      rect(X+side*j,top,1,5,wave<-.35?roofShade:red);
      rect(X+side*j,top,1,1,highlight);
    }
  }else if(removed.some(r=>r.key==="flag"&&r.lowered)){
    if(traces.flag!=null && impact.seconds<4){
      const p=smooth(impact.seconds/4),width=Math.round(10*(1-p));
      if(width)rect(X+(side<0?-width:1),Y-89+6*p,width,4,red);
    }
  }else if(traces.flag!=null){
    const age=traces.flag;
    c.globalAlpha=1-.58*age;
    line(X,Y-89,X+side*4,Y-86,roofShade,2);
    const flight=Math.sqrt(age);
    const x=X+side*4+flight*119*wind.x,y=Y-89-9*Math.sin(flight*7)+flight*(61+wind.y*24)+Math.sin(phase*.88)*3;
    for(let i=0;i<14;i++)
      rect(x+i*side,y+Math.sin(phase*1.6-i*.56)*2,1,i%4===1?3:4,i%6===0?roofShade:red);
    c.globalAlpha=1;
  }
  if(festival){charm(X-13,Y-57,1,-1);charm(X+13,Y-57,3,1);}
  paintBeacon({...landscape,X,Y,behind:false});
  // Wood pier, rope posts, moored skiff and tide marks.
  for(let i=0;i<8;i++) {
    const x=128+i*9, y=174-Math.floor(i/3);
    rect(x,y+1,3,waterLine-y+4,ink);
    rect(x,y-4,3,8,wood);rect(x,y-4,3,1,board);
    rect(x-1,y,10,3,wood);rect(x-1,y,10,1,board);
    rect(x+2,y,1,1,ink);rect(x+7,y,1,1,ink);
    if(i<7){line(x+2,y-3,x+5,y-1,cream);line(x+5,y-1,x+9,y-3,cream);}
    rect(x,waterLine+4,5,1,glitter);
  }
  if(festival)paintFestivalPier({...landscape,wood,board},festival);
  if(swell)breaker(129,waterLine+2,12,clamp(.5-waveAt(129,waterLine)*.65));
  function boat(x,y,sail,departing=false){
    const style=layout.boats[Number(sail)], stripe=light(style.stripe,"#81495b");
    const wave=waveAt(x,y), roll=(waveAt(x+8,y)-waveAt(x-8,y))*(sail?.135:.098)*swell;
    y=Math.round(y+Math.sin(phase*1.5)+wave*swell*(sail?5:3.3));
    x+=Math.round(swell*Math.sin(phase*.59-x*.098)*(sail?4:2));
    // Project every hull, spar and sail corner on the same tilted deck.
    const point=(u,v)=>[x+Math.round(u-roll*v),y+Math.round(v+roll*u)];
    const shape=(verts,color)=>poly(verts.map(([u,v])=>point(u,v)),color);
    const bar=(u,v,w,h,color)=>shape([[u,v],[u+w-1,v],[u+w-1,v+h],[u,v+h]],color);
    if(!sail)line(...point(11,-6),129,171,ink);
    if(swell){
      const a=point(-13,0),b=point(10,0);
      poly([[x-23,y+3],a,b,[x+21,y+2],[x+9,y+5],[x-9,y+5]],near);
      line(a[0]-5,a[1]+1,a[0]+4,a[1]+2,foam);
      line(b[0]-3,b[1]+1,b[0]+7,b[1]+2,foam);
      rect(x-12,y+4,18,1,glitter);
    }else rect(x-17,y+2,37,1,foam);
    shape([[-18,-6],[17,-6],[10,1],[-12,1]],ink);
    bar(-15,-5,29,3,stripe);bar(-18,-7,36,2,cream);
    if(sail){
      const fold=departing?clamp((impact?.seconds??5)/4):0;
      const reef=Math.round(swell*12+(24-swell*12)*fold);
      const billow=Math.round(swell*(3+Math.sin(phase*1.6))*(1-fold));
      line(...point(2,-41),...point(2,-7),ink);
      shape([[0,-39+reef],[-17+billow,-10],[0,-10]],cream);
      shape([[4,-33+reef*.75],[12+billow,-17+fold*4],[14,-12],[4,-12]],light(style.sail));
      if(reef)bar(-12,-10,13,2,wallShade);
      if(fold>.5)bar(4,-12,11,2,cream);
      bar(3,-41+Math.round(swell*Math.sin(phase*2)),6,3,stripe);
    } else {
      bar(-6,-14,12,7,cream);bar(-7,-15,14,2,stripe);bar(-4,-13,4,4,stone);
      bar(2,-13,3,4,stone);line(...point(9,-21),...point(9,-7),ink);
      bar(10,-21,5,3,stripe);
    }
    if(swell)breaker(x-13,y+2,10,clamp(.47-wave*.58));
  }
  boat(110,waterLine+3,false);
  const sailX=530+Math.round(Math.sin(minute/135)*12);
  if(built("boat"))boat(sailX,197+offset,true);
  else if(traces.boat!=null)castAdrift=()=>{
    const age=traces.boat;
    // A broken mooring sends the boat out through the channel west of
    // the foreground rocks. At wide zoom, continue past the near edge.
    const x=Math.round(sailX+(550-sailX)*age),y=197+offset+402*age*age;
    for(let i=0;i<24;i++){
      const p=(phase*.19+i/24)%1;
      c.globalAlpha=(1-p)*.87;
      const yy=y+3-p*Math.min(68,402*age*age)+Math.sin(p*26+phase);
      rect(x-9-p*9,yy,5,1,foam);
      rect(x+8+p*7,yy,5,1,foam);
      if(i%3===0)rect(x-2-p*8,yy,5,1,glitter);
    }
    c.globalAlpha=1;
    boat(x,y,true,true);
  };
  if(built("buoy")){
    const wave=waveAt(497,waterLine), tilt=swell*(2+4*Math.cos(phase*.59-497*.098-waterLine*.021));
    const x=497+Math.round(wave*swell*2), y=waterLine+Math.sin(phase*.81)+wave*swell*4;
    line(x,y,x+tilt,y-5,cream,2);
    poly([[x-3,y+tilt*.4],[x+3,y-tilt*.4],[x+3,y+5],[x-3,y+5]],red);
    rect(x-6,y+5,13,1,foam);
    if(day<.6)rect(x+tilt,y-6,2,2,"#ffe87a");
  }else if(traces.buoy!=null){
    const age=traces.buoy, x=497+Math.sqrt(age)*88, y=waterLine+3+waveAt(x,waterLine)*(1+3*swell);
    c.globalAlpha=1-age*.67;
    const bob=waveAt(497,waterLine);
    line(493,waterLine+5,497+bob*3,waterLine+1+bob,wood);
    rect(493+bob*3,waterLine+2,8,1,foam);
    const rope=8*Math.max(0,1-4*age);
    if(rope>0)line(x-1,y+1,x-rope,y+3+rope*.7,ink);
    line(x-3,y-1,x+2,y+1,red,2);
    rect(x+3,y+1,3,1,cream);rect(x-8,y+3,17,1,foam);
    for(let j=0;j<4;j++)rect(x-6+j*4,y-2-(phase*.85+j*1.67)%5,1,1,spray);
    c.globalAlpha=1;
  }
  // A prepared site survives its worker's return, including on a day with
  // no outings. Draw it behind today's hands, tools and arriving visitors.
  const ready=context.precaution, target=ready?.prep?.forTick;
  const tick=context.replayTick??minute;
  const site=Number.isInteger(target) && tick>=target && tick<target+4 ? ready.action : null;
  if(site){
    const keeper=context.rooms?.[0];
    const occupied=keeper?.home===0 && !["sleep","nap","porch","shelter"].includes(keeper.task);
    const open=site==="prepShutter" && (occupied || !((ready.gust??climate?.gust)>=13.9));
    paintPreparationSite(landscape,site,null,open?0:40);
  }
  let pierSeconds;
  if(poses){
    if(poses.length===2 && poses[0]?.grip && poses[1]?.grip){
      const [a,b]=poses;
      paintCrewGear(landscape,a.kind==="fisher"?a:b,a.kind==="keeper"?a:b,site==="prepRope");
    }
    for(let i=0;i<poses.length;i++){
      const person=poses[i], outing=people[i];
      // The drying rack is visible before pickup. Knots, closed shutters
      // and staged tools remain at the work site during the walk home.
      if(outing.action?.startsWith("prep"))paintPreparationSite(landscape,outing.action,person,seconds);
      if(!person)continue;
      const fisher=person.kind==="fisher";
      const nightPatrol=outing.action==="lamp";
      const climbing=fisher && person.x===128 && person.y>174;
      const {x,y,alpha}=person;
      c.save();
      if(fisher && outing.home === 0){
        pierSeconds=person.pierSeconds;
      }else if(fisher){
        pierSeconds=seconds;
        // The small skiff stays moored while the deck follows the tide.
        const low=Math.max(175,Math.round(waterLine-4));
        c.globalAlpha=clamp(alpha*2);
        for(let v=175;v<low;v+=3)rect(126,v,5,1,board);
        rect(125,174,1,low-173,wood);
        rect(130,174,1,low-173,wood);
      }
      if(person.road)paintSnowSteps(landscape,person);
      if(!climbing){
        c.globalAlpha=alpha*(nightPatrol ? .38 : .23);
        ellipse(x,y,3,1,ink);
      }
      if(nightPatrol){
        c.globalAlpha=alpha*.16;
        ellipse(x+person.dir*4,y-1,5,2,"#ffbf57");
      }
      c.globalAlpha=alpha;
      paintIslandPerson(landscape,{...person,night:nightPatrol||night,
        rain:rain>.45,cold:climate?.t<6});
      c.restore();
    }
  }
  const fleeing=impact && impact.seconds<9 ? impact.birds : 0;
  for(let i=0;i<nBird+fleeing;i++) {
    const p=i>=nBird?clamp((impact.seconds-(i%4)*.34)/6):0;
    const {x,y}=gullPosition(layout,i,lightMinute,phase,p);
    const spread=3+i%3, wing=Math.round(Math.sin(phase*(p?3.1:2.2)+i*3)*1.5)-2;
    line(x-spread,y+wing,x-2,y-2,ink);line(x-2,y-2,x,y,ink);
    line(x,y,x+2,y-2,ink);line(x+2,y-2,x+spread,y+wing,ink);
  }
  paintFauna({...landscape,animals,minute:context.faunaMinute??context.replayTick??minute,pierSeconds});
  if(typeof paintVisitors==="function")paintVisitors(c,elapsed,phase,offset,day,light,rect,ellipse,line,poly,calendarClock?lightMinute:context.replayTick??minute);
  if(c!==screen){
    screen.drawImage(shoreLayers.get(canvas).main,-160,-32);
    c=screen;
  }
  }
  if(castAdrift)castAdrift();
  if(view && context.harbor && context.trip){
    const trip=context.trip;
    IslandExchange.paint(c,trip,context.exchangeTick??context.replayTick,{
      view,tide,day,light,lite,still,host:trip[2]===2?null:trip[2]===1?2:trip[5]&1,
      ...context.exchange?.options
    },context.exchange?.state);
  }
  if(passage && !passage.rear)paintVessels(passage);
  if(view)c.restore();
  weatherLayer(paintWeather);
  c.globalAlpha=1;
}

// Five-pixel wall ornaments have their own silhouettes at the scale of a door.
const hutCharms={
  christmas:[".rgr.","harab","a...a","b...a",".bab."],
  dragon:   ["..b..",".rrr.",".aha.","ababa","b.a.b","..b.."],
  spring:   ["..t..",".aaa.",".hgb.",".bab.","..t..","..a.."],
  lantern:  ["..g..","a.h.a","hahah",".tat.","..g.."],
  arbor:    ["..ba.","a.ha.",".ab..",".ttt.",".bbb."],
  qingming: ["..g..",".agt.","ggggg",".tga.","..g..",".a.t."],
  weave:    [".aga.","aa.tt",".bgt.","..g..",".a.t."],
  moon:     [".aga.",".ata.","aaaaa","a#t#a",".aba."],
  nation:   ["..a..","aahaa",".aaa.",".ata.","t...t"],
  pumpkin:  ["..t..",".aaa.","a#a#a","ha#ba",".bbb."],
  solstice: ["..g..",".w.w.",".wtw.","haaaa",".bbb."],
  snow:     ["w.a.w",".hah.","aawaa",".tat.","w.a.w"],
  embroider:["..g..",".ata.","atgta",".tat.",".aga."],
  splash:   ["..a..","h.a.h",".tat.","baaab",".bbb."],
  torch:    ["..a..",".ag..",".aga.",".ttt.","..b.."],
  naadam:   ["..g..",".aat.","awwwt","arrrt",".bbb."],
  autumnDrum:["..t..",".ttt.","awawa","babab",".ttt."],
  harvest:  ["..g..","aat.a",".ata.",".ttt.","..r.."]
};
function paintHutCharm({rect,light,mix,ink,day},kind,x,y,sway,variant){
  const [body,trim]=festivalMotifs[kind],rows=hutCharms[kind];
  const a=body[variant],night=1-day;
  const tones={
    "#":ink,a:mix(a,ink,.22*night),b:mix(a,ink,.42+.15*night),
    h:mix(a,"#fffad6",.4),t:mix(trim[variant],ink,.16*night),
    g:light("#ffbe40","#ffa62e"),r:light("#e4332c","#bd343f"),w:light("#fff9ec","#ffdfa8")
  };
  rect(x,y,1,1,ink);
  const left=x-2+Math.sign(sway);
  for(let j=0;j<rows.length;j++)for(let i=0;i<5;i++){
    const pixel=rows[j][i];
    if(pixel!==".")rect(left+i,y+1+j,1,1,tones[pixel]);
  }
}

// Each charm hangs from column 5 of the first row. The two colour sets
// control the body (a, b, h) and trim (t, s). A lit bead is marked with *.
const festivalMotifs = {
  embroider: [["#df2367","#ed3e36","#b02e87","#f34c54"],["#27c4ab","#218cdd","#36ca87","#37a9e4"],[".....g.....","...##r##...","..#atgta#..",".#ahgggta#.","#gtagrgatg#","#ttag*gart#","#gatrgrtag#",".#tggaggt#.","..#atgta#..","...##g##...","...t.r.a...","..ta.g.ta..","..a.rgr.t.."]],
  splash: [["#119adb","#0e93ed","#04afbf","#378cdb"],["#bfdbed","#a8c8df","#dcf4fb","#a9cee0"],[".....#.....","..a..t...h.",".....a.....",".ha.ah..ah.","..aaah.aa..","h..haaaa..h",".##aahaa##.","#twwwttttt#","#saahaaabs#",".#wttttts#.","..#thths#..","...#sss#...","...#####..."]],
  torch: [["#ed3825","#fc5615","#df2f30","#fb4725"],["#be7029","#a3551d","#c47932","#a34b29"],[".....#.....",".....a#....","....#aa#...","..a#aag#...",".#aaagg#a#.",".#aggggaa#.","..#ag*ga#..","..#gg*gg#..","..#ttttt#..","...#grg#...","....#t#....","....#g#....","....#s#...."]],
  naadam: [["#1768a0","#158889","#3654ab","#2383be"],["#f59f23","#f9c43e","#db922a","#fab228"],[".....g...a.","...#####.ta","..#aaaattt.",".#awwwtta#.","#awwrrtrwa#","#awrrttrwa#","#awrr*rrwa#","#awrrrrrwa#","#awwwrwwwa#",".#awwwwwa#.","..#aaaaa#..","...#####...",".....t....."]],
  autumnDrum: [["#cc3531","#aa2836","#dd4f32","#c53745"],["#f7b54d","#ef9c44","#ffd481","#ffad54"],[".....#.....","ah...t...ha",".at..t..ta.","...t...t...",".##wwwww##.","#ttttttttt#","#awawawawa#","#ataataata#","#batgtgtab#","#bataaatab#","#awawawawa#",".#ttttttt#.","..#######.."]],
  harvest: [["#ed9f26","#f4b827","#dfa234","#ffbc25"],["#5e9945","#519053","#689536","#77ac49"],[".....t.....","..aaat.aa..",".ahaatttaa.","#hgb.t.aat#",".ab..g.bha.","ha.t.a.aba.","b..tat..ba.","..tt.aa..a.","...ttat.tt.",".t..tattt..","..tttgt....","....rrr....","....sts...."]],
  spring: [
    ["#e53532","#f34b2e","#c82841","#fa563c"],
    ["#ffab29","#ffd05a","#ffa441","#ffd979"],
    [
      "....#g#....",
      "...#gtg#...",
      "..#baaaa#..",
      ".#ahtaata#.",
      "#ahba*abaa#",
      "#ahba*abaa#",
      "#aaba*abab#",
      ".#abataba#.",
      "..#bbabb#..",
      "...#ggg#...",
      ".....r.....",
      "....rgr....",
      "....b.b...."
    ]
  ],
  lantern: [
    ["#f36296","#d782ea","#f7795f","#68cecb"],
    ["#2dafa0","#469fb0","#58b679","#5080b6"],
    [
      ".....g.....",
      ".....#.....",
      "....#h#....",
      ".##.#*#.##.",
      ".#h#a*a#h#.",
      "#aha***aha#",
      "#ahha*ahha#",
      ".#aaahaaa#.",
      ".t#bbabb#t.",
      "..sttttts..",
      "....sgs....",
      ".....*.....",
      ".....r....."
    ]
  ],
  arbor: [
    ["#6dbd3f","#46b773","#99c83b","#2aa888"],
    ["#e47a42","#efab43","#e55e46","#de9263"],
    [
      ".....g.....",
      ".....#..###",
      ".....#.#ha#",
      "####.##haa#",
      "#hha##aab#.",
      "#aahb#bb#..",
      ".#bbba#....",
      "..###a#....",
      "..##g*g##..",
      ".#tttttts#.",
      "..#thtts#..",
      "..#sttss#..",
      "...#####..."
    ]
  ],
  qingming: [
    ["#1cb6c5","#eb556c","#9e6fde","#4f9ee2"],
    ["#ff7954","#f9cf48","#7ae2d6","#f97995"],
    [
      ".....#.....",
      "....#g#....",
      "...#agt#...",
      ".#ahhgttt#.",
      "#gggg*gggg#",
      ".#tttgaaa#.",
      "..#ttgaa#..",
      "...#tga#...",
      "....#g#....",
      "...t.g.t...",
      "....rgr....",
      "...a...t...",
      "..a.....t.."
    ]
  ],
  dragon: [
    ["#50ad5d","#319758","#7eb43a","#2aa77d"],
    ["#ffdb78","#f5ce95","#fff299","#ffc35a"],
    [
      ".....g.....",
      "....rgr....",
      ".....#.....",
      "....#h#....",
      "...#whb#...",
      "...#aah#...",
      "..#thaat#..",
      ".#aataatb#.",
      ".#aaattbb#.",
      "#baatb*tab#",
      "#bbtbbbata#",
      ".#tbbabbbs.",
      "..#######.."
    ]
  ],
  weave: [
    ["#ee456d","#ec5550","#ed5391","#dc3971"],
    ["#ac67cb","#f595bf","#8975e8","#ff9058"],
    [
      ".....g.....",
      "...gg.gg...",
      ".a.a...t.t.",
      "ahaaa.ttwtt",
      "aaaaa.ttttt",
      ".bab.g.tst.",
      "..b.g*g.s..",
      "...g...g...",
      "...r.g.t...",
      "....g*g....",
      "...r.g.t...",
      "..aa...tt..",
      "..b.....s.."
    ]
  ],
  moon: [
    ["#fff0ce","#fffafa","#fff7dd","#faebff"],
    ["#f48890","#e7a0c6","#f1a26a","#f288a7"],
    [
      "..##.g.##..",
      ".#ha#g#ah#.",
      ".#ht#.#ta#.",
      ".#ht###ta#.",
      "..#aaaaa#..",
      ".#hhaaaaa#.",
      ".#a#aaa#a#.",
      ".#ata#ata#.",
      "..#aaaaa#..",
      "...#tgt#...",
      "..#ha*aa#..",
      "..#aagaa#..",
      "...##.##..."
    ]
  ],
  nation: [
    ["#ffd643","#ffbd2d","#ffe25e","#ffca47"],
    ["#db2631","#f33e2e","#ca2131","#ec3828"],
    [
      ".....#.....",
      "....#h#....",
      "....#a#....",
      "####hah####",
      "#hhaa*aaaa#",
      ".#aaa*aaa#.",
      "..#aaaaa#..",
      "..#aabaa#..",
      "..#ab#ba#..",
      ".#b#ttt#b#.",
      ".#sttsstt#.",
      "ttts...sttt",
      "ss.......ss"
    ]
  ],
  pumpkin: [
    ["#f58821","#f39c18","#e46b18","#fcaf2b"],
    ["#77aa44","#419d5b","#98b435","#55ad82"],
    [
      ".....#.....",
      "....#st#...",
      "....#t#....",
      "..##b#b##..",
      ".#hhaahaa#.",
      "#hahaaaaaa#",
      "#aa#aaa#aa#",
      "#a#*#a#*#a#",
      "#aaaa#aaaa#",
      "#a#*aaa*#a#",
      ".#a#*#*#b#.",
      "..#bbabb#..",
      "...##.##..."
    ]
  ],
  solstice: [
    ["#3997c6","#3ca9aa","#467bd2","#8379bf"],
    ["#ef8e95","#efb368","#fd9876","#f197b5"],
    [
      ".....g.....",
      "...w.#.w...",
      "..w..#..w..",
      "...w.g.w...",
      "....###....",
      "..##w*w##..",
      ".#ww#w#tt#.",
      "#wwww#t*tt#",
      "#hhhhhhhhh#",
      ".#aaawaaa#.",
      ".#abw*wba#.",
      "..#bbabb#..",
      "...#####..."
    ]
  ],
  christmas: [
    ["#26945d","#3aac60","#338768","#1a9e7e"],
    ["#f1423a","#be2946","#fb6b33","#eb4874"],
    [
      ".....g.....",
      "..tt.g.tt..",
      ".#thtgttt#.",
      ".#ast*tsa#.",
      "#haas.tsaa#",
      "#a*.t.t.ba#",
      "#ha.....ra#",
      "#rb.....a*#",
      "#aa.....ab#",
      ".#ha...ra#.",
      ".#a*aarab#.",
      "..#abbba#..",
      "...#####..."
    ]
  ],
  snow: [
    ["#4cb4e7","#8f9bff","#50c8bf","#ff93bc"],
    ["#318ecc","#7376d5","#298faa","#9b78ca"],
    [
      ".....t.....",
      "...t.h.t...",
      "....aha....",
      ".t...t...t.",
      ".ha..a..ah.",
      "ttta.h.attt",
      "....h*h....",
      "ttta.h.attt",
      ".ha..a..ah.",
      ".t...t...t.",
      "....aha....",
      "...t.h.t...",
      ".....t....."
    ]
  ]
};

// Keep the knot at column 5. Mirror the half-pixel offset of the 8-wide leaf.
const towerZongziLeft=[
  ".....g.....",
  "....rgr....",
  "...#wh#....",
  "...#ah#....",
  "..#taat#...",
  "..#ahtb#...",
  ".#aat*ab#..",
  ".#btbbtb#..",
  "..######..."
];
const towerZongziRight=towerZongziLeft.map(row=>[...row].reverse().join(""));

function paintFestivalCharm({rect,ellipse,c,day,phase,ink,mix,light},kind,x,y,variant=0,towerSide=0) {
  const [body,trim,regular]=festivalMotifs[kind];
  const mini=kind==="dragon" && towerSide!==0;
  const rows=mini?(towerSide<0?towerZongziLeft:towerZongziRight):regular;
  const slim=towerSide && !mini;
  const a=body[variant],t=trim[variant],night=1-day;
  const ember=.84+.16*Math.sin(phase*.41+variant*1.7+x*.06);
  const tone={
    "#":ink, a:mix(a,ink,.22*night), b:mix(a,ink,.42+.15*night),
    h:mix(a,"#fffad6",.48), t:mix(t,ink,.16*night), s:mix(t,ink,.46),
    g:light("#ffbe40","#ffa62e"), r:light("#e23a37","#bd343f"),
    w:light("#fff9ec","#ffdfa8"), "*":mix("#ffcf55","#ffffed",night*ember)
  };
  if(night>0) {
    const alpha=c.globalAlpha;
    const glow=(kind==="snow"||kind==="splash")?"#8edfff":"#ffc365";
    const cy=mini?y-2:y,outer=mini?4:5,inner=mini?2:3;
    c.globalAlpha=alpha*night*ember*.07;
    ellipse(x,cy,outer,outer,glow);
    c.globalAlpha=alpha*night*ember*.1;
    ellipse(x,cy,inner,inner,glow);
    c.globalAlpha=alpha;
  }
  for(let j=0;j<rows.length;j++){
    const row=rows[j];
    for(let i=0;i<row.length;){
      const pixel=row[i],start=i++;
      while(row[i]===pixel)i++;
      if(pixel!=="."){
        if(slim){
          const l=Math.round((start-5)*.72),right=Math.round((i-5)*.72);
          const top=Math.round(j*.72),bottom=Math.round((j+1)*.72);
          if(right>l && bottom>top)rect(x+l,y-6+top,right-l,1,tone[pixel]);
        }else rect(x-5+start,y-6+j,i-start,1,tone[pixel]);
      }
    }
  }
}

// The knot meets the existing drop at (x,y-6). Keep the stamped face in the light.
const pierMooncakeRows=[
  "...rr.r.rr...",
  "...rRrrrRr...",
  "....sr*rs....",
  "...rr###rr...",
  "..##bhhhb##..",
  ".#hhahhhahh#.",
  ".#hgddgddgh#.",
  "..bhdhdhdhb..",
  "#hhggd*dgghh#",
  "#hggdhdhdgga#",
  "#ahgddgddgha#",
  ".bhhagggahhb.",
  ".#agahhhaga#.",
  ".#dabgggbad#.",
  "..##dagad##..",
  "....#####...."
];
function paintPierMooncake({rect,ink,light,mix,day,phase},x,y,variant){
  const ember=.84+.16*Math.sin(phase*.41+variant*1.7+x*.06);
  const tone={
    "#":ink, b:light("#78320f","#542035"), d:light("#a9380b","#6c2511"),
    a:light("#eb8013","#b84610"), g:light("#ffca3a","#f59b20"), h:light("#ffee92","#ffda69"),
    s:light("#962535","#791a34"), r:light("#ed3026","#dc2436"), R:light("#ff8870","#ff634b"),
    "*":mix("#ffb322","#fffada",(1-day)*ember)
  };
  for(let j=0;j<pierMooncakeRows.length;j++){
    const row=pierMooncakeRows[j];
    for(let i=0;i<row.length;){
      const key=row[i],start=i++;
      while(row[i]===key)i++;
      if(key!==".")rect(x-6+start,y-6+j,i-start,1,tone[key]);
    }
  }
}

function paintFestivalPier(pens,festival){
  if(pens.still)pens={...pens,phase:0,windPhase:0};
  const {c,rect,line,ellipse,poly,light,mix,ink,wood,board,day,phase,windPhase,gust,waterLine,wind}=pens;
  const wx=wind?.x??1,wy=wind?.y??0;
  const {kind,seed}=festival;
  const colors={
  embroider: ["#e33257","#ffd551","#23c199","#379fea","#e777b6"],
  splash: ["#1699d6","#e0fbff","#4edac9"],
  torch: ["#f04521","#ffda67","#ff8520"],
  naadam: ["#226ab4","#f8d15b","#e9543d"],
  autumnDrum: ["#b73540","#ffca72","#267b92"],
  harvest: ["#ecac26","#ffea8b","#73a853"],
    spring:["#df3534","#ffd467","#fb7144"], lantern:["#fa6443","#ffd763","#ed4771"],
    arbor:["#418751","#bce065","#6dbb52"], qingming:["#779c69","#e8f7d2","#a0cd94"],
    dragon:["#e24537","#f2cd43","#70bd6b","#3988bb","#faf4dc"],
    weave:["#f87a9c","#fff0bf","#b69beb"], moon:["#e39536","#ffed94","#ffbf63"],
    nation:["#e1342b","#ffdc55","#f25437"], pumpkin:["#fb8520","#ffc04f","#9654be"],
    solstice:["#d95243","#ffe7a5","#e3faff"], christmas:["#218363","#ffe382","#e64643"],
    snow:["#70b8ec","#fffbe0","#a8ecfc"]
  }[kind];
  const round=Math.round, sin=Math.sin;
  const breeze=windPhase*.52+(seed%719)*.013;
  const dark=Math.max(0,1-day*1.55);
  const glow=dark*(kind==="qingming"||kind==="arbor" ? .32 : 1);
  const tint=colors.map(col=>light(col,mix(ink,col,.68)));
  const cord=light("#865233","#532e3c");
  // The cord clears the egret perched on the second pair of posts.
  const height=x=>{
    const t=(x-129)/63;
    return round(130-2*t+4*t*(1-t)*(4+gust*(sin(breeze-3*t*wx)+wy)));
  };
  c.save();
  for(const x of [129,192]){
    const y=height(x),foot=x===129?170:168;
    rect(x-1,y-2,3,foot-y+2,ink);
    rect(x-1,y-2,2,foot-y+2,wood);
    rect(x-1,y+2,1,foot-y-3,board);
    for(const k of [y-1,y+2,foot-2])rect(x-2,k,5,1,tint[1]);
    rect(x-1,y-4,3,3,tint[0]);rect(x,y-4,1,2,colors[1]);
  }
  for(let x=130;x<192;x++){
    const y=height(x);
    rect(x,y,1,1,(kind==="dragon"||kind==="embroider")?tint[(x>>1)%5]:cord);
    if(kind==="christmas"&&x%2===0)line(x,y,x-1,y+2,tint[0]);
  }
  for(const [i,x] of [133,147,152,169,174,188].entries()){
    const y=height(x)+1,wave=sin(breeze-(x-129)*.18*wx-129*.18),dx=round((1+wave)*gust*2*wx);
    const color=tint[(seed+i)%tint.length];
    if(kind==="arbor"||kind==="qingming"){
      const h=4+((seed>>>i)%4);
      line(x,y,x+dx,y+h,tint[0]);
      for(let j=1;j<h;j+=2){
        const u=x+round(dx*j/h);
        line(u,y+j,u+(j%4===1?2:-2),y+j+1,j===3?tint[1]:tint[2]);
      }
    }else if(kind==="nation"||kind==="dragon"||kind==="spring"){
      poly([[x-2,y],[x+2,y],[x+dx,y+6]],kind==="nation"?tint[0]:color);
      rect(x,y+1,1,1,tint[1]);
    }else{
      rect(x-1,y,3,2,color);
      rect(x,y+1,1,2,colors[1]);
      if(kind==="weave"||kind==="snow"){
        rect(x-2,y+1,5,1,color);rect(x,y,1,4,colors[1]);
      }
    }
  }
  for(const [i,x] of [140,161,182].entries()){
    const y=height(x),sway=sin(breeze-i*.93*wx);
    const u=x+round(wx*(gust*1.2+(.65+gust*1.55)*sway)),v=y+9+round(wy*gust);
    line(x,y,u,v-6,cord);
    if(glow){
      const hue=mix(colors[(i+seed)%colors.length],colors[1],.48);
      c.globalAlpha=.12*glow;
      ellipse(u,v,10,9,hue);
      c.globalAlpha=.19*glow;
      ellipse(u,v,7,7,colors[1]);
      // Broken highlights stay below the tide marks even at high water.
      for(let j=0;j<7;j++){
        const rip=sin(phase*.83+i*2-j*1.6);
        const w=round(3+(1+rip)*2+j*.4);
        c.globalAlpha=glow*(.5-.061*j)*(.86+.14*rip);
        const drift=wind?wx*gust*j*.7:0;
        rect(u-w/2+drift+rip*(1+j*.43+gust*2),waterLine+7+j*(3+wy*gust*.34),w,1,j%3?hue:colors[1]);
      }
      c.globalAlpha=1;
    }
    if(kind==="moon")paintPierMooncake(pens,u,v,(seed+i)&3);
    else paintFestivalCharm(pens,kind,u,v,(seed+i)&3);
  }
  c.restore();
}

// Island outings
// Sample one 40-second outing directly, including when seeking backwards in a replay.
function islandPersonPose(record, elapsed, layout, waterLine, withRoad = false) {
  if (!record || !Number.isFinite(elapsed) || elapsed <= 0 || elapsed >= 40) return null;
  const {kind, action, seed} = record;
  if (!Number.isInteger(seed) || seed < 1 || seed > 0xffffffff) return null;

  // Local seed bits for the destination, small bends and the two walking speeds.
  let bits = Math.imul(seed ^ (seed >>> 16), 0x7feb352d);
  bits = Math.imul(bits ^ (bits >>> 15), 0x846ca68b);
  bits ^= bits >>> 16;
  const spot = bits & 255;
  const homeward = elapsed > 20;
  const pace = ((bits >>> (homeward ? 24 : 16)) & 255) / 255;
  const t = Math.min(elapsed, 40 - elapsed);
  const smooth = u => u * u * (3 - 2 * u);

  // Half a second to get up to speed and half a second to come to rest.
  function distance(time, length, speed) {
    const left = length / speed + .5 - time;
    if (left <= 0) return length;
    if (left < .5) return length - speed * left * left;
    if (time < .5) return speed * time * time;
    return speed * (time - .25);
  }

  // Recorded house assignments only. Older outings retain the skiff route below.
  if (record.home === 0 || record.home === 1) {
    const hill = record.home === 1, fisher = kind === "fisher";
    const shift = layout?.huts?.[record.home]?.shift;
    if (!Number.isFinite(shift)) return null;
    // A clipped replay may retain the catch but lose the opening frame.
    const fishing = fisher && action==="fish" && Number.isInteger(record.haul) && record.haul>=0;
    const atHut = action==="prepShutter" || action==="prepSnow";
    const atPier = action==="prepRope" || action==="prepNet";
    const life = record.life === true || fishing || atHut || atPier, greet = life && action === "greet";
    const clearing = life && action === "pairSnow";
    const pier = life && (action === "pairNet" || action === "pairRope");
    const pair = clearing || pier;
    if (fisher) {
      if (hill || (!pair && !greet && !atPier && !["fish", "net", "moor"].includes(action))) return null;
    } else if (kind !== "keeper" || (!pair && !greet && !atHut && !["inspect", "lamp", "look", "sweep"].includes(action))) return null;

    // The person headed to the far end leaves the shared doorway first.
    const delay = clearing ? (fisher ? 3.4 : 0) : !hill && !fisher ? 1.8 : 0, time = t - delay;
    if (time <= 0) return null;
    const west = pier || (!clearing && fisher) || action === "look" || greet;
    const door = (hill ? 369 : 284) + shift;
    const entry = door + (hill || west ? -1 : 1);
    const bend = ((bits >>> 8 & 255) / 255 - .5) * .5;
    const fork = [338.8, 157], slope = [336.5, 158.7], turn = [319.5, 164.5 + bend];
    const path = hill ? [[door, 161], [entry, 163], [362, 163], [341, 159]] :
      [[door, 163], [entry, 167 - (298 - entry) * .116]];
    if (west) {
      if (hill) path.push(slope, turn, [298, 167]);
      path.push([264, 163], [240, 165.2 + bend]);
      if (greet) {
        // Stop on the shared footpath, without reaching the pier or
        // passing the other person as they turn to walk home.
        const x = fisher ? 220 : 233;
        path.push([x, 165.2 + (240 - x) * 3.25 / 27]);
      } else if (fisher || pier) {
        // Both workers stand between posts on the same row of planks.
        const target = action === "pairNet" ? (fisher ? 159 : 177) + spot % 3 :
          action === "pairRope" ? (fisher ? 134 : 151) + spot % 2 :
          action === "prepRope" ? 142 : action === "prepNet" ? 169 :
          action === "moor" ? 134 + spot % 2 : action === "fish" ? 140 + spot % 6 :
          [159,160,161,162,168,169,170,171,177,178,179,180,185][spot % 13];
        path.push([213, 168.45], [199, 172], [target, 172]);
      } else {
        const stop = 205 + spot % 8;
        path.push([213, 168.45], [stop, 168.55 + (212 - stop) * .2]);
      }
    } else if (atHut) {
      // The pier house always exists, even when construction or a storm
      // changes the keeper's address between departure and return.
      const hut = 296 + layout.huts[0]?.shift;
      if (!Number.isFinite(hut)) return null;
      if (hill) path.push(slope,turn);
      if (action==="prepShutter") path.push([hut-4,166],[hut-2,164]);
      else path.push([hut+10,165]);
    } else if (action === "sweep" || clearing) {
      const stop = clearing ? (fisher ? 300 : 315) + spot % 3 : 299 + spot % 13;
      if (hill) path.push(slope, turn);
      else path.push([298, 167]);
      path.push([stop, 167 + (stop - 298) * (bend - 2.5) / 21.5]);
    } else {
      if (!hill) path.push([298, 167], turn, slope);
      path.push(fork, [342 + bend, 147.5], [354.6, 137.5],
        [356 + spot % 2, 133 + (spot >>> 1 & 1)]);
    }

    // Use the same polyline in both directions, with independently seeded speeds.
    let length = 0;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i];
      length += Math.hypot(b[0] - a[0], b[1] - a[1]);
      b[2] = length;
    }
    // Shared work starts and ends on the same clock, even if the keeper's
    // return door changes at midday. Ease both ends of each walk as usual.
    const arrival = pair ? (pier ? 14.4 : 7.2) + (bits >>> 24) / 255 : 0;
    const speed = pair ? length / (arrival - delay - .5) :
      fisher ? (greet ? 7.9 : 9.6) + .7 * pace : hill && west ? 10 + .6 * pace : 6.3 + 1.5 * pace;
    const d = pair && t>=arrival ? length : distance(time, length, speed);
    const working = pair ? t>=arrival : d===length;
    let i = 1;
    while (path[i][2] < d) i++;
    const [ax, ay, start = 0] = path[i - 1], [bx, by, end] = path[i];
    const u = (d - start) / (end - start);
    const x = Math.round(ax + (bx - ax) * u);
    const y = (fisher || pier) && x <= 199 ? 174 - Math.floor((x - 127) / 27) : Math.round(ay + (by - ay) * u);
    const facesWest = pair ? !fisher : west && !(greet && fisher && elapsed <= 25);
    const dir = working ? (facesWest ? -1 : 1) : Math.sign(bx - ax) * (homeward ? -1 : 1);
    const alpha = smooth(Math.min(1, time / 1.2));
    const pose = {kind, x, y, dir, action: working ? action : "walk", seed, seconds: elapsed, alpha};
    if (life) {
      // Each leg can use a different home and speed. Both halves meet
      // at 50%, even when the hill house changes during this outing.
      const stop = length / speed + .5;
      const half = Math.max(.001, 20 - delay - stop);
      const span = pair ? 20 - arrival : greet ? 5 : half;
      const progress = .5 + (elapsed - 20) / (2 * span);
      pose.job = action;
      pose.stride = d * (homeward ? -1 : 1);
      pose.progress = Math.max(0, Math.min(1, progress));
      // Keep arrivals and goodbyes synchronized across the two routes.
      pose.stage = !working ? (homeward ? 4 : 0) :
        greet && (progress < 0 || progress > 1) ? (homeward ? 6 : 5) :
        progress < .22 ? 1 : progress < .78 ? 2 : 3;
      if(fishing)pose.haul=record.haul;
      if (working && pair) pose.grip = crewGrip(pose);
      if (working && (atHut || atPier)) pose.preparing = preparationMotion(pose);
    }
    if (fisher && !greet && !clearing) {
      // Start the egret's flight four pixels before the first plank. Even the
      // nearest net station allows a full flight before the fisher stops.
      const near = time - .25 - (path[path.length - 2][2] - 4) / speed;
      if (near > 0) pose.pierSeconds = homeward ? 40 - near * 1.6 : near * 1.6;
    }
    if (withRoad) pose.road = {path, time, speed, i};
    return pose;
  }

  let x, y, road, working = false, dir = 1;
  if (kind === "keeper") {
    const look = action === "look";
    if (!look && action !== "inspect" && action !== "lamp" && action !== "sweep") return null;
    const shift = layout?.huts?.[0]?.shift;
    if (!Number.isFinite(shift)) return null;
    if (look) dir = -1;
    const door = 284 + shift, entry = door + dir;
    const bend = ((bits >>> 8 & 255) / 255 - .5) * .5;
    const west = 205 + spot % 8;
    // Midpoints of the edges of road in shore.js. Turn up the narrow branch
    // at the fork, stopping just outside the plinth (its last row is y=132).
    const path = [[door, 163], [entry, 167 - (298 - entry) * .116]];
    if (look) {
      path.push([264, 163], [240, 165.2 + bend], [213, 168.45],
        [west, 168.55 + (212 - west) * .2]);
    } else if (action === "sweep") {
      // Stop on the same road segment, leaving room for the flying snow.
      const stop = 299 + spot % 13;
      path.push([298, 167], [stop, 167 + (stop - 298) * (bend - 2.5) / 21.5]);
    } else {
      path.push([298, 167], [319.5, 164.5 + bend], [336.5, 158.7],
        [338.8, 157], [342 + bend, 147.5], [354.6, 137.5],
        [356 + spot % 2, 133 + (spot >>> 1 & 1)]);
    }
    let length = 0;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i];
      length += Math.hypot(b[0] - a[0], b[1] - a[1]);
      b[2] = length;
    }
    const speed = 6.3 + 1.5 * pace, d = distance(t, length, speed);
    working = d === length;
    let i = 1;
    while (path[i][2] < d) i++;
    const [ax, ay, start = 0] = path[i - 1], [bx, by, end] = path[i];
    const u = (d - start) / (end - start);
    x = Math.round(ax + (bx - ax) * u);
    y = Math.round(ay + (by - ay) * u);
    if (withRoad) road = {path, time:t, speed, i};
  } else if (kind === "fisher") {
    if ((action !== "fish" && action !== "net" && action !== "moor") || !Number.isFinite(waterLine)) return null;
    // The gunwale is at waterLine + 3 - 7. At high tide it can meet the
    // deck directly. Otherwise climb the fixed post at x=128.
    const rise = Math.max(0, waterLine - 4 - 174);
    const fullClimb = 2.5, climb = Math.min(fullClimb, rise / 5);
    if (t < climb) {
      x = 128;
      y = 174 + Math.round(rise * (1 - smooth(t / climb)));
    } else {
      // With a shorter climb, step onto the pier earlier. Ease away that
      // head start by 5 s so tide changes cannot shift the rest of the trip.
      const u = Math.min(1, (t - climb) / (2 * fullClimb - climb));
      const deckTime = t - climb - (fullClimb - climb) * smooth(u);
      // Leave room for feet between the rope posts.
      const target = action === "moor" ? 134 + spot % 2 : action === "fish" ? 140 + spot % 6 :
        [159,160,161,162,168,169,170,171,177,178,179,180,185][spot % 13];
      const d = distance(deckTime, target - 128, 4.9 + 1.6 * pace);
      working = d === target - 128;
      if (working) dir = -1;
      x = 128 + Math.round(d);
      // Each plank begins at postX - 1, rising a row every three planks.
      y = 174 - Math.floor((x - 127) / 27);
    }
  } else return null;

  if (homeward && !working) dir = -dir;
  const alpha = smooth(Math.min(1, t / 1.2));
  const pose = {kind, x, y, dir, action: working ? action : "walk", seed, seconds: elapsed, alpha};
  if (road) pose.road = road;
  return pose;
}

const islandWorkSteps = {
  inspect:["带工具上山","查看塔身","敲检塔身","记下巡检情况","收好工具回家"],
  look:["带上望远镜","遮光远眺","察看海面","记录海况","收镜回家"],
  lamp:["提灯上山","举灯查看塔门","仰头检查塔灯","照看台阶","提灯回家"],
  sweep:["带扫帚出门","扫开浮雪","把雪推到路边","掸掉扫帚上的雪","带扫帚回家"],
  fish:["带竿去栈桥","抛线入水","等鱼上钩","提竿收线","收竿回家"],
  net:["带网去栈桥","展开渔网","穿针补网","卷起渔网","带网回家"],
  moor:["去查看船缆","查看绳结","拉紧船缆","打结固定","沿栈桥回家"],
  prepRope:["带备用缆去栈桥","放开缆圈","绕桩加一道缆","拉紧双结","沿栈桥回家"],
  prepNet:["去栈桥收网","解下晾网","拢起网衣","捆好浮子和渔网","抱着网回家"],
  prepSnow:["带雪铲去屋旁","把雪铲靠稳","码放防滑砂袋","扎紧袋口","沿小路回家"],
  prepShutter:["去检查木屋窗户","松开窗钩","合上防风板","扣紧窗闩","沿小路回家"],
  greet:["去林边碰面","挥手招呼","聊聊海况","挥手道别","沿小路回家","在路边等候","看看海面"]
};
const crewWorkSteps = {
  pairNet:{
    keeper:["去栈桥帮忙","接过网角","撑紧渔网","帮忙叠网","沿小路回家"],
    fisher:["带网去栈桥","展开渔网","穿梭补网","卷好渔网","带网回家"]
  },
  pairRope:{
    keeper:["去栈桥帮忙","接过缆尾","拉紧船缆","稳住缆尾","沿小路回家"],
    fisher:["带缆绳去栈桥","理顺船缆","绕桩打结","检查绳结","收绳回家"]
  },
  pairSnow:{
    keeper:["带雪铲出门","探看雪层","铲开积雪","抖落铲上的雪","带雪铲回家"],
    fisher:["带扫帚出门","扫松雪面","扫净浮雪","掸掉扫帚上的雪","带扫帚回家"]
  }
};
function islandWorkStep(pose) {
  if(pose?.job==="fish" && pose.haul!=null){
    if(pose.stage===4)return pose.haul?"提着鱼篓回家":"空篓回家";
    if(pose.stage===3)return pose.haul?(pose.progress<.91?"提竿钓起鱼":"把鱼放进篓里"):"空竿收线";
    if(pose.haul && pose.progress>=.68)return "鱼咬钩了";
  }
  return (islandWorkSteps[pose?.job] ?? crewWorkSteps[pose?.job]?.[pose?.kind])?.[pose?.stage] || "";
}

// The tool and the hand share these local coordinates (forward, upwards).
// Seeking anywhere in the day must reconstruct both sides of the handoff.
function preparationMotion({job,progress:p,seconds,seed}){
  const ease=v=>{v=Math.max(0,Math.min(1,v));return v*v*(3-2*v)};
  const start=ease(p/.22), finish=ease((p-.78)/.22), fold=ease((p-.22)/.56);
  const beat=Math.round(Math.sin(seconds*3.2+(seed&31))*start*(1-finish));
  if(job==="prepRope"){
    const u=3+Math.round(Math.cos(4*Math.PI*fold)*start*(1-finish));
    return {u,h:4+beat,fold};
  }
  if(job==="prepNet")return {u:4,h:8-Math.round(fold*3)+(p>.78?beat:0),fold};
  if(job==="prepShutter"){
    const u=3+Math.round(2*fold);
    return {u,h:8+beat+Math.round(2*(1-start)),fold};
  }
  // Lift the upper bag off the ground and set it on the stockpile.
  const lift=Math.round(3*fold+2*Math.sin(Math.PI*fold));
  return {u:3+Math.round(3*fold),h:p<.22?6-Math.round(3*start):3+lift+beat,fold,lift};
}

function paintPreparationSite({rect,line,light,ink,lite,layout},job,pose,seconds){
  const p=pose?.progress??Number(seconds>=20), motion=pose?.preparing;
  const wood=light("#a35c3a","#69454c"), metal=light("#adc9dc","#799ab7");
  if(job==="prepNet"){
    const mesh=light("#d0efdf","#94bdbe"), cork=light("#ff7741","#c95143");
    // The two uprights stay on the pier. The net gathers towards the
    // fisher, then travels home as a small bundle under the near arm.
    for(const x of [156,165]){
      rect(x,164,1,6,wood);rect(x,164,1,1,metal);
    }
    if(p>=1)return;
    const left=156+Math.round(6*(motion?.fold??0)), top=173-(motion?.h??8);
    const height=left<161?5:3;
    rect(left,top,166-left,1,ink);
    for(let x=165;x>=left;x--){
      if((165-x)%4===0)rect(x-1,top-1,2,2,cork);
      for(let i=1;i<=height;i++){
        if((x+i)%4===0 || (x-i)%4===0)rect(x,top+i,1,1,mesh);
      }
      if(!lite && x%2===0)rect(x,top+height,1,1,ink);
    }
    if(p>.82)rect(163,top,1,height+1,cork);
  }else if(job==="prepRope" && p>0){
    const cord=light("#ffbf6f","#dc9258");
    const sag=Math.round(3*(1-(motion?.fold??1)));
    line(129,171,133,170+sag,cord);line(133,170+sag,138,170,cord);
    if(motion)line(138,170,142-motion.u,174-motion.h,cord);
    if(p>.25)rect(136,171,5,1,cord);
    if(p>.55)rect(136,173,5,1,cord);
    if(p>.8){
      rect(138,171,1,3,wood);rect(139,170,1,3,cord);rect(138,172,1,1,metal);
    }
  }else if(job==="prepShutter"){
    const left=297+layout.huts[0].shift, w=Math.round(2*(motion?.fold??p));
    for(const x of [left-2+w,left+5-w]){
      rect(x,153,2,6,wood);rect(x,154,2,1,ink);rect(x,157,2,1,ink);
    }
    if(w===2)rect(left+2,153,1,6,ink);
    if(p>.8){
      rect(left+1,156,3,1,metal);rect(left+2,155,1,1,ink);
    }
  }else if(job==="prepSnow"){
    const x=306+layout.huts[0].shift, floor=165;
    const sand=light("#dfa862","#af7e51"), tie=light("#f05a3e","#ae4837");
    if(p>0){
      const raise=Math.round(2*Math.max(0,1-p/.22));
      // Lean the handle against the jamb, clear of the occupied right pane.
      const handle=x+3+Math.round(4*Math.min(1,p/.22));
      line(handle,floor-10-raise,x+5,floor-2-raise,wood);
      rect(handle-1,floor-10-raise,3,1,tie);
      rect(x+4,floor-2-raise,3,3,ink);rect(x+4,floor-2-raise,3,2,metal);
    }
    function sack(u,h){
      rect(x+u,floor-h-2,5,3,wood);rect(x+u+1,floor-h-2,3,2,sand);
      rect(x+u+2,floor-h-3,1,1,tie);
    }
    sack(7,0);
    sack(2+Math.round(4*(motion?.fold??p)),motion?.lift??3*p);
    if(p>.82)rect(x+7,floor-6,3,1,tie);
  }
}

// Sample the line, fish and creel from the same clock as the fisher. The
// recorded catch is authoritative even when the pantry had no space left.
function paintFishingGear({rect,line,light,ink},person,rise){
  const {x,y,stage,progress,seconds,haul}=person;
  const walking=stage===0 || stage===4, full=haul>0 && progress>=.97;
  const bx=x-5, by=y-(walking?1+rise:0);
  const wicker=light("#dd9b48","#b16d43"), rim=light("#ffcf77","#d59556");
  if(walking){
    line(x-1,by-6,bx+1,by-5,ink);
    rect(bx+1,by-5,1,1,light("#ffdaad","#c78b70"));
  }
  line(bx-2,by-3,bx,by-5,ink);
  line(bx,by-5,bx+2,by-3,ink);
  rect(bx-2,by-3,5,4,ink);rect(bx-1,by-2,3,2,wicker);
  rect(bx,by-2,1,1,rim);rect(bx-2,by-3,5,1,rim);
  if(full){
    const flip=Number(Math.sin(seconds*6)>.45);
    rect(bx-1,by-4,3,1,light("#b6f7ff","#80c3dd"));
    rect(bx-2,by-5-flip,1,2,light("#389aba","#377499"));
  }
}

function paintHookedFish({rect,line,light,ink,lite},person,hookX,water,glint,tipX,tipY){
  const {progress:p,x,y,seconds}=person;
  const ease=v=>{v=Math.max(0,Math.min(1,v));return v*v*(3-2*v)};
  const rise=ease((p-.78)/.13), drop=ease((p-.91)/.06);
  const bob=Math.round(Math.sin(seconds*16));
  const fx=Math.round(hookX+(x-6-hookX)*rise+drop)+Math.round(bob*rise*(1-drop));
  const fy=Math.round(water+(y-11-water)*rise+7*drop);
  const dip=p<.78?Math.round(2*Math.sin(Math.PI*(p-.68)/.1)):0;
  line(tipX,tipY+1,fx,fy,glint);
  if(!rise){
    rect(fx,fy-2+dip,1,3-dip,light("#e94832","#ad3543"));
  }else{
    rect(Math.round((tipX+fx)/2),Math.round((tipY+fy)/2),1,1,light("#e94832","#ad3543"));
  }
  if(p<.87){
    const swell=(p-.68)/.19, r=1+Math.round(swell*5);
    rect(hookX-r,water,2,1,glint);rect(hookX+r-1,water,2,1,glint);
    if(!lite)rect(hookX-1,water+1,3,1,glint);
    if(p>=.78){
      const height=Math.round(4*Math.sin(Math.PI*(p-.78)/.09));
      rect(hookX-r+1,water-height,1,1,glint);
      rect(hookX+r-1,water-height-1,1,1,glint);
    }
  }
  if(p<.78)return;
  const fin=light("#389aba","#377499"), belly=light("#b6f7ff","#80c3dd");
  // Hide the tail under the surface and, later, behind the basket rim.
  const limit=drop?y-3:water+1;
  rect(fx-1,fy,3,1,drop>.8?belly:ink);
  if(fy+1<limit){rect(fx-1,fy+1,3,1,belly);rect(fx,fy+1,1,1,ink);}
  if(fy+2<limit){rect(fx-1,fy+2,3,1,fin);rect(fx+1,fy+2,1,1,belly);}
  if(fy+3<limit)rect(fx,fy+3,1,1,belly);
  if(fy+4<limit)rect(fx-1+bob,fy+4,3,1,fin);
}

// Both hands and the artwork between them use the same sampled coordinates.
// No integration or independent animation clock, even for a seek into a knot.
function crewGrip({job,kind,progress,seed,seconds,x,y,dir}){
  const fisher=kind==="fisher", work=Math.min(1,Math.min(progress,1-progress)/.22);
  const phase=seconds*3.5+(seed&31), pull=Math.sin(phase);
  let reach=3, height=5;
  if(job==="pairNet"){
    height+=Math.round(work*(2+(fisher?0:Math.sin(phase*.5))));
  }else if(job==="pairRope"){
    reach+=Math.round((1-work)+(fisher?0:pull*work));
    height+=Math.round(fisher?-work*(1+Math.cos(phase)):pull*work);
  }else{
    reach+=Math.round(work*(fisher?pull:-pull));
    height+=Math.round((fisher?0:work*Math.max(0,-Math.cos(phase)))*2);
  }
  return {x:x+dir*reach,y:y-height,work,phase};
}

// The shared gear is behind sleeves and boots. Each worker's fingers and
// small tools are painted later, so draw order never changes who holds it.
function paintCrewGear({rect,line,light,ink,lite},fisher,keeper,secured=false){
  if(fisher.job!==keeper.job || fisher.seed!==keeper.seed)return;
  const a=fisher.grip,b=keeper.grip,span=b.x-a.x;
  const floor=fisher.y, {work,phase}=a;
  if(fisher.job==="pairNet"){
    const cord=light("#985737","#5b3f47"), mesh=light("#dfefdf","#b6cbce");
    const floats=light("#ff6f40","#c95644");
    const rows=Math.round(work*5);
    for(let u=0;u<=span;u++){
      const x=a.x+u, top=Math.round(a.y+(b.y-a.y)*u/span);
      rect(x,top,1,1,cord);
      if(u%4===2)rect(x,top-1,2,2,floats);
      for(let v=1;v<=rows;v++){
        if((u+v)%4===0 || (u-v)%4===0)rect(x,top+v,1,1,mesh);
      }
      if(rows && !(u%2))rect(x,top+rows,1,1,ink);
    }
  }else if(fisher.job==="pairRope"){
    const cord=light("#ffbf6f","#dc9258"), knot=light("#8d482d","#704548");
    const sag=Math.round((1-work)*3+work*(1+Math.sin(phase)));
    const x=Math.round((a.x+b.x)/2), y=Math.min(floor-1,Math.round((a.y+b.y)/2)+sag);
    if(!secured)line(129,171,138,170,cord);
    line(138,170,a.x,a.y,cord);
    line(a.x,a.y,x,y,cord);line(x,y,b.x,b.y,cord);
    // Two turns around the second post, with a short free end.
    if(!secured){
      rect(136,170,5,2,knot);rect(137,170,3,1,cord);
      if(fisher.progress>.32)rect(136,172,4,1,cord);
      if(fisher.progress>.66)rect(139,170,1,4,cord);
    }
  }else{
    // Sweep towards the shovel, then toss a small clump down the near bank.
    const snow=light("#f9ffff","#d7f1ff"), ice=light("#9bbcd5","#5d7697");
    const base=fisher.x+8;
    const depth=Math.round(work*(1.7+.65*Math.sin(phase)));
    rect(base-2,floor,6,1,ice);
    if(depth)rect(base-1,floor-depth,4,depth,snow);
    if(!lite && work>.6){
      const t=(phase/(2*Math.PI)+.25)%1;
      const x=base+Math.round(4*t), y=floor+Math.round(4*t-4*Math.sin(Math.PI*t));
      rect(x,y,2,1,snow);rect(x-1,y+1,1,1,ice);
      rect(x+2,y-1,1,1,snow);
    }
  }
}

// Read the current pose's cumulative distances, walking back at most eight steps.
// Each boot lands at a fixed point, even when frames are skipped or replayed.
function paintSnowSteps({c,rect,ink,depth,thaw,climate,lite},person) {
  const {path,time,speed}=person.road;
  const back=person.seconds>20, cadence=.55, count=lite?4:8;
  const life=count*cadence*(thaw || climate?.flake>0 ? .7 : 1);
  const strength=.56*Math.min(1,(depth-.3)/2)*person.alpha;
  const alpha=c.globalAlpha, fill=c.fillStyle;
  // Stay in the constant-speed part of distance(), outside both easing ramps.
  const last=path[path.length-1][2]-speed*.25;
  let i=person.road.i, n=back?Math.ceil((time-.25)/cadence):Math.floor((time-.25)/cadence);
  for(let j=0;j<count && n>0;j++,n+=back?1:-1){
    const age=Math.abs(time-(.25+n*cadence)), d=n*cadence*speed;
    if(age>=life)break;
    if(d>last)continue;
    while(i>1 && path[i-1][2]>d)i--;
    while(path[i][2]<d)i++;
    const [x,y,start=0]=path[i-1], [ex,ey,end]=path[i];
    const dx=ex-x, dy=ey-y, len=end-start, u=(d-start)/len;
    const side=(n&1?1:-1)*(back?-1:1)*.85;
    const px=Math.round(x+dx*u-side*dy/len), py=Math.round(y+dy*u+side*dx/len);
    // The last plank ends at x=199. Leave the post and the tower plinth clear.
    if(px<=200 || py<=132)continue;
    c.globalAlpha=strength*(1-age/life);
    rect(px,py,1,1,ink);
  }
  c.globalAlpha=alpha;
  c.fillStyle=fill;
}

function paintIslandPerson(pens, person) {
  const {c,rect,line,ellipse,light,ink,day,wind,waterLine,lite,still}=pens;
  const {kind,x,y,dir,seed=0,seconds=0,night=day<.5,rain,cold}=person;
  const keeper=kind==="keeper", alpha=c.globalAlpha, fill=c.fillStyle;
  let action=person.action;
  if(action==="fish" && !(kind==="fisher" && dir===-1 && y===174 && x>=136 && x<=146))
    action=keeper?"inspect":"net";

  // Local coordinates count forward and up. Mirror the whole run, including its last pixel.
  function mark(u,h,color,w=1,rows=1) {
    rect(dir===1?x+u:x-u-w+1,y-h,w,rows,color);
  }
  const {job,stage,progress,grip,preparing}=person;
  // A still of a new outing freezes at the requested pose, including
  // boots, tools and the fishing float. No local animation clock needed.
  const t=(still && !job?0:seconds)+((seed*73)&255)/64;
  const hurry=action==="hurry", moving=hurry || action==="walk";
  const frame=moving ? Math.floor(job ? person.stride*1.5 : t*(hurry?12:7))&7 : 0;
  const step=frame&3, rise=step>=2?1:0, reach=hurry?3:2;
  const swing=(frame<4?-1:1)*(2-step);
  const wrapping=stage===3, first=stage===1;
  const noting=wrapping && (job==="inspect" || job==="look");
  const chat=action==="greet" && stage===2;
  const talking=chat && (Math.floor((seconds-17.2)/1.4)%2===Number(keeper));
  const nod=chat && !talking && Math.sin((seconds-17.2)*4.49)>.25;
  const lookingUp=stage===2 && job==="lamp";
  const working=!!grip || (preparing && preparing.h<7) || action==="net" || (action==="inspect" && !first && !noting) ||
    (action==="sweep" && !wrapping) || action==="moor";
  const lean=hurry || working || noting || nod ? 1 : lookingUp ? -1 : 0;
  const head=rise-Number(working || noting || nod);
  const wave=moving?0:Math.sin(t*(working?3.6:1.55));
  const lamp=action==="lamp" || (keeper && moving && (job?job==="lamp":night)), lit=lamp && night;
  const lampX=wave<-.35?3:4, lampH=(wave>.58?5:4)+rise+(job&&lamp?(first?2:wrapping?-1:0):0);
  const red=light("#e94832","#ad3543"), linen=light("#fff0c8","#93aabe");
  const skin=light("#ffdaad",lit?"#ffca82":"#c78b70");
  const tan=light("#df8a59","#995854"), hand=cold?linen:skin;
  const coat=keeper?light("#ffbf24","#b3772c"):light("#19aa95","#226675");
  const shade=keeper?light("#bc6426","#683b33"):light("#13606a","#123849");
  const rim=keeper?light("#ffec83",lit?"#ffde77":"#e7a94e"):light("#8defc6","#61afad");
  const blue=light("#28496a","#162942"), slate=light("#527897","#394f69");

  // The planted boot travels backwards as the other knee comes through.
  function boot(u,lift,near) {
    const ankle=u<0?Math.min(-1,u+1):u, cloth=near?slate:blue;
    mark(Math.sign(ankle),3+rise,cloth,1,1+rise);
    mark(ankle,2+lift,cloth);
    mark(u,1+lift,ink,2);
  }
  function arm(amount,near) {
    const front=amount>0, side=front?1:-1, out=Math.abs(amount);
    const sleeve=near?coat:shade;
    if(!out){
      const u=near?-1:2;
      mark(u,7+rise,near?rim:sleeve,1,3);
      mark(u,4+rise,near?hand:tan);
      return;
    }
    const h=4+rise+(out===2?1:0)+(hurry?(front?2:1):0);
    if(near && front){
      mark(-1,7+rise,rim,2);
      mark(0,6+rise,coat,2);
      mark(0,5+rise,shade,2);
    }
    mark(side*2,6+rise,sleeve,1,2);
    if(out===2)mark(side*2,h,near?rim:coat);
    mark(side*(1+out),h,near?hand:tan);
  }

  function carry(tool) {
    // The long gear stays upright on the path. Small gear is folded or
    // coiled for the walk, to keep the doorway and the next person clear.
    const h=5+rise, wood=light("#924923","#60373b");
    mark(1,h+1,shade,2,2);
    mark(2,h+1,coat);
    if(tool==="fish"){
      line(x+dir*2,y-h+2,x+dir*5,y-h-8,ink);
      mark(5,h+8,linen);
      mark(4,h+6,red);
      mark(2,h-1,slate,2,2);mark(3,h-1,linen);
    }else if(tool==="shovel"){
      line(x+dir*2,y-h-4,x+dir*4,y-3-rise,wood);
      mark(1,h+5,ink,3);mark(2,h+5,red);
      mark(3,3+rise,slate,3,2);mark(3,2+rise,linen,3);
    }else if(tool==="sweep"){
      line(x+dir*2,y-h-4,x+dir*4,y-4+rise,wood);
      mark(3,4+rise,wood,3);mark(4,4+rise,red);
      mark(3,3+rise,rim,3,2);mark(4,3+rise,wood,1,2);
    }else if(tool==="net" || tool==="moor"){
      const cord=tool==="net"?linen:light("#ffc677","#d79455");
      mark(2,h-1,ink,4,3);
      mark(2,h-1,cord,3);mark(2,h-2,cord,1,2);
      mark(5,h-2,cord);mark(3,h-3,cord,2);
      if(tool==="net"){mark(3,h-2,slate);mark(4,h-1,red,1,3);}
    }else if(tool==="inspect"){
      mark(2,h-1,ink,3,1);mark(1,h-2,ink,5,2);
      mark(2,h-2,wood,3,2);mark(3,h-2,linen);
    }else if(tool==="look"){
      mark(2,h-1,ink,4,2);mark(3,h-1,rim,2);mark(5,h-1,linen,1,2);
    }
    mark(3,h,hand);
  }

  function help(){
    const {x:hx,y:hy,phase,work}=grip;
    const u=(hx-x)*dir,h=y-hy;
    // Reach for the line with the far hand. The near hand handles the tool.
    line(x+dir,y-6,hx,hy,shade);
    mark(2,6,rim);mark(u,h,hand);
    const beat=Math.round(Math.sin(phase)*work);
    if(job==="pairNet"){
      if(keeper){
        const low=h-Math.round(work*4);
        line(x,y-5,hx,y-low,coat);
        mark(u,low,hand);mark(u+1,low,linen);
      }else{
        const thread=4+beat;
        line(x,y-5,x+dir*3,y-thread,coat);
        mark(3,thread,hand);mark(4,thread,red,3);
        mark(5,thread,linen);
      }
    }else if(job==="pairRope"){
      if(keeper){
        mark(0,5,coat,2);mark(1,4,rim,2);
        line(hx,hy,x+dir,y-4,linen);mark(1,4,hand);
        mark(1,3,linen,2);mark(2,2,linen,2);mark(3,3,linen);
      }else{
        const turn=3+beat;
        line(x,y-5,x+dir*3,y-turn,coat);
        mark(3,turn,hand);mark(4,turn,linen);
      }
    }else{
      const wood=light("#79422a","#502f32"),straw=light("#eab457","#be833c");
      const tip=keeper?6-beat:5+beat;
      const lift=keeper?Math.round(3*work*Math.max(0,-Math.cos(phase))):0;
      const xTip=x+dir*tip, yTip=y-lift-1;
      const secondX=Math.round((hx+xTip)/2), secondY=Math.round((hy+yTip)/2);
      line(x+dir,y-6,secondX,secondY,coat);
      line(hx-dir,hy-2,hx,hy,wood);line(hx,hy,xTip,yTip,wood);
      rect(secondX,secondY,1,1,hand);mark(u,h,hand);
      if(keeper){
        mark(tip-1,lift+1,slate,3,2);
        mark(tip-1,lift,linen,3);
        if(lift)mark(tip,lift+2,light("#fbffff","#bad7ed"),2);
      }else{
        mark(tip-1,2,wood,3);mark(tip,2,red);
        mark(tip-1,1,straw,3,2);mark(tip,0,wood);
      }
    }
  }

  try {
    if(lit){
      const glow=alpha*(.86+.12*Math.sin(t*6.7))*(1-.6*day);
      if(!lite){
        c.globalAlpha=glow*.12;
        ellipse(x+dir*(lampX-1),y-lampH,3,3,"#ff8931");
      }
      c.globalAlpha=glow*.25;
      ellipse(x+dir*lampX,y-lampH,2,2,"#ffbd48");
      c.globalAlpha=alpha;
    }
    mark(-1,3+rise,ink,3);
    if(moving){
      const plant=step===0?reach-1:step===1?0:step===2?-1:1-reach;
      const pass=step<2?-reach:step===2?0:reach-1;
      const lift=step===0?0:hurry && step<3?2:1;
      boot(plant,0,frame<4);
      boot(pass,lift,frame>=4);
      if(job!=="fish" || person.haul==null)arm(-swing,false);
    }else{
      boot(-2,0,false);
      boot(1,0,true);
    }

    // Oilskin, shadowed back seam and turned-up collar.
    mark(-2,7+rise,shade,4,4);
    mark(-1,7+rise,coat,3,3);
    mark(1,7+rise,rim,1,3);
    mark(-1,4+rise,coat,2);
    mark(-1,7+rise,rim);
    if(!moving)mark(-2,4,tan);
    if(cold){
      mark(-2,8+rise,keeper?red:linen,4);
      mark(moving?-3:-2,7+rise,keeper?red:linen,2);
    }else mark(-1,8+rise,keeper?red:linen,3);
    if(rain)mark(lean-2,10+head,coat,1,3);

    // Face in profile. Keep the eye clear of the brim and the near hand.
    mark(lean-1,10+head,tan,3,2);
    mark(lean,10+head,skin,1,2);
    mark(lean+1,10+head,ink);
    mark(lean+1,9+head,skin);
    if(!rain)mark(lean-2,10+head,ink,1,2);
    if(keeper){
      mark(lean,8+head,linen,2);
      mark(lean-1,12+head,blue,3);
      mark(lean-1,12+head,slate);
      mark(lean-2,11+head,ink,5);
      mark(lean+1,11+head,coat);
    }else{
      mark(lean-1,12+head,red,3);
      mark(lean-2,11+head,red,4);
      mark(lean,12+head,light("#ff9558","#e46853"),2);
      if(lamp || action==="look")mark(-2,10,red,1,2);
      else{
        const flutter=!lite && (!still || job) && wind?.x*dir<0 && Math.sin(t*4)>.1;
        mark(lean-3,11+head,red,1,flutter?1:2);
        if(flutter)mark(lean-2,10+head,red);
      }
    }
    if(rain)mark(lean-1,12+head,linen);

    if(job==="fish" && person.haul!=null)paintFishingGear(pens,person,rise);
    if(moving && !lamp){
      if(job==="prepSnow" && stage===0)carry("shovel");
      else if(job==="prepRope" && stage===0)carry("moor");
      else if(job==="prepNet" && stage===4)carry("net");
      else if(job?.startsWith("prep"))arm(swing,true);
      else if(job==="pairSnow")carry(keeper?"shovel":"sweep");
      else if(job==="pairNet" || job==="pairRope"){
        if(keeper)arm(swing,true);
        else carry(job==="pairNet"?"net":"moor");
      }else if(job && job!=="greet")carry(job);
      else arm(swing,true);
    }else if(preparing){
      const {u,h}=preparing;
      const support=job==="prepShutter"?7:job==="prepNet"?h-3:4;
      line(x+dir,y-6,x+dir*3,y-support,shade);mark(3,support,hand);
      line(x,y-6,x+dir*u,y-h,coat);
      mark(1,6,rim);
      if(job==="prepRope"){
        // Loop the spare line around the second post, not the skiff itself.
        const cord=light("#ffbf6f","#dc9258");
        mark(3,3,cord);mark(4,2,cord,2);mark(5,3,cord);
      }
      mark(u,h,hand);
    }else if(grip){
      help();
    }else if(action==="greet"){
      if(stage===5 || stage===6){
        // Wait with hands on hips, then turn together to look offshore.
        mark(1,6,shade,2);mark(2,5,coat);mark(1,4,hand);
        if(stage===6){
          mark(2,8,rim,1,2);mark(2,9,coat,2);mark(3,10,hand,2);
        }
      }else if(!chat){
        const waveAt=seconds-(keeper===first ? .3 : 0);
        const handX=4+Math.round(Math.sin(waveAt*6.4));
        mark(1,6,shade,3);mark(2,7,coat,2);
        line(x+dir*3,y-7,x+dir*handX,y-9,rim);
        mark(handX,11,hand,1,2);
      }else if(talking){
        const lift=Math.round(Math.sin(t*5));
        mark(1,6,shade,3,2);mark(2,6,coat,2);
        mark(3,6+lift,rim);mark(4,6+lift,hand,2);
      }else{
        mark(1,6,rim,2);mark(2,5,coat);mark(2,4,hand);
      }
    }else if(noting){
      const tip=Math.round(Math.sin(t*6));
      mark(1,5,shade,3);mark(3,6,ink,4,4);
      mark(3,6,linen,3,3);mark(3,6,red,3);
      mark(3,3,hand,2);mark(2,5+tip,hand);
      mark(3,5+tip,slate,2);mark(5,5+tip,ink);
    }else if(first && (job==="look" || job==="inspect")){
      if(job==="look"){
        mark(2,8,coat,1,3);mark(3,10,rim,1,3);
        mark(2,11,hand,3);
        if(wave>0)mark(5,11,hand);
      }else{
        const reach=7+Math.round(wave);
        mark(1,6,coat,3);
        mark(3,reach,rim,1,reach-5);mark(4,reach,hand,2);
        mark(2,2,ink,5,2);mark(3,2,shade,3,2);mark(4,2,linen);
      }
    }else if(action==="look"){
      // A brass telescope pivots at the eyepiece.
      const tilt=Math.round(wave);
      mark(0,6,shade,3);
      mark(1,7,coat,2);
      mark(2,8,rim,1,2);
      mark(3,8+tilt,coat,1,2);
      mark(3,9+tilt,hand);
      mark(2,10,ink);
      mark(4,11+tilt,ink,2,3);
      mark(3,10+tilt,light("#d58b2e","#c18249"),2);
      mark(5,11+tilt,light("#b6f7fa","#88d5eb"),1,2);
    }else if(lamp){
      mark(1,6,shade,2);
      mark(2,lampH+2,coat,1,Math.max(1,lampH-3));
      mark(3,lampH+3,ink,lampX-2);
      mark(lampX,lampH+2,ink);
      mark(3,lampH+3,hand);
      mark(lampX-1,lampH+1,ink,3,4);
      mark(lampX-1,lampH,lit?"#ff992d":slate,2,2);
      mark(lampX,lampH,lit?"#fff6ad":linen,1,2);
      mark(lampX,lampH+1,lit?"#ffcd52":shade);
      if(lookingUp){
        mark(0,10,skin);mark(0,11,ink);
        mark(-3,10,blue);mark(-3,11,slate);
        mark(1,12,rim);
      }
    }else if(action==="sweep"){
      const straw=light("#efb652","#b38144"), wood=light("#833f28","#572f34");
      const snow=light("#f8ffff","#bcd7ef"), ice=light("#94bed6","#577fa6");
      if(wrapping){
        const h=7+Math.round(Math.sin(t*6));
        line(x+dir*2,y-4,x+dir*5,y-h,wood);
        mark(2,4,hand);mark(3,6,hand);
        mark(4,h,wood,3);mark(5,h,red);mark(4,h+2,straw,3,2);
        mark(5,h+2,wood,1,2);
        const drop=Math.floor((t*6)%6);
        mark(7,h-drop,snow);mark(8,h-drop-1,ice);
        return;
      }
      const tip=job ? (first?4:6)+Math.round(wave*(first?1:2)) : still?6:5+Math.round(wave);
      mark(0,6,shade,3); mark(1,7,coat,2);
      line(x+dir*2,y-7,x+dir*tip,y-2,wood);
      mark(2,7,hand); mark(1,5,coat,2); mark(tip-1,4,hand);
      mark(tip-1,2,wood,3); mark(tip,2,red);
      mark(tip-1,1,straw,3); mark(tip-1,0,wood,4);
      mark(tip,0,straw); mark(tip-1,0,straw);
      mark(tip+2,0,ice,2); mark(tip+2,1,snow,2);
      mark(tip+1,tip===6?3:2,snow);
      if(!lite)mark(tip+3,tip===6?4:2,ice);
      if(job && !first && wave>.2){
        mark(10,1,ice,2);mark(10,2,snow,2);
        mark(11,3+Math.round(wave),snow);
      }
    }else if(action==="moor"){
      // Take up slack from the skiff's existing tie at (129,171).
      const rope=light("#ffc677","#d79455"), pull=job ? (first||wrapping?4:5)+Math.round(wave) : still?6:5+Math.round(wave);
      line(129,171,x-3,y-pull,rope);
      rect(128,171,3,1,linen);
      mark(0,6,shade,3); mark(2,6,coat,1,3);
      mark(3,pull,hand); mark(3,pull-1,rope,1,Math.max(1,pull-3));
      if(first || wrapping){
        mark(4,4,rope,2);mark(5,3,rope,1,2);
        mark(1,4,rim,2);mark(3,3,hand,2);
        if(wrapping){
          mark(4,2,hand);mark(5,2,linen,2);mark(6,3,rope);
          mark(4,1,rope,2);
        }
        return;
      }
      mark(3,3,ink,3); mark(3,0,ink,3);
      mark(3,3,linen,3); mark(2,2,rope,1,2); mark(6,2,rope,1,2);
      mark(3,0,rope,3); mark(5,2,rope,1,2);
      mark(1,4,coat,2); mark(2,3,hand);
    }else if(action==="net"){
      // The top cord stays taut while the shuttle passes through the open mesh.
      const thread=light("#dbebcb","#94a4ad"), knot=light("#9a643d","#543748");
      const stitch=Math.round(wave);
      if(first || wrapping){
        const opened=Math.round(Math.min(progress,1-progress)*4/.22);
        mark(1,6,hand);mark(2,6,knot,4);mark(5,6,red);
        for(let i=0;i<opened;i++){
          mark(3-(i&1),5-i,thread);mark(5-(i&1),5-i,thread);
        }
        mark(2,5-opened,ink,4);mark(3,5-opened,thread,2);
        mark(1,5,shade,1,1+opened);mark(2,5-opened,hand);
        return;
      }
      mark(2,6,knot,4);
      mark(3,5,thread); mark(5,5,thread);
      mark(2,4,thread); mark(4,4,thread);
      mark(3,3,thread); mark(5,3,thread);
      mark(2,2,thread); mark(4,2,thread);
      mark(3,1,knot,3);
      mark(5,6,red);
      mark(1,6,hand);
      mark(0,5,shade,2);
      mark(1,4,coat);
      mark(2,4+stitch,hand);
      mark(3,4+stitch,red,stitch===1?1:2);
    }else if(action==="inspect"){
      // A short-handled hammer pivots from a raised to a forward stroke.
      const tap=Math.round(wave), grip=tap>0?6:5;
      const handle=light("#924923","#60373b");
      mark(1,5,shade,2);
      mark(1,6,coat,2);
      mark(2,grip,hand);
      if(tap>0){
        mark(3,7,handle,1,2);
        mark(4,9,ink,2,2);
        mark(4,9,linen,2);
      }else{
        mark(3,grip+1+tap,handle,2);
        mark(4,8+2*tap,ink,2,3);
        mark(5,8+2*tap,linen,1,3);
      }
      if(job){
        mark(2,2,ink,5,2);mark(3,2,shade,3,2);mark(4,2,linen);
      }
    }else if(action==="fish"){
      // Drop through the gap between posts (131..136), clear of the skiff at 90..129.
      const reach=first||wrapping ? Math.min(progress,1-progress)/.22 : 1;
      const cast=reach*reach*(3-2*reach);
      // Extend the rod and guide the float between the posts before
      // dropping the line. Reverse this path when winding it back in.
      const swingOut=Math.min(1,cast*2.6);
      const tipX=Math.round((x-4)*(1-swingOut)+(130+Math.floor((x-136)/3))*swingOut);
      const hooked=person.haul>0 && progress>=.68 && progress<.97;
      const lift=hooked?Math.round(4*Math.max(0,Math.min(1,(progress-.76)/.09,(.97-progress)/.06))):0;
      const tipY=y-12+Math.round(wave)-Math.round((1-swingOut)*3)-lift;
      const floatX=Math.round((x-5)*(1-swingOut)+(132+Math.floor((x-136)/4))*swingOut);
      const water=Math.round(waterLine)+6+Math.round(Math.sin(t*2.7));
      const floatY=Math.round((y-9)*(1-cast)+water*cast-38*cast*(1-cast));
      const glint=light("#e8fff3","#8baec4");
      line(x-1,y-4,x-3,y-6,ink);
      line(x-3,y-6,tipX+2,tipY+1,ink);
      line(tipX+2,tipY+1,tipX,tipY,ink);
      rect(tipX+2,tipY+1,1,1,linen);
      if(hooked){
        paintHookedFish(pens,person,132+Math.floor((x-136)/4),water,glint,tipX,tipY);
      }else{
        c.globalAlpha=alpha*.55;
        line(tipX,tipY+1,floatX,floatY,glint);
        c.globalAlpha=alpha;
        rect(floatX-1,floatY,3,1,glint);
        rect(floatX,floatY-2,1,2,red);
      }
      mark(1,5,shade,2);
      mark(1,6,coat,2);
      mark(3,6,hand);
      mark(2,4,linen);
    }
  } finally {
    c.globalAlpha=alpha;
    c.fillStyle=fill;
  }
}

// The two window sills are seven pixels wide. Keep indoor silhouettes and
// tools inside their frames, with the keeper on the left in a shared house.
function paintCabinLife(pens,x,y,home,rooms,seconds){
  if(!rooms || !Number.isFinite(seconds))return;
  const {c,rect,light,mix,ink,day,layout,climate}=pens;
  const alpha=c.globalAlpha, fill=c.fillStyle;
  const s=Math.max(0,Math.min(40,seconds));
  const keeper=rooms[0]?.home===home?rooms[0]:null;
  const fisher=rooms[1]?.home===home?rooms[1]:null;
  const trim=light(layout.huts[home].trim);
  const glass=light("#628e99","#19314c"), gleam=light("#94bbc0","#345370");
  const wood=light("#cf945d","#725143");
  const lit=mix("#ffce75","#b3744b",day);
  const warm=task=>task==="meal" || task==="fishMeal" || task==="read" || task==="mend" || task==="tea";
  const occupied=warm(keeper?.task) || warm(fisher?.task);
  const shutters=keeper?.task==="shelter" || fisher?.task==="shelter";
  function windowAt(left,resident,dir){
    const task=resident?.task??(shutters?"shelter":null);
    const delay=((resident?.seed??home*91+173)&255)/64;
    const t=s+delay;
    const pane=(u,v,color,w=1,h=1)=>rect(left+(dir>0?u:5-u-w),y-10+v,w,h,color);
    rect(left-1,y-11,7,7,ink);
    if(!task || task==="sleep" || task==="porch"){
      const lamp=!task && occupied;
      pane(0,0,lamp?mix(glass,lit,.42):glass,5,6);
      pane(0,0,ink,5,1);
      pane(0,1,lamp?lit:gleam,1,2);
      pane(3,1,lamp?lit:gleam,1,1);
      pane(2,0,trim,1,6);
      if(task==="sleep")pane(0,3,ink,5,3);
      return;
    }
    if(task==="nap"){
      // A linen blind with a stripe of light below it and a short pull.
      pane(0,0,light("#e8c991","#79615d"),5,5);
      pane(0,0,wood,5,1);pane(0,4,trim,5,1);
      pane(1,1,light("#fff1bc","#c88b6f"),1,3);
      pane(4,4,wood,1,2);
      return;
    }
    if(task==="shelter"){
      const gap=Math.max(0,2-Math.floor(Math.max(0,s-delay*.3)*2));
      pane(0,0,lit,5,6);
      for(let i=0;i<2;i++){
        const u=i?3+gap:0;
        if(gap<2){
          pane(u,0,trim,2-gap,6);
          pane(u,1,wood,2-gap);pane(u,4,wood,2-gap);
        }
      }
      if(!gap){
        pane(2,0,ink,1,6);pane(1,2,ink,3);
        pane(2,2,wood);
      }
      return;
    }
    const gold=dir>0, coat=gold?"#ffb52b":"#31c0a4", cap=gold?"#28486a":"#ec5440";
    const skin="#ffda9d", linen="#fff5d7", shade="#804035";
    const beat=Math.sin(t*2.2), nod=Number(beat<-.6);
    pane(0,0,lit,5,6);
    pane(0,0,shade,5);
    pane(0,3,coat,2,3);pane(0,1+nod,skin,2,2);
    pane(0,nod,cap,3);pane(1,1+nod,ink);
    pane(0,2+nod,shade);pane(0,5,ink,5);
    if(task==="read"){
      const turn=(t%6)>.5?0:1;
      pane(2,4,linen,3);pane(4,3-turn,linen,1,1+turn);
      pane(2+Number(beat>0),3,ink);pane(1,3,skin);
    }else if(task==="mend"){
      const up=Number(beat>0);
      pane(2,3-up,linen,2);pane(4,3-up,linen,1,2+up);
      pane(2,4,cap,2);pane(2,3-up,skin);
    }else if(task==="tea"){
      const sip=Number(Math.sin(t*1.1)>.48);
      pane(3-sip,3-sip,linen,2);pane(3-sip,4-sip,ink,2);
      pane(2-sip,4-sip,skin);
      pane(3-sip+Number(beat>0),2-sip-Math.floor(t*2)%2,linen);
    }else if(task==="fishMeal"){
      const serve=s>26, lift=serve?Number(beat>.3):0;
      const fish=light("#b6f7ff","#80c3dd");
      pane(2,3-lift,linen,3);pane(3,4-lift,shade,2);
      pane(2,4-lift,skin);
      pane(2,2-lift,fish,2);pane(4,2-lift,ink);
      pane(4,1-lift,fish);
      pane(3,Math.floor(t*3)%2,linen);
      if(!serve)pane(2,5,beat>.35?"#fff692":"#fc8a23",2);
    }else if(task==="meal"){
      pane(2,3,ink,3,2);pane(3,4,"#dc6741",2);
      pane(2+Number(beat>0),2,shade,1,2);
      pane(2,2,skin);pane(4,Math.floor(t*3)%3,linen);
      pane(2,5,beat>.35?"#fff692":"#fc8a23",2);
    }
  }
  function porch(person){
    const t=Math.min(s,40-s);
    if(t<=0)return;
    const smooth=v=>{v=Math.max(0,Math.min(1,v));return v*v*(3-2*v)};
    const gap=Math.round(4*smooth(t/.55)*smooth((3.1-t)/1.35));
    if(gap){
      const leaf=5-gap;
      rect(x-14,y-9,leaf,8,trim);
      rect(x-14+leaf,y-9,gap,8,ink);
      rect(x-14+leaf,y-8,gap,7,mix(ink,lit,.45));
      if(leaf>1)rect(x-15+leaf,y-5,1,1,wood);
    }
    const out=smooth((t-.35)/3.65);
    const px=x-12+Math.round(7*out),py=y+Math.round((home?3:4)*smooth((t-.3)/1.5));
    const walking=t<4;
    const clock=s+((person.seed>>>8)&127)/40;
    const dir=walking?(s<20?1:-1):Math.sin(clock*.45)>.25?1:-1;
    const opacity=alpha*smooth((t-.25)/.85);
    c.globalAlpha=opacity*.28;
    rect(px-3,py,7,1,ink);
    c.globalAlpha=opacity;
    paintIslandPerson(pens.still?{...pens,still:false}:pens,{kind:person.kind,x:px,y:py,dir,seed:person.seed,seconds:s*.58,
      action:walking?"walk":"porch",night:false,cold:climate?.t<6});
    if(walking)return;
    // Stretch, lower the arms and shade the eyes while watching the water.
    const gold=person.kind==="keeper", coat=light(gold?"#ffbf24":"#19aa95");
    const hand=light(climate?.t<6?"#fff0c8":"#ffdaad");
    const lift=Math.round(4*smooth((t-4)/2)*smooth((10-t)/2));
    if(lift){
      for(const side of [-1,1]){
        rect(px+side*2,py-7,1,2,coat);
        rect(px+side*3,py-5-lift,1,lift,coat);
        rect(px+side*4,py-6-lift,1,1,hand);
      }
    }else if(t>10 && Math.sin(clock*.98)>.26){
      rect(px+dir*2,py-7,1,2,coat);
      rect(px+dir*3,py-9,1,3,coat);
      rect(px+dir*3,py-10,1,1,hand);
      rect(px+dir*2,py-10,1,1,hand);
    }else{
      rect(px+dir*2,py-6,1,2,coat);
      rect(px+dir*2,py-4,1,1,hand);
    }
  }
  try{
    windowAt(x+1,keeper,1);
    windowAt(x+10,fisher,-1);
    if(keeper?.task==="porch")porch(keeper);
    else if(fisher?.task==="porch")porch(fisher);
  }finally{
    c.globalAlpha=alpha;
    c.fillStyle=fill;
  }
}
