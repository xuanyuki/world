// The same rows feed the live view, the long-range charts and the CSV export.
const metrics = {
  1:["CPU 总使用率","%",2],2:["已用内存","MiB",1],3:["系统 1 分钟负载","",3],4:["可用空间","GiB",2,1024],
  5:["网卡在线","%",0,.01],6:["接收","KiB/s",3,1024],7:["发送","KiB/s",3,1024],
  8:["系统核心 0","%",2],9:["系统核心 1","%",2],10:["磁盘读取","KiB/s",3,1024],11:["磁盘写入","KiB/s",3,1024],
  12:["可用内存","MiB",1],13:["已用交换区","MiB",1],14:["系统 5 分钟负载","",3],15:["系统 15 分钟负载","",3],
  16:["系统 I/O 等待","%",2],17:["进程数","",0],18:["内存上限","MiB",1],19:["卷容量","GiB",2,1024],20:["交换区上限","MiB",1]
};
const groups=[[1,8,9,16],[2,12,13,18,20],[10,11,4,19],[6,7,5],[3,14,15,17]];
const zoneStamp=s=>new Date((s+28800)*1000).toISOString().slice(0,19).replace("T"," ");
const hhmmss=s=>zoneStamp(s).slice(-8);
const displayValue=(col,v,mean=false)=>{
  const [, ,digits,scale=1]=metrics[col];
  return v==null?"":(v/scale).toFixed(mean?Math.max(digits,1):digits);
};
let recent=[], transport="", group=0, metric=1, period=live?60:86400;
let historyRows=[], plotted=[], rowViews=[], pointerX=null;
const isRunning=()=>live && (typeof pendingPacket!=="undefined" && pendingPacket || data).status==="running";
const isNow=()=>isRunning() && following;
const useShort=()=>isNow() && period===60;
const latestPoint=()=>isNow() && recent.length?recent.at(-1):null;
function observations(){
  if(useShort())return recent;
  const until=data.frames[following ? data.frames.length-1 : index][0];
  const start=period===86400?0:Math.max(0,until-(period===60?60:period/60));
  const minutes=data.minutes, records=minutes || data.frames, rows=[];
  // Preserve the original fractional-frame boundary. Project only selected frames.
  for(let i=0;i<records.length;i++){
    const row=records[i], time=minutes?row[0]:data.start+row[0]*60;
    const minute=Math.floor((time-data.start+.01)/60);
    if(minute>=start && minute<=until)rows.push(minutes?row:[time,...row.slice(1,6)]);
  }
  return rows;
}
const sampleLabel=()=>useShort()?"2 秒采样":data.minutes?"1 分钟采样":"回放帧";
const hasMidnight=rows=>rows.length>1 && zoneStamp(rows[0][0]).slice(0,10)!==zoneStamp(rows.at(-1)[0]).slice(0,10);
const timeForRow=(s,overnight)=>overnight?zoneStamp(s).slice(5):hhmmss(s);
function groupStats(rows,col){
  let min=Infinity,max=-Infinity,at=0,n=0,sum=0;
  for(const r of rows){
    const val=r[col];
    if(val==null)continue;
    n++; sum+=val;
    if(val<min)min=val;
    if(val>max){max=val;at=r[0];}
  }
  return n?{current:rows.at(-1)[col],avg:sum/n,min,max,at,n}:null;
}
function statsProp(node,key,value){
  if(node[key]!==value)node[key]=value;
}
function statsAttr(node,key,value){
  if(node.getAttribute?.(key)!==String(value))node.setAttribute(key,value);
}
function statsText(node,value){
  if(node.textContent!==value)node.textContent=value;
}
function setBand(id,list){
  const target=byId(id);
  while(target.children.length<list.length) target.append(document.createElement("span"));
  for(let i=0;i<list.length;i++)statsText(target.children[i],list[i]);
}
function showTip(e){
  pointerX=e.clientX;
  if(!plotted.length)return;
  const b=byId("plot").getBoundingClientRect();
  const x=(pointerX-b.left)/b.width*1000;
  let closest=plotted[0];
  for(const row of plotted)if(Math.abs(row.x-x)<Math.abs(closest.x-x))closest=row;
  const marker=byId("marker"),tip=byId("tooltip");
  const duration=historyRows.at(-1)[0]-historyRows[0][0];
  const tolerance=useShort()?1.1:data.minutes?31:151;
  if(Math.abs(closest.x-x)*duration/1000>tolerance){statsProp(marker,"hidden",true);return;}
  statsProp(marker,"hidden",false);statsProp(marker.style,"left",closest.x/10+"%");
  statsText(tip,`${timeForRow(closest.row[0],hasMidnight(historyRows))}　${displayValue(metric,closest.row[metric])} ${metrics[metric][1]}`);
  const left=b.width*closest.x/1000;
  statsProp(tip.style,"left",Math.max(-left,Math.min(6,b.width-left-tip.offsetWidth))+"px");
}
function showGraph(rows,stat,overnight=hasMidnight(rows)){
  if(!stat || pointerX==null)statsProp(byId("marker"),"hidden",true);
  const [title,unit,digits,scale=1]=metrics[metric];
  statsText(byId("metricName"),title);
  statsText(byId("reading"),stat && stat.current!=null?`${displayValue(metric,stat.current)} ${unit}`:"—");
  statsAttr(byId("history"),"aria-label",title+"趋势");
  const first=rows[0]?.[0],last=rows.at(-1)?.[0];
  setBand("axis",Array.from({length:5},(_,i)=>{
    if(!rows.length || (first===last && i!==2))return "";
    const t=first+(last-first)*i/4;
    return overnight&&(i===0||i===4)?zoneStamp(t).slice(5,16):hhmmss(t);
  }));
  if(!stat){
    plotted=[];setBand("vertical",["","","","",""]);
    statsAttr(byId("area"),"d","");statsAttr(byId("curve"),"d","");return;
  }
  let spread=Math.max((stat.max-stat.min)*1.18,scale*4*10**(-digits));
  const percentage=[1,8,9,16].includes(metric);
  if(percentage)spread=Math.min(100,Math.max(1,spread));
  if([3,14,15].includes(metric))spread=Math.max(.04,spread);
  if(metric===5)spread=1;
  const lower=Math.max(0,(stat.max+stat.min-spread)/2);
  const lo=metric===5?0:percentage?Math.min(100-spread,lower):lower,hi=lo+spread;
  setBand("vertical",Array.from({length:5},(_,i)=>displayValue(metric,hi-spread*i/4)));
  const gap=useShort()?3.5:data.minutes?91:451;
  const traces=[],fills=[];
  plotted=[];
  let line="",startX,endX,count=0,previous;
  function finishSegment(){
    if(!count)return;
    if(count===1)line+=plotted[plotted.length-1].x>500?" h-3":" h3";
    traces.push(line);
    fills.push(line+" L"+endX+" 152 L"+startX+" 152 Z");
    line="";count=0;
  }
  for(const row of rows){
    const value=row[metric];
    if(value==null){finishSegment();continue;}
    if(count && row[0]-previous>gap)finishSegment();
    const x=last===first?500:1000*(row[0]-first)/(last-first),y=152*(hi-value)/spread;
    plotted.push({x,y,row});
    previous=row[0];endX=x.toFixed(1);
    if(!count)startX=endX;
    line+=(count?" L":"M")+endX+" "+y.toFixed(1);
    count++;
  }
  finishSegment();
  statsAttr(byId("area"),"d",fills.join(" "));
  statsAttr(byId("curve"),"d",traces.join(" "));
  if(pointerX!=null)showTip({clientX:pointerX});
}
function prepareTable(){
  const tbody=byId("rows");tbody.replaceChildren();rowViews=[];
  for(const col of groups[group]){
    const tr=document.createElement("tr"),heading=document.createElement("td");
    const label=document.createElement("button"),unit=document.createElement("small");
    label.textContent=metrics[col][0];unit.textContent=metrics[col][1];
    heading.append(label,unit);tr.append(heading);
    const cells=Array.from({length:6},()=>document.createElement("td"));
    tr.append(...cells);tbody.append(tr);
    tr.onclick=()=>{metric=col;renderStats();};
    rowViews.push({tr,cells,col,label});
  }
}
// Compare actual visible values, including corrections within an existing window.
// Keep only one snapshot. CSV always reads the newly selected, full-width rows.
let lastStatsView=null;
const statsValues=[];
function sameStatsView(rows,unavailable){
  const v=lastStatsView;
  if(!v || v.views!==rowViews || v.group!==group || v.metric!==metric || v.period!==period ||
      v.unavailable!==unavailable || v.minutes!==!!data.minutes || v.length!==rows.length)return false;
  let k=0;
  for(let i=0;i<rows.length;i++){
    const row=rows[i];
    if(!Object.is(row[0],statsValues[k++]))return false;
    for(let j=0;j<rowViews.length;j++){
      if(!Object.is(row[rowViews[j].col],statsValues[k++]))return false;
    }
  }
  return true;
}
function rememberStatsView(rows,unavailable){
  let k=0;
  for(let i=0;i<rows.length;i++){
    const row=rows[i];
    statsValues[k++]=row[0];
    for(let j=0;j<rowViews.length;j++)statsValues[k++]=row[rowViews[j].col];
  }
  statsValues.length=k;
  lastStatsView={views:rowViews,group,metric,period,unavailable,minutes:!!data.minutes,length:rows.length};
}
function renderStats(){
  historyRows=observations();
  const unavailable=!isNow();
  if(sameStatsView(historyRows,unavailable)){
    // New packets can replace rows while leaving the chart unchanged.
    if(plotted.length){
      let point=0;
      for(const row of historyRows)if(row[metric]!=null)plotted[point++].row=row;
      if(pointerX!=null)showTip({clientX:pointerX});
    }
    return;
  }
  statsProp(byId("shortWindow"),"hidden",unavailable);
  for(const b of byId("windows").children){
    statsAttr(b,"aria-pressed",Number(b.dataset.period)===(unavailable&&period===60?3600:period));
  }
  for(const b of byId("groups").children)statsAttr(b,"aria-pressed",Number(b.dataset.group)===group);
  statsText(byId("currentLabel"),useShort()?"当前":data.minutes?"分钟末次":"回放末次");
  const overnight=hasMidnight(historyRows);
  let observed=0;
  for(const {tr,cells,col,label} of rowViews){
    const stat=groupStats(historyRows,col);
    statsAttr(tr,"aria-selected",metric===col);
    statsAttr(label,"aria-pressed",metric===col);
    const peak=stat?zoneStamp(stat.at):"";
    const values=stat?[displayValue(col,stat.current),displayValue(col,stat.avg,true),displayValue(col,stat.min),
        displayValue(col,stat.max),peak.slice(overnight?5:-8),String(stat.n)]:["","","","","","0"];
    for(let i=0;i<cells.length;i++)statsText(cells[i],values[i]);
    statsProp(cells[4],"title",peak);
    if(metric===col){showGraph(historyRows,stat,overnight);observed=stat?.n||0;}
  }
  const first=historyRows[0]?.[0], last=historyRows.at(-1)?.[0];
  const expected=historyRows.length && (useShort() || data.minutes) ? Math.max(historyRows.length,Math.round((last-first)/(useShort()?2:60))+1) : historyRows.length;
  const coverage=observed<expected?` · 有效 ${observed}/${expected}`:"";
  const summary=historyRows.length?`${zoneStamp(first).slice(5)} – ${zoneStamp(last).slice(5)} · ${sampleLabel()}${coverage}`:useShort()?"等待实时采样":"当前区间没有采样记录";
  statsText(byId("extent"),summary);
  statsProp(byId("detailCsv"),"disabled",historyRows.length===0);
  rememberStatsView(historyRows,unavailable);
}
function statsCSV(rows){
  const cols=Object.keys(metrics).map(Number);
  const csv=[["北京时间",...cols.map(c=>metrics[c][0]+(metrics[c][1]?` (${metrics[c][1]})`:""))].join(","),
    ...rows.map(r=>[zoneStamp(r[0]),...cols.map(c=>r[c]==null?"":r[c]/(metrics[c][3]||1))].join(","))];
  return "\uFEFF"+csv.join("\r\n");
}
function exportRows(){
  const url=URL.createObjectURL(new Blob([statsCSV(historyRows)],{type:"text/csv;charset=utf-8"}));
  download(url,"潮汐岛_实测_"+sampleLabel().replace(" ","")+"_"+zoneStamp(historyRows.at(-1)[0]).replace(/\D/g,"")+".csv");setTimeout(()=>URL.revokeObjectURL(url),3000);
}
function initStats(){
  for(const b of byId("groups").children)b.onclick=()=>{
    group=Number(b.dataset.group);metric=groups[group][0];prepareTable();renderStats();
  };
  for(const b of byId("windows").children)b.onclick=()=>{
    period=Number(b.dataset.period);renderStats();
  };
  byId("plot").onpointermove=showTip;
  byId("plot").onpointerdown=showTip;
  byId("plot").onpointerleave=()=>{pointerX=null;byId("marker").hidden=true;};
  byId("detailCsv").onclick=exportRows;
  prepareTable();
}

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
