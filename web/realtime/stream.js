let source=null, fallback=null, lastMessage=0, retry=0, inflight=null, watchdog=null;
let nextStateSync=Date.now()+10000;
function takePacket(next){
  // A different data volume can be mounted on the same origin. Never merge
  // its frames with an older world's history or keep comparing their clocks.
  if(next.start!==data.start)return location.reload();
  if(typeof holdLivePacket==="function" && holdLivePacket(next))return;
  if(!isRunning() || next.last<data.last)return;
  // The history list and journal can arrive after the frame with the same timestamp.
  const changed=(a,b)=>a!==b && (a?.length!==b?.length || JSON.stringify(a)!==JSON.stringify(b));
  const journalChanged=next.day!==data.day || changed(next.days,data.days) || changed(next.events,data.events);
  const selected=data.frames[index][0];
  data=next;
  nextStateSync=Date.now()+10000;
  // Frame positions shift as the 24-hour window advances. Keep fractional minutes intact.
  index=following?latestIndex():Math.max(0,data.frames.findLastIndex(f=>f[0]<=selected));
  if(!isRunning())stopStream();
  if(journalChanged)journal();
  else retryJournalOnData();
  refreshFrame();
}
function applyArchiveDelta(base,delta){
  if(!base || delta.base!==base.last || !Number.isFinite(delta.set.last) || delta.set.last<=base.last)
    throw new Error("实时数据需要重新同步");
  const next={...base,...delta.set};
  for(const [field,[drop,keep,tail]] of Object.entries(delta.lists)){
    const previous=base[field];
    if(!Array.isArray(previous) || !Array.isArray(tail) || !Number.isSafeInteger(drop) ||
       !Number.isSafeInteger(keep) || drop<0 || keep<0 || drop+keep>previous.length)
      throw new Error("实时记录范围异常");
    next[field]=previous.slice(drop,drop+keep).concat(tail);
  }
  if(!next.frames.length || next.minutes.length!==next.samples)throw new Error("实时记录不完整");
  return next;
}
function takePoints(rows,method){
  if(!isRunning() || !rows.length)return;
  if(recent.length && rows.at(-1)[0]<recent.at(-1)[0])return;
  recent=rows;transport=method;missed=false;
  if(following)refreshFrame(true);
}
function stopPolling(){
  clearInterval(fallback);fallback=null;
  if(inflight)inflight.abort();
  inflight=null;
}
function stopStream(){
  if(source)source.close();
  source=null;
  stopPolling();
  clearInterval(watchdog);watchdog=null;
  clearTimeout(retry);retry=0;
}
async function fetchData(url,signal){
  const res=await fetch(url,{cache:"no-store",signal});
  if(!res.ok)throw new Error("未收到观测数据");
  return res.json();
}
async function poll(){
  if(document.hidden || !isRunning() || inflight || fallback===null)return;
  const request=inflight=new AbortController();
  const timeout=setTimeout(()=>request.abort(),5500);
  request.signal.addEventListener("abort",()=>clearTimeout(timeout),{once:true});
  try{
    const info=await fetchData("/live.json",request.signal);
    if(inflight!==request)return;
    takePoints(info.points,"轮询");
    const snapshot=()=>typeof dateHome==="function"?dateHome():data;
    const before=snapshot();
    if(info.last>before.last || info.status!==before.status || Date.now()>=nextStateSync){
      const next=await fetchData("/state.json",request.signal);
      if(inflight===request && (before===snapshot() || next.last>snapshot().last))takePacket(next);
    }
  }catch{if(inflight===request)missed=true;}
  finally{
    clearTimeout(timeout);
    if(inflight===request){inflight=null;updateStatus();}
  }
}
function switchToPoll(){
  if(!isRunning()||document.hidden)return;
  if(fallback===null){
    fallback=setInterval(poll,2000);
    poll();
  }
}
function connect(){
  stopStream();
  if(!isRunning()||document.hidden)return;
  watchdog=setInterval(()=>{
    if(source && Date.now()-lastMessage>7000){
      switchToPoll();
      if(!retry)retry=setTimeout(openStream,9000);
    }
    updateStatus();
  },1000);
  openStream();
}
function openStream(){
  retry=0;
  if(!isRunning()||document.hidden)return;
  if(typeof EventSource==="undefined"){switchToPoll();return;}
  if(source)source.close();
  lastMessage=Date.now();
  // Keep the stream's own baseline. Polling may have advanced the displayed snapshot.
  const incremental=typeof data!=="undefined" && data.dailyFrames===true;
  const stream=source=incremental ? new EventSource("/events?delta=1") : new EventSource("/events");
  let baseline=null;
  stream.addEventListener("archive",event=>{
    if(stream!==source)return;
    baseline=JSON.parse(event.data);
    takePacket(baseline);
  });
  stream.addEventListener("delta",event=>{
    if(stream!==source)return;
    try{
      baseline=applyArchiveDelta(baseline,JSON.parse(event.data));
    }catch{
      stream.close();
      source=null;
      switchToPoll();
      clearTimeout(retry);
      retry=setTimeout(openStream,1000);
      return;
    }
    takePacket(baseline);
  });
  stream.addEventListener("pulse",event=>{
    if(stream!==source)return;
    const rows=JSON.parse(event.data);
    if(!rows.length || (recent.length && rows.at(-1)[0]<recent.at(-1)[0]))return;
    if(Date.now()/1000-rows.at(-1)[0]<=7){
      lastMessage=Date.now();
      clearTimeout(retry);retry=0;
      stopPolling();
    }
    takePoints(rows,"SSE");
  });
  stream.onerror=()=>{
    if(stream!==source)return;
    switchToPoll();
    if(stream.readyState===2&&!retry)retry=setTimeout(openStream,9000);
  };
}
initStats();journal();refreshFrame();jumpFromURL();toggleMotion();
if(isRunning()){
  connect();
  document.addEventListener("visibilitychange",()=>document.hidden?stopStream():connect());
  window.addEventListener("pagehide",stopStream);
  window.addEventListener("pageshow",e=>{if(e.persisted)connect();});
}
;(function islandPresence(){
  if(typeof live==="undefined" || !live || typeof location==="undefined" || !/^https?:$/.test(location.protocol)
     || typeof window==="undefined" || typeof document==="undefined" || !document.addEventListener || !window.addEventListener
     || typeof fetch!=="function" || typeof AbortController!=="function"
     || typeof crypto==="undefined" || typeof crypto?.getRandomValues!=="function")return;
  const badge=document.getElementById?.("presence"), label=document.getElementById?.("presenceCount");
  if(!badge || !label)return;
  const key="tidal-island.presence.device", hint="同一浏览器的多个标签页合并为 1 台，不同浏览器分别计数。";
  const period=18000, lifetime=50000;
  let tab, temporary, device=null, away=false, timer, expiry, pending;
  function randomId(){
    const bytes=new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
  }
  function deviceId(){
    const valid=id=>typeof id==="string" && /^[0-9a-f]{32}$/.test(id);
    try{
      const saved=localStorage.getItem(key);
      if(valid(saved))return saved;
      temporary ??= randomId();
      localStorage.setItem(key,temporary);
      const shared=localStorage.getItem(key);
      if(valid(shared)){temporary=undefined;return shared;}
    }catch{}
    return temporary ??= randomId();
  }
  const visible=()=>!away && !document.hidden &&
    (document.visibilityState==="visible" || (document.visibilityState==null && document.hidden===false));
  function hide(){
    clearTimeout(expiry);
    badge.hidden=true;
    label.textContent="";
    badge.setAttribute?.("aria-label",hint);
  }
  async function send(active){
    // Let a departure for a replaced device finish even as its successor joins.
    if(pending && (pending.active || pending.device===device))pending.controller.abort();
    const call=pending={device,active,controller:new AbortController()};
    const sent=Date.now();
    try{
      const response=await fetch("/presence",{
        // The dashboard defaults to no-referrer. This POST needs a non-null Origin.
        method:"POST",mode:"same-origin",referrerPolicy:"origin",credentials:"omit",redirect:"error",cache:"no-store",
        headers:{"Content-Type":"application/json"},body:JSON.stringify({device,tab,active}),
        keepalive:!active,signal:call.controller.signal
      });
      if(call!==pending || !active || !response.ok)return;
      const {count}=await response.json();
      const age=Date.now()-sent;
      if(call!==pending || !visible() || age<0 || age>=period || !Number.isSafeInteger(count) || count<1)return;
      const text=String(count);
      if(badge.hidden || label.textContent!==text){
        label.textContent=text;
        badge.title=hint+(device===temporary?"本地存储不可用，当前标签页单独计数。":"");
        badge.setAttribute?.("aria-label",text+" 台在线。"+badge.title);
        badge.hidden=false;
      }
      clearTimeout(expiry);
      expiry=setTimeout(hide,lifetime-age);
    }catch{
      // Failed heartbeats never extend the last confirmed count.
    }finally{
      if(call===pending)pending=null;
    }
  }
  function sync(){
    let next=null;
    if(visible()){
      try{tab ??= randomId();next=deviceId();}catch{return;}
    }
    if(device===next)return;
    if(device){
      clearInterval(timer);
      hide();
      send(false);
    }
    device=next;
    if(device){
      send(true);
      timer=setInterval(()=>visible()?send(true):sync(),period);
    }
  }
  document.addEventListener("visibilitychange",sync);
  window.addEventListener("pagehide",()=>{away=true;sync();});
  window.addEventListener("pageshow",()=>{away=false;sync();});
  // Two first visits may have initialized localStorage at the same time.
  window.addEventListener("storage",e=>{if(e.key===key || e.key===null)sync();});
  sync();
})();

// A second window can control the latest active island view in this browser.
;(function installLinkedJournal(){
  if(typeof window==='undefined' || !/^https?:$/.test(location.protocol))return;
  const link=byId('logsWindow');
  if(link)link.hidden=false;
  if(live)byId("offlineReplay").hidden=false;
  if(typeof BroadcastChannel!=='function')return;
  const ownerKey='tide-island-main-v1', token=crypto.getRandomValues(new Uint32Array(4)).join('-');
  let channel;
  function own(){try{localStorage.setItem(ownerKey,token)}catch{}}
  function active(){try{const id=localStorage.getItem(ownerKey);return !id||id===token}catch{return !document.hidden}}
  function open(){
    if(channel)return;
    try{channel=new BroadcastChannel('tide-island-replay-v1')}catch{return}
    own();
    channel.onmessage=({data:msg})=>{
      if(!active() || !msg || typeof msg.id!=='string' || msg.id.length>96)return;
      const {id,day,minute,type}=msg;
      let url='';
      if(type==='live'){
        if(live)byId('latest').click();else url='/';
      }else if(type==='seek'){
        if(!Number.isSafeInteger(day)||day<0||!Number.isFinite(minute)||minute<0||Math.floor(minute/1440)!==day)return;
        const place=["east","west","all"].includes(msg.place)?msg.place:"main";
        const row=journalRows.find(r=>seconds(r.minute)===seconds(minute) &&
          (msg.note?r.content===msg.note:placeForNote(r.content)===place));
        jumpToMinute(minute,row??(typeof msg.note==="string"?{content:msg.note}:null),place);
      }else return;
      channel.postMessage({type:'ack',id});
      if(url)location.assign(url);else scene.parentElement.scrollIntoView({block:'nearest',behavior:'instant'});
    };
  }
  window.addEventListener('focus',own);
  window.addEventListener('pagehide',()=>{
    channel?.close();channel=null;
    try{if(active())localStorage.removeItem(ownerKey)}catch{}
  });
  window.addEventListener('pageshow',open);open();
})();
