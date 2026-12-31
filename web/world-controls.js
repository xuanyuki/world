// The selected viewpoint belongs to this window. It never advances the simulation.
const placeNames={west:"西礁",main:"灯塔岛",east:"东湾镇",all:"群岛全景",map:"群岛海图"};
const placeLabel={main:"灯塔、木屋与海边栈桥",east:"东湾镇、山林、河谷与渔港",
  west:"西礁、潮池与潮间带",all:"西礁、灯塔岛、东湾镇全景，点击岛屿进入近景",map:"潮汐群岛海图，可通过下方按钮切换观测点"};
const requestedPlace=new URLSearchParams(location.search).get("island");
let placeChoice=Object.hasOwn(placeNames,requestedPlace)?requestedPlace:"main";
let activePlace="main", lastFigureKey="", chartPointer=null;
let cameraFocus=false, hadHarbor=false;
function observedHarbor(k){
  if(!(k>=data.harborFrom) || !data.harbor?.length)return null;
  const row=data.harbor[islandRecordIndex(data.harbor,k)];
  return row?.[0]===k-k%4 ? row : null;
}
// The harbor stock already includes the debit. Only the corresponding
// ferry duty records the credit. Fishing can fill the same store that day.
function townTransferPortions(routine){
  if(!Array.isArray(routine) || routine.length!==3)return null;
  let portions=0;
  for(let i=1;i<=2;i++){
    const entry=routine[i];
    if(!Array.isArray(entry) || entry.length<2 || typeof entry[0]!=="string")return null;
    const [task,,key,before,after]=entry;
    if(task!=="visit" && task!=="host")continue;
    if(key==="energy" || key==="watch")continue;
    if(key!=="stores" || !Number.isInteger(before) || !Number.isInteger(after) || before<0 || after>100)return null;
    // island_exchange.STORE_POINTS: each whole ration adds six points.
    const amount=(after-before)/6;
    if(portions || (amount!==1 && amount!==2))return null;
    portions=amount;
  }
  return portions;
}
function townTransferAt(packet,k){
  if(!(k>=packet.catchFrom))return; // Earlier volumes have no transfer ledger.
  const rows=packet.routines;
  const row=rows?.[islandRecordIndex(rows,k)];
  return row?.[0]===k ? townTransferPortions(row) : null;
}
function choosePlace(id,focus=true){
  if(!Object.hasOwn(placeNames,id))return;
  cameraFocus=focus;
  if(id===placeChoice)return;
  placeChoice=id;
  if(typeof history!=="undefined" && /^https?:$/.test(location.protocol)){
    const url=new URL(location.href);
    if(id==="main")url.searchParams.delete("island");else url.searchParams.set("island",id);
    history.replaceState(history.state,"",url);
  }
}
function selectPlace(id){
  if(!islandView?.harbor || !Object.hasOwn(placeNames,id))return;
  choosePlace(id);
  syncPlace(true);
  paint();
}
// Crossing the middle of a channel updates the readings only. A drag must
// never feed back into automatic recentering, including on the next SSE frame.
function trackPlace(id){
  choosePlace(id,false);
  syncPlace(false,true);
}
// During a tick the player only refreshes the main tide reading. Mirror
// changes without rebuilding the harbor chart or disturbing keyboard focus.
let tideBrief=null,tideFigure=null;
function syncPlaceTide(tide=islandView?.tide){
  if(!Number.isFinite(tide))return;
  for(const node of [tideBrief,tideFigure]){
    if(!node)continue;
    const value=node.textContent.replace(/\d+%/,`${tide}%`);
    if(value!==node.textContent)node.textContent=value;
  }
}
if(typeof MutationObserver!=="undefined" && byId("tide"))
  new MutationObserver(()=>syncPlaceTide()).observe(byId("tide"),{childList:true});
function syncPlace(animate=false,manual=false){
  const menu=byId("places");
  if(!menu)return;
  const player=byId("islandPlayer"), details=byId("isleFigures");
  const {minute,season,festival,show,services,trip}=islandView, f=currentFrame();
  const tide=islandView.tide??f[9];
  const row=islandView.harbor=observedHarbor(minute);
  const previous=activePlace;
  activePlace=row?placeChoice:"main";
  // A drag can cross the first multi-island record. Reserve the same height
  // without offering destinations that did not exist in the selected frame.
  const hasPlaces=!!(row || data.harbor?.length || dateHome().harbor?.length);
  menu.hidden=!hasPlaces;
  player.classList.toggle("hasWorld",hasPlaces);
  player.classList.toggle("singleIsland",hasPlaces && !row);
  player.classList.toggle("chartView",activePlace==="map");
  player.classList.toggle("neighbor",activePlace==="west"||activePlace==="east");
  player.classList.toggle("reviewSky",!!show && activePlace==="main" && !following);
  if(previous!==activePlace || hadHarbor!==!!row){
    for(const id in placeNames)placeButton(id).setAttribute("aria-pressed",String(id===activePlace));
    scene.setAttribute("aria-label",placeLabel[activePlace]+(row && activePlace!=="map"?"，可左右拖动或按方向键移动":""));
    scene.title=!row?"":activePlace==="map"||activePlace==="all"?"点击岛屿进入近景":"左右拖动画面 · 滚轮或双指缩放";
  }
  if(!manual && (cameraFocus || previous!==activePlace || hadHarbor!==!!row))
    islandCamera?.focus(activePlace,animate);
  hadHarbor=!!row;cameraFocus=false;
  details.hidden=activePlace==="main";
  details.classList.toggle("isTown",activePlace==="east" && !!services);
  byId("mainFigures").hidden=!details.hidden;
  text("season",[activePlace==="main"?"":placeNames[activePlace],seasons[season],skyNames[islandView.weather??f[8]],
    festival?.name,show?.title].filter(Boolean).join(" · "));
  renderHarborTrend(activePlace,minute,data);
  if(!row){
    tideBrief=tideFigure=null;
    lastFigureKey="";
    if(hasPlaces)text("placeBrief","这段记录只有灯塔岛");
    return;
  }
  const [,pine,broad,marsh,dune,reef,flat,exposed,fish,families,houses,damaged,food,crop,
    caught,eaten,trade,waste,coins,wood,logged,repaired,built,boats,stalls,hazard]=row;
  const transfer=activePlace==="east"?townTransferAt(data,row[0]):undefined;
  const key=[activePlace,row,services,trip,String(transfer),islandView.life?.town?.summary].join("/");
  if(key===lastFigureKey){syncPlaceTide(tide);return}
  lastFigureKey=key;
  const days=Math.floor(food/families);
  const market=stalls?`开市 ${stalls} 摊`:"休市";
  const rations=trade>0?`外售 ${trade} 份`:trade<0?`购入 ${-trade} 份`:"无对外交易";
  const openings=Math.max(0,houses-damaged-families);
  const homes=[`${families} 户`,`${houses} 间房`,damaged?`${damaged} 间受损`:openings?`空置 ${openings} 间`:"已住满"].join(" · ");
  const income=`收粮 ${crop} · 渔获 ${caught}`;
  const briefs={main:`左右拖动画面 · 东湾镇 ${families} 户 · 西礁潮位 ${tide}%`,east:`${families} 户 · 存粮可供 ${days} 天`,
    west:`潮位 ${tide}% · 近海鱼群 ${fish}/100`,all:"点击岛屿进入近景",map:"点击岛屿进入近景"};
  const visiting=trip && (activePlace==="all" || activePlace==="map" ||
    [trip[1],trip[2]].includes(["main","east","west"].indexOf(activePlace)));
  const visit=visiting?tripTitle(trip):"";
  text("placeBrief",visit||briefs[activePlace]);
  tideBrief=!visit && (activePlace==="main" || activePlace==="west") ? byId("placeBrief") : null;
  tideFigure=null;
  if(details.hidden)return;
  const town=[];
  if(activePlace==="east" && services){
    if(islandView.life?.town?.summary)town.push(["镇民",islandView.life.town.summary]);
    const [,care,shed,annex,seen,waiting,hours]=services;
    const facility=Math.abs(care)===2?"医院":"诊所";
    town.push([facility,`${care<0?"受损，临时诊室":""}接诊 ${seen} 人次 · 候诊 ${waiting} 人次`]);
    // Sorted catch and annex stores are already part of the totals above.
    if(shed)town.push(["鱼市棚",shed<0?"受损停用":`已分拣渔获 ${Math.min(caught,stalls,5)} 份`]);
    if(annex)town.push(["附楼",annex<0?"粮仓附楼受损停用":`粮仓附楼存粮 ${Math.min(75,Math.max(0,food-45*houses))} 份`]);
    town.push(["互助",`结余 ${hours} 工时`]);
  }
  const rows=activePlace==="east" ? [
    ["住房",homes],["粮仓",`${food} 份 · 可供 ${days} 天`],["收成",income],
    ["用粮",`食用 ${eaten} 份 · 损耗 ${waste} 份`],
    ["流通",rations+(transfer===undefined?"":` · 转给灯塔岛 ${transfer===null?"缺测":transfer+" 份"}`)],
    ["港市",`${boats?`出海 ${boats} 艘`:"未出海"} · ${market}${hazard?" · 避风":""}`],
    ...town,
    ["物资",`木料 ${wood} · 钱币 ${coins}`],
    ["林地",`针叶林 ${pine}/40 · 阔叶林 ${broad}/42`],
    ["沿岸",`湿地 ${marsh}/26 · 沙丘 ${dune}/20`],
    ...(logged||repaired||built?[["工事",[logged?`择伐 ${logged} 格`:"",repaired?`修复 ${repaired} 间`:"",
      built>0?`新建 ${built} 间`:built<0?`拆除 ${-built} 间`:""].filter(Boolean).join(" · ")]]:[])
  ]:activePlace==="west"?[
    ["礁岸",`植被覆盖 ${reef}/7 格`],["潮滩",`生物栖息 ${flat}/5 格`],
    ["露滩",`日初 ${exposed}/5 格 · 当前潮位 ${tide}%`],
    ["近海",`鱼群指数 ${fish}/100`],["捕捞",`东湾镇今日渔获 ${caught} 份`],
    ["育幼","湿地与潮滩为鱼苗提供栖息地"]
  ]:[
    ["灯塔岛","灯塔、木屋与栈桥"],["东湾岛",`面积约为灯塔岛的 4 倍 · ${families} 户`],
    ["西礁",`潮间带 · 近海鱼群 ${fish}/100`],["潮位",`${tide}% · 浅滩随潮水涨落`],
    ...(activePlace==="map"?[["航道","虚线为航道和进港支线，黄点为港口"],
    ["船迹","橙色为已记录航次，浅蓝为驶出全景后最多 3 秒的推算位置"]]:[
    ["港市",market],["粮仓",`${food} 份 · 可供 ${days} 天`]])
  ];
  if(visit){
    if((activePlace==="all" || activePlace==="map") && islandView.people.length)
      rows.unshift(["留岛",islandView.people.map(outingTitle).filter(Boolean).join("、")]);
    rows.unshift(["往来",`${visit} · 当日往返`]);
    if(activePlace==="map")rows.push(["渡船","青绿色小艇沿同色虚线往返两地"]);
  }
  details.replaceChildren(...rows.map(([name,value])=>{
    const div=document.createElement("div"), dt=document.createElement("dt"), dd=document.createElement("dd");
    if(name==="潮位" || name==="露滩")tideFigure=dd;
    dt.textContent=name;dd.textContent=value;div.append(dt,dd);return div;
  }));
}
function placeButton(id){return byId("place"+id[0].toUpperCase()+id.slice(1))}
for(const id in placeNames){
  const button=placeButton(id);
  if(button)button.onclick=()=>selectPlace(id);
}
// A drag or pinch on a zoomed chart must not open an island on release.
scene.addEventListener?.("pointerdown",e=>{
  chartPointer=(activePlace==="map"||activePlace==="all")&&e.button===0&&e.isPrimary?{id:e.pointerId,x:e.clientX,y:e.clientY}:null;
});
scene.addEventListener?.("pointercancel",()=>chartPointer=null);
scene.addEventListener?.("pointermove",e=>{
  if(chartPointer && Math.hypot(chartPointer.x-e.clientX,chartPointer.y-e.clientY)>6)chartPointer=null;
});
scene.addEventListener?.("click",e=>{
  const point=chartPointer;chartPointer=null;
  if(!point || Math.hypot(point.x-e.clientX,point.y-e.clientY)>6)return;
  const b=scene.getBoundingClientRect();
  const u=(e.clientX-b.left)*640/b.width,v=(e.clientY-b.top)*248/b.height;
  let id;
  if(activePlace==="map")id=islandChart.hit(scene,u,v);
  else if(activePlace==="all" && islandCamera?.view){
    const {x,y,z}=islandCamera.view,wx=x+(u-320)/z,wy=y+(v-124)/z;
    for(const [key,cx] of Object.entries(shorePoints)){
      if(Math.abs(wx-cx)<(key==="east"?320:245) && wy>(key==="east"?10:40) && wy<250)id=key;
    }
  }
  if(id)selectPlace(id);
});

// Harbor observations are daily (four world ticks), frame timestamps use the legacy encoding.
function renderHarborTrend(place, minute, packet) {
  const root = byId('harborTrend');
  if (!root) return;
  const {harbor, harborFrom, services, servicesFrom, frames, speed} = packet || {};
  const end = Math.floor(minute / 4) * 4;
  if ((place !== 'east' && place !== 'west') || !Number.isSafeInteger(end) ||
      !Number.isSafeInteger(harborFrom) || end < harborFrom || !harbor?.length || harbor[0][0] > end) {
    root.hidden = true;
    if (root.firstChild) root.replaceChildren();
    delete root.dataset.windowKey;
    return;
  }

  // Use the first available frame within this day, never a neighboring day.
  function frameAt(k) {
    if (!frames?.length || !(speed > 0)) return -1;
    const tick = i => Math.round(frames[i][0] * speed);
    let lo = 0, hi = frames.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (tick(mid) < k) lo = mid + 1;
      else hi = mid;
    }
    return lo < frames.length && tick(lo) <= Math.min(minute, k + 3) ? lo : -1;
  }
  const metrics = [
    [12, '粮仓', '份', '存粮'], [8, '鱼群', '/100', '近海鱼群指数'],
    [14, '渔获', '份', '实际渔获'], [23, '出海', '艘', '出海']
  ];
  const days = [];
  const start = Math.max(end - 24, harborFrom, harbor[0][0]);
  const showCare = place === 'east' && Number.isSafeInteger(servicesFrom) && end >= servicesFrom &&
    services?.length && services[0][0] <= end && services.at(-1)[0] >= start;
  if (showCare) metrics.push([null, '接诊', '人次', '接诊']);
  for (let k = end; k >= start; k -= 4) {
    const row = harbor[islandRecordIndex(harbor, k)];
    const service = showCare && k >= servicesFrom ? services[islandRecordIndex(services,k)] : null;
    const values = metrics.map(([field]) => {
      const source = field === null ? service : row;
      const value = source?.[field ?? 4];
      return source?.[0] === k && Number.isSafeInteger(value) && value >= 0 ? value : null;
    });
    const transfer=place==='east' && row?.[0]===k ? townTransferAt(packet,k) : null;
    days.unshift({k, values, transfer, frame: values.some(v => v !== null) ? frameAt(k) : -1});
  }
  if(days.some(day => day.transfer>0)){
    metrics.push(['transfer','转出','份','转给灯塔岛']);
    for(const day of days)day.values.push(day.transfer??null);
  }
  // Compare actual displayed values and frame indices, even for in-place archive updates.
  const key = JSON.stringify([place,showCare?servicesFrom:null,days]);
  if (root.dataset.windowKey === key) return;
  const focused = root.contains(document.activeElement) ? document.activeElement.dataset.tick : null;
  const n = days.length;
  const buttons = days.map(({k, values, frame}, i) => {
    const [y,m,d] = islandDateParts(k);
    const details = metrics.flatMap(([field, , unit, name], j) => beforeLedger(field,k) ? [] :
      [name + (values[j] === null ? '缺测' : values[j] + unit)]);
    const action = frame >= 0 ? '回放' : values.every(v => v === null) ? '缺测' : '无回放帧';
    const label = `${action} · 岛历 ${y} 年 ${m} 月 ${d} 日，${details.join('，')}`;
    return `<button type="button" data-tick="${k}" ${n > 1 ? `style="grid-column:${i+2}"` : ''} title="${label}" aria-label="${label}"
      ${frame < 0 ? 'disabled' : ''} ${k === end ? 'aria-current="date"' : ''}><span>${m}/${d}</span></button>`;
  }).join('');

  function beforeLedger(field,k){
    return field===null && k<servicesFrom || field==='transfer' && k<packet.catchFrom;
  }
  const rows = metrics.map(([field, name, unit], j) => {
    const series = days.map(day => day.values[j]);
    const samples = series.filter(v => v !== null);
    const high = Math.max(1, ...samples);
    const low = Math.min(high, ...samples);
    // Limit visual exaggeration of tiny changes in stocks. Bars always start at zero.
    const span = Math.max(high - low, high * .1, 1);
    const mid = (high + low) / 2;
    let path = '';
    const cells = series.map((v,i) => {
      if (beforeLedger(field,days[i].k)) return '<span class="ht-gap">—</span>';
      if (v === null) return '<span class="ht-gap">缺测</span>';
      let mark = '';
      if (j < 2) {
        const y = 50 - 76 * (v - mid) / span;
        path += `${i && series[i-1] !== null ? 'L' : 'M'}${i+.5} ${y} `;
        mark = `<i style="top:${y}%"></i>`;
      } else if (v) mark = `<i style="height:${100*v/high}%"></i>`;
      return `<span><span class="ht-mark">${mark}</span>${v}</span>`;
    }).join('');
    const line = path ? `<svg viewBox="0 0 ${n} 100" preserveAspectRatio="none"><path vector-effect="non-scaling-stroke" d="${path}"/></svg>` : '';
    const type = field === 23 ? 'ht-bars ht-sail' : field === null ? 'ht-bars ht-care' : j < 2 ? 'ht-stock' : 'ht-bars';
    return `<div class="ht-name" aria-hidden="true">${name}<small>${unit}</small></div>
      <div ${n > 1 ? `style="grid-row:${j+2}"` : ''} class="ht-series ${type}" aria-hidden="true">${line}${cells}</div>`;
  }).join('');
  const count = days.filter(day => day.values.some(v => v !== null)).length;
  const hint = days.some(day => day.frame >= 0) ? '选日期回放' : '暂无回放帧';
  root.innerHTML = `<div class="ht-head"><h3 id="ht-title">近 7 个岛历日</h3><span>东湾镇与近海</span><span>${count < 7 ? `已记录 ${count} 天 · ` : ''}${hint}</span></div>
    <div class="ht-grid ${n === 1 ? 'ht-single' : ''}" style="--days:${n};--metrics:${metrics.length}">${buttons}<div class="ht-date">月/日</div>${rows}</div>`;
  root.setAttribute('aria-labelledby', 'ht-title');
  root.hidden = false;
  root.dataset.windowKey = key;
  const targets = root.querySelectorAll('button');
  targets.forEach((button,i) => {
    if (!button.disabled) button.onclick = () => replayDates(days[i].k/4,days[i].k/4,{place});
  });
  if (focused != null) {
    const next = Array.from(targets).find(b => !b.disabled && b.dataset.tick === focused);
    (next || root.querySelector('button:enabled'))?.focus({preventScroll:true});
  }
}
