// Geometry is measured in units of the illuminated disc's radius. The clock,
// rather than animation time, fixes contact, maximum obscuration and release.
function skyOccultation({minute, night, moon, show}) {
  const base=night ? .5-.5*Math.cos(2*Math.PI*moon) : 1;
  if(!show || show.kind!==(night?"lunar":"solar") || minute<show.at || minute>=show.until)
    return {light:base, cover:0};
  const time=2*(minute-show.at)/(show.until-show.at)-1;
  const type=show.type??(show.strength>.96?"total":"partial");
  const r=night ? 1.93 : type==="annular" ? .863 : 1.066;
  const impact=type==="total" || type==="annular" ? .02 :
    type==="penumbral" ? 1.3 : r-1+2*(1-show.strength);
  const across=Math.sqrt(Math.max(0,(r+1)**2-impact**2))*time;
  const d=Math.hypot(across,impact);
  const cap=x=>{
    x=Math.min(1,Math.max(-1,x));
    return Math.acos(x)-x*Math.sqrt(1-x*x);
  };
  const cover=d>=1+r ? 0 : d<=Math.abs(r-1) ? Math.min(1,r*r) :
    (cap((d*d+1-r*r)/(2*d))+r*r*cap((d*d+r*r-1)/(2*d*r)))/Math.PI;
  const tilt=((show.seed&255)/255-.5)*.72;
  const offset=show.seed&256 ? impact : -impact;
  const x=across*Math.cos(tilt)-offset*Math.sin(tilt);
  const y=across*Math.sin(tilt)+offset*Math.cos(tilt);
  const loss=type==="penumbral" ? .37 : night ? .90 : 1;
  return {x,y,r,cover,light:base*(1-cover*loss)};
}
function skyLightRatio(args){ return skyOccultation(args).light; }

function paintSkyArt({c,W,rect,line,ellipse,poly,mix,minute,day,solar,sunX,sunY,night,grey,seed,moon,show,discAlpha=1,companionMoon,lite=false}) {
  const event=show && minute>=show.at && minute<show.until ? show : null;
  const {x:ox,y:oy,r:radius,cover,light}=skyOccultation({minute,night,moon,show:event});
  const t=event ? (minute-event.at)/(event.until-event.at) : 0;
  // The sky clock interpolates live samples and follows the exact replay
  // cursor. Decorative wave time accumulates differently at each speed.
  const time=!event ? 0 : typeof clockElapsed==="function" ?
    clockElapsed(minute)-clockElapsed(event.at) : (minute-event.at)*10;
  const air=1-grey*.93, airy=air*discAlpha, tau=2*Math.PI;
  const energy=event ? air*(.5+.5*event.strength)*Math.min(1, .27+Math.sin(Math.PI*t)*2.9) : 0;
  let state=(event?.seed??seed)>>>0;
  function random(){
    state=(Math.imul(state,1664525)+1013904223)>>>0;
    return state/4294967296;
  }
  function halo(x,y,r,color,intensity){
    for(const [scale,alpha] of [[1,.048],[.76,.06],[.57,.095],[.425,.14]]){
      c.globalAlpha=alpha*intensity;
      const size=Math.round(r*scale);
      ellipse(x,y,size,size,color);
    }
  }
  function sparkle(x,y,r,alpha,col){
    c.globalAlpha=alpha*.32;
    rect(x-r-1,y,2*r+3,1,col);rect(x,y-r-1,1,2*r+3,col);
    c.globalAlpha=alpha*.82;
    rect(x-r+1,y,2*r-1,1,col);rect(x,y-r+1,1,2*r-1,col);
    c.globalAlpha=alpha;rect(x,y,1,1,"#fffaec");
  }
  function aurora(){
    // Folded curtains. Each column has a narrow active edge and a much fainter
    // high-altitude violet fringe. The stars remain visible through the sheet.
    const origin=random()*tau, drift=time*.17+minute*.033+origin;
    const layers=[
      {y:41,span:61,alpha:.65,colors:["#98bfff","#709eff","#9a75ea","#bb83ed"]},
      {y:70,span:86,alpha:.94,colors:["#82ffbe","#44f7a6","#2bcdba","#6084db"]}
    ];
    for(const [i,{y,span,alpha,colors}] of layers.entries()){
      const lag=drift*(i?1:-.69)+i*3;
      for(let x=0;x<W;x+=2){
        const arc=x*(i?.013:.021)+lag*.56;
        const fold=x*.033+1.65*Math.sin(arc)+.8*Math.cos(x*.05-lag)+lag+1.6*i;
        const base=Math.round(y+16*Math.cos(arc)+9*Math.sin(fold)+3*Math.cos(fold*2.15));
        const power=.49+.31*Math.cos(arc-.7)+.25*Math.sin(fold+.8)+.07*Math.cos(x*.21+lag);
        const thread=.71+.16*Math.sin(.37*x+lag)+.13*Math.sin(.83*x+lag*.6)+.06*random();
        const strength=energy*alpha*Math.max(.03,.09+power)*(.5+.5*thread);
        const h=Math.round(span*(.45+.5*thread+.12*Math.cos(fold)));
        let end=base+1, shift=0;
        for(let k=0;k<9;k++){
          const next=base-Math.round(h*(k+1)**1.35/19.5);
          c.globalAlpha=strength*(.74-.075*k);
          shift=Math.round((x-W*.5)*.003*k);
          rect(x+shift,next,2,end-next,colors[k===0?0:k<3?1:k<6?2:3]);
          end=next;
        }
        c.globalAlpha=.39*strength;rect(x,base-1,2,2,colors[0]);
        c.globalAlpha=.09*strength;rect(x,base+1,2,4,colors[1]);
        if(thread>.82){
          c.globalAlpha=.2*strength;
          line(x,base,x+shift,base-h*.78,colors[1]);
        }
      }
    }
  }
  function shootingStar(){
    // A single pass tied to the event clock. The sampled midpoint catches the
    // flare; only the cooling trail remains after the head burns out.
    const dir=event.seed&1?-1:1;
    const start=W*(.07+.10*random()), x0=dir>0?start:W-start;
    const y0=10+random()*17, run=Math.round(W*(.28+.08*random())), fall=55+random()*14;
    const head=Math.min(1,t/.72), tail=Math.max(0,(t-.41)/.72);
    const glow=energy*2*Math.min(t,1-t);
    const end=Math.floor(run*head);
    for(let j=Math.round(run*tail);j<=end;j++){
      const x=x0+dir*j,y=y0+fall*j/run;
      const age=t-.72*j/run, a=glow*Math.max(0,1-age/.41)**1.55;
      c.globalAlpha=.16*a;rect(x,y-2,1,5,"#7fe2fc");
      c.globalAlpha=.39*a;rect(x,y-1,1,3,"#94f2ff");
      c.globalAlpha=.94*a;rect(x,y,1,1,age>.17?"#8dc9ff":"#fff8cd");
    }
    const flare=energy*Math.max(0,1-((t-.5)/(t<.5?.5:.22))**2);
    if(!flare)return;
    const x=x0+dir*end,y=y0+fall*head;
    halo(x,y,15,"#99efff",flare*1.45);
    c.globalAlpha=.77*flare;ellipse(x,y,3,2,"#ffde91");
    c.globalAlpha=flare;ellipse(x+dir,y,2,1,"#ffffea");
    sparkle(x+dir,y,4,flare,"#fff6cf");
  }
  function meteors(){
    // Island minutes are continuous in replay. Index births directly so a seek
    // costs the same as a normal frame and wind phase never moves the shower.
    const gap=.50-.215*event.strength;
    const rx=W*(.40+.20*random()), ry=-33-40*random(), offset=random();
    const salt=state, slot=Math.floor(time/gap);
    for(let i=slot-8;i<=slot+1;i++){
      state=(salt^Math.imul(i+11,0x9e3779b9))>>>0;
      random();
      const age=time-gap*(i+.76*(random()-.5)+.28*Math.sin(i*.68+offset*tau));
      if(age<0 || age>2.1)continue;
      // A shuffled sweep spaces consecutive tracks apart without repeating lanes.
      const u=offset+i*.381966+.17*random();
      const x0=W*(.134+.732*(u-Math.floor(u))), y0=4+random()*49;
      const dx=x0-rx, dy=y0-ry, distance=Math.hypot(dx,dy);
      const fire=random()<.052, power=fire?1:.53+.46*random();
      const run=Math.min((fire?144:53+random()*69)*(.67+.39*Math.min(1,distance/155)),
        (124-y0)*distance/dy,(dx<0?x0-5:W-5-x0)*distance/Math.abs(dx));
      const flight=(fire?1.32:.64+.49*random())*Math.min(1,.54+run/140);
      const wake=fire ? .69 : .30+.32*random();
      if(age>=flight+wake)continue;
      const tone=random(), color=fire?'#ffb579':tone<.24?'#ffd3ac':tone<.51?'#99eee6':'#99ceff';
      const core=fire||tone<.24?'#fff5cd':'#edffff';
      const scale=Math.max(Math.abs(dx),dy), sx=dx/scale, sy=dy/scale;
      const steps=Math.round(run*scale/distance), speed=steps/flight;
      const end=Math.min(steps,Math.floor(age*speed)), start=Math.max(0,Math.ceil((age-wake)*speed));
      const brightness=Math.min(1,energy*power*(fire?1.8:1.53));
      // Sample each major-axis pixel just once. After burnout the last lit
      // point stays put and cools, with no detached head or segment seams.
      for(let j=start;j<=end;j++){
        const p=j/steps, cool=(age-j/speed)/wake;
        const pulse=Math.min(1,p*6,(1-p)*(fire?6:4.2))*(.84+.16*p);
        const a=brightness*pulse*(1-cool)**1.32;
        if(a<.018)continue;
        const x=Math.round(x0+sx*j), y=Math.round(y0+sy*j);
        if((!lite || fire) && a>.12){
          c.globalAlpha=a*(fire ? .29 : .16);
          if(Math.abs(sx)===1)rect(x,y-1,1,3,color);else rect(x-1,y,3,1,color);
        }
        c.globalAlpha=a;
        rect(x,y,1,1,cool<.16?core:color);
        if(j===end && a>.08){
          if(fire)halo(x,y,lite?7:12,color,(a-.08)*1.6);
          c.globalAlpha=(a-.08)*(fire ? .68 : .24);
          if(fire)ellipse(x,y,2,2,color);else rect(x-1,y-1,3,3,color);
          c.globalAlpha=Math.min(1,a*1.45);
          rect(x,y,fire?2:1,fire?2:1,core);
        }
      }
    }
  }
  function comet(){
    const dir=event.seed&1 ? -1 : 1;
    const x=Math.round(W*(.5+dir*(.31-.48*t))), y=Math.round(42+42*Math.sin(Math.PI*t)+6*random()+1.4*Math.sin(time*.35));
    const length=Math.round(108+event.strength*39), breeze=Math.sin(time*.29);
    // A broad, curved ivory dust fan and a narrower, straight blue ion tail.
    for(let j=length;j>0;j--){
      const u=j/length, xx=x+dir*j, ion=y-j*.33+u*breeze*1.6;
      const dust=ion+u*8+u*u*26;
      const fan=Math.round(2+u*12), jet=Math.round(1+u*3);
      const a=energy*(1-u)**1.24;
      c.globalAlpha=.18*a;rect(xx,dust-fan,1,2*fan+1,"#f8cfad");
      c.globalAlpha=.27*a;rect(xx,dust-Math.round(fan*.6),1,Math.round(fan*1.2)+1,"#ffdfbb");
      c.globalAlpha=.53*a;rect(xx,dust-1,1,2,"#ffeec9");
      c.globalAlpha=.38*a;rect(xx,ion-jet,1,2*jet+1,"#65b1fc");
      c.globalAlpha=.87*a;rect(xx,ion,1,1,"#8cddff");
      if(random()<.36){
        c.globalAlpha=.55*a;
        rect(xx,dust+(random()-.5)*fan*2,1,1,"#fff7cf");
      }
    }
    halo(x,y,17,"#6beded",energy*1.6);
    c.globalAlpha=.49*energy;ellipse(x,y,6,5,"#80dbe6");
    c.globalAlpha=.92*energy;ellipse(x,y,3,3,"#b5fff4");
    c.globalAlpha=energy;ellipse(x-dir,y,2,2,"#fffdd7");
    sparkle(x-dir,y,5,energy*(.85+.15*Math.sin(2*time)),"#fffdee");
  }
  function corona(){
    const alpha=airy*Math.min(1,Math.max(0,(cover-.78)/.22)**2);
    if(!alpha)return;
    halo(sunX,sunY,53,"#ffeece",alpha*1.8);
    // Uneven pointed streamers around a thin chromosphere, with two longer
    // equatorial plumes. The occulting disc is drawn over the rays below.
    const angle0=random()*tau;
    for(let j=0;j<58;j++){
      const a=angle0+j*tau/58+random()*.06;
      const length=19+(random()**2)*13+10*Math.abs(Math.cos(a+.2))**10;
      const dx=Math.cos(a),dy=Math.sin(a), bend=2.8*Math.sin(a*4+time*.33);
      const point=(d,b)=>[Math.round(sunX+d*dx-b*dy),Math.round(sunY+d*dy+b*dx)];
      c.globalAlpha=(.046+.115*random())*alpha;
      poly([point(14,-3),point(length,bend),point(14,3)],"#fff7df");
      c.globalAlpha=(.13+.19*random())*alpha;
      line(...point(16,0),...point(length*.89,bend*.6),"#fff8ea");
    }
    c.globalAlpha=.34*alpha;ellipse(sunX,sunY,18,18,"#ffc994");
    c.globalAlpha=.93*alpha;ellipse(sunX,sunY,17,17,"#fff5db");
  }
  function sun(){
    halo(sunX,sunY,43,solar,airy*(.4+.6*light));
    const annular=event?.type==="annular";
    if(cover && !annular)corona();
    if(annular && cover>.67)halo(sunX,sunY,32,"#ffac64",airy*1.2);
    c.globalAlpha=airy;ellipse(sunX,sunY,15,15,"#ffe6a6");
    ellipse(sunX,sunY-1,14,14,solar);
    if(!cover)return;
    const dx=Math.round(ox*15), dy=Math.round(oy*15), radiusPx=Math.round(15*radius);
    const ink=mix("#344767","#10152b",Math.min(1,cover*1.28));
    c.globalAlpha=discAlpha*(1-grey*.42);
    if(cover>.98 && !annular)ellipse(sunX+dx,sunY+dy,radiusPx,radiusPx,ink);
    else{
      for(let j=-15;j<=15;j++){
        if(Math.abs(j-dy)>radiusPx)continue;
        const sunEdge=Math.round(Math.sqrt(225-j*j));
        const occEdge=Math.round(Math.sqrt(radiusPx*radiusPx-(j-dy)**2));
        const left=Math.max(dx-occEdge,-sunEdge), right=Math.min(dx+occEdge,sunEdge);
        if(right>=left)rect(sunX+left,sunY+j,right-left+1,1,ink);
      }
    }
    if(!annular && cover>.9 && cover<1){
      const d=Math.hypot(ox,oy);
      const x=sunX-15*ox/d,y=sunY-15*oy/d;
      halo(x,y,9,"#fff4ce",airy);
      sparkle(x,y,5,airy,"#fff8d4");
    }
  }
  function lunarDisc(cx,cy,alpha){
    const r=12, waxing=moon<=.5, fraction=.5-.5*Math.cos(moon*tau);
    if(Math.round((2*r+1)*fraction)===0)return;
    // A daytime Moon shares the phase, never the Sun's eclipse geometry.
    const eclipsed=night && cover>0;
    const penumbra=event?.type==="penumbral";
    const lightSide="#deefff";
    if(night){
      const tint=eclipsed&&!penumbra?mix("#a6caff","#f08b64",cover):"#a6caff";
      halo(cx,cy,30,tint,alpha*(.62*light+(penumbra?0:cover*.3)));
    }
    // Earthshine fades into the dawn sky. In daylight the unlit side is transparent.
    const shadeAlpha=night ? alpha*.55*Math.max(0,1-2*day) : 0;
    // Keep the terminator elliptical. Waxing and waning are mirror images.
    for(let j=-r;j<=r;j++){
      const edge=Math.round(Math.sqrt(r*r-j*j));
      const width=2*edge+1,litWidth=Math.round(width*fraction);
      const first=waxing?edge+1-litWidth:-edge,end=first+litWidth;
      if(shadeAlpha>0 && litWidth<width){
        c.globalAlpha=shadeAlpha;
        rect(cx+(waxing?-edge:end),cy+j,width-litWidth,1,"#263f64");
      }
      if(!litWidth)continue;
      c.globalAlpha=alpha;
      let start=first,last;
      for(let i=first;i<end;i++){
        const crater=(i+4)**2+(j-1)**2<7 || (i-5)**2+(j+4)**2<5 ||
          (i-2)**2+(j-5)**2<3 || (i+6)**2+(j+5)**2<2;
        const dark=i*i+j*j>116 || j>7;
        let color=crater?"#9fbddc":dark?"#bed9f3":lightSide;
        if(eclipsed){
          const depth=radius-Math.hypot(i/r-ox,j/r-oy);
          if(penumbra){
            if(depth>-.28)color=depth<0?"#e8dcc1":depth<.3?"#cfc1ad":depth<.63?
              (crater?"#9b9295":"#b4a8a2"):(crater?"#797387":"#928d97");
          }else if(depth>-.22){
            const falloff=(i*.45+j)/r;
            color=depth<-.1?"#fbd9a9":depth<.03?"#f1a46f":depth<.28?"#d56d4e":
              falloff<-.86?"#f39560":crater?"#86394a":falloff<-.55?"#df7046":
              falloff<-.05?"#c2523e":falloff<.48?"#aa4140":falloff<.82?"#893445":"#642d48";
          }
        }
        if(i!==first && last!==color){
          rect(cx+start,cy+j,i-start,1,last);
          start=i;
        }
        last=color;
      }
      rect(cx+start,cy+j,end-start,1,last);
    }
  }
  c.save();
  if(night && event){
    if(event.kind==="aurora")aurora();
    if(event.kind==="meteor")meteors();
    if(event.kind==="comet")comet();
  }
  if(!night && companionMoon?.alpha>0){
    lunarDisc(companionMoon.x,companionMoon.y,air*companionMoon.alpha);
  }
  if(discAlpha>0 && sunX<=W+45 && sunX>=-45){
    if(night)lunarDisc(sunX,sunY,airy);else sun();
  }
  if(night && event?.kind==="shooting")shootingStar();
  c.restore();
  return light;
}

// Scan each row from the inside out. Adjacent rings share a pixel edge and
// never paint over one another, including where the arc turns at its crown.
function paintOptics({c,W,rect,minute,day,show,sunX,sunY,night,grey,moon,moonVisibility=1,lite=false}){
  if(!show || minute<=show.at || minute>=show.until)return;
  const rainbow=show.kind==="rainbow",lunar=show.type==="moon";
  if((!rainbow && show.kind!=="halo") || night!==lunar)return;
  const t=(minute-show.at)/(show.until-show.at);
  const fade=Math.min(1,5*t,5*(1-t));
  const light=lunar?moonVisibility*Math.sqrt(.5-.5*Math.cos(2*Math.PI*moon)):day;
  const power=light*show.strength*fade*fade*(3-2*fade)*Math.max(0,1-1.15*grey);
  if(!power)return;
  const step=lite?2:1, horizon=140;
  const cx=rainbow?W-sunX:sunX;
  const cy=rainbow?horizon+Math.round((horizon-sunY)*.68):sunY;
  function rings(radius,bands){
    const outer=radius+bands[bands.length-1][0];
    for(let y=Math.max(0,cy-outer);y<Math.min(horizon,cy+outer);y+=step){
      const h=Math.min(step,horizon-y),dy=y+(h-1)*.5-cy;
      const edge=r=>Math.round(Math.sqrt(Math.max(0,r*r-dy*dy)));
      const air=Math.min(1,(horizon-y)/19)*(.91+.09*Math.cos(dy*.094+(show.seed&63)));
      let inner=edge(radius);
      for(const [offset,color,weight] of bands){
        const end=edge(radius+offset);
        if(end===inner)continue;
        c.globalAlpha=power*air*weight;
        rect(cx-end,y,end-inner,h,color);
        rect(cx+inner,y,end-inner,h,color);
        inner=end;
      }
    }
  }
  c.save();
  if(rainbow){
    const r=98+(show.seed&7);
    rings(r-8,[[8,"#fff9d9",.13],[10,"#ae8cff",.58],[12,"#80aaff",.72],
      [14,"#72e1ed",.73],[16,"#92f195",.76],[18,"#ffe36a",.89],
      [20,"#ffac5c",.84],[22,"#ff7e75",.76],[24,"#ffada0",.29]]);
    if(show.type==="double"){
      // Alexander's dark band separates the two oppositely ordered spectra.
      rings(r+16,[[5,"#444e88",.09],[7,"#ff796c",.41],[9,"#ffad5a",.41],
        [11,"#ffe378",.42],[13,"#8bf7ab",.37],[15,"#87daff",.36],[17,"#a989fa",.31]]);
    }
  }else if(lunar){
    rings(44,[[4,"#b9cffd",.10],[6,"#c8d9ff",.31],[8,"#e4f3ff",.61],
      [10,"#daeeff",.55],[13,"#accdfd",.34],[18,"#9cb7f7",.16],[24,"#98c0ff",.07]]);
  }else{
    rings(44,[[4,"#ffa68f",.14],[6,"#ff9773",.54],[8,"#ffe2a2",.72],
      [10,"#ffffe1",.79],[13,"#e1fbff",.51],[17,"#c5e1ff",.26],[23,"#c7ebff",.11]]);
  }
  c.restore();
}
