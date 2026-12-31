// West reef, 640 x 248. Only the painter is visible to the scene script.
const paintWestReef = (() => {
  const layers = new WeakMap();
  const clamp = x => Math.min(1, Math.max(0,x));
  const smooth = x => clamp(x)**2*(3-2*clamp(x));
  const mix = (a,b,t) => {
    let v=0;
    for(let i=0;i<=16;i+=8){
      const x=a>>i&255, y=b>>i&255;
      v |= Math.round(x+(y-x)*t)<<i;
    }
    return v;
  };
  const css = n => '#'+n.toString(16).padStart(6,'0');
  const {sin,cos,round,floor,sqrt,abs} = Math;
  return function paintWestReef(canvas, options) {
    if(!options?.row || options.row.length<26)return;
    const panorama=options.panorama===true;
    const {row,festival,seed=0,minute=0,start=0,tide=50,weather=0,lite=false,still=false}=options;
    const climate=options.climate||{}, phase=still?0:options.phase||0;
    const plants=row[5], stock=row[6], level=round(clamp(tide/100)*100);
    const snow=round(20*clamp(sqrt(Math.max(0,climate.snow||0)/5)))/20;
    const wind=clamp(Math.max((climate.wind||0)/19,(climate.gust||0)/32));
    const surf=Math.max(wind,[26,30].includes(weather)?.92:[13,28,31,32,34].includes(weather)?.65:.12);
    const target=canvas.getContext('2d');
    let cache=layers.get(canvas);
    if(!cache){
      const layer=typeof OffscreenCanvas==='function'?new OffscreenCanvas(640,248):canvas.ownerDocument?.createElement('canvas');
      if(layer){layer.width=640;layer.height=248;}
      cache={layer,ctx:layer?.getContext('2d'),shore:new Int16Array(640)};
      layers.set(canvas,cache);
    }
    const {shore}=cache;
    let c=cache.ctx||target, state=seed^0x8b31;
    const rand=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
    const rect=(x,y,w,h,color)=>{
      c.fillStyle=color;c.fillRect(round(x),round(y),round(w),round(h));
    };
    function oval(x,y,w,h,color){
      c.fillStyle=color;
      for(let i=-h;i<=h;i++){
        const r=round(w*sqrt(1-i*i/(h*h+.2)));
        c.fillRect(round(x)-r,round(y)+i,2*r+1,1);
      }
    }
    function line(x,y,u,v,color){
      const n=Math.max(1,abs(u-x),abs(v-y));
      c.fillStyle=color;
      for(let i=0;i<=n;i++)c.fillRect(round(x+(u-x)*i/n),round(y+(v-y)*i/n),1,1);
    }
    const haze=options.atmosphere??[0,.08,.41,.4,.49,.23,.48,.36,.48,.57,.66,.75,.65,.83,.69,.12,.57,.56,.59,.66,.72,.55,.17,.27,.29,.27,.83,.61,.88,.53,.79,.8,.77,.76,.85][weather]??.2;
    const hour=options.hour??(start/3600+minute/60+8)%24;
    const sun=sin((hour-6)*Math.PI/12);
    const day=options.eclipseDay??smooth((sun+.25)*1.96), dusk=smooth(1-abs(sun)*2.35);
    const season=floor(minute/360)%4, local=minute%360;
    const seasonal=(...a)=>mix(a[season],a[(season+(local<180?3:1))%4],smooth((abs(local-180)-120)/120));
    const air=(a,b,d)=>mix(mix(mix(b,a,day),d,dusk),mix(0x354566,0x93a7b2,day),haze);
    const light=(a,b=0x152d47)=>css(mix(b,a,.12+.88*day*(1-haze*.28)));
    const ink=light(0x273f50,0x081827), shadow=light(0x365462,0x10223a), stone=light(0x52727a),
      face=light(0x788885,0x294463), rim=light(0xb6ac90,0x476184), edge=light(0xe3c498,0x637da0),
      foam=light(0xedffe5,0x6992a3),ice=light(0xf6fff4,0x839bbc),frost=light(0xb8dbe4,0x506c91);
    const far=air(seasonal(0x6cced1,0x58d5dc,0x76b7bf,0x94bfd1),0x385983,0xcd8c88);
    const near=air(seasonal(0x197f97,0x087795,0x226780,0x365c7f),0x102744,0x433a61);
    const shine=css(air(0xd8fff8,0x7389a4,0xffd4a1));
    const sea=98, base=150-round(level*.24);
    // In the shared panorama the sky belongs to the main scene. Refresh the
    // reef only when its exact colours, tide, snow, habitat or marker change.
    const moss=light(seasonal(0x8cbd59,0x61a34d,0xcc9242,0x989277),0x416576),
      dark=light(seasonal(0x467751,0x2c6a40,0x995637,0x525e58),0x244453),
      tip=light(seasonal(0xcddd74,0xbad85f,0xf5c45d,0xb5b797),0x617f8b);
    const lightKey=panorama ? [day,far,shine,moss,dark,tip] : [minute,start,day];
    const key=[seed,lightKey,haze,level,plants,stock,snow,lite,panorama,festival?.kind].join('/');
    target.save();
    try {
      target.globalAlpha=1;target.imageSmoothingEnabled=false;
      if(panorama)target.clearRect(0,0,640,248);
      if(!cache.ctx||key!==cache.key){
        if(panorama && cache.ctx)c.clearRect(0,0,640,248);
        backdrop();
        if(panorama)reefWater();
        // One removable marker in open water, outside the reef and reflection pass.
        const charm=festival && festivalMini(festival,rect,light,ink);
        if(charm){
          const y=base+44;
          rect(579,y,11,1,shine);rect(580,y-2,9,2,ink);rect(581,y-3,7,2,edge);
          rect(584,y-10,1,7,ink);rect(583,y-10,3,1,foam);
          charm(582,y-9,5);
        }
        cache.key=key;
      }
      c=target;
      if(cache.ctx)c.drawImage(cache.layer,0,0);
      waves();
    } finally {target.restore();}

    function backdrop(){
      if(panorama){
        // Advance the original star, cloud and sea random streams without painting them.
        for(let i=0;i<96*2+5*9*2+(lite?280:630)*3;i++)rand();
      }else{
        const top=air(seasonal(0x71c3df,0x50afde,0x619dc8,0x86b2cf),0x101937,0x865981);
        const band=air(seasonal(0xcaf1eb,0xa8e8ee,0xf0d8ad,0xdbe7eb),0x354674,0xec8e82);
        const horizon=air(0xffe9bc,0x5f7791,0xffb076);
        for(let y=0;y<sea;y+=2)rect(0,y,640,2,css(y<72?mix(top,band,y/72):mix(band,horizon,(y-72)/26)));
        c.globalAlpha=(1-day)*(1-haze);
        for(let i=0;i<96;i++)rect(rand()*640,rand()*80,i%9?1:2,1,shine);
        c.globalAlpha=.46+haze*.4;
        const cloud=css(mix(horizon,band,.37));
        for(const [x,y,w] of [[-8,49,133],[76,72,94],[331,44,101],[514,61,159],[389,82,88]]){
          for(let i=0;i<9;i++){
            const u=rand(),h=2+floor(rand()*10*sin(u*Math.PI));
            oval(x+u*w,y-h*.6,w*.15,h,cloud);
          }
          rect(x-8,y,w+23,2,cloud);rect(x+21,y+5,w*.65,1,cloud);
        }
        c.globalAlpha=1;
        for(let x=0;x<640;x++){
          const h=round(Math.max(0,3+4*sin(x*.037)+3*cos(x*.063)+sin(x*.23)+sin(x*.81)));
          rect(x,sea-h,1,h,css(mix(horizon,near,.31)));
        }
        for(let y=sea;y<248;y++)rect(0,y,640,1,css(mix(far,near,((y-sea)/150)**.7)));
        rect(0,sea,640,1,shine);
        c.globalAlpha=.23;
        for(let i=0;i<(lite?280:630);i++)rect(rand()*640,sea+rand()*150,2+rand()*15,1,i%3?shine:ink);
        c.globalAlpha=1;
      }
      shore.fill(0);
      // A fixed, uneven reef platform. Each column has its own flood height.
      const wet=light(0x456a69), sand=light(0xad9870,0x364763), gravel=light(0x857e65),
        shallows=light(0x319e99,0x194963), pool=light(0x166572,0x0e2941), aqua=light(0x6bceaf,0x35647b);
      const pools=[[306,169,52,10],[406,153,28,6],[192,178,32,7],[366,193,36,6],[123,155,17,4]];
      for(let x=65;x<=565;x++){
        const u=(x-315)/250, f=sqrt(1-u*u), rough=3*sin(x*.09)+1.7*cos(x*.19)+sin(x*.53)+rand()*2;
        const y=round(125+f*(89-level*.84)+rough-20*u*u);
        const back=round(145-28*f+rough*.45);
        if(y<=back)continue;
        shore[x]=y;
        rect(x,back,1,y-back+10,shallows);rect(x,back,1,y-back+4,pool);
        rect(x,back,1,y-back,wet);rect(x,back,1,Math.max(0,y-back-5),gravel);
        rect(x,back,1,Math.max(0,y-back-10-sin(x*.071)*4),sand);
      }
      function exposed(x,y){return shore[round(x)]>y;}
      for(let i=0;i<1050;i++){
        const x=85+rand()*455,y=133+rand()*80;
        if(exposed(x,y+2))rect(x,y,1+rand()*4,1,[rim,gravel,wet,edge][i%4]);
      }
      for(const [cx,cy,w,h] of pools){
        for(let i=-w;i<=w;i++){
          const x=cx+i, r=round(h*sqrt(1-(i/w)**2)*(1+.13*sin(x*.36)));
          const y=cy+round(1.4*sin(x*.14))-r;
          for(const [dy,len,col] of [[-2,2*r+5,rim],[-1,2*r+2,shadow],[1,2*r-1,pool],[4,2*r-4,shallows],[2*r-2,2,aqua]]){
            const n=Math.min(len,shore[x]-y-dy);
            if(n>0)rect(x,y+dy,1,n,col);
          }
          if(i%13===0&&r>=4&&exposed(x,cy+2))rect(x,cy+sin(x)*2,5,1,shine);
        }
      }
      // Fractured basalt. Faces and fissures follow the same tilted column.
      function crag(x,y,w,b,lean,patch=9){
        state=seed^Math.imul(x,0x9e3779b9);
        const h=b-y, green=plants>=patch, cap=snow>0&&y<116;
        const slope=rand()*.52-.18, topWidth=.26+.44*rand(), tilt=rand()*.38-.19;
        for(let j=0;j<h;j++){
          const t=j/h, mid=x+lean*t, spread=w*(topWidth+(1-topWidth)*t+sin(x+j*.08)*.06);
          const l=round(mid-spread+1.6*sin(j*.32+x)+rand()),r=round(mid+spread+sin(j*.43)+rand());
          const a=round(mid-spread*(.3+tilt*2)+sin(j*.16)*2),d=round(mid+spread*slope+sin(j*.18+x)*2);
          const v=y+j;
          rect(l,v,r-l+1,1,ink);
          if(j===0||j===h-1)continue;
          rect(l+1,v,r-l-2,1,j>h-5?ink:shadow);
          rect(l+1,v,Math.max(1,d-l),1,j>h-7?shadow:stone);
          rect(l+1,v,Math.max(1,a-l),1,j>h-6?stone:face);
          if(j<h*.7)rect(l+1,v,1+floor(rand()*2),1,rim);
          if(j<4)rect(l+1,v,r-l-2,1,j===1?edge:rim);
          if(j>5&&j<h-4&&(j+x)%17===0)rect(a,v,round(w*.38),1,shadow);
          if(j>h*.2&&j<h*.85)rect(mid+spread*.44+sin(j*.23),v,1,1,ink);
        }
        state=seed^Math.imul(x,0x85ebca6b);
        for(let i=0;i<w*.47;i++){
          const v=y+rand()*64+5,t=(v-y)/h,u=x+lean*t+(rand()-.5)*w*.6;
          const width=1+rand()*w*.18;if(v<b-3)rect(u,v,width,1,i%3?shadow:face);
        }
        for(let i=-floor(w*topWidth);i<=w*topWidth;i++){
          state=seed^Math.imul(x*100+i,0x45d9f3b);
          const v=y+round(sin(i*.28)+rand()-abs(tilt*i));
          rect(x+i,v-1,1,y-v+4,i<0?rim:face);rect(x+i,v-1,1,1,edge);
          if(green){
            rect(x+i,v-2,1,7+rand()*8,dark);rect(x+i,v-3,1,5+rand()*4,moss);
            rect(x+i,v-3,1,1,tip);
            if(i%4===0)line(x+i,v-2,x+i+2,v-4-rand()*6,i%3?moss:tip);
          }
          if(cap&&snow>.19*sin(i*.34)+.16){
            rect(x+i,v-2-snow*3,1,5+snow*4+rand()*2,frost);
            rect(x+i,v-2-snow*3,1,3+snow*3,ice);
          }
        }
      }

      for(const [x,y,w,dy,lean,p] of [
        [85,108,14,-9,-5],[117,91,13,-8,3],[140,113,19,-5,-3],
        [187,79,38,-3,-21,5],[218,55,22,-4,-9],[248,43,31,-6,-14,1],
        [280,61,38,-3,14,3],[312,85,33,-4,19],[343,94,38,-4,20,4],
        [381,110,23,-2,9],[452,71,15,-6,-4],[480,58,25,-5,10,7],[506,97,17,-3,3],
        [540,115,14,0,6],[161,108,36,-3,-13],[201,103,37,2,-11,6],
        [239,82,29,4,-12,2],[271,112,33,1,15],[304,119,27,3,-3],
        [355,119,21,0,4],[426,112,19,0,-5],[466,99,23,2,-3],[496,120,19,3,4]
      ]){
        const b=base+dy;if(b-y<6)continue;
        crag(x,y,w,b,lean,p);
        for(let i=-w;i<=w;i++)shore[x+lean+i]=Math.max(shore[x+lean+i],b);
      }
      state=seed^434;
      for(let i=0;i<85;i++){
        const x=round(90+rand()*445),y=round(151+rand()*58),w=2+floor(rand()*7);
        if(!exposed(x,y+2)||pools.some(([a,b,r,h])=>((x-a)/r)**2+((y-b)/h)**2<1))continue;
        oval(x,y,w,2,shadow);oval(x-1,y-2,w-1,2,stone);rect(x-w+2,y-3,w,1,rim);
      }
      for(const [i,[x,y]] of [[240,172],[400,181],[154,160],[322,193],[459,158],[273,201],[352,156]].entries()){
        if(i>=plants||!exposed(x,y+1))continue;
        for(let j=-6;j<=6;j++){
          const h=5+floor(rand()*10);
          for(let k=0;k<h;k++)rect(x+j+j*k*.05+sin(k*.6),y-k,2,1,k===h-1?tip:j%2?dark:moss);
        }
      }
      const shell=light(0xffe6b4,0x8291ad),red=light(0xeb5933,0x9b4850);
      for(const [i,[x,y]] of [[357,166],[219,161],[298,189],[433,171],[175,190]].entries()){
        if(i>=stock||!exposed(x,y+6)||!exposed(x-7,y+5)||!exposed(x+7,y+5))continue;
        if(i===0){
          oval(x,y+3,8,1,shadow);
          for(const s of [-1,1]){
            for(let k=0;k<3;k++)line(x+3*s,y-1+k,x+(8-k)*s,y+k*2,red);
            rect(x+6*s-1,y-5,4,3,red);rect(x+6*s,y-6,1,1,shell);
            rect(x+2*s,y-4,1,2,ink);
          }
          oval(x,y,5,2,red);rect(x-3,y-2,5,1,edge);
        }else for(let j=0;j<3;j++){
          const u=x+j*6,v=y+j%2*3;
          oval(u,v,3,2,ink);rect(u-2,v-1,4,2,shell);rect(u,v-2,1,3,rim);
        }
      }
    }
    // Cached beneath the opaque reef. All coordinates remain in the original 640 x 248 space.
    function reefWater(){
      c.save();
      c.globalCompositeOperation='destination-over';
      c.imageSmoothingEnabled=false;
      // One reusable crop avoids a full canvas self-copy for every reflection strip.
      if(!cache.mirror){
        const mirror=typeof OffscreenCanvas==='function'?new OffscreenCanvas(512,192):canvas.ownerDocument?.createElement('canvas');
        if(mirror){mirror.width=512;mirror.height=192;cache.mirror=mirror.getContext('2d');}
      }
      const mirror=cache.mirror;
      if(mirror){
        mirror.clearRect(0,0,512,192);
        mirror.drawImage(c.canvas,60,32,512,192,0,0,512,192);
      }
      const stride=lite?6:3;
      // Reflect each local shoreline segment, breaking it into progressively fainter ripples.
      c.save();
      c.scale(1,-1);
      for(let x=60;x<570;x+=stride){
        const y=shore[x];if(!y)continue;
        const depth=Math.min(26,246-y,round(21+4*sin(x*.13)+2*cos(x*.37)));
        for(let k=0;k<depth;k+=6){
          const h=Math.min(5,depth-k), dx=round(sin(k*1.4+x*.042)*(1+k*.14));
          c.globalAlpha=.46*(1-k/depth);
          c.drawImage(mirror?.canvas||c.canvas,x-(mirror?60:0),y-1-3*k-h*3-(mirror?32:0),
            stride,h*3,x+dx,-y-k-h,stride,h);
        }
      }
      c.restore();
      // Expand the wet footprint with elliptical kernels. Gaps between stacks flood naturally.
      const teal=light(0x319e99,0x194963), deep=light(0x166572,0x0e2941);
      for(const [radius,height,opacity,color] of [[5,5,.48,deep],[12,11,.38,teal],
          [21,16,.25,teal],[30,21,.16,css(far)],[41,24,.06,css(far)]]){
        const kernel=new Int16Array(radius*2+1);
        for(let i=-radius;i<=radius;i++)kernel[i+radius]=round(height*sqrt(1-(i/radius)**2));
        c.globalAlpha=opacity;c.fillStyle=color;
        for(let x=60-radius;x<=570+radius;x++){
          let bottom=0,top=248;
          for(let i=-radius;i<=radius;i++){
            const y=shore[x+i];if(!y)continue;
            const reach=kernel[i+radius];
            bottom=Math.max(bottom,y+reach);
            top=Math.min(top,Math.min(y,134)-round(reach*.55));
          }
          if(!bottom)continue;
          const ripple=round(1.5*sin(x*.17+height)+sin(x*.57));
          top=Math.max(115,top+ripple,118+round(2*sin(x*.08)+sin(x*.33)));
          bottom=Math.min(247,bottom+ripple);
          if(bottom>top)c.fillRect(x,top,1,bottom-top);
        }
      }
      c.restore();
    }
    function waves(){
      if(!panorama){
        state=seed^5312;
        c.globalAlpha=.49;
        for(let i=0;i<(lite?85:235);i++){
          const y=round(sea+rand()*148),x=round(rand()*640+sin(phase*.76+i)*(3+surf*5));
          const width=2+rand()*((y-sea)*.095+3);
          if(shore[x]>=y-5||shore[x+12]>=y-5)continue;
          rect(x,y,width,1,i%4?shine:ink);
        }
        c.globalAlpha=1;
      }else{
        state=seed^5312;
        for(let i=0;i<(lite?48:115);i++){
          const x=round(65+rand()*495), y=shore[x], d=rand();
          if(!y)continue;
          c.globalAlpha=.38*(1-d*.8);
          rect(x+sin(phase*.76+i)*4,y+8+d*17,2+rand()*10,1,i%4?shine:ink);
        }
        c.globalAlpha=1;
      }
      const step=lite?5:3;
      for(let x=50;x<580;x+=step){
        const y=shore[x];if(!y)continue;
        const wave=sin(phase*1.4+x*.073)+.5*sin(x*.27-phase*.83);
        const v=y+3+round(wave*(1+surf));
        rect(x,v,step+1,wave>.7?2:1,wave>-.45?foam:shine);
        if(wave>.18)rect(x-2,v+4,step,1,shine);
        if(wave<-.65){
          const h=(-wave-.65)*(4+11*surf);
          rect(x,y-h,step,round(h)+2,foam);
          rect(x+2,y-h*1.5-2,2,1,foam);
        }
      }
    }
  };
})();
