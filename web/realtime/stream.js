let source=null, fallback=null, lastMessage=0, retry=0, inflight=null, watchdog=null;
let nextStateSync=Date.now()+10000;
let receivePresence=()=>{};
// Capture the live packet before a deep link can switch the canvas to a replay.
// Only an ID delivered with this exact object can be used to resume the stream.
const bootSnapshot=globalThis.document?.getElementById?.("viewUpdate")?.dataset?.snapshot;
const canResume=/^[a-f0-9]{24}$/.test(bootSnapshot);
let streamBase=canResume?{id:bootSnapshot,packet:data}:null;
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
  const at=rows.at(-1)?.[0];
  if(!isRunning() || !Number.isFinite(at) || (pulseAt!=null && at<pulseAt))return;
  if(method==="SSE" && Date.now()/1000-at<=7){
    lastMessage=Date.now();
    clearTimeout(retry);retry=0;
    stopPolling();
  }
  pulseAt=at;transport=method;missed=false;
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
    receivePresence(info.presence);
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
  const incremental=typeof data!=="undefined" && (streamBase?.packet??data).dailyFrames===true;
  const suffix=canResume?"&base="+(streamBase?.id??""):"";
  const stream=source=new EventSource(incremental?"/events?delta=1"+suffix:"/events");
  let baseline=streamBase?.packet??null;
  function receive(event,delta){
    if(stream!==source)return;
    try{
      const packet=JSON.parse(event.data);
      baseline=delta?applyArchiveDelta(baseline,packet):packet;
      streamBase=canResume && /^[a-f0-9]{24}$/.test(event.lastEventId)
        ? {id:event.lastEventId,packet:baseline} : null;
    }catch{
      // A gap or broken payload invalidates even the browser's Last-Event-ID.
      // Open a new connection without a base so its first message is complete.
      streamBase=null;
      stream.close();
      source=null;
      switchToPoll();
      clearTimeout(retry);
      retry=setTimeout(openStream,1000);
      return;
    }
    takePacket(baseline);
  }
  stream.addEventListener("archive",event=>receive(event,false));
  stream.addEventListener("delta",event=>receive(event,true));
  stream.addEventListener("presence",event=>{
    if(stream!==source)return;
    try{receivePresence(JSON.parse(event.data));}catch{}
  });
  stream.addEventListener("pulse",event=>{
    if(stream!==source)return;
    takePoints(JSON.parse(event.data),"SSE");
  });
  stream.onerror=()=>{
    if(stream!==source)return;
    switchToPoll();
    if(stream.readyState===2&&!retry)retry=setTimeout(openStream,9000);
  };
}
journal();refreshFrame();jumpFromURL();toggleMotion();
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
  const key="tidal-island.presence.device", hint="在线设备计数，点击查看去重选项。";
  const period=4000, lifetime=12000;
  let newest=null, confirmed=false;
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
  const options=document.getElementById?.("presenceOptions"), assist=document.getElementById?.("presenceAssist");
  const notice=document.getElementById?.("presenceNotice");
  let channel=null, seed, epoch, digest;
  const bucket=()=>Math.floor(Date.now()/900000);
  // One SHA-256 block (ASCII, at most 52 bytes), truncated to the existing ID size.
  // LAN HTTP can provide getRandomValues without SubtleCrypto.
  function shortHash(input){
    const k=[
      0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
      0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
      0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
      0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
      0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
      0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
      0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
      0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
    const init=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
    const w=new Uint32Array(64), rot=(v,n)=>(v>>>n)|(v<<(32-n));
    for(let i=0;i<=input.length;i++)w[i>>2]|=(i===input.length?128:input.charCodeAt(i))<<(24-8*(i%4));
    w[15]=input.length*8;
    let [a,b,c,d,e,f,g,h]=init;
    for(let i=0;i<64;i++){
      if(i>=16){
        const x=w[i-15], y=w[i-2];
        w[i]=w[i-16]+(rot(x,7)^rot(x,18)^(x>>>3))+w[i-7]+(rot(y,17)^rot(y,19)^(y>>>10));
      }
      const t=h+(rot(e,6)^rot(e,11)^rot(e,25))+((e&f)^(~e&g))+k[i]+w[i];
      const u=(rot(a,2)^rot(a,13)^rot(a,22))+((a&b)^(a&c)^(b&c));
      h=g;g=f;f=e;e=(d+t)|0;d=c;c=b;b=a;a=(t+u)|0;
    }
    return [a,b,c,d].map((v,i)=>((v+init[i])>>>0).toString(16).padStart(8,"0")).join("");
  }
  function assistedId(){
    if(epoch!==bucket()){
      epoch=bucket();seed=randomId();digest=null;
      channel.postMessage({epoch,seed});
    }
    if(!digest){
      let system=0, mobile=0, browser=0;
      try{
        const data=navigator.userAgentData;
        system=1+["Android","iOS","Windows","macOS","Chrome OS","Linux"].indexOf(data?.platform);
        // LAN HTTP may lack Client Hints. Keep only broad categories.
        const ua=navigator.userAgent||"";
        if(!system)system=1+[/Android/i,/iPhone|iPad|iPod/i,/Windows/i,/Macintosh/i,/CrOS/i,/Linux/i].findIndex(re=>re.test(ua));
        mobile=(data?.mobile??/Mobile|Android|iPhone/i.test(ua))?1:0;
        browser=1+[/Edg(?:e|A|iOS)?\//,/Firefox\/|FxiOS\//,/OPR\//,/Chrome\/|CriOS\//,/Safari\//].findIndex(re=>re.test(ua));
      }catch{}
      digest=shortHash(`${seed}:${epoch}:${system}:${mobile}:${browser}`);
    }
    return digest;
  }
  function disableAssist(){
    if(channel){channel.onmessage=null;channel.close();channel=null;}
    seed=epoch=digest=undefined;
    if(assist)assist.checked=false;
  }
  const defaultNotice=notice?.textContent;
  function changeAssist(){
    disableAssist();
    if(notice)notice.textContent=defaultNotice;
    try{
      channel=new BroadcastChannel("tidal-island.presence.v1");
      channel.onmessage=({data})=>{
        if(!channel || data?.epoch!==epoch || epoch!==bucket() || typeof data.seed!=="string" ||
           !/^[0-9a-f]{32}$/.test(data.seed) || data.seed===seed)return;
        // Concurrent joins converge on the smallest random seed in this origin partition.
        if(data.seed<seed){seed=data.seed;digest=null;sync();}
        else channel.postMessage({epoch,seed});
      };
      assistedId();
      assist.checked=true;
    }catch{
      disableAssist();
      if(notice)notice.textContent="窗口通信不可用，已恢复默认计数。";
    }
  }
  if(options?.showModal && assist?.addEventListener){
    assist.checked=false;
    badge.addEventListener?.("click",()=>{assist.checked=!!channel;options.showModal();});
    assist.addEventListener("change",()=>{
      if(assist.checked)changeAssist();else disableAssist();
      sync();
    });
  }
  const visible=()=>!away && !document.hidden &&
    (document.visibilityState==="visible" || (document.visibilityState==null && document.hidden===false));
  function hide(){
    clearTimeout(expiry);
    confirmed=false;
    badge.hidden=!channel;
    label.textContent=channel?"—":"";
    badge.title=hint;
    badge.setAttribute?.("aria-label",hint);
  }
  // Only a successful join/heartbeat renews this tab's lease. Other viewers'
  // updates may arrive before the POST response, even on a local network.
  receivePresence=message=>{
    if(!device || !visible() || !message || !Number.isSafeInteger(message.count) || message.count<0 ||
       !Number.isSafeInteger(message.revision) || message.revision<0)return;
    if(!newest || message.revision>newest.revision)newest=message;
    if(!confirmed)return;
    if(!newest.count){
      hide();
      if(!pending)send(true);
      return;
    }
    const text=String(newest.count);
    if(badge.hidden || label.textContent!==text){
      label.textContent=text;
      badge.title=hint+(device===temporary?"本地存储不可用，当前标签页单独计数。":"");
      badge.setAttribute?.("aria-label",text+" 台在线。"+badge.title);
      badge.hidden=false;
    }
  };
  async function send(active){
    // Let a departure for a replaced device finish even as its successor joins.
    if(pending?.active)pending.controller.abort();
    const call=pending={device,active,controller:new AbortController()};
    const sent=Date.now();
    try{
      const request={
        // The dashboard defaults to no-referrer. This POST needs a non-null Origin.
        method:"POST",mode:"same-origin",referrerPolicy:"origin",credentials:"omit",redirect:"error",cache:"no-store",
        headers:{"Content-Type":"application/json"},body:JSON.stringify({device,tab,active}),
        keepalive:!active,signal:call.controller.signal
      };
      // A replacement may join while its predecessor's leave is still queued.
      // Retry only that immutable departure, never the current visit's heartbeat.
      const retryLeave=!active && visible() ? setTimeout(()=>{
        if(visible() && Date.now()-sent<lifetime)fetch("/presence",request).catch(()=>{});
      },1000) : null;
      const response=await fetch("/presence",request);
      if(retryLeave!==null && response.ok)clearTimeout(retryLeave);
      if(call!==pending || !active || !response.ok)return;
      const result=await response.json();
      const age=Date.now()-sent;
      if(call!==pending || !visible() || age<0 || age>=period || !Number.isSafeInteger(result?.count) ||
         result.count<1 || !Number.isSafeInteger(result.revision) || result.revision<0)return;
      confirmed=true;
      clearTimeout(expiry);
      expiry=setTimeout(hide,lifetime-age);
      receivePresence(result);
    }catch{
      // Failed heartbeats never extend the last confirmed count.
    }finally{
      if(call===pending)pending=null;
    }
  }
  function sync(){
    let next=null;
    if(visible()){
      if(channel){try{next=assistedId();}catch{disableAssist();}}
      if(!next){try{next=deviceId();}catch{next=null;}}
    }
    if(device===next){
      if(!device && !channel)hide();
      return;
    }
    if(device){
      clearInterval(timer);
      hide();
      send(false);
    }
    newest=null;
    device=next;
    if(device){
      // A delayed leave must not remove the next visit.
      try{tab=randomId();}catch{device=null;return;}
      send(true);
      timer=setInterval(heartbeat,period);
    }
  }
  function heartbeat(){
    if(!visible() || (channel && epoch!==bucket()))sync();
    else if(device)send(true);
  }
  document.addEventListener("visibilitychange",sync);
  window.addEventListener("pagehide",()=>{away=true;disableAssist();sync();});
  window.addEventListener("pageshow",()=>{away=false;sync();});
  window.addEventListener("online",heartbeat);
  // Two first visits may have initialized localStorage at the same time.
  window.addEventListener("storage",e=>{if(e.key===key || e.key===null)sync();});
  sync();
})();

// A second window can control the latest active island view in this browser.
;(function installLinkedJournal(){
  if(typeof window==='undefined' || !/^https?:$/.test(location.protocol))return;
  const link=byId('logsWindow');
  if(link)link.hidden=false;
  if(live){
    byId("offlineReplay").hidden=false;
    const systemLink=byId("systemWindow");
    if(systemLink)systemLink.hidden=false;
  }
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
        if(!Number.isSafeInteger(day)||day<0||!Number.isFinite(minute)||minute<0||clockVolumeAt(logTick(minute),dateHome())!==day)return;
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
