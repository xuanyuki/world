// Plan once from the observed day opening. These are local illustrations of the
// day's accounts, never new trips, clinic visits, repairs or transfers of stock.
function planEastLife({row:r,seed=0,hour,weather,climate,services,trip,festival,tide}){
  if(!r || r.length<26 || !Number.isSafeInteger(r[0]) || r[0]%4)return null;
  const k=r[0], season=Math.floor(k/360)%4, actors=[], windows=[];
  let state=(seed^Math.imul(k/4+1,0x9e3779b9)^0x965c5721)>>>0;
  function random(){
    state=(state+0x6d2b79f5)>>>0;
    let a=Math.imul(state^(state>>>15),state|1);
    a^=a+Math.imul(a^(a>>>7),a|61);
    return ((a^(a>>>14))>>>0)/4294967296;
  }
  const pick=list=>list[Math.floor(random()*list.length)];
  const {wind,gust,hail,rate,snow=0,t:temp,storm}=climate||{};
  const danger=r[25]>0 || storm || hail>0 || !(wind>=0 && wind<10 && gust>=0 && gust<13 &&
    rate>=0 && rate<5 && [0,1,2,3,4,5,6,7,8,9,15,16,18,22,23].includes(weather));
  const sheltered=!danger && (wind>=8 || gust>=10.8 || rate>=2.5 || weather===3);
  const night=!(hour>=6 && hour<18), late=hour>=22 || hour<5;
  const wet=rate>0 && ![4,18].includes(weather);
  const cold=temp<4 || snow>.2;
  const [,care,market,annex,seen]=services||[];
  const traveler=trip && (trip[1]===1 || trip[2]===1);
  const localCare=seen-(trip?.[2]===1 && trip[4]===2?1:0);
  const residents=Math.max(0,r[9]-(traveler?1:0));
  const capacity=Math.min(residents,9,Math.ceil(r[9]/2)+(random()<.6?1:0)-(traveler?1:0));
  const result=summary=>({k,summary,actors,windows,wet,cold});
  // Use only occupied, intact plots. These are the exact doors and windows
  // from landscape(), in construction order, including the staggered street.
  const doors=[[],[],[]];
  for(let i=0;i<Math.min(r[9],r[10]-r[11]);i++){
    const j=i%3, x=201+36*[2,4,6,1,3,5,0,7][Math.floor(i/3)]-(j===1?14:0), y=120+j*21;
    doors[j].push([x+4,y+1]);
    if((danger||night) && windows.length<4 && (i===0 || random()<.32)){
      const b=Math.round((24+2*j)*.36);
      windows.push({x:x+b+3,y:y-10-j+4,t:random()*9,shade:random()<.5});
    }
  }
  if(!residents)return result(traveler?"镇民乘船往来":"街巷安静");
  if(danger)return result((weather===3||weather===29?"雾中留守":"居民在屋内避险")+(seen>0?" · 室内接诊":""));
  const jobs=[];
  // Every route has a dedicated stretch of pavement. Cross the river on
  // the bridge, leave the west pier (x=229..246) to the ferry at all tides.
  function walk(task,points,face=1){
    let length=0;
    const path=points.map(([x,y],i)=>{
      if(i)length+=Math.hypot(x-points[i-1][0],y-points[i-1][1]);
      return [x,y,length];
    });
    const start=.3+random()*4.5, end=39.7-random()*4.4;
    const speed=8+random()*2.5;
    const duration=Math.min(13,Math.max(1.2,length/speed+.5));
    const stoop=["sow","harvest","sort","sweep","hoe","rope","haul"].includes(task);
    return {task,path,face,length,start,end,duration,stoop,offset:random()*8,coat:Math.floor(random()*5)};
  }
  function job(weight,label,...group){
    jobs.push({label,group,rank:weight+random()*2});
  }
  const choose=(j,min,max)=>pick(doors[j].filter(([x])=>x>=min && x<=max));
  const pair=(a,b,festival)=>{
    const x=Math.round((a[0]+b[0])/2), y=a[1];
    const task=festival?"gift":"greet";
    job(festival?7:1.4,festival?"邻里送节礼":"街坊叙谈",
      walk(task,[a,[x-6,y]]),walk(task,[b,[x+6,y]],-1));
  };
  const festivalVisit=festival && !sheltered && !wet && festival.kind!=="qingming";
  const left=choose(1,250,303), right=choose(1,320,372);
  if(left && right && !late && !sheltered && (!night || festivalVisit))pair(left,right,festivalVisit);
  if(!sheltered && care>0 && localCare>0 && !late){
    const home=choose(0,380,465);
    if(home)job(6,"门诊接应",
      walk("care",[[501,116],[501,122],[499,122]],-1),
      walk("patient",[home,[home[0],122],[481,122],[489,123]]));
    else job(5,"门诊值守",walk("care",[[501,116],[501,122],[495,122]],-1));
  }
  if(night){
    if(!sheltered && (!late || random()<.24))
      job(1,"提灯巡港",walk("lantern",[[504,177],[482,177],[477,173],[468,173]],-1));
  }else{
    // Bridge, spur to the grain annex and fish shed, or western field edge.
    const west=choose(1,190,235);
    const bridge=west?[west,[183,142],[183,137]]:[[174,177],[196,177],[196,142],[183,142],[183,137]];
    const westWork=[];
    if(market<0)westWork.push(["check","查勘鱼市棚",[[151,137],[151,123],[156,123]],5]);
    if(annex<0)westWork.push(["check","查勘粮仓附楼",[[139,137],[139,123],[127,123]],5]);
    if(!westWork.length){
      if(market>0 && r[14]>0 && r[24]>0)
        westWork.push(["sort","鱼市分拣",[[151,137],[151,123],[158,123]],3]);
      if(annex>0 && r[12]>45*r[10])
        westWork.push(["grain","粮仓盘点",[[139,137],[139,123],[127,123]],3]);
      if(!westWork.length || random()<.32)
        westWork.push(["watch","桥头看水位",[[165,137]],1.6]);
    }
    if(!sheltered){
      const [task,label,spur,weight]=pick(westWork);
      job(weight,label,walk(task,bridge.concat(spur),task==="sort"?1:-1));
    }
    // The clinic gate is above this path. Never lead a patient through a
    // damaged building. A surveyor checks the cordon from the lane instead.
    const east=choose(1,380,446);
    const path=east?[east,[485,142],[485,138]]:[[501,177],[482,177],[482,153],[485,142],[485,138]];
    if(care<0)job(6,"查勘诊室",walk("check",path.concat([[481,135],[481,124],[493,123]])));
    else if(snow>.3)job(3.8,"清扫积雪",walk("sweep",path.concat([[486,138]])));
    else if(!sheltered){
      const [task,label]=season===3 || temp<1?["check","检查田埂"]:
        wet?["check","察看田沟"]:season===2 && r[13]>0?["harvest","梯田收割"]:
        season===0?["sow","田间补种"]:["hoe","田间锄草"];
      job(2.8,label,walk(task,path.concat([[504+Math.floor(random()*23),138]])));
    }
    // Vacant and damaged houses never dispatch residents. A public works
    // helper can check the exterior from the side of the affected street.
    if(r[11] || r[21] || r[22]>0){
      const i=r[10]-r[11]-(r[11]?0:1), j=i%3;
      const x=205+36*[2,4,6,1,3,5,0,7][Math.floor(i/3)]-(j===1?14:0), y=121+21*j;
      const source=choose(j,x-40,x-10) || choose(j,x+10,x+40);
      if(source && j===0 && Math.max(source[0],x)<370)
        job(4,r[11]?"查勘受损房":"验看房屋",walk("check",[source,[source[0],y+1],[x,y+1]],Math.sign(x-source[0])));
    }
    const stock=r[12]>0, cargo=r[14]>0 && r[23]>0;
    // Only use the west warehouse if the bridge worker has a separate door.
    if((west || sheltered) && (stock || r[20] || r[21] || r[22] || r[11])){
      const timber=r[20] || r[21] || r[22] || r[11];
      job(timber?3.5:1,timber?"搬运木料":"搬运粮袋",
        walk(timber?"wood":"grain",[[174,177],[199,177],[208,172]]));
    }
    if(!sheltered && (r[23] || r[24])){
      const x=247+(r[24]-1)*22+22;
      const stall=r[24] && choose(2,x+5,Math.min(x+110,409));
      const pier=choose(2,420,460);
      if(stall && (!r[23] || random()<.45)){
        // Stalls can occupy almost the entire street. Approach the last
        // awning from the right, stopping before its outermost stripe.
        job(2,"集市选购",walk("shop",[stall,[stall[0],173],[x,173]],-1));
      }else if(r[23] && pier){
        const high=tide>=70;
        job(2,cargo?"码头收鱼":high?"复查缆绳":"码头看潮",
          walk(cargo?"haul":high?"rope":"watch",[pier,[434,171],[434,high?202:211]],-1));
      }
    }
    if(!jobs.length)job(1,"仓前值守",walk("watch",[[504,177],[480,177],[474,173]],-1));
  }
  const limit=Math.min(capacity,sheltered?2:night?festivalVisit?4:2:9), labels=[];
  jobs.sort((a,b)=>b.rank-a.rank);
  for(const job of jobs){
    if(actors.length+job.group.length>limit)continue;
    actors.push(...job.group);
    labels.push(job.label);
  }
  return result(labels.slice(0,3).join(" · ") || (night?"闭户休息":"居民留在屋内"));
}

const paintEastTown = (() => {
  const backgrounds = new WeakMap();
  const W=640,H=248, round=Math.round, sin=Math.sin;
  const clamp=x=>Math.max(0,Math.min(1,x));
  const smooth=x=>clamp(x)**2*(3-2*clamp(x));
  const haze=[0,.08,.41,.4,.49,.23,.48,.36,.48,.57,.66,.75,.65,.83,.69,.12,.57,.56,.59,.66,.72,.55,.17,.27,.29,.27,.83,.61,.88,.53,.79,.8,.77,.76,.85];
  function mix(a,b,f){
    const g=1-f;
    return (round((a>>16)*g+(b>>16)*f)<<16)|(round((a>>8&255)*g+(b>>8&255)*f)<<8)|round((a&255)*g+(b&255)*f);
  }
  const rgba=col=>(0xff000000|(col&255)<<16|(col&65280)|col>>16)>>>0;
  const channelX=y=>round(201-(y-105)*.87+sin(y*.124)*13);
  const channelWidth=y=>round(3+(y-105)*.24);
  const mouth=(x,y)=>Math.abs(x-127+(y-179)*.95)<21+(y-179)*.62;
  // Build a small visibility map from the finished landscape. A roof, an
  // occupied plot, reeds and the bridge all hide different parts of the bed.
  // No canvas readback, and none of the animation clocks enter the cache key.
  function riverBed(pixels,shore,river,foam,water,seed,stoneColor,capColor){
    const stone=rgba(stoneColor),cap=rgba(capColor);
    const visible=new Uint8Array(160*116),left=[],right=[],mid=[],radius=[],travel=[];
    const solid=rgba(river),crest=rgba(foam);
    const bank=rgba(mix(river,water,.53)),shelf=rgba(mix(river,water,.27));
    const pool=rgba(mix(river,water,.13)),sun=rgba(mix(river,foam,.09));
    for(let y=105;y<=220;y++){
      const lower=y>=179, x0=lower?127-(y-179)*.95:channelX(y)-.5;
      const a=lower?21+(y-179)*.62:channelWidth(y);
      let lo=216,hi=62;
      for(let x=Math.max(62,Math.ceil(x0-a));x<=(lower?Math.min(153,x0+a):x0+a);x++){
        const i=y*W+x,depth=lower?y-shore[x]:-1;
        if(lower?(!mouth(x,y)||depth>8||pixels[i]===stone||pixels[i]===cap):(pixels[i]!==solid && pixels[i]!==crest))continue;
        visible[(y-105)*160+x-62]=depth<0?9:9-depth;
        lo=Math.min(lo,x);hi=Math.max(hi,x);
        if(depth>=0)continue;
        // Erase the former long white dashes. Leave dark shallows and
        // a soft ribbon of reflected sky underneath the moving highlights.
        const edge=a-Math.abs(x-x0),under=y>=140&&y<=142;
        pixels[i]=edge<1.3||under?bank:edge<2.5?shelf:
          x<x0-a*.34?pool:x>x0+a*.26&&x<x0+a*.59?sun:solid;
      }
      left[y]=lo<=hi && y<179?lo:x0-a;
      right[y]=lo<=hi && y<179?hi:x0+a;
    }
    // The distance table keeps the current from racing sideways on bends.
    // Smooth through the covered bridge and the change to the tidal delta.
    const average=(arr,y)=>(arr[y]*3+2*(arr[y-1]??arr[y])+2*(arr[y+1]??arr[y])+
      (arr[y-2]??arr[y])+(arr[y+2]??arr[y]))/9;
    for(let y=105;y<=220;y++){
      const l=average(left,y),r=average(right,y);
      mid[y]=(l+r)/2;radius[y]=Math.max(1,(r-l)/2);
      const d=y===105?0:Math.hypot(1,mid[y]-mid[y-1]);
      travel[y]=(travel[y-1]||0)+d*(.78+.38*clamp(radius[y]/24));
    }
    let state=(seed^0xb75911)>>>0;
    const next=()=>((state=(Math.imul(1664525,state)+1013904223)>>>0)/4294967296);
    const threads=[];
    for(let i=0;i<29;i++){
      // Interleave the first 17, so phones keep the whole watercourse.
      const offset=i<17?(i+next()*.64)/17:(i-17+next()*.68)/12;
      const lane=(next()-.5)*1.56;
      threads.push({offset,lane,speed:(8+next()*2.7)*(1-.22*Math.abs(lane)),
        length:1+next()*2.7,beat:next()*6.28});
    }
    const css=col=>'#'+col.toString(16).padStart(6,'0');
    return {visible,mid,radius,travel,threads,shore,
      gleam:css(foam),ripple:css(mix(river,foam,.61)),shade:css(mix(water,river,.15))};
  }
  function paintRiver(c,flow,time,lite,rain){
    const {visible,mid,radius,travel,threads,shore,gleam,ripple,shade}=flow;
    const opacity=c.globalAlpha,wet=clamp((rain||0)/5);
    // Clip the short horizontal glints one run at a time. The last eight
    // rows fade into the sea beyond each column's own tidal waterline.
    function dash(x,y,w,color,alpha){
      x=round(x);y=round(y);
      if(y<105||y>220||x<62||x+w>222||alpha<.03)return;
      const row=(y-105)*160-62;
      let start=-1;
      for(let k=x;k<=x+w;k++){
        if(k<x+w && visible[row+k]){
          if(start<0)start=k;
        }else if(start>=0){
          c.globalAlpha=opacity*alpha*visible[row+((start+k)>>1)]/9;
          c.fillStyle=color;c.fillRect(start,y,k-start,1);start=-1;
        }
      }
    }
    const end=travel[220];
    for(let i=0;i<(lite?17:threads.length);i++){
      const p=threads[i],d=(p.offset*end+time*p.speed)%end;
      let lo=105,hi=220;
      while(hi-lo>1){const m=(lo+hi)>>1;if(travel[m]<d)lo=m;else hi=m}
      const f=(d-travel[lo])/(travel[hi]-travel[lo]);
      const y=lo+f,wide=radius[lo]+(radius[hi]-radius[lo])*f;
      const u=p.lane+.095*sin(p.beat+d*.12);
      let x=mid[lo]+(mid[hi]-mid[lo])*f+u*wide;
      // Deflect around the two exposed pilings, then merge into the bend.
      if(y>136 && y<149){
        const pier=u<0?152.5:161.5, gap=x-pier;
        x+=Math.sign(gap)*Math.max(0,3.6-Math.abs(gap))*smooth(1-Math.abs(y-141)/7);
      }
      const wave=sin(p.beat+time*1.55),bright=i%3===0;
      const power=(.72+.18*wave+.09*wet)*smooth((y-105)/3);
      const w=round(1+p.length*(.44+Math.min(1.25,wide/19))+.5*wave);
      const l=round(x-w*.5);
      dash(l,y,w,bright?gleam:ripple,power);
      if(w>2 || bright)dash(l+1,y+1,Math.max(1,w-1),shade,power*.53);
      if(bright && w>2)dash(l+w+1,y-1,1,gleam,power*.91);
      if(!lite && w>=4)dash(l-2,y+1,2,ripple,power*.82);
    }
    for(const pier of [152,161]){
      for(let j=0;j<2;j++){
        const t=(time*.84+pier*.32+j*.5)%1,dy=6*t,x=pier-dy*.24;
        dash(x-1-dy*.46,142+dy,2,ripple,.92*(1-t));
        dash(x+2+dy*.46,142+dy,2,gleam,.91*(1-t));
      }
    }
    // The current fans out over salt water. These broken arcs follow the
    // actual shoreline, under the fleet, never across the harbour wall.
    for(let i=0;i<(lite?4:7);i++){
      const t=(time*.39+i*.381)%1;
      const x=round(119+(i%4-1.5)*(8+4*t)-5*t),y=shore[x]-3+t*10;
      const a=.78*sin(t*Math.PI);
      dash(x-3,y,3,gleam,a);dash(x,y+1,3+round(t*3),ripple,a);
      if(!lite)dash(x+5,y,2,gleam,a*.69);
    }
    c.globalAlpha=opacity;
  }
  function landscape(c,r,seed,season,blend,hour,grey,snow,sea,orbX,glow,panorama,festival,eclipseDay){
    const image=c.createImageData(W,H), pixels=new Uint32Array(image.data.buffer);
    let state=seed^0x3165;
    const rnd=n=>Math.floor(((state=(Math.imul(1664525,state)+1013904223)>>>0)/4294967296)*n);
    const sun=sin((hour-6)*Math.PI/12),daylight=smooth((sun+.25)*1.96),day=eclipseDay??daylight,dusk=smooth(1-Math.abs(sun)*2.35);
    const seasonColor=(...a)=>mix(a[season],a[(season+(blend<0?3:1))%4],smooth(Math.abs(blend)));
    const light=(a,b=0x142740)=>mix(b,a,.12+.88*day*(1-grey*.28));
    const air=(a,b,d)=>mix(mix(mix(b,a,day),d,dusk),mix(0x354566,0x93a7b2,day),grey);
    // Opaque RGBA8 scanlines, written once per change in the landscape.
    function box(x,y,w,h,col){
      x=round(x);y=round(y);
      const l=Math.max(0,x),end=Math.min(W,x+round(w)),bottom=Math.min(H,y+round(h));
      if(l>=end)return;
      const rgba=0xff000000|(col&255)<<16|(col&65280)|col>>16;
      for(let j=Math.max(0,y);j<bottom;j++) pixels.fill(rgba,j*W+l,j*W+end);
    }
    function oval(x,y,a,b,col){
      for(let j=-b;j<=b;j++){
        const dx=round(a*Math.sqrt(1-j*j/(b*b+.4)));
        box(x-dx,y+j,dx*2+1,1,col);
      }
    }
    const top=air(seasonColor(0x71c3df,0x50afde,0x619dc8,0x86b2cf),0x101937,0x865981);
    const orb=mix(day>.5?0xfff9c4:0xf4efdd,0x6b93ab,grey);
    const mist=air(0xfff3ce,0x506185,0xffbc7b),white=light(0xfff6db,0x647da1);
    for(let y=0;y<110;y+=3)box(0,y,W,3,mix(top,mist,clamp(y/94)));
    // Stars must never shift clouds or terrain when the sun crosses the horizon.
    if(!panorama&&daylight<.4){
      const saved=state;
      for(let i=0;i<90;i++)box(rnd(W),rnd(73),1,1,mix(top,0xfffadc,.65*(1-grey)));
      state=saved;
    }
    for(let i=0;i<13;i++){
      const x=rnd(W),y=10+rnd(64),col=mix(mix(top,mist,y/94),white,.48);
      box(x-32,y,67,2,col);
      for(let k=0;k<5;k++){const b=2+rnd(6);oval(x+k*9-20,y-b+1,8+rnd(9),b,col)}
    }
    // Keep the original random sequence for the town and the snowy peaks.
    if(panorama)pixels.fill(0);
    function profile(points,x){
      let i=2;while(points[i]<x)i+=2;
      return points[i-1]+(points[i+1]-points[i-1])*(x-points[i-2])/(points[i]-points[i-2]);
    }
    const skyline=new Int16Array(W);
    const ridge=[0,67,40,50,63,59,112,23,128,41,143,36,179,69,211,81,255,57,302,84,343,71,375,78,430,46,463,68,484,58,543,86,593,65,640,76];
    const near=[0,80,45,73,127,88,179,101,213,107,281,89,375,103,445,87,511,102,600,80,640,92];
    const rock=air(0x7596a2,0x233553,0x946375),litRock=mix(rock,mist,.37),ice=light(0xf3fcff,0x637ca0);
    const meadow=light(mix(seasonColor(0xa5c966,0x86b854,0xd5a64c,0xa6ab88),0xe3eff5,snow));
    const turf=mix(meadow,light(0x275a50),.36),bank=light(0x65584a),ink=light(0x303745,0x080f23);
    const river=light(0x62c2c3,0x234b70),foam=light(0xcbf5e5,0x516e91);
    for(let x=0;x<W;x++){
      const y=round(profile(ridge,x)+sin(x*.31)*1.6+rnd(3)),n=round(profile(near,x)+sin(x*.19)*2+rnd(4));
      const far=round(60+sin(x*.041)*10+sin(x*.133)*4+rnd(3));
      skyline[x]=Math.min(y,far);
      box(x,far,1,panorama?110:80,mix(rock,mist,.58));
      const shade=profile(ridge,Math.max(0,x-1))<profile(ridge,x);
      box(x,y,1,89,shade?rock:litRock);
      const cap=46+snow*17+sin(x*.24)*4+rnd(6);
      if(y<cap)box(x,y,1,cap-y,shade?mix(ice,rock,.45):ice);
      if(x%4===0)for(let j=0;j<2;j++){
        const v=y+rnd(24)+4;
        for(let k=0;k<8;k++)box(x+(shade?k:-k),v+k,2,2,mix(shade?rock:litRock,mist,.14));
      }
      box(x,n-9,1,57,mix(rock,light(0x346963),.55));
      box(x,n,1,65,turf);box(x,113+round(sin(x*.05)*3),1,86,meadow);
    }
    const pine=light(0x22594e),needle=mix(light(0x539268),ice,snow*.72);
    const leaf=light(seasonColor(0x76b752,0x429553,0xd56a32,0x697d6b));
    const crown=mix(light(seasonColor(0xc6df64,0x99c743,0xffbd44,0xb8b69a)),ice,snow);
    // The two ridges descend into low, asymmetric headlands.
    const slopes=[0,181,12,168,19,163,24,148,33,143,41,114,50,107,61,81,71,76,86,48,99,19,520,32,545,74,555,81,568,76,577,89,582,105,591,112,602,139,614,145,619,158,629,163,640,181];
    const cliff=x=>round(profile(slopes,x)+sin(x*.45)*1.6+sin(x*.97));
    function tree(x,y,h,conifer){
      if(panorama&&y<cliff(x)+6)return;
      box(x-1,y-h,2,h,bank);
      if(conifer){
        for(let z=0;z<3;z++)for(let v=0;v<h*.45;v++){
          const a=Math.floor(v*.52),b=y-h+z*round(h*.22)+v;
          box(x-a,b,a*2+1,1,pine);box(x-a,b,a+1,1,v<h*.22&&snow>.35?ice:needle);
        }
      }else{
        const a=round(h*.37),b=y-h+a;
        oval(x,b+1,a+1,a,mix(leaf,ink,.4));oval(x-2,b,a,a,leaf);oval(x+2,b-2,a-1,a-1,leaf);
        oval(x-2,b-3,a-1,a-2,crown);box(x-a,b+1,3,1,crown);
      }
    }
    // Preserve the original 32 pine, 30 broadleaf and 18 marsh plots. Always
    // sample their geometry, even when a plot is empty. Expansion plots use
    // a separate stream so a change in cover cannot move the river or beach.
    let growth=seed^0x5f291;
    const extra=n=>Math.floor(((growth=(Math.imul(1664525,growth)+1013904223)>>>0)/4294967296)*n);
    for(let j=0;j<3;j++)for(let i=0;i<40;i++){
      const x=(i*83+j*211+rnd(10))%640,y=round(profile(near,x))+j*6+4;
      const h=13+j*4+(i<32?rnd:extra)(10);
      if(i<r[1])tree(x,y,h,true);
    }
    for(let j=0;j<2;j++)for(let i=0;i<42;i++){
      const x=(i*79+j*43+rnd(21))%640,draw=i<30?rnd:extra;
      const y=111+j*9+draw(6),h=14+draw(9);
      if(i<r[2])tree(x,y,h,false);
    }
    for(let i=0;i<900;i++)box(rnd(W),121+rnd(65),1+rnd(5),1,i%4?turf:white);
    // Tributary, reed beds and terraced fields.
    for(let y=105;y<202;y++){
      const x=channelX(y),a=channelWidth(y);
      box(x-a-4,y,2*a+8,1,turf);box(x-a,y,2*a,1,river);box(x-a+rnd(a),y,1+rnd(a),1,y%3?river:foam);
    }
    for(let i=0;i<Math.max(18,r[3]);i++){
      const x=9+(i*31)%83,y=157+i*13%31,draw=i<18?rnd:extra;
      if(i<r[3])oval(x,y,10,3,turf);
      for(let j=0;j<8;j++){
        const h=3+draw(8),u=x+draw(15)-7;
        if(i>=r[3])continue;
        box(u,y-h,1,h,j%2?bank:crown);box(u,y-h,1,3,white);
      }
    }
    for(const [x,y,w] of [[panorama?54:4,125,panorama?14:64],[75,125,68],[panorama?46:38,141,panorama?86:94],[488,124,64],[560,126,panorama?21:77],[513,144,panorama?65:92]]){
      for(let j=0;j<13;j++){
        const u=x-(j>>1);box(u,y+j,w,1,j%4?mix(bank,meadow,.35):bank);
        for(let k=2;k<w;k+=5)box(u+k,y+j,3,1,j%4===0?bank:j%4===1?crown:leaf);
        if(snow>.25)box(u,y+j,w,1,mix(j%4?meadow:turf,ice,snow*.6));
      }
    }
    const wood=light(0x945b3c),sand=light(0xe6bd7e),path=mix(sand,ice,snow*.74),plank=light(0xd99856);
    function bridge(x,y,w){
      box(x,y,w,5,ink);box(x,y,w,3,plank);box(x,y-4,w,1,bank);
      for(let u=x;u<x+w;u+=9){box(u,y-5,2,12,wood);box(u,y-5,2,1,white)}
    }
    bridge(116,135,87);
    box(180,135,305,6,path);box(155,162,352,17,path);
    for(const x of [218,332,445])box(x,119,7,49,path);
    const lamp=day<.58?0xffc661:light(0x538898),tile=[0xc04c36,0x407585,0xb46338,0x48658a,0x963d38].map(v=>light(v));
    const charm=festival && festivalMini(festival,box,light,ink);
    function house(x,y,w,h,i,broken,occupied){
      const roof=tile[i%5],wall=i%3?white:light(0xf1bc71),a=y-h,b=round(w*.36);
      box(x+2,y+1,w+3,2,mix(turf,bank,.35));
      box(x-1,a,w+2,h+1,ink);box(x,a,w,h,wall);box(x+b,a,w-b,h,mix(wall,bank,.32));
      box(x+b,a,1,h,wood);box(x+2,y-7,4,7,bank);box(x+3,y-5,1,2,plank);
      for(let j=b+3;j<w-3;j+=6){box(x+j-1,a+3,5,6,bank);box(x+j,a+4,3,4,occupied?lamp:ink);box(x+j+1,a+4,1,4,wood)}
      box(x+w-6,a-10,3,9,bank);box(x+w-7,a-10,5,1,ink);
      for(let j=0;j<=7;j++){
        const u=x+round(b*.5)-j,v=x+round(b*.5)+j;
        box(u,a+j-7,2*j+1,1,wall);box(u-1,a+j-7,2,1,ink);
        box(v,a+j-7,w-b+j*.45,1,j===0||j===7?ink:j%3?roof:mix(roof,plank,.32));
        if(j<round(snow*6))box(v,a+j-7,w-b+j*.45,1,ice);
      }
      box(x+round(b*.5),a-3,2,2,wood);
      // The door ends at x+5. Leave the post and all window frames clear.
      if(charm&&!broken)charm(x+6,a+1,h-7);
      if(broken){
        box(x+w-10,a-6,7,6,ink);box(x+w-7,a-7,4,3,turf);
        for(let j=0;j<7;j++){box(x+1+j,y-8+j,2,1,wood);box(x+7-j,y-8+j,2,1,plank)}
        box(x+w-5,y-2,8,3,bank);box(x+w-3,y-3,4,1,roof);
      }
    }
    // Interleave plots across all three streets as households expand.
    for(let j=0;j<3;j++)for(let k=0;k<8;k++){
      const i=[6,3,0,4,1,5,2,7][k]*3+j,x=201+36*k+(j===1?-14:0),y=120+21*j;
      if(i<r[10])house(x,y,24+(i%3)*2,10+j,i,i>=r[10]-r[11],i<r[9]);
      else {box(x,y-3,23,1,wood);for(let z=0;z<24;z+=7)box(x+z,y-5,1,6,bank)}
    }
    // Warehouse district and a striped harbour light on the headland.
    for(const x of [156,486,527]){
      box(x,157,37,20,ink);box(x+1,158,35,17,wood);
      for(let j=2;j<36;j+=4)box(x+j,158,1,17,plank);
      for(let j=0;j<9;j++)box(x+6-j,150+j,25+j*2,1,j%3?tile[1]:ink);
      if(snow>.2)box(x+5,150,27,round(snow*4),ice);
      if(charm){charm(x+3,159,5);charm(x+29,159,5)}
      box(x+10,162,17,14,ink);box(x+12,164,13,12,bank);
      for(let j=0;j<12;j++){box(x+12+j,164+j,1,1,sand);box(x+23-j,164+j,1,1,sand)}
    }
    function beacon(){
      for(let j=0;j<41;j++){
        const a=5+Math.floor(j/10);box(591-a,131+j,2*a+1,1,ink);
        box(592-a,131+j,2*a-1,1,(j>>3)%2?tile[0]:white);box(588+a,131+j,3,1,(j>>3)%2?wood:light(0xa4bfc4));
      }
      box(583,129,17,3,ink);box(586,120,11,9,ink);box(587,122,9,6,light(0x538898));box(591,122,1,6,wood);
      for(let j=0;j<7;j++)box(591-j,114+j,1+2*j,1,tile[0]);
      box(591,110,1,5,ink);box(589,165,5,7,ink);
    }
    if(!panorama)beacon();
    for(let i=0;i<r[4];i++){
      const x=577+(i*37)%63,y=174+i*7%5;
      oval(x,y,9,4,turf);oval(x-2,y-2,5,2,meadow);
    }
    const water=light(0x3386a8,0x122c50),deep=light(0x245d87,0x0d1c39);
    const shore=new Int16Array(W);
    if(panorama){
      const strand=[0,163,12,166,22,178,38,183,52,193,72,196,92,189,154,184,566,184,583,191,600,188,617,180,630,168,640,162];
      const stone=mix(bank,rock,.55),sunlit=mix(stone,sand,.52);
      for(let x=0;x<W;x++){
        const d=Math.min(x,639-x),lip=cliff(x);
        const quay=x>=154&&x<=566;
        const y=quay?sea:round(profile(strand,x)+(sea-184)*smooth(d/65)+sin(x*.19)*2+sin(x*.54));
        shore[x]=y;
        // Trim the land before drawing the jetties, reflections and moving craft.
        for(let v=0;v<lip;v++)pixels[v*W+x]=0;
        for(let v=y;v<H;v++)pixels[v*W+x]=0;
        if(d<10||lip>=y)continue;
        if(lip>76){
          const foot=Math.min(y,lip+round((7+sin(x*.27)*3+d*.10)*smooth((lip-76)/23)));
          for(let v=lip;v<foot;v++){
            const seam=(x+Math.floor(v*.45)+round(2*sin(x*.3)))%11;
            box(x,v,1,1,v===lip?needle:v<lip+4?pine:seam<2?bank:seam<5?stone:sunlit);
          }
        }
        if(quay){
          box(x,179,1,y-179,bank);box(x,179,1,3,plank);
          if(x%12===0)box(x,181,1,y-181,ink);
        }else{
          const beach=Math.max(lip,Math.min(185+round(sin(x*.077)*4),y-5-round(sin(x*.22)*2)));
          for(let v=Math.max(lip,Math.min(179,beach));v<y;v++){
            box(x,v,1,1,mouth(x,v)?river:v<beach?meadow:rnd(16)?sand:plank);
          }
        }
        for(let j=0;j<8;j++){
          if(j>1&&sin(x*.13+j*4)<j*.19-.75)continue;
          box(x,y+j,1,1,j===0&&x%7<5?foam:quay?bank:river);
          image.data[(W*(y+j)+x)*4+3]=j===0?176:108-12*j;
        }
      }
      for(const [x,y,a] of [[12,168,5],[19,166,6],[27,175,7],[35,182,4],[610,177,7],[619,174,5],[626,168,6],[631,170,3]]){
        oval(x,y,a,2,bank);oval(x-1,y-1,a-2,2,stone);box(x-a+1,y-3,a,1,sunlit);box(x-a,y+2,a+2,1,foam);
      }
    }else{
      for(let y=sea;y<H;y+=3)box(0,y,W,3,mix(water,deep,(y-sea)/(H-sea)));
      for(let x=0;x<W;x++){
        const beach=x<92||x>545,edge=sea+round((beach?9:0)+sin(x*.044)*3+sin(x*.16)+rnd(2));
        const quay=x>=154&&x<=566;
        const y=quay?sea:Math.max(181,edge);
        shore[x]=y;
        if(quay)box(x,179,1,y-179,bank);
        else for(let v=179;v<y;v++){
          const dune=v<185+sin(x*.077)*4+sin(x*.19)*2;
          box(x,v,1,1,mouth(x,v)?river:dune?(rnd(8)?meadow:turf):rnd(18)?sand:plank);
        }
        if(quay){box(x,179,1,3,plank);if(x%12===0)box(x,181,1,y-181,ink)}
        box(x,y,1,round(9+sin(x*.08)*2+rnd(3)),river);
        if(x<84||x>145)box(x,y,1,rnd(3),foam);
      }
      for(let i=0;i<24;i++){
        const x=i%2?rnd(80):573+rnd(66),y=sea+4+rnd(8),a=2+rnd(5);
        oval(x,y,a,2,bank);box(x-a+1,y-2,a,1,path);
      }
      for(let i=0;i<410;i++){
        const x=rnd(W),y=sea+15+rnd(62);
        box(x,y,2+rnd(11),1,Math.abs(x-orbX)<rnd(38)?mix(water,orb,.52*glow):i%3?water:mix(water,foam,.31));
      }
    }
    if(panorama){
      if(r[1]>0)for(const x of [36,48,54,66,72,555,562,568,575,581,606,612]){
        const base=Math.max(cliff(x)+7,round(profile(near,x))+6);
        tree(x,base,12+x%8,true);
      }
      beacon();
    }
    for(const x of [229,425,531]){
      const length=x===425?40:29;
      for(let j=0;j<length;j+=3){
        box(x,180+j,18,3,bank);box(x,180+j,18,2,j%2?plank:sand);
        if(j%12===0)for(const u of [x-1,x+16]){box(u,176+j,3,12,ink);box(u,176+j,3,2,white)}
      }
      box(x-9,178+length,36,6,bank);box(x-9,178+length,36,3,plank);
      if(charm){
        const u=x+((festival.seed&1)?23:-6),v=178+length;
        box(u,v-9,1,9,ink);box(u-1,v-9,3,1,white);
        const size=length>30?7:5;
        charm(u-(size>>1),v-size-1,size,true);
      }
    }
    for(let i=0;i<r[24];i++){
      const x=247+i*22;
      box(x,168,17,10,ink);box(x+1,168,15,7,wood);box(x,174,17,2,sand);
      for(let j=0;j<5;j++){
        box(x-1+j*4,164,4,5,j%2?white:tile[i%5]);box(x-1+j*4,169,4,1,ink);
        box(x+1+j*3,172,2,2,j%2?crown:0xff9652);
      }
    }
    for(const x of [219,414,463,572]){
      box(x,164,2,16,ink);box(x-2,163,6,6,bank);box(x-1,164,4,4,lamp);
      if(day<.6)for(let j=0;j<5;j++)box(x-4+rnd(7),sea+2+j*3,2+rnd(6),1,mix(lamp,water,.38));
    }
    const flow=riverBed(pixels,shore,river,foam,water,seed,bank,path);
    return {image,day,ink,wood,white,foam,plank,tile,skyline,flow};
  }
  // The two work sites sit above the terraces on the west bank. Only the
  // opening account changes the contents, so scrubbing never refills a bin.
  function workshops(box,light,charm,bg,r,services,snow){
    const [,care,market,store]=services;
    const {ink,wood,white,plank,tile,day}=bg;
    const ice=light(0xf3fcff,0x637ca0), ochre=light(0xe6bd7e), shade=light(0x765039);
    const path=mix(ochre,ice,snow*.74), straw=light(0xfbc959,0x815739);
    const windbreak=light(0x31674f), teal=light(0x258b9a), glass=day<.58?0xffc661:light(0x52859a);
    function brace(x,y){
      for(let j=0;j<9;j++){
        box(x+j,y+j,2,1,plank);box(x+8-j,y+j,2,1,wood);
      }
      box(x-1,y+9,13,2,ink);
      for(let i=0;i<4;i++)box(x+i*3,y+9,2,1,straw);
    }
    if(store){
      const loads=store>0?Math.ceil(Math.min(75,Math.max(0,r[12]-45*r[10]))/15):0;
      box(110,121,32,3,path);box(137,122,5,10,path);
      for(const x of [108,130])box(x,116,3,6,wood);
      box(105,105,31,16,ink);box(106,106,29,13,wood);
      for(let x=107;x<135;x+=3)box(x,106,1,13,plank);
      box(105,116,31,2,shade);box(114,108,11,12,ink);
      box(115,110,9,9,shade);box(119,108,1,12,ink);box(117,113,1,2,straw);
      for(const x of [107,127]){
        box(x,108,6,5,ink);box(x+1,109,4,1,glass);box(x+1,111,4,1,glass);
      }
      for(let j=0;j<10;j++){
        const a=j>>1;
        box(108-a,97+j,24+2*a,1,ink);
        if(j<9)box(109-a,97+j,22+2*a,1,j<round(snow*8)?ice:j%3?tile[2]:plank);
      }
      box(116,95,8,3,ink);box(117,96,6,1,white);
      if(store<0){
        box(125,99,6,7,ink);box(129,101,4,3,shade);brace(114,110);
      }else{
        for(let j=0;j<loads;j++){
          const x=124+(j%3)*5,y=116-Math.floor(j/3)*4;
          box(x,y,5,6,shade);box(x+1,y,3,5,straw);box(x+1,y+1,3,1,ochre);
        }
        if(charm)charm(109,106,3);
      }
    }
    if(market){
      const lots=market>0?Math.min(r[14],r[24],5):0;
      box(145,121,29,3,path);box(149,123,4,9,path);
      box(145,109,28,11,windbreak);
      for(const x of [146,169])box(x,102,2,20,wood);
      box(144,116,30,6,ink);box(145,117,28,4,wood);
      box(144,116,30,1,plank);box(146,119,26,1,plank);
      if(market<0){
        for(let j=0;j<12;j++)box(143+j*2,103+j,4,3,j%2?white:teal);
        box(169,103,2,8,windbreak);brace(149,111);
      }else{
        box(145,101,27,2,ink);
        for(let j=0;j<7;j++){
          const x=143+4*j;
          box(x,103,4,6,j%2?white:teal);box(x,109,4,1,ink);
          box(x,103,4,round(snow*4),ice);
        }
        box(171,103,3,7,teal);box(171,103,3,round(snow*4),ice);
        box(171,109,3,1,ink);
        for(let j=0;j<lots;j++){
          const x=147+5*j;
          box(x,113,4,3,shade);box(x,113,3,2,ice);box(x+3,112,1,3,teal);box(x,113,1,1,ink);
        }
        if(!r[24])box(147,111,23,4,shade);
        if(charm)charm(145,109,3);
      }
    }
  }
  // All positions, steps and hand movements are sampled from one date clock.
  // Rewinding and jumping over a frame never re-rolls an errand.
  function townPose(a,t){
    const u=t-a.start, v=a.end-t, near=Math.min(u,v);
    if(near<=0)return null;
    const working=near>=a.duration, returning=v<u;
    const ramp=.45, remain=a.duration-near;
    const travelled=near<ramp ? near*near/(2*ramp) : remain<ramp ?
      a.duration-ramp-remain*remain/(2*ramp) : near-ramp/2;
    const d=working?a.length:a.length*travelled/(a.duration-ramp);
    let i=1;
    while(i<a.path.length-1 && a.path[i][2]<d)i++;
    const [x,y,from]=a.path[i-1], [nx,ny,end]=a.path[i], f=(d-from)/(end-from);
    return {x:round(x+(nx-x)*f),y:round(y+(ny-y)*f),working,returning,
      dir:working?a.face:(Math.sign(nx-x)||a.face)*(returning?-1:1),alpha:smooth(near/.65),
      progress:clamp((u-a.duration)/(a.end-a.start-2*a.duration)),distance:d};
  }
  function townScene(c,rect,bg,life,seconds,lite,festival){
    const t=Number.isFinite(seconds)?seconds:20;
    const {day,ink,wood,white,plank}=bg;
    const baseAlpha=c.globalAlpha;
    for(const window of life.windows){
      // Occupied windows only. An occasional silhouette crosses the lamp.
      const {x,y,shade}=window, a=(t+window.t)%14;
      const light=day<.58?0xffce6f:0xe9b05a;
      const glow=smooth(Math.min(t,40-t))*smooth(Math.min(a,14-a)/1.5);
      if(!glow)continue;
      c.globalAlpha=glow*baseAlpha;
      rect(x,y,1,4,light);rect(x+2,y,2,4,light);
      if(a>3 && a<9){
        const u=round((a-3)/2);
        rect(x+(shade?u:3-u),y+1,1,3,wood);
      }
    }
    c.globalAlpha=baseAlpha;
    if(!life.actors.length)return;
    const skin=mix(0xd28a65,0xffca8f,day),linen=mix(0xa8bcd0,0xfff9da,day);
    const red=mix(0xb43345,0xe94734,day),gold=mix(0xdf8d43,0xffca44,day);
    const jade=mix(0x237078,0x179887,day),blue=mix(0x375881,0x3b78bc,day);
    const coats=[red,blue,jade,gold,mix(0x80395d,0xb74270,day)];
    const charm=festival && festivalMini(festival,rect,(a,b)=>mix(b,a,day),ink);
    for(const a of life.actors){
      const p=townPose(a,t);
      if(!p)continue;
      const {x,y,dir,working,returning,alpha,progress,distance}=p;
      const task=a.task, doctor=task==="care", lamp=task==="lantern";
      const wave=sin((t+a.offset)*3), step=working?0:round(sin(distance*1.4));
      const talk=task==="greet" || task==="gift" || task==="patient" || doctor;
      const chatting=working && talk && t>=16 && t<24;
      const move=working && progress>.13 && progress<.86;
      const bend=move && a.stoop && wave<-.2;
      const lift=bend?-1:step===1 || (talk && move && wave>.82)?1:0;
      const coat=doctor?linen:task==="patient"?blue:task==="check"?gold:task==="sort"?jade:coats[a.coat];
      const straw=task==="sow" || task==="harvest" || task==="hoe";
      function mark(u,h,w,rows,color){rect(dir>0?x+u:x-u-w+1,y-h,w,rows,color)}
      if(!lite){
        c.globalAlpha=baseAlpha*alpha*.34;
        mark(-3,0,7,1,ink);
      }
      c.globalAlpha=baseAlpha*alpha;
      mark(-1-step,2,1,2,ink);mark(1+step,2,1,2,ink);
      mark(-1-step,step<0?1:0,2,1,ink);mark(1+step,step>0?1:0,2,1,ink);
      mark(-2,6+lift,5,4,ink);mark(-2,6+lift,4,3,coat);
      mark(-1,7+lift,3,1,life.cold?gold:linen);
      mark(-2,9+lift,4,2,ink);mark(-1,9+lift,3,2,skin);mark(1,9+lift,1,1,ink);
      mark(-2,10+lift,5,1,doctor?linen:ink);
      if(doctor){
        mark(-1,11+lift,3,1,linen);mark(0,10+lift,1,1,jade);
      }else if(straw || life.wet){
        const hat=life.wet?gold:plank;
        mark(-3,10+lift,7,1,hat);mark(-1,11+lift,3,1,hat);
      }else if(life.cold)mark(-2,11+lift,4,1,coat);
      const speaking=chatting && (Math.floor((t-16)*1.4)%2===0)===(dir===1);
      const grip=speaking?7+round(wave):bend?3:5+lift;
      mark(0,6+lift,2,2,coat);mark(2+step,grip,1,1,skin);
      if(lamp){
        mark(3,6,1,2,wood);mark(2,5,3,3,0xff9b38);mark(3,5,1,2,0xfff594);
        if(!lite){c.globalAlpha=alpha*baseAlpha*.25;mark(1,2,6,2,0xffb528)}
      }else if(talk){
        if(task==="gift" && charm && ((a.face>0)===(t<20))){
          const dx=working && t>18 && t<22?round(3*(1-Math.abs(t-20)/2)):0;
          charm(x+dir*(3+dx)-1,y-6,3);
        }
        if(doctor && !speaking){
          mark(2,5,5,4,ink);mark(2,5,4,3,linen);
          mark(3,5,1,3,jade);mark(2,4,3,1,jade);
        }
        if(speaking){
          mark(1,grip-1,2,1,coat);
          if(!lite){mark(2,13,1,1,ink);mark(1,16,5,3,ink);mark(2,15,3,1,linen)}
        }
      }else if(task==="wood"){
        if(!returning || progress<.65){
          mark(-4,6+lift,9,2,wood);mark(-4,6+lift,9,1,plank);
          mark(-1,6+lift,1,2,ink);mark(2,6+lift,1,2,ink);
        }
      }else if(task==="grain" || task==="shop" || task==="haul" || task==="sort" || task==="harvest"){
        const box=task==="grain" || task==="sort" || working || returning;
        if(box){
          const up=move?3+round(wave):5+lift, load=task==="sort" || task==="haul"?0x98e5ec:gold;
          mark(2,up,5,3,ink);mark(2,up,4,2,plank);
          if(task==="grain" || task==="sort" || progress>.48)mark(3,up+1,3,1,load);
        }
      }else if(task==="check"){
        mark(2,7+lift,4,4,wood);mark(3,7+lift,3,3,linen);
        if(move)mark(2,6+round(wave),2,1,ink);
      }else if(task==="watch"){
        if(working && progress>.1 && progress<.86){
          mark(1,9,4,1,ink);mark(4,10,1,3,ink);mark(3,8,1,1,skin);
        }
      }else if(task==="sweep" || task==="hoe" || task==="sow"){
        const dx=move?round(wave):0;
        mark(2,9,1,5,wood);mark(3,5,1,4,wood);mark(3+dx,2,3,2,task==="sweep"?plank:ink);
        if(move && !lite)mark(6+dx,1+Math.abs(dx),2,1,task==="sweep"?white:wood);
      }else if(task==="rope" && working){
        mark(2,grip,4,1,wood);mark(5,grip,1,grip,plank);mark(3,1,3,1,wood);
      }
    }
    c.globalAlpha=baseAlpha;
  }
  return function paintEastTown(canvas,{row:r,seed=0,minute=0,hour:localHour,phase=0,start=0,tide=50,weather=0,climate,lite=false,still=false,atmosphere,sunX=320,glow=1,panorama=false,festival,priorWeather,weatherBlend,services,trip,eclipseDay,townLife,lifeSeconds,riverSeconds,riverVisible=true}){
    if(!r||r.length<26)return;
    const c=canvas.getContext('2d'), season=Math.floor(minute/360)%4,local=minute%360;
    const blend=round((local<180?-1:1)*clamp((Math.abs(local-180)-120)/120)*32)/32;
    const hour=localHour??round((((start/3600+minute/60+8)%24+24)%24)*60)/60;
    const sea=197-round(clamp(tide/100)*13),grey=atmosphere??haze[weather]??.35;
    const snow=round(clamp(Math.sqrt(Math.max(0,climate?.snow??0)/5))*16)/16;
    // At full daylight or full night the two lighting curves are constant.
    // In the panorama only the shared sea, outside this layer, uses the orb.
    const sun=sin((hour-6)*Math.PI/12);
    const lightKey=panorama ? (Math.abs(sun)*2.35>=1 ? (sun>0?'day':'night') : hour) : [hour,sunX,glow];
    const key=[panorama,seed,season,blend,lightKey,eclipseDay,sea,grey,snow,r[1],r[2],r[3],r[4],r[9],r[10],r[11],r[24],festival?.kind,festival?.seed&1].join('/');
    let bg=backgrounds.get(canvas);
    if(bg?.key!==key){bg=landscape(c,r,seed,season,blend,hour,grey,snow,sea,sunX,glow,panorama,festival,eclipseDay);bg.key=key;backgrounds.set(canvas,bg)}
    c.putImageData(bg.image,0,0);
    if(!bg.skylinePath && typeof Path2D==="function"){
      const mask=new Path2D();mask.moveTo(0,0);
      for(let x=0;x<W;x+=2)mask.lineTo(x,Math.min(58,bg.skyline[x])-1);
      mask.lineTo(W,0);mask.closePath();bg.skylinePath=mask;
    }
    const {day,ink,wood,white,foam,plank,tile}=bg,t=still?0:phase;
    const life=townLife?.k===r[0]?townLife:null;
    function rect(x,y,w,h,color){
      c.fillStyle='#'+color.toString(16).padStart(6,'0');c.fillRect(round(x),round(y),w,h);
    }
    c.save();
    try{
      if(riverVisible)paintRiver(c,bg.flow,riverSeconds??t/6,lite,climate?.rate);
      for(let i=0;i<(lite?16:58);i++){
        const x=(i*113+t*2)%640,y=sea+16+i*29%46;
        if(panorama&&(x<12||x>621||y>235))continue;
        if(panorama)c.globalAlpha=.38;
        rect(x,y,round(4+3*sin(t+i)),1,i%5?bg.foam: white);
      }
      if(panorama)c.globalAlpha=1;
      for(let i=0;i<r[23];i++){
        // Keep the local fleet in the water between the jetties and the
        // through lane. The two outer berths must clear the headlands at ebb.
        const x=[305,171,493,366,92,581][i]+sin(t*.17+i)*7,
          y=sea+[15,20,16,21,24,21][i]+sin(t*1.6+i)*1.4;
        if(panorama){
          c.globalAlpha=.35;
          for(let j=0;j<4;j++)rect(x-11+j*2+sin(t+j)*3,y+3+j*2,21-j*4,1,j%2?wood:ink);
          c.globalAlpha=1;
        }
        rect(x-16,y+2,31,1,foam);rect(x-11,y,23,2,ink);rect(x-14,y-3,29,3,wood);rect(x-15,y-4,31,1,plank);
        rect(x-2,y-23,1,19,ink);rect(x-1,y-23,6,2,tile[0]);
        for(let j=0;j<14;j++)rect(x,y-20+j,1+Math.floor(j*.8),1,j===10?tile[i%5]:white);
        rect(x-10,y-8,6,4,tile[1]);rect(x-11,y-9,8,1,ink);rect(x-9,y-7,3,2,day<.6?0xffce70:white);
      }
      if(services){
        const light=(a,b=0x142740)=>mix(b,a,.12+.88*day*(1-grey*.28));
        const charm=festival && festivalMini(festival,rect,light,ink);
        if(services[2] || services[3])workshops(rect,light,charm,bg,r,services,snow);
        const anchor=paintTownClinic(c,{clinic:Math.abs(services[1]),repair:services[1]<0,
          visits:life?0:services[4],minute,hour,phase,start,weather,atmosphere,climate,lite,still,eclipseDay});
        if(anchor && charm && services[1]>0)charm(anchor.leftEave[0]-1,anchor.leftEave[1]+1,4);
      }
      if(life)townScene(c,rect,bg,life,lifeSeconds,lite,festival);
      else{
        const away=trip && (trip[1]===1 || trip[2]===1)?1:0;
        for(let i=away;i<Math.min(lite?4:9,Math.ceil(r[9]/2));i++){
          const x=i%3===0?154+sin(t*.16+i)*35:323+sin(t*.11+i*7)*90,y=i%3===0?135:178;
          rect(x-1,y-2,1,2,ink);rect(x+1,y-2+round(sin(t*3+i)),1,2,ink);
          rect(x-1,y-5,3,3,i%2?tile[0]:white);rect(x-1,y-7,3,2,plank);rect(x-2,y-8,4,2,ink);
        }
      }
      paintEastLight(c,{phase,day,weather,grey,lite,still,priorWeather,weatherBlend});
    }finally{c.restore()}
    return bg.skylinePath;
  };
})();
