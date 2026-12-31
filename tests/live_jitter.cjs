// Deterministic DOM and virtual timers, with real stream and canvas preparation.
"use strict";
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,'web',file),'utf8');
const files=['shore.js','biodiversity.js','scene.js','east-town-art.js','exchange-art.js','realtime/stats.js','journal.js','realtime/controls.js','crew-history.js','realtime/stream.js'];
const scripts=files.map(file=>new vm.Script(read(file),{filename:file}));
const noop=()=>{};
function packet(k){
  const ticks=Array.from({length:9},(_,i)=>k-8+i),days=ticks.filter(n=>n%4===0);
  return {start:0,speed:6,last:k*15,clockFrom:0,tidePhase:[0,0],days:[0],day:Math.floor(k/5760),status:'running',
    peopleFrom:0,mindFrom:0,dailyFrames:true,dailyWeatherFrom:0,habitat:{seed:214,builds:{},history:[]},
    frames:ticks.map(n=>[n/6,0,0,0,0,0,4,1,n%4===0?2:0,50,0,50,4]),events:[[k/6,`event ${k}`]],
    people:days.map(at=>({kind:'keeper',action:'lamp',at,until:at+4,seed:35})),
    climate:days.map(n=>[n,8,70,3,1012,0,4,0,0,0,0,0,0,6])};
}
function dashboard(k,age,reduced=false){
  let now=(k*15+age)*1000,id=0;
  const timers=new Map(),nodes=new Map(),shown=[];
  function node(name){
    if(['dayNav','skyReview','cueMarks','viewUpdate'].includes(name))return null;
    if(!nodes.has(name))nodes.set(name,{dataset:{},style:{setProperty:noop},classList:{toggle:noop},setAttribute:noop,append:noop,replaceChildren:noop});
    return nodes.get(name);
  }
  const ctx=vm.createContext({live:true,data:packet(k),skyNames:['晴','云','雨'],activePlace:'main',islandCamera:{},
    performance:{now:()=>now},matchMedia:q=>({matches:reduced && q.includes('reduced-motion')}),
    document:{getElementById:node,createElement:()=>({}),documentElement:{dataset:{}},addEventListener:noop},
    location:{protocol:"file:"},window:{addEventListener:noop},EventSource:class{addEventListener(){}close(){}},
    setTimeout(fn,delay){timers.set(++id,{fn,at:now+delay});return id},clearTimeout:key=>timers.delete(key),
    setInterval:()=>1,clearInterval:noop,observedHarbor:n=>[n,...Array(25).fill(0)],
    capture(_scene,frame,_start,_phase,_speed,_wind,_habitat,view){ctx.view=view;ctx.frame=frame}});
  const run=code=>vm.runInContext(code,ctx);
  for(const script of scripts.slice(0,-1))script.runInContext(ctx);
  run('Date.now=performance.now; paintIsland=capture; journal=jumpFromURL=markJournal=retryJournalOnData=()=>{}');
  scripts.at(-1).runInContext(ctx);
  function at(seconds){
    const end=seconds*1000;
    assert.ok(end>=now-1e-5);
    for(;;){
      const next=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];
      if(!next || next[1].at>end)break;
      timers.delete(next[0]);now=next[1].at;next[1].fn();
    }
    now=end;
  }
  function sample(){
    ctx.paint();const tick=ctx.view.skyMinute,n=ctx.data.last/15;
    assert.ok(tick>=n && tick<n+1);assert.equal(ctx.view.lightMinute,tick);
    assert.equal(ctx.data.events[0][1],`event ${n}`);
    assert.equal(node('islandClock').textContent,'岛上 '+ctx.clockLabel(tick));
    assert.equal(ctx.frame[9],ctx.clockTide(tick));
    assert.equal(ctx.view.climate.t,ctx.climateAt(tick).t);
    shown.push({now,tick,n});return tick;
  }
  return {at,sample,ctx,run,node,shown,send:n=>ctx.takePacket(packet(n))};
}
function trace(k,ages,paintTimes){
  const start=k*15+ages[0],d=dashboard(k,ages[0]);
  const arrivals=ages.map((age,i)=>(k+i)*15+age);
  const times=new Set(arrivals);
  if(paintTimes)for(const t of paintTimes)times.add(start+t);
  for(let t=paintTimes?Math.max(...times)+.067:start;t<arrivals.at(-1)+6;t+=.067)times.add(t);
  let previous,maxJump=0,latest=k;
  for(const t of [...times].sort((a,b)=>a-b)){
    d.at(t);
    const i=arrivals.indexOf(t);
    if(i>0)d.send(latest=k+i);
    const value=d.sample();assert.ok(value<latest+1);
    if(previous!=null){assert.ok(value>=previous);maxJump=Math.max(maxJump,(value-previous)*15)}
    previous=value;
  }
  const waits=arrivals.map((t,i)=>d.shown.find(f=>f.n===k+i).now/1000-t);
  assert.ok(maxJump<1,`jump ${maxJump}`);
  console.log({maxJump,waits});return waits;
}
const delays=trace(110,[7.75,7.286,8.862,3.343,3.053,3.087]);
assert.ok(delays[3]>2 && delays[3]<3.5 && delays[5]===0);
assert.deepEqual(trace(5758,[4,4,3.9,3.8,3.8]),[0,0,0,0,0]);
// The optional captures began just after a half-tick join (0.6x initial
// playback). Recover the initial age and replay observed frame change times.
for(const name of process.argv.slice(2)){
  const {frames}=JSON.parse(fs.readFileSync(name,'utf8')),first=frames[0];
  assert.ok(first.tick-first.k>=.5 && first.tick-first.k<.9);
  const originalMax=Math.max(...frames.slice(1).map((f,i)=>(f.tick-frames[i].tick)*15));
  console.log({originalMax});
  const age=7.5+(first.tick-first.k-.5)*25;
  const ages=frames.filter((f,i)=>!i||f.k!==frames[i-1].k).map(f=>age+(f.ms-first.ms)/1000-(f.k-first.k)*15);
  trace(first.k,ages,frames.map(f=>(f.ms-first.ms)/1000));
}
// A burst spanning midnight and a rolling volume must show both observations.
function burst(){
  const d=dashboard(5758,5);
  d.at(5759*15+7);d.send(5759);
  d.at(5760*15+2);d.sample();d.send(5760);
  assert.equal(d.ctx.data.day,0);assert.equal(d.ctx.view.people[0].action,'lamp');
  assert.equal(d.ctx.frame[8],0);
  assert.equal(d.ctx.data.events[0][1],'event 5759');
  assert.ok(d.sample()<5760);return d;
}
{
  const d=burst();d.at(5760*15+2.05);d.send(5761);d.send(5760);
  const revised=packet(5761);revised.events.push([5761/6,'revision']);d.ctx.takePacket(revised);
  const saved=JSON.stringify(revised);
  let previous=d.sample();const observed=new Set();
  for(let i=1;i<=240;i++){
    d.at(5760*15+2.05+i*.1);const t=d.sample();observed.add(Math.floor(t));
    assert.ok(t>=previous && (t-previous)*15<.36);previous=t;
    if(t>=5760){assert.equal(d.ctx.data.day,1);assert.equal(d.ctx.view.people.length,0)}
    if(Math.floor(t)===5760)assert.equal(d.ctx.frame[8],2);
  }
  assert.deepEqual([...observed],[5759,5760,5761]);assert.equal(d.ctx.data,revised);
  assert.equal(JSON.stringify(revised),saved);
}
{
  const d=burst();d.ctx.document.hidden=true;d.ctx.toggleMotion(true);
  d.at(5761*15+2);d.send(5761);d.ctx.document.hidden=false;d.ctx.toggleMotion(true);
  assert.ok(d.sample()>=5761);assert.equal(d.run('earlyFrames.length'),0);
}
{
  const d=burst();d.ctx.switchFreeze(true);assert.equal(d.sample(),5760);
  d.at(5760*15+12);assert.equal(d.sample(),5760);d.ctx.switchFreeze(false);assert.ok(d.sample()>5760);
  const reduced=dashboard(5759,7,true);reduced.send(5760);assert.equal(reduced.sample(),5760);
  const fresh=dashboard(5760,7);assert.ok(Math.abs(fresh.sample()-5760-7/15)<1e-8);
}
{
  const d=burst();d.ctx.replayDates(1439,1439,{focus:false});d.ctx.setPlaying(false);
  const tick=d.ctx.sceneTick();d.at(5761*15+3);d.send(5761);assert.equal(d.ctx.sceneTick(),tick);
  d.node('latest').onclick();assert.ok(d.sample()>=5761);assert.equal(d.run('earlyFrames.length'),0);
}
{
  const d=burst();d.ctx.seek(5,true);const selected=d.ctx.sceneTick();
  d.at(5761*15);assert.equal(d.ctx.sceneTick(),selected);d.node('latest').onclick();assert.ok(d.sample()>=5760);
}
{
  const d=dashboard(5759,6);d.at(5760*15+500);assert.ok(d.sample()<5760);
  d.send(5793);assert.ok(d.sample()>=5793);d.send(5792);assert.equal(d.ctx.data.last,5793*15);
  d.at(5794*15+85);d.send(5794);assert.ok(d.sample()>5794.99);
  d.at(5794*15+140);assert.ok(d.sample()<5795);
}
console.log('Live jitter, rollover, burst, reconnect and playback handoffs passed');
