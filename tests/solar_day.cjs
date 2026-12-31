"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const source = file => fs.readFileSync(path.join(__dirname, "../web", file), "utf8");
const noop = () => {}, mask = () => ({});
const brush = new Proxy({globalAlpha:1}, {get:(obj,key)=>obj[key]??noop});
const canvas = {getContext:()=>brush};
const ctx = vm.createContext({
  data:{start:0,speed:6,clockFrom:12}, paintEastTown:mask, paintWestReef:mask,
  paintWeather:noop, paintStormSky:noop, paintBeacon:noop
});
const controls = source("realtime/controls.js");
vm.runInContext(controls.slice(controls.indexOf("function clockIsNew"),controls.indexOf("function clockLabel")),ctx);
for(const file of ["shore.js","biodiversity.js","sky_art.js","scene.js"])vm.runInContext(source(file),ctx);

// Anchor each lunar phase at the start of a date. The same calendar advances
// continuously through that date, including the fractional ticks between frames.
const midnight = 1440, period = vm.runInContext("islandSynodicTicks",ctx);
const eclipse = {kind:"solar",type:"partial",at:midnight+1,until:midnight+3,strength:.684,seed:333};
let sky;
ctx.paintSkyArt = view => { sky=view };
for(const lite of [false,true])for(const place of ["main","east","west"]){
  const label = `${place} ${lite?"mobile":"desktop"}`;
  function draw(hour,phase=.5,show=null){
    const tick=midnight+hour/6, frame=[Math.floor(tick)/6,0,0,0,0,0,4,1,0,50,0];
    sky=null; // The renderer can omit the sky pass when no body is visible.
    ctx.paintIsland(canvas,frame,0,0,6,0,{seed:214,builds:{}},{
      place,lite,harbor:[],show,calendar:{from:0,anchor:midnight-phase*period},
      lightMinute:tick,skyMinute:tick
    });
    return sky;
  }
  let previous=null, rises=0, sets=0;
  for(let hour=0;hour<=24;hour+=.25){
    const view=draw(hour);
    const sun=view && !view.night && view.discAlpha>0 ? view : null;
    if(hour!==6 && hour!==18)assert.equal(!!sun,hour>6 && hour<18,`${label} sun at ${hour}`);
    if(!previous && sun)rises++;
    if(previous && !sun)sets++;
    if(previous && sun){
      assert.ok(sun.sunX>previous.sunX,`${label} sun moved back at ${hour}`);
      assert.ok(hour<=12 ? sun.sunY<=previous.sunY : sun.sunY>=previous.sunY,`${label} altitude at ${hour}`);
    }
    previous=sun;
  }
  assert.deepEqual([rises,sets],[1,1],label);
  const noon=draw(12), full=draw(0);
  assert.ok(full?.night && full.discAlpha>0 && full.moon===.5,`${label} full moon`);
  assert.notDeepEqual([full.sunX,full.sunY],[noon.sunX,noon.sunY],`${label} identical lunar and solar paths`);
  const warmth=hex=>parseInt(hex.slice(1,3),16)-parseInt(hex.slice(-2),16);
  assert.ok(warmth(noon.solar)>0 && warmth(full.solar)<0,`${label} warm sun and cool moon`);
  const moonUp=(hour,phase)=>(draw(hour,phase)?.discAlpha??0)>0;
  assert.equal(moonUp(0,0),false,`${label} new moon at midnight`);
  assert.deepEqual([moonUp(21,.25),moonUp(3,.25)],[true,false],`${label} first quarter`);
  assert.deepEqual([moonUp(21,.75),moonUp(3,.75)],[false,true],`${label} last quarter`);
  // The same Moon crosses dawn and dusk without restarting at the left edge.
  for(const [hour,phase] of [[6,.75],[18,.25]]){
    const before=draw(hour-.001,phase),after=draw(hour+.001,phase);
    const moonAt=v=>v.night ? {x:v.sunX,y:v.sunY,alpha:v.discAlpha} : v.companionMoon;
    const a=moonAt(before),b=moonAt(after);
    assert.ok(a.alpha>0 && Math.abs(a.alpha-b.alpha)<.01,`${label} lunar fade at ${hour}`);
    assert.ok(Math.abs(a.x-b.x)<=1 && Math.abs(a.y-b.y)<=1,`${label} lunar position at ${hour}`);
  }
  const late=draw(23.999,14*4/period),early=draw(24,14*4/period);
  assert.ok(late.moon===.5 && early.moon===.5,`${label} full moon on dates 15 and 16`);
  assert.ok(Math.abs(late.sunX-early.sunX)<=1 && Math.abs(late.sunY-early.sunY)<=1,`${label} midnight`);
  assert.equal(draw(12,0).companionMoon,null,`${label} invisible new moon in daylight`);
  const partial=draw(12,0,eclipse);
  assert.ok(!partial.night && partial.day>.5 && partial.day<noon.day,`${label} partial eclipse daylight`);
  assert.deepEqual([partial.sunX,partial.sunY],[noon.sunX,noon.sunY],`${label} eclipse displaced the sun`);
}
console.log("One daylight arc, distinct lunar phases and partial eclipse lighting passed on all three islands");
