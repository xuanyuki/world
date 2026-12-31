"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const scene = fs.readFileSync(path.join(__dirname, "../web/scene.js"), "utf8");
const {draw, kinds} = Function(`${scene}
  return {draw:paintHutCharm,kinds:Object.keys(festivalMotifs)};`)();

for (const kind of kinds) for (const day of [0,1]) for (const sway of [-1,0,1]) {
  for (let variant=0; variant<4; variant++) {
    const peg = kind==="spring" ? -4 : -5;
    const pixels = new Set();
    const tone = (a,b)=>day?a:b;
    draw({day,light:tone,mix:tone,ink:"#112233",rect(x,y,w,h,c){
      assert.ok(c && w===1 && h===1);
      assert.ok(x>=-8 && x<0 && y>=-11 && y<=-5, `${kind} outside the wall`);
      if(kind==="spring")assert.ok(x>-7, "overlaps the couplet");
      if(y!==-11)pixels.add(`${x-peg-sway},${y+10}`);
    }},kind,peg,-11,sway,variant);
    assert.ok(pixels.size>0);
    if(kind==="christmas"){
      for(const point of pixels){
        const [x,y]=point.split(",").map(Number);
        assert.ok(Math.abs(x)<=2 && y>=0 && y<5);
      }
      for(const y of [2,3]) {
        assert.ok(pixels.has(`-2,${y}`) && pixels.has(`2,${y}`));
        for(const x of [-1,0,1])assert.ok(!pixels.has(`${x},${y}`));
      }
    }
  }
}
console.log(`Checked ${kinds.length} hut decorations in daylight, darkness and wind`);
