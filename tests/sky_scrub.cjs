"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const code = file => fs.readFileSync(path.join(__dirname, "../web", file), "utf8");
const {paint,light} = Function(`${code("sky_art.js")}
  return {paint:paintSkyArt,light:skyLightRatio};`)();
const stop = {}, noop = () => {}, mask = () => ({});
const island = Function("paintSkyArt","skyLightRatio","paintEastTown","paintWestReef","changeLandscape",
  `${code("scene.js")}\nreturn paintIsland;`)(view => {
    // Keep the actual projection, pixel rounding and mobile scanline batching.
    view.c.draws.length = 0;
    paint(view);
    throw stop;
  }, light, mask, mask, noop);

function frame(kind, lite, phase, tick, place="main", live=false) {
  const c = {save:noop, restore:noop, clip:noop, draws:[], globalAlpha:1,
    fillRect(...args){this.draws.push([this.fillStyle,this.globalAlpha,...args])}};
  const show = {kind, at:40, until:44, type:"total", seed:1234, strength:.9};
  const options = {show,lite,place,harbor:[],festival:null,lunar:{full:true}};
  // The live sky interpolates between observations, even on one fixed frame.
  if(live)options.skyMinute=tick;
  else options.replayTick=tick;
  const start = (kind==="solar" ? 4 : 16)*3600;
  const observation = [42/6,0,0,0,0,0,4,2,0,60,0];
  assert.throws(()=>island({getContext:()=>c},observation,start,phase,6,phase,
    {seed:123,builds:{}},options),e=>e===stop);
  assert.ok(c.draws.length);
  return JSON.stringify(c.draws);
}

for(const lite of [false,true]){
  for(const kind of ["comet","aurora","meteor","shooting","solar","lunar"]){
    const actual=frame(kind,lite,0,42);
    assert.ok(actual!==frame(kind,lite,120,42.375),`${kind} did not advance`);
    assert.ok(actual===frame(kind,lite,120,42),`${kind} drifted on reverse seek`);
    assert.ok(actual===frame(kind,lite,3.7,42),`${kind} changed with playback rate`);
  }
  for(const kind of ["comet","aurora"])for(const place of ["main","east","west"]){
    const sample=frame(kind,lite,0,42,place,true);
    const later=frame(kind,lite,0,42.25,place,true);
    assert.ok(sample!==later,`${place} ${kind} stalled between live samples`);
    assert.ok(later===frame(kind,lite,99,42.25,place),`${place} ${kind} replay drift`);
  }
}
console.log("Sky events remain synchronized across playback rates, seeking and live interpolation");
