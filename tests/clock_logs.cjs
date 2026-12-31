// Exercise /journal rendering and linked seeks without opening a world.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=file=>fs.readFileSync(path.join(__dirname,'../web',file),'utf8');
const noop=()=>{};
function element(){
  return {value:'',dataset:{},children:[],style:{setProperty:noop},classList:{toggle:noop},scrollTop:0,
    setAttribute:noop,add:noop,contains:()=>false,querySelector:element,
    append(...items){this.children.push(...items)},replaceChildren(...items){this.children=items}};
}
function page(extra={}){
  const nodes=new Map();
  function node(id){
    if(['dayNav','skyReview','cueMarks'].includes(id))return null;
    if(!nodes.has(id))nodes.set(id,element());
    return nodes.get(id);
  }
  const ctx=vm.createContext({document:{documentElement:element(),getElementById:node,createElement:element,
    createDocumentFragment:element,addEventListener:noop},window:{addEventListener:noop},Option:class{},
    getSelection:()=>({isCollapsed:true}),matchMedia:()=>({matches:false}),URL,URLSearchParams,AbortController,
    location:new URL('http://localhost/logs'),setTimeout:noop,clearTimeout:noop,setInterval:noop,clearInterval:noop,...extra});
  return {ctx,node,run:code=>vm.runInContext(code,ctx)};
}
const clocks=[[{},8640,10],[{clockFrom:0},5760,15],[{clockFrom:12},5764,15]];
async function standalone(){
  let result;
  const {ctx,node,run}=page({fetch:async url=>{
    assert.match(url,/^\/journal\?/);
    return {ok:true,json:async()=>structuredClone(result)};
  }});
  const script=read('standalone-logs.html').split('<script>')[1].split('</script>')[0];
  run(script.replace('\nrestoreURL();',''));
  const start=123;
  for(const [clock,first,step] of clocks){
    result={...clock,start,days:[0,1],years:[1,7],total:1,events:[[first/6,'天象 · 日食',1]]};
    await ctx.load('',1);
    const link=node('list').children[0].children[1];
    assert.match(link.href,/^\/day\/1\?minute=/);
    assert.equal(link.children[0].dateTime,'1970-01-02T08:02:03+08:00');
    assert.equal(node('latest').children[0].children[0].children[0].dateTime,link.children[0].dateTime);
    assert.equal(ctx.beijing((first-1)/6),`1970-01-02 08:01:${63-step}`);
    assert.equal(ctx.calendar(4/6),'岛历 1 年 01 月 02 日');
  }
  assert.equal(ctx.beijing(1.833),'1970-01-01 08:03:53');
  assert.equal(ctx.beijing(2),'1970-01-01 08:04:03');
  assert.equal(ctx.beijing(2.167),'1970-01-01 08:04:18');
  // A poll can carry clock metadata even when the same event stays first.
  result={...result,events:[[2.167,'天象 · 日食',0]]};
  await ctx.load('',1);
  delete result.clockFrom;
  await ctx.refresh();
  assert.equal(node('list').children[0].children[1].children[0].textContent,'1970-01-01 08:04:13');
  assert.equal(node('latest').children[0].children[0].children[0].textContent,'1970-01-01 08:04:13');
}
function linked(){
  let channel;
  const acks=[],seeks=[];
  const {ctx,run,node}=page({location:{protocol:"http:"},live:true,performance,skyNames:[],data:{speed:6,start:0,frames:[[2000]],events:[]},
    crypto:{getRandomValues:v=>v},BroadcastChannel:class{constructor(){channel=this}postMessage(m){acks.push(m)}},
    replay:(...args)=>seeks.push(args),zoneStamp:()=>''});
  node('isle').parentElement={scrollIntoView:noop};
  run(read('journal.js'));
  run(read('realtime/controls.js'));
  run('replayDates=replay');
  const source=process.argv[2]?fs.readFileSync(process.argv[2],'utf8'):read('realtime/stream.js');
  const offset=source.indexOf(';(function installLinkedJournal()');
  assert.ok(offset>=0);
  run(source.slice(offset));
  for(const [clock,first] of clocks){
    ctx.home={speed:6,...clock};
    run('pendingPacket=home'); // The displayed historical packet still has the old clock.
    for(const k of [first-1,first]){
      const day=Number(k===first),minute=Number((k/6).toFixed(3)),note='小镇 · 诊所';
      ctx.data.dailyFrames=false;
      ctx.drawJournal([[minute,note]],false);
      run('journalRows[0].button.onclick()');
      assert.equal(new URL(ctx.location.href,'http://localhost').pathname,`/day/${day}`);
      assert.equal(new URL(ctx.location.href,'http://localhost').searchParams.get('note'),note);
      ctx.data.dailyFrames=true;
      const msg={type:'seek',id:String(k),place:'east',minute,note};
      channel.onmessage({data:{...msg,day:1-day}});
      assert.equal(acks.length,0);
      assert.equal(seeks.length,0);
      channel.onmessage({data:{...msg,day}});
      assert.equal(acks.pop().id,msg.id);
      const [from,to,opts]=seeks.pop();
      assert.equal(from,Math.floor(k/4));assert.equal(to,from);
      assert.equal(opts.cue,k);assert.equal(opts.note,note);assert.equal(opts.place,'east');
    }
  }
  ctx.data.dailyFrames=false;
  ctx.drawJournal([[1000,'已索引',0]],false);
  run('journalRows[0].button.onclick()');
  assert.equal(new URL(ctx.location.href,'http://localhost').pathname,'/day/0');
}
standalone().then(()=>{linked();console.log('clock logs OK')});
