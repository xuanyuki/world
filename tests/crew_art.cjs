"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const scene = fs.readFileSync(path.join(__dirname, "../web/scene.js"), "utf8");
const noop = () => {}, stop = {};
let pens;
// Capture the actual pixel brushes, including the mobile line renderer.
const {pose, label, island, gear, draw, layout} = Function(
  "changeLandscape", "skyLightRatio", "paintSkyArt", "paintStormSky", "paintShore",
  `"use strict";\n${scene}
   return {pose:islandPersonPose, label:islandWorkStep, island:paintIsland,
           gear:paintCrewGear, draw:paintIslandPerson, layout:islandLayout};`
)(noop, () => 1, noop, noop, p => { pens=p; throw stop; });

function sample(job, seed, hill, seconds, tide=50) {
  return ["fisher", "keeper"].map((kind,i) =>
    pose({kind, action:job, seed, home:i*hill, life:true},
      seconds, layout(seed), 184+(50-tide)*.14, true));
}

for (const job of ["pairNet", "pairRope", "pairSnow"]) {
  const pier = job !== "pairSnow";
  for (const hill of [0,1]) for (const seed of [1, 3, 17, 25, 56, 62, 401, 0xffffffff]) {
    const frames = [], stages = new Set();
    for (let i=0; i<=960; i++) {
      const [f,k] = frames[i] = sample(job, seed, hill, i/24, 100);
      if (i===0 || i===960) assert.deepEqual([f,k], [null,null]);
      for (const [index,p] of [f,k].entries()) {
        if (!p) continue;
        const prior = frames[i-1]?.[index];
        if (prior) assert.ok(Math.hypot(p.x-prior.x,p.y-prior.y)<=1.5, "route skipped a pixel");
        assert.ok(label(p));
        if (p.x<=199) assert.equal(p.y, 174-Math.floor((p.x-127)/27));
        if (!pier) assert.equal(p.pierSeconds, undefined);
        if (p.grip) {
          assert.equal(p.dir, index ? -1 : 1);
          assert.ok(pier ? p.x<199 : p.x>=300 && p.x<=317);
          assert.ok(p.grip.y<p.y && Math.abs(p.grip.x-p.x)<=4);
        }
        stages.add(p.stage);
      }
      if (f && k) {
        assert.ok(k.x-f.x>=9, "bodies or tools overlap on the shared route");
        assert.equal(f.stage, k.stage);
        assert.notEqual(label(f), label(k));
      }
    }
    assert.deepEqual([...stages], [0,1,2,3,4]);
    // Change house at noon and seek back with a different tide.
    const mid = sample(job, seed, 1-hill, 20);
    for (const id of [0,1]) {
      for (const key of ["x","y","dir","grip","progress","stage"])
        assert.deepEqual(mid[id][key], frames[480][id][key]);
    }
    for (let i=960; i>=0; i-=17)
      assert.deepEqual(sample(job,seed,hill,i/24,0), frames[i]);
  }
  for (const lite of [false,true]) {
    const c = {fillRect:noop, globalAlpha:1};
    assert.throws(() => island({getContext:()=>c},[0,0,0,0,0,0,0,0,0,50,0],
      4*3600,0,1,0,undefined,{lite,festival:null}), e => e===stop);
    const samples = new Set();
    for (let i=0; i<=96; i++) {
      const [f,k] = sample(job, 123, 1, 18+i/24);
      const pixels = new Map();
      c.fillRect = (x,y,w,h) => {
        assert.ok([x,y,w,h].every(Number.isInteger) && w>0 && h>0);
        for (let j=y; j<y+h; j++) for (let z=x; z<x+w; z++) pixels.set(640*j+z,c.fillStyle);
      };
      gear(pens,f,k);
      assert.ok(pixels.size>0);
      for (const actor of [f,k]) {
        const hand = actor.grip.y*640+actor.grip.x;
        if (pier) assert.ok(pixels.has(hand), "slack gear detached from hand");
        draw(pens,actor);
        assert.ok(pixels.has(hand));
      }
      samples.add(JSON.stringify([...pixels]));
    }
    assert.ok(samples.size>=5, "missing cooperative work animation");
  }
}
console.log("Paired outings, reverse seeking, hand positions and mobile pixel rendering OK");
