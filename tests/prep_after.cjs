"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const source=name=>fs.readFileSync(path.join(__dirname,"../web",name+".js"),"utf8");
const stop={},noop=()=>{};
const {paint,layout}=Function("skyLightRatio","paintSkyArt","paintStormSky","paintBeacon",
  "paintForest","paintFauna",`"use strict";\n${source("shore")}\n${source("scene")}
  return {paint:paintIsland,layout:islandLayout}`)(()=>1,noop,noop,noop,noop,()=>{throw stop});

// Capture the actual hut and pier layers just before wildlife is painted.
const day=8640;
function render(action,{lite=false,seed=17,tick=day,seconds=20,gust=14,rooms,people,still=false}={}){
  const pixels=new Map(),fills=[];
  const c={globalAlpha:1,save:noop,restore:noop,beginPath:noop,rect:noop,clip:noop,fillRect(x,y,w,h){
    if(y>177 || y+h<152 || x>324 || x+w<126)return;
    fills.push([x,y,w,h,this.fillStyle]);
    for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)pixels.set(j*640+i,this.fillStyle);
  }};
  const precaution=action && Object.freeze({action,prep:Object.freeze({forTick:day}),gust});
  const options={lite,rooms,people,lifeSeconds:seconds,outingSeconds:seconds,still,festival:null,
    precaution,replayTick:tick,climate:{wind:2,gust:3,rate:0,t:10}};
  const sample=[Math.floor(tick)/6,0,0,0,0,0,0,0,0,50,0];
  assert.throws(()=>paint({getContext:()=>c},sample,4*3600,0,6,0,{seed,builds:{}},options),e=>e===stop);
  return {pixels,fills};
}
const area=(frame,x,y,w,h)=>Array.from({length:w*h},(_,i)=>
  frame.pixels.get((y+Math.floor(i/w))*640+x+i%w));
for(const seed of [17,401]){
  const left=297+layout(seed).huts[0].shift;
  for(const [action,box] of [["prepNet",[156,164,10,6]],["prepRope",[129,170,12,4]],
      ["prepSnow",[left+11,155,10,11]],["prepShutter",[left-2,153,9,6]]]){
    let desktop;
    for(const lite of [false,true]){
      const draw=(job,opts)=>render(job,{seed,lite,...opts});
      const frame=draw(action);
      // Only compare the preparation. The changing light and terrain are
      // sampled from each frame, including during a backwards seek.
      function equipment(image,opts){
        const background=area(draw(undefined,opts),...box);
        return area(image,...box).map((pixel,i)=>pixel===background[i]?null:pixel);
      }
      const marks=equipment(frame);
      assert.ok(marks.some(Boolean),action);
      if(lite)assert.deepEqual(marks,desktop);
      else desktop=marks;
      for(const tick of [day+4,day-.01]){
        assert.deepEqual(draw(action,{tick}),draw(undefined,{tick}));
      }
      const end={tick:day+3.99,still:true};
      assert.deepEqual(equipment(draw(action,end),end),desktop);
      const rooms=["keeper","fisher"].map(kind=>({kind,home:0,task:"fishMeal",seed:7}));
      const inside=draw(action,{rooms}),plain=draw(undefined,{rooms});
      for(const pane of [left,left+9]){
        assert.ok(area(plain,pane,153,5,6).includes("#b6f7ff"),"fish meal is visible");
        assert.deepEqual(area(inside,pane,153,5,6),area(plain,pane,153,5,6),action+" hid a cook");
      }
      if(action==="prepShutter"){
        const calm=draw(action,{gust:13.8});
        assert.deepEqual(area(calm,left,153,5,6),area(draw(),left,153,5,6));
        assert.notDeepEqual(equipment(calm),desktop);
      }
      if(action==="prepRope"){
        const people=["keeper","fisher"].map(kind=>({kind,action:"pairRope",at:day,until:day+4,
          seed:89,home:0,life:true}));
        const working=draw(action,{people});
        const knot=({fills})=>fills.filter(([x,y,w,h])=>x===136 && y===170 && w===5 && h===2);
        assert.equal(knot(draw(undefined,{people})).length,1);
        assert.equal(knot(working).length,0,"a second knot was painted");
        assert.notDeepEqual(area(working,135,160,22,13),area(frame,135,160,22,13));
      }
    }
  }
}
console.log("Next-day precautions respect date boundaries, workers and cabin windows on both renderers");
