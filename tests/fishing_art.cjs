"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const source = fs.readFileSync(path.join(__dirname, "../web/scene.js"), "utf8");
const noop=()=>{}, stop={};
let pens;
const {pose, label, draw, cabin, island}=Function(
  "changeLandscape","skyLightRatio","paintSkyArt","paintStormSky","paintShore",
  `"use strict";\n${source}
   return {pose:islandPersonPose,label:islandWorkStep,draw:paintIslandPerson,
           cabin:paintCabinLife,island:paintIsland};`
)(noop,()=>1,noop,noop,p=>{pens=p;throw stop});

for(const lite of [false,true])for(const tide of [0,100])for(const hour of [4,16]){
  const c={fillRect:noop,globalAlpha:1};
  assert.throws(()=>island({getContext:()=>c},[0,0,0,0,0,0,0,0,0,tide,0],
    hour*3600,0,1,0,undefined,{lite,festival:null}),e=>e===stop);
  const fish=pens.light("#b6f7ff","#80c3dd");
  const pixels=new Map();
  c.fillRect=(x,y,w,h)=>{
    assert.ok([x,y,w,h].every(Number.isInteger) && w>0 && h>0);
    for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)pixels.set(j*640+i,c.fillStyle);
  };
  const render=p=>{
    pixels.clear();
    draw(pens,p);
    return [...pixels];
  };
  const record={action:"fish",kind:"fisher",seed:tide+4,life:true,home:0};
  const caught={...record,haul:35,stockBefore:100,stockAfter:100};
  const missed={...record,haul:0,stockBefore:62,stockAfter:62};
  const sample=(r,t)=>pose(r,t,pens.layout,pens.waterLine);
  const names=new Set(), frames=[];
  for(let n=1;n<400;n++){
    const t=n/10, a=sample(caught,t), b=sample(missed,t), old=sample(record,t);
    assert.equal(old.haul,undefined);
    assert.equal(old.x,a.x);
    assert.equal(old.y,a.y);
    assert.equal(label(old),["带竿去栈桥","抛线入水","等鱼上钩","提竿收线","收竿回家"][old.stage]);
    names.add(label(a));
    const success=frames[n]=render(a), empty=render(b);
    assert.ok(!empty.some(([,color])=>color===fish));
    if(a.progress<.68)assert.deepEqual(success,empty);
    if(a.progress<.78)assert.ok(!success.some(([,color])=>color===fish));
    if(a.stage===4 || a.progress>.86 && a.progress<.91)
      assert.ok(success.some(([,color])=>color===fish));
    if(a.stage===4)assert.equal(label(b),"空篓回家");
    if(a.stage===3)assert.equal(label(b),"空竿收线");
  }
  assert.deepEqual([...names],["带竿去栈桥","抛线入水","等鱼上钩","鱼咬钩了","提竿钓起鱼","把鱼放进篓里","提着鱼篓回家"]);
  for(let n=399;n>0;n-=3)assert.deepEqual(render(sample(caught,n/10)),frames[n]);
  for(const id of [0,1]){
    const rooms=[null,null];
    rooms[id]={task:"fishMeal",home:0,seed:9};
    for(const seconds of [10,32]){
      pixels.clear();
      cabin(pens,296,163,0,rooms,seconds);
      const meal=[...pixels].filter(([,color])=>color===fish);
      assert.ok(meal.length);
      const left=297+id*9;
      assert.ok(meal.every(([i])=>i%640>=left && i%640<left+5 && Math.floor(i/640)>=153 && Math.floor(i/640)<159));
    }
  }
}
console.log("Fishing outcomes, legacy poses, tides, reverse seeking and cabin meals OK");
