"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs"), path=require("node:path");
const source=fs.readFileSync(path.join(__dirname,"../web/scene.js"),"utf8");
const noop=()=>{}, stop={};
let pens;
const {pose,label,draw,site,layout,island}=Function(
  "changeLandscape","skyLightRatio","paintSkyArt","paintStormSky","paintShore",
  `"use strict";\n${source}
   return {pose:islandPersonPose,label:islandWorkStep,draw:paintIslandPerson,
           site:paintPreparationSite,layout:islandLayout,island:paintIsland};`
)(noop,()=>1,noop,noop,p=>{pens=p;throw stop});

for(const action of ["prepNet","prepRope","prepSnow","prepShutter"]){
  const pier=action==="prepRope" || action==="prepNet", kind=pier?"fisher":"keeper";
  for(const seed of [1,17,25,62,401,0xffffffff]){
    const plan=layout(seed), homeX=296+plan.huts[0].shift;
    const sample=(home,s,tide=0)=>pose({action,kind,seed,home},s,plan,184+(50-tide)*.14,true);
    const expected={prepNet:[169,173],prepRope:[142,174],prepSnow:[homeX+10,165],
      prepShutter:[homeX-2,164]}[action];
    assert.equal(pose({action,kind:pier?"keeper":"fisher",seed,home:0},20,plan,184),null);
    if(pier)assert.equal(sample(1,20),null);
    for(const hill of pier?[0]:[0,1]){
      const frames=[], steps=new Set();
      for(let i=0;i<=960;i++){
        // The hill house can be gained or lost at midday.
        const home=pier?0:i<480?hill:1-hill;
        const p=frames[i]=sample(home,i/24), last=frames[i-1];
        if(!i || i===960)assert.equal(p,null);
        if(!p)continue;
        assert.ok(label(p));
        steps.add(label(p));
        if(last)assert.ok(Math.hypot(p.x-last.x,p.y-last.y)<=1.5,"jump on route");
        if(p.x<=199)assert.equal(p.y,174-Math.floor((p.x-127)/27));
        if(p.preparing){
          assert.deepEqual([p.x,p.y],expected);
          assert.equal(p.dir,pier?-1:1);
          assert.equal(p.action,action);
        }else assert.equal(p.action,"walk");
      }
      assert.equal(steps.size,5);
      for(let i=960;i>=0;i-=17)
        assert.deepEqual(sample(pier?0:i<480?hill:1-hill,i/24,100),frames[i]);
    }
  }
  for(const lite of [false,true])for(const hour of [4,16]){
    const c={globalAlpha:1,fillRect:noop};
    assert.throws(()=>island({getContext:()=>c},[0,0,0,0,0,0,0,0,0,50,0],
      hour*3600,0,1,0,undefined,{lite,festival:null}),e=>e===stop);
    const pixels=new Map(), positions=new Set(), frames=[];
    c.fillRect=(x,y,w,h)=>{
      assert.ok([x,y,w,h].every(Number.isInteger) && w>0 && h>0);
      for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)pixels.set(j*640+i,c.fillStyle);
    };
    function render(seconds){
      pixels.clear();
      const p=pose({kind,action,seed:19,life:true,home:0},seconds,pens.layout,pens.waterLine);
      site(pens,action,p,seconds);
      if(p){
        draw(pens,p);
        if(p.preparing){
          const {u,h}=p.preparing;
          positions.add(u+":"+h);
          assert.equal(pixels.get((p.y-h)*640+p.x+p.dir*u),pens.light("#ffdaad","#c78b70"));
        }
      }
      return [...pixels];
    }
    for(let i=0;i<=160;i++)frames[i]=render(i/4);
    assert.ok(positions.size>=4);
    assert.notDeepEqual(frames[0],frames[160]);
    if(action==="prepNet")assert.ok(frames[0].length>frames[160].length);
    if(action==="prepRope")assert.equal(frames[0].length,0);
    if(action==="prepSnow")assert.ok(frames[160].length>frames[0].length);
    pens.still=true;
    for(let i=160;i>=0;i-=3)assert.deepEqual(render(i/4),frames[i]);
  }
}
console.log("Forecast preparations, tools, hut changes, tides, mobile and reverse replay OK");
