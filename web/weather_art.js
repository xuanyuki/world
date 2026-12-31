// All particles are evaluated directly at the requested time. Rewinding a frame
// does not depend on how many frames have already been painted.
function weatherRandom(seed){
  let n=seed>>>0;
  return ()=>((n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296);
}
function weatherWrap(x,span){
  const r=x%span;
  return r<0?r+span:r;
}
// Stagger short-lived eddies. A change of bearing only moves the distance
// travelled within one eddy, even after hours of continuous playback.
function weatherEddy(t,i,period){
  const p=weatherWrap(t/period+i*.61803399+.37,1);
  return {age:(p-.5)*period,fade:Math.min(1,12*p,12*(1-p))};
}
function paintStormSky({c,W,H,rect,line,poly,ellipse,mix,light,day,phase,minute,seed,weather,climate,gust=0,still,wind,lite=false,opacity=1,opticsEnabled=false}){
  const thunder=[12,13,27,30].includes(weather),spout=weather===30;
  const squall=[10,11,13,26,28,30,31].includes(weather);
  const arc=weather===15 && !opticsEnabled && day>.45;
  if(opacity<=0 || (!thunder && !squall && !arc))return;
  const t=still?0:phase/6,random=weatherRandom(seed^0x6825f7);
  const wx=wind?.x??1,wy=wind?.y??0;
  const high=light('#5b7083','#2c3955'),low=light('#41556d','#182841');
  c.save();
  if(arc){
    // A faint, short arc, broken up where the sunlit rain thins out.
    const cx=seed&2?115:W-115;
    for(const [i,col] of ['#ff9e8f','#ffe898','#8efcc2','#a4d6ff','#c7a7ff'].entries()){
      const radius=111-2*i;
      for(let j=-radius;j<=radius;j++){
        const y=158-Math.sqrt(radius*radius-j*j);
        if(y>118)continue;
        c.globalAlpha=opacity*.29*day*Math.min(1,(118-y)/60)*(.75+.25*Math.sin(j*.03));
        rect(cx+j,y,1,2,col);
      }
    }
  }
  if(squall || thunder){
    const streak=light('#b6c6ce','#637e97');
    const slant=(10+43*gust)*wx;
    const shafts=squall?6:3;
    for(let j=0;j<shafts;j++){
      const {age,fade}=wind?weatherEddy(t,j,34):{age:t,fade:1};
      const x=weatherWrap(j*131+random()*90+age*(3+gust*5)*wx,W+190)-120;
      const top=43+random()*39+age*wy*(.45+gust*.48),w=33+random()*67;
      // Feather the rain shafts into the cloud deck on a coarser pixel grid.
      const step=lite?6:3;
      for(let y=top;y<140;y+=step){
        const u=(y-top)/(140-top),x0=x+slant*u,edge=5+(1-u)*w*.24;
        c.globalAlpha=opacity*fade*(squall?.15:.1)*Math.min(1,.1+u*3.4);
        rect(x0+edge*.5,y,w-edge,step,low);
        c.globalAlpha*=.5;
        rect(x0-edge*.5,y,edge,step,low);rect(x0+w-edge*.5,y,edge,step,low);
      }
      for(let i=0;i<16;i++){
        const xx=x+random()*w;
        c.globalAlpha=opacity*fade*(.025+random()*.05);
        const y0=top+random()*18,width=1+Math.floor(random()*2);
        if(lite && i%2)continue;
        for(let y=y0;y<137;y+=5)rect(xx+slant*(y-y0)/(137-y0),y,width,4,streak);
      }
    }
  }
  if(thunder){
    // A single slow pulse illuminates only the branches and the cloud directly
    // above each strike. In reduced motion the fork stays steadily visible.
    const intense=weather===13, period=intense?5.4:weather===27?9.1:7.4;
    const position=t/period+.13, cycle=Math.floor(position), progress=position-cycle;
    const glow=still?.83:Math.exp(-((progress-.13)**2)*112);
    const branchRandom=weatherRandom(seed^0xf9284^Math.imul(cycle,0x52f1));
    function bolt(x,y,dx,dy,alpha,levels){
      const segments=Math.max(3,Math.ceil(dy/8));
      let px=x,py=y;
      for(let i=1;i<=segments;i++){
        const u=i/segments;
        const xx=Math.round(x+dx*u+(branchRandom()-.5)*(levels===2?18:10));
        const yy=Math.round(y+dy*u+(branchRandom()-.5)*3);
        c.globalAlpha=opacity*alpha*.13;line(px-2,py-2,xx-2,yy-2,'#ac9cfd',5);
        c.globalAlpha=opacity*alpha*.23;line(px-1,py-1,xx-1,yy-1,'#bce2ff',3);
        c.globalAlpha=opacity*alpha;line(px,py,xx,yy,'#fff9dc');
        if(levels>0 && i<segments-1 && branchRandom()<.36){
          const sign=branchRandom()<.5?-1:1;
          bolt(xx,yy,sign*(11+branchRandom()*21),Math.min(137-yy,9+branchRandom()*20),alpha*.6,levels-1);
        }
        px=xx;py=yy;
      }
    }
    if(glow>.007){
      const left=spout?!!(seed&1):branchRandom()<.5;
      const x=(left?115:W-125)+(branchRandom()-.5)*84+(wind?wx*gust*13:0);
      const y=31+branchRandom()*25+wy*gust*6;
      const dir=left?1:-1;
      for(let j=0;j<3;j++){
        c.globalAlpha=opacity*glow*(.065+j*.023);
        ellipse(x,y,50-j*12,16-j*4,'#d2d4ff');
      }
      bolt(x,y,dir*(15+branchRandom()*37),weather===27?49:137-y,glow*.97,2);
      if(intense)bolt(x+dir*28,y-6,-dir*39,78,glow*.66,1);
    }
  }
  if(spout){
    const foot=(seed&1?W-121:121)+Math.sin(t*.36+minute*.003)*6+(wind?wx*gust*9:0);
    const dir=wind?wx:seed&1?1:-1;
    const top=42+Math.round(wy*gust*7),skyline=137;
    const edge=light('#91a4ac','#60728e'),mist=light('#dce4df','#9baec5');
    const bend=u=>foot+dir*(u*u*30+Math.sin(u*7+t*.63)*4*u);
    const source=bend(1);
    c.globalAlpha=opacity*.67;
    ellipse(source,top-7,61,10,high);ellipse(source-13,top-14,36,9,high);
    ellipse(source+5,top-3,43,8,low);
    for(let y=top;y<=skyline;y++){
      const u=(skyline-y)/(skyline-top),x=bend(u);
      const w=Math.round(2+u*8+u**6*22+Math.cos(y*.43-t*3)*u);
      const spin=Math.sin(y*.33+t*3.3);
      c.globalAlpha=opacity*.26;rect(x-w-4,y,w*2+9,1,high);
      c.globalAlpha=opacity*.88;rect(x-w,y,w*2+1,1,high);
      c.globalAlpha=opacity*.79;rect(x-w,y,Math.max(1,w*(.67+.32*spin)),1,low);
      c.globalAlpha=opacity*.35;rect(x+w*.34,y,w*(.54+.2*spin),1,edge);
      if(spin>.61){c.globalAlpha=opacity*.17;rect(x-w+2,y,w*1.82,1,mist);}
    }
    for(let i=0;i<14;i++){
      const u=weatherWrap(i/14+t*.16,1), x=bend(u),y=skyline-u*(skyline-top);
      const w=5+u*10+u**5*22;
      c.globalAlpha=opacity*(.13+u*.15);
      line(x-w,y-3,x+w,y+1,edge);
    }
    for(let i=0;i<(lite?29:57);i++){
      const u=weatherWrap(random()+t*.47,1), a=i*2.4+t*2.8;
      c.globalAlpha=opacity*.65*(1-u);
      rect(foot+Math.cos(a)*(19-13*u)+(wind?wx*u*18:0),138-u*(16-wy*6),1+random()*4,1,mist);
    }
  }
  c.restore();
}

function paintWeather({c,W,H,rect,line,poly,ellipse,mix,light,day,phase,minute,seed,weather,climate,gust=0,still,wind:bearing,lite=false,opacity=1}){
  if(opacity<=0 || [0,1,5,6].includes(weather))return;
  const t=still?0:phase/6, random=weatherRandom(seed^0x31a8d);
  const rate=climate?.rate??0, wind=Math.min(1,Math.max(gust,(climate?.gust??0)/34));
  const wx=bearing?.x??1,wy=bearing?.y??0;
  const densityScale=lite ? .5 : 1;
  const pulse=.86+.14*Math.sin(t*1.6+minute*.003);
  const snowTint=mix('#b5cce7','#fbfdff',day), mist=mix('#8aa5c1','#ecf2f1',day);
  const wet=mix('#a6bedf','#deeff9',day), frost=mix('#b2dffa','#efffff',day);
  c.save();
  function veil(col,density,level,height,speed){
    // Vary extinction with height, reserving enough contrast for the foreground.
    c.globalAlpha=opacity*density*.25;rect(0,0,W,H,col);
    const step=lite?8:4;
    for(let y=0;y<H;y+=step){
      const u=(y-level)/height;
      c.globalAlpha=opacity*density*.64*Math.exp(-u*u);
      rect(0,y,W,step,col);
    }
    for(let i=0;i<26*densityScale;i++){
      const {age,fade}=bearing?weatherEddy(t,i,12):{age:t,fade:1};
      const origin=random()*(W+280);
      const d=age*speed*(.65+random()*.56);
      const x=weatherWrap(origin+d*wx,W+280)-280;
      const y=level+(random()-.5)*height*1.6+d*wy*.32;
      const w=80+random()*200;
      c.globalAlpha=opacity*fade*density*(.09+.18*random());
      rect(x,y,w,2+random()*6,col);
      rect(x+21,y-3,w*.58,3,col);
    }
  }
  function gusts(count,spray){
    const pale=spray?snowTint:mist;
    for(let i=0;i<count*densityScale;i++){
      const depth=.48+random()*.52;
      const p=random(), speed=(95+102*wind)*depth;
      const {age,fade}=bearing?weatherEddy(t,i,3.8):{age:t,fade:1};
      const x=bearing?weatherWrap(p*(W+200)+age*speed*wx,W+200)-100:
        weatherWrap(p*(W+150)+t*speed,W+150)-110;
      const y0=(spray?88+random()*(H-87):14+random()*(H-26))+Math.sin(t*1.3+i)*5;
      const y=bearing?weatherWrap(y0+age*speed*wy*.42+38,H+76)-38:y0;
      const len=(18+random()*72)*depth;
      const dx=len*wx, dy=len*wy*.42;
      c.globalAlpha=opacity*fade*(.12+random()*.31)*depth*pulse;
      line(x,y,x+dx*.66,y+dy*.66-1,pale);
      line(x+dx*.66,y+dy*.66-1,x+dx,y+dy-3,pale);
      if(i%3===0){
        if(bearing)line(x+dx*.24,y+dy*.24+3,x+dx*.66,y+dy*.66+3,pale);
        else rect(x+len*.24,y+3,len*.42,1,pale);
      }
      if(!spray && i%4===0){
        c.globalAlpha=opacity*.63*fade;
        const tip=Math.round(Math.cos(t*4+i)*2);
        line(x+dx+3*wx,y+dy-2,x+dx+6*wx,y+dy-2+tip+2*wy,i%8?light('#85602d'):light('#809646'));
      }
    }
  }
  if([3,22,29].includes(weather)){
    const density=weather===29?.82:weather===3?.51:.26;
    veil(mist,density,130,weather===29?93:57,4+wind*5);
  }
  if(weather===23)veil(mix('#69758b','#c7b8a7',day),.47,88,122,4);
  if(weather===24){
    const dust=mix('#97836d','#e0bb83',day);
    veil(dust,.48,122,93,20+wind*24);
    for(let i=0;i<370*densityScale;i++){
      const z=.5+random()*.5;
      const {age,fade}=bearing?weatherEddy(t,i,4):{age:t,fade:1};
      const d=age*z*(41+wind*90);
      const x=weatherWrap(random()*W+d*wx,W);
      const y0=random()*H+Math.sin(t*1.52+i)*z*6;
      const y=bearing?weatherWrap(y0+d*wy*.54,H):y0;
      c.globalAlpha=opacity*fade*(.19+.34*z);
      rect(x,y,z>.84?2:1,1,i%3?dust:light('#93734a','#584861'));
    }
  }
  if(weather===25 || weather===26)gusts(weather===25?31:47,false);
  // Count, projected drop length and terminal speed at the near plane.
  const rain={2:[233,5,139],7:[115,2,56],8:[185,4,93],9:[310,6,128],10:[445,8,163],
    11:[610,10,209],12:[387,7,157],13:[555,11,223],14:[185,6,187],15:[201,5,125],
    16:[188,5,99],17:[262,5,143],26:[671,9,189],27:[320,7,161],28:[914,14,275],
    30:[312,8,181],31:[747,12,243]}[weather];
  if(rain){
    const [base,length,speed]=rain;
    const count=Math.round(base*(1+Math.min(.15,rate*.003))*densityScale);
    const direction=weather===26?1.8:weather===30?.86:.04+wind**1.5*1.19;
    if(base>480)veil(mist,.1+(base-480)/2750,134,81,27);
    for(let i=0;i<count;i++){
      const z=.38+.62*random(),ySpeed=speed*z;
      const xSpeed=ySpeed*direction*(.85+random()*.3);
      const origin=random(),travel=weatherWrap(random()*(H+18)+ySpeed*t,H+18);
      // Start a new lateral path above the screen on each descent. Perspective
      // bends that path without changing the total time taken to fall.
      const u=travel/(H+18);
      const x=bearing?weatherWrap(origin*(W+50)+wx*xSpeed/ySpeed*(travel-H*.5),W+50)-25:
        weatherWrap(origin*(W+25)+xSpeed*t,W+25)-18;
      const y=travel-16+wy*wind*.16*travel*(1-u);
      const dy=Math.round(length*z),dx=dy*xSpeed/ySpeed*wx;
      const color=weather===17?frost:weather===15?'#fff5d0':wet;
      c.globalAlpha=opacity*(.14+.43*z*z)*(weather===7?.75:1);
      if(Math.abs(dx)<.55)rect(x,y,1,dy,color);else line(x,y,x+dx,y+dy,color);
      if(z>.93 || weather===17 && z>.8){
        c.globalAlpha=opacity*.64;
        rect(x+dx,y+dy,weather===17?2:1,1,weather===17?'#b9efff':snowTint);
      }
    }
    // Split water rings and the upward kick of a drop on the sea surface.
    for(let j=0;j<count/14;j++){
      const x=random()*W,y=151+random()*(H-152),q=weatherWrap(random()+t*(1.2+random()),1);
      if(x>170 && x<465 && y<192)continue;
      const width=1+q*(3+5*(y-150)/(H-150));
      c.globalAlpha=opacity*.54*(1-q);
      if(q<.3){rect(x-1,y-2,1,2,wet);rect(x+1,y-1,1,1,wet);}
      rect(x-width,y,width*.68+1,1,wet);rect(x+width*.32,y,width*.68+1,1,wet);
    }
  }
  if(weather===14){
    const maximum=Math.min(4.7,1.35+(climate?.hail??19)*.075);
    const shade=mix('#6083b5','#81a8ca',day);
    for(let i=0;i<167*densityScale;i++){
      const depth=.3+random()*.7, d=Math.round(1+maximum*depth**3);
      const speed=111+depth*165, slope=.13+wind*.32;
      const origin=random()*(W+12),travel=weatherWrap(random()*(H+16)+speed*t,H+16);
      const x=weatherWrap(origin+(bearing?wx*(travel-H*.5):speed*t)*slope,W+12)-6;
      const y=travel-8+wy*wind*.09*travel*(1-travel/(H+16));
      c.globalAlpha=opacity*.35*depth;line(x-3*slope*wx,y-4,x,y,frost);
      c.globalAlpha=opacity*(.45+.53*depth);
      if(d<=2)rect(x,y,d,d,frost);
      else{
        rect(x+1,y,d-2,d+1,shade);rect(x,y+1,d,d-1,shade);
        rect(x+1,y,d-2,d-1,frost);rect(x,y+1,d-1,d-2,snowTint);
        rect(x+1,y+1,1,1,'#ffffff');
      }
    }
  }
  // Number of particles, default crystal habit and optical density of the veil.
  const snow={4:[139,1,0],16:[111,2,0],18:[256,2,.025],19:[384,3,.064],20:[549,3,.125],
    21:[411,6,.107],32:[725,6,.23],33:[783,3,.245],34:[1035,3,.4]}[weather];
  if(snow){
    const [count,habit,density]=snow,shape=climate?.flake||habit;
    const drifting=shape===6||weather===21||weather===32;
    if(density)veil(mist,density,118,96,16+wind*31);
    if(drifting)gusts(weather===21?26:45,true);
    const fall=[0,43,26,21,46,69,26][shape];
    const sweep=drifting?119+wind*81:7+wind*64;
    for(let i=0;i<(count+Math.min(70,rate*2))*densityScale;i++){
      const z=.31+random()*.69, offset=random()*6.28;
      const speed=fall*(.7+.6*random())*z;
      const sway=Math.sin(t*1.54+offset)*(shape===3?9:4)*z;
      const {age,fade}=bearing?weatherEddy(t,i,4.6):{age:t,fade:1};
      const d=sweep*z*age;
      const x=weatherWrap(random()*(W+40)+d*wx+sway,W+40)-12;
      const ground=weather===21 && i%3!==0;
      // The ground layer mirrors the vertical coordinate around the shore.
      const lift=d*wy*(ground ? -.36 : drifting ? .36 : .2);
      const fallPosition=weatherWrap(random()*(H+20)+speed*t+lift,H+20);
      let y=fallPosition-9;
      if(drifting)y+=Math.sin(.026*x+offset+t*1.2)*12;
      if(ground)y=H-10-Math.abs(y)*.39;
      const snowFade=ground && bearing?fade*Math.min(1,fallPosition/14,(H+20-fallPosition)/14):fade;
      c.globalAlpha=opacity*snowFade*(.21+.74*z);
      if(z<.53){rect(x,y,1,1,snowTint);continue;}
      if(shape===1){rect(x,y,z>.88?2:1,1,frost);}
      if(shape===2 || shape===3){
        const big=shape===3 && z>.79;
        const w=big?4:z>.81||shape===3?2:1;
        if(big){
          c.globalAlpha=opacity*.18*snowFade;rect(x-1,y-1,6,6,snowTint);
          c.globalAlpha=opacity*.88*snowFade;rect(x+1,y,2,4,snowTint);rect(x,y+1,4,2,snowTint);
          const tilt=Math.round(Math.sin(t*1.9+offset));
          rect(x+tilt,y+tilt,1,1,'#fffdef');
        }else rect(x,y,w,w,snowTint);
      }
      if(shape===4)line(x,y,x+wx*(1+wind*2),y+3*z,frost);
      if(shape===5){
        const size=z>.81?3:2;
        rect(x,y+1,size,1,wet);rect(x+1,y,1,size,snowTint);
      }
      if(shape===6)line(x,y,x+wx*z*(3+wind*5),y+Math.sin(x*.026+offset)*1.3+wy*z*(3+wind*5)*.42,snowTint);
    }
  }
  c.restore();
}
