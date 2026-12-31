// Chart coordinates in scene pixels, east +x, south +y. No clock, event store,
// canvas or simulation RNG. Each call returns fresh geometry. Paths use [x,y].
const Archipelago = (() => {
  'use strict';
  const halfWidth=1140, continuation=3;
  // Same independent stream as scene.js islandHash, including the rear selector.
  function hash(seed,index,salt){
    let v=(seed ^ Math.imul(index+1,0x9e3779b9) ^ salt)>>>0;
    v=Math.imul(v^(v>>>16),0x7feb352d);
    v=Math.imul(v^(v>>>15),0x846ca68b);
    return (v^(v>>>16))>>>0;
  }
  // bow, stern, trail, inset, heading from paintVessels. Keep the original
  // wake margins even on the chart, or the two views will disagree on x.
  const specs={yacht:[35,31,43,18,1],fishing:[24,22,28,16,-1],
    liner:[34,32,24,0,1],speedboat:[22,19,104,21,-1],sail:[15,14,17,17,1]};
  function laneY(x,rear,inset){
    if(rear)return -110;
    const d=Math.min(Math.abs(x+170),Math.abs(x-282));
    const b=Math.max(0,Math.min(1,(96-d)/53));
    return 124-inset+(inset-13)*b*b*(3-2*b);
  }
  const smooth=u=>{u=Math.max(0,Math.min(1,u));return u*u*(3-2*u)};
  // Global coordinates. The caller still owns the clock and depth ordering.
  function passage(visit,p){
    if(!visit || !Object.hasOwn(specs,visit.kind) || !Number.isFinite(p) || p<0 || p>1)return null;
    const {kind,seed,seconds}=visit;
    const [bow,stern,trail,inset,heading]=specs[kind],dir=seed&1?-heading:heading;
    const rear=kind==='liner'||hash(seed,0,0x524f5554)<.35*4294967296;
    const scale=rear && kind!=='liner' ? .56 : 1;
    const nose=Math.ceil((bow+3)*scale),tail=Math.ceil((stern+trail+5)*scale);
    const span=1868+nose+tail,x=(dir===1?-576:1292)+dir*(span*p-nose);
    const outer= x<320 ? smooth((110-x)/150) : smooth((x-640)/140);
    const y=rear ? 159-10*outer : 124+laneY(x-320,false,inset);
    return {kind,dir,rear,scale,x,y,vx:dir*span/seconds};
  }
  function waterY(pos,offset,bob){
    const {x,y,rear,scale}=pos;
    if(rear)return y+offset*.1+bob*scale;
    // Allow for the full hull at either end of each coastal strip.
    const west=smooth((122-x)/86),east=smooth((x-664)/96);
    const rock=smooth((96-Math.min(Math.abs(x-150),Math.abs(x-602)))/53);
    const local=y+offset*.42+bob+rock*(2+Math.max(0,offset)*.28);
    return local+(240+offset*.08+bob-local)*west+(236+offset*.15+bob-local)*east;
  }
  // Build once per chart background. Cubic interpolation keeps both position
  // and velocity continuous at the island anchors and the lighthouse pier.
  function projection(area,kind='yacht'){
    const [,west,east]=area.islands;
    const knots=[[-256,west.x],[128,area.port.x],[320,0],[602,282],[972,east.harbor.x]];
    // Spread the narrow northbound channel over part of the crossing.
    // Match the derivative at both ends to avoid jumps in chart speed.
    const turn=Math.min(...east.points.map(p=>p[0]))-18;
    const k=(turn-294)/240;
    function longitude(x,rear){
      if(rear && x>320 && x<972){
        if(x>=550 && x<=790)return 294+(x-550)*k;
        const [a,b,c,d,m,n]=x<550?[320,0,550,294,1,k]:[790,turn,972,east.x,k,1];
        const u=(x-a)/(c-a);
        return b+(d-b)*smooth(u)+(c-a)*u*(1-u)*((1-u)*m-u*n);
      }
      for(let i=1;i<knots.length;i++){
        const [a,b]=knots[i-1],[c,d]=knots[i];
        if(x<=c)return b+x-a+(d-b-(c-a))*smooth((x-a)/(c-a));
      }
      // Leave chart room for the longest eastbound wake at progress 1.
      const dx=x-972;
      return east.harbor.x+dx-.25*(dx<80?dx*dx/160:dx-40);
    }
    const north=Math.min(...east.points.map(p=>p[1]))-36;
    const rearY=x=>-110+(north+110)*smooth((x-294)/(turn-294));
    const inset=Object.hasOwn(specs,kind)&&kind!=='liner'?specs[kind][3]:18;
    const frontY=x=>laneY(x,false,inset);
    const path=f=>Array.from({length:571},(_,i)=>[i*4-halfWidth,f(i*4-halfWidth)]);
    const routes={rear:path(rearY),front:path(frontY)};
    const approach=[[650,frontY(650)],[650,-110],...east.harbor.approach];
    function locate(pos,extra){
      const world=pos.x+pos.vx*extra,x=longitude(world,pos.rear);
      if(Math.abs(x)>halfWidth)return null;
      const yAt=pos.rear?rearY:t=>laneY(t,false,specs[pos.kind][3]);
      const vx=pos.vx*(longitude(world+.01,pos.rear)-longitude(world-.01,pos.rear))/.02;
      const slope=(yAt(x+.01)-yAt(x-.01))/.02;
      return {...pos,x,y:yAt(x),vx,angle:Math.atan(slope),extended:extra>0};
    }
    return {routes,approach,locate};
  }
  // progress is controls.js passageProgress. extraSeconds starts only at 1,
  // in recorded real seconds. Do not pass this extrapolation to paintIsland.
  function vessel(visit,progress,extraSeconds=0,chart=null){
    if(!visit || !Object.hasOwn(specs,visit.kind) || !Number.isFinite(progress) ||
       progress<0 || progress>1 || !Number.isFinite(extraSeconds) || extraSeconds<0 ||
       extraSeconds>continuation || (progress<1 && extraSeconds!==0))return null;
    const {kind,seed,seconds}=visit;
    if(!Number.isInteger(seed) || seed<1 || seed>0xffffffff ||
       !Number.isInteger(seconds) || seconds<4 || seconds>22)return null;
    if(chart)return chart.locate(passage(visit,progress),extraSeconds);
    const [bow,stern,trail,inset,heading]=specs[kind];
    const dir=seed&1?-heading:heading;
    const rear=kind==='liner' || hash(seed,0,0x524f5554)<.35*4294967296;
    const scale=rear && kind!=='liner' ? .56 : 1;
    const nose=Math.ceil((bow+3)*scale),tail=Math.ceil((stern+trail+5)*scale);
    const span=640+nose+tail, vx=dir*span/seconds;
    const x=dir*(span*progress-nose-320)+vx*extraSeconds;
    if(Math.abs(x)>halfWidth)return null;
    return {kind,dir,rear,scale,x,y:laneY(x,rear,inset),vx,extended:extraSeconds>0};
  }
  function route(rear=false,kind='yacht'){
    if(!Object.hasOwn(specs,kind))return [];
    if(rear || kind==='liner')return [[-halfWidth,-110],[halfWidth,-110]];
    const xs=[-halfWidth];
    for(const center of [-170,282]){
      for(const start of [center-96,center+43]){
        for(let i=0;i<=12;i++)xs.push(start+53*i/12);
      }
    }
    xs.push(halfWidth);
    return xs.map(x=>[x,laneY(x,false,specs[kind][3])]);
  }
  function area(points){
    let twice=0,prev=points[points.length-1];
    for(const p of points){
      twice+=prev[0]*p[1]-prev[1]*p[0];
      prev=p;
    }
    return Math.abs(twice)/2;
  }
  // Normalize the actual indented coastline, including the south-facing bay.
  // Use the same transform for the river mouth, sheltered anchorage and land.
  function easternIsland(seed,x,y,target){
    const rand=i=>hash(seed,i,102)/4294967296;
    const phase=rand(90)*Math.PI*2;
    const coast=Array.from({length:80},(_,i)=>{
      const a=i*Math.PI/40,d=Math.abs(i-20);
      const r=d<=4 ? [.47,.51,.70,.92,.94][d] :
        .85+.06*Math.sin(3*a+phase)+.04*Math.cos(7*a-phase)+.06*(rand(i)-.5);
      return [r*Math.cos(a),r*Math.sin(a)];
    });
    const k=Math.sqrt(target/(area(coast)*332*179));
    const point=([a,b])=>[x+a*332*k,y+b*179*k];
    const points=coast.map(point);
    const mountains=[[-.46,-.12],[-.29,-.27],[-.08,-.34],[.14,-.29],[.31,-.38]].map(point);
    const valley=[[-.09,-.26],[-.14,-.13],[-.04,-.05],[.03,.12],[-.04,.24],[.02,.36],coast[20]].map(point);
    const forests=[
      [[-.61,.04],[-.37,-.02],[-.22,.09],[-.16,.36],[-.36,.44],[-.5,.29]],
      [[.18,-.12],[.43,-.23],[.63,-.04],[.48,.25],[.3,.45],[.15,.29]]
    ].map(ring=>ring.map(point));
    const [hx,hy]=point([0,.62]);
    return {id:'east',x,y,points,mountains,valley,forests,
      harbor:{x:hx,y:hy,approach:[[hx,-110],[hx,hy]]}};
  }
  function terrain(seed=0,tide=50){
    seed=seed>>>0;
    tide=Number.isFinite(tide)?Math.max(0,Math.min(100,tide)):50;
    // Independent per-feature jitter. Positive radial samples stay inside
    // the specified ellipse. Both transit corridors remain clear at low tide.
    function shape(id,key,x,y,rx,ry,lobes,n=24){
      const sample=i=>hash(seed,i,key)/4294967296;
      const phase=sample(n)*2*Math.PI;
      const points=Array.from({length:n},(_,i)=>{
        const a=i*2*Math.PI/n;
        const r=.81+.12*Math.sin(lobes*a+phase)+.07*(2*sample(i)-1);
        return [x+rx*r*Math.cos(a),y+ry*r*Math.sin(a)];
      });
      return {id,x,y,points};
    }
    const jitter=(i,r)=>r*(2*hash(seed,i,0x41524348)/4294967296-1);
    const main={id:'main',x:0,y:0,points:[[-170,12],[-143,-27],[-86,-43],[-50,-62],
      [19,-58],[60,-41],[116,-46],[165,-12],[177,19],[136,41],[72,48],
      [45,61],[-32,53],[-80,62],[-127,45],[-153,43]]};
    const west=shape('west',101,-590+jitter(0,43),-9+jitter(1,8),86,44,2,44);
    const east=easternIsland(seed,730+jitter(2,24),-370+jitter(3,8),4*area(main.points));
    const shoals=[[-820,31],[-390,-35],[-155,-225],[364,24],[795,-23],[544,232]].map(([x,y],i)=>{
      const exposure=Math.max(0,1-tide/(58+jitter(20+i,21)));
      const s=shape('shoal'+i,200+i,x+jitter(30+i,14),y+jitter(40+i,8),61,29,3);
      // points is the submerged bank. dry is the exposed contour, empty at flood.
      const dry=exposure?s.points.map(([a,b])=>[s.x+(a-s.x)*exposure,s.y+(b-s.y)*exposure]):[];
      return {...s,exposure,dry};
    });
    const reefs=[[-170,76],[282,69],[-767,-48],[-413,49],[453,-47],[764,51],
      [-620,202],[260,-199]].map(([x,y],i)=>shape('reef'+i,300+i,
        x+jitter(50+i,i<2?3:12),y+jitter(60+i,4),12+jitter(70+i,4),8,4,13));
    return {seed,tide,bounds:{left:-halfWidth,right:halfWidth,top:-620,bottom:360},
      frame:{left:-320,right:320,top:-124,bottom:124},islands:[main,west,east],
      port:{x:-192,y:50,pier:[[-129,37],[-192,50]]},shoals,reefs,
      routes:{rear:route(true),front:route(false)}};
  }
  return Object.freeze({terrain,vessel,route,area,continuation,passage,waterY,projection});
})();
if(typeof module!=='undefined' && module.exports)module.exports=Archipelago;
