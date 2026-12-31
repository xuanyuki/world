// Classic script. All positions are in the landscape's native world pixels.
const IslandExchange = (() => {
  'use strict';
  const {round, sin, cos, floor, abs, min, max} = Math;
  const clamp = x => max(0,min(1,x));
  const point = (x,y) => ({x,y});
  const between = (a,b,u) => point(a.x+(b.x-a.x)*u,a.y+(b.y-a.y)*u);
  const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
  const stages = ['approach','board','outbound','land','meet','talk',
    'leave','reboard','inbound','disembark','home'];

  // Paths run from berth to open water. The lighthouse launch slips behind
  // the foreground rocks on their west side, clear of the fixed cabin boat.
  function port(id,tide) {
    if(id===0){
      const d=(50-tide)*.14;
      return {edge:point(129,174), stop:point(148,174), peer:point(158,173),
        path:[point(124,201+d),point(106,206+d),point(97,213+d),point(93,227),point(93,242)]};
    }
    if(id===1){
      return {edge:point(890,209),stop:point(885,194),peer:point(895,194),
        path:[point(890,221+(50-tide)*.035),point(890,242)]};
    }
    // West local x=427. Use the exposed basalt toe at high water. Follow
    // the sand edge down at ebb, leaving the tide pools to the west.
    const level=round(tide), u=(427-315)/250;
    const sand=125+Math.sqrt(1-u*u)*(89-level*.84)-20*u*u;
    const foot=150-round(level*.24)-5;
    const y=max(foot,sand), x=-256+.86*(427-320);
    const west=(dx,v)=>point(x+dx,45+.86*v);
    return {edge:west(0,y-4),stop:west(-5,y-15),peer:west(6,y-15),
      path:[west(0,y+16),point(x,242)]};
  }
  function passage(a,b,u){
    // Round both turns into the through lane in world space. Approximate
    // their arc lengths with short chords so a corner never stalls the boat.
    const path=a.slice(0,-1), left=a[a.length-1], right=b[b.length-1];
    function bend(prev,corner,next){
      const radius=min(12,.75*distance(prev,corner),.75*distance(corner,next));
      const p=between(corner,prev,radius/distance(corner,prev));
      const q=between(corner,next,radius/distance(corner,next));
      for(let i=0;i<=4;i++){
        const k=i/4;
        path.push(between(between(p,corner,k),between(corner,q,k),k));
      }
    }
    bend(a[a.length-2],left,right);
    bend(left,right,b[b.length-2]);
    for(let i=b.length-2;i>=0;i--)path.push(b[i]);
    let n=0;
    for(let i=1;i<path.length;i++)n+=distance(path[i-1],path[i]);
    // Constant cruising speed with short acceleration and braking ramps.
    let s=n*(u<.1?5*u*u:u>.9?.9-5*(1-u)**2:u-.05)/.9;
    const wake=min(s,n-s);
    for(let i=1;i<path.length;i++){
      const a=path[i-1], b=path[i], length=distance(a,b);
      if(s<=length || i===path.length-1){
        return {...between(a,b,clamp(s/length)),wake,dx:(b.x-a.x)/length,dy:(b.y-a.y)/length};
      }
      s-=length;
    }
  }
  // Follow the same fork, hill and pier as the island residents. Resolve the
  // return trip from the clock too, so replay seeks need no previous frame.
  function hostWalk(door,stop,t,back,role,busy){
    const [x,y]=Array.isArray(door)&&door.length===2&&door.every(Number.isFinite)?door:[284,163];
    const hill=x>320, delay=busy&&!hill?1.8:0;
    if(t<=delay)return null;
    const route=hill?[point(x,y),point(x-1,163),point(362,163),point(341,159),
      point(336.5,158.7),point(319.5,164.5),point(298,167)]:
      [point(x,y),point(x-1,167-(299-x)*.116)];
    route.push(point(264,163),point(240,165.2),point(213,168.45));
    if(stop.x<199)route.push(point(199,172),point(181,172));
    route.push(stop);
    let total=0;
    for(let i=1;i<route.length;i++)total+=distance(route[i-1],route[i]);
    // A short ramp at each end softens both the doorstep and the greeting.
    const span=16.5-delay, time=min(t-delay,span);
    const s=(time<.5?time*time:time>span-.5?span-.5-(span-time)**2:time-.25)*total/(span-.5);
    let left=s, spot=stop;
    for(let i=1;i<route.length;i++){
      const a=route[i-1], b=route[i], len=distance(a,b);
      if(left<=len){spot=between(a,b,left/len);break}
      left-=len;
    }
    const walking=t<16.5, wave=!walking&&t<18;
    const step=walking?(back?'home':'approach'):wave?(back?'farewell':'welcome'):'talk';
    return {...spot,role,face:back&&walking?1:-1,alpha:clamp((t-delay)/1.2),
      aboard:0,walking,stride:back?-s:s,wave,step};
  }
  function locate(trip,tick,options={}){
    if(!Array.isArray(trip)||trip.length!==6||!Number.isFinite(tick)||!trip.every(Number.isSafeInteger))return null;
    const [k,from,to,person,purpose,seed]=trip;
    if(k<0||k%4||tick<k||tick>=k+4||from===to||min(from,to,person,purpose)<0||max(from,to,person)>2)return null;
    const seconds=(tick-k)*10, back=seconds>=20, t=back?40-seconds:seconds;
    const tide=Number.isFinite(options.tide)?100*clamp(options.tide/100):50;
    const a=port(from,tide), b=port(to,tide), dock=t<9.25?a:b;
    const idx=t<2?0:t<3.5?1:t<15?2:t<16.5?3:t<18?4:5;
    const stage=stages[back?10-idx:idx], rowing=idx===2;
    const dir=Math.sign(b.path[0].x-a.path[0].x)*(back?-1:1);
    const boat=rowing?passage(a.path,b.path,(t-3.5)/11.5):{...dock.path[0],dx:0,dy:0};
    if(back){boat.dx*=-1;boat.dy*=-1}
    boat.dir=dir;
    // No ambient residents. A second visitor shares the boat where there
    // is nobody to meet. Callers can explicitly supply the local host role.
    const life=options.life===true;
    const host=options.host===undefined?(to===2?null:to===1?2:life?seed&1:person===0?1:0):options.host;
    const companion=to===2||![0,1,2].includes(host);
    const crew=life&&to===2, reception=life&&to===0&&!companion;
    const other=crew?3:companion?(person===2?1:2):host;
    const busy=reception&&options.residentDock===true;
    if(busy){
      // Keep both speakers on the landward side of every work station.
      b.stop=point(196,172); b.peer=point(207,170);
    }
    const fade=clamp(t/.45), talk=idx===5;
    function passenger(second){
      const role=second?other:person;
      const at=second?dock.peer:dock.stop;
      const edge=point(dock.edge.x+(second?4:-2),dock.edge.y);
      const seat=point(boat.x+(second?6:-2),boat.y-3);
      // On a busy pier, share the existing landing window between climbing
      // and walking according to the height of the gangway at this tide.
      const climb=busy&&(idx===3||idx===4)?distance(edge,seat):0;
      const enter=climb?15+3*climb/(climb+at.x-edge.x):16.5;
      const walk=idx===0?t/2:(idx===4||busy&&idx===3)?clamp((18-t)/(18-enter)):0;
      const aboard=rowing?1:idx===1?clamp((t-2)/1.5):idx===3?clamp((enter-t)/(enter-15)):0;
      const p=rowing?seat:idx===1||idx===3&&t<enter?between(edge,seat,aboard):between(at,edge,walk);
      if(busy&&t>=enter&&t<18)p.y+=1.8*sin(Math.PI*walk);
      let face=rowing?-dir:Math.sign(edge.x-at.x)*(t<9.25?1:-1)*(back?-1:1);
      if(crew&&rowing&&!second)face=dir;
      if(talk)face=Math.sign(b.peer.x-b.stop.x)*(second?-1:1);
      return {...p,role,face:face||dir,alpha:fade,aboard,walking:!rowing&&!talk};
    }
    const traveler=passenger(false);
    let peer=null;
    if(companion)peer=passenger(true);
    else if(reception)peer=hostWalk(options.hostDoor,b.peer,t,back,other,busy);
    else if(t>14){
      const arrive=clamp((t-14)/3.5);
      const start=to===0?point(191,172):point(895,177);
      peer={...between(start,b.peer,arrive),role:other,face:back&&!talk?1:-1,
        alpha:clamp((t-14)*2),aboard:0,walking:arrive<1};
    }
    return {seconds,stage,rowing,boat,traveler,peer,companion,purpose,seed,fade,
      landing:rowing?null:{edge:dock.edge,id:dock===a?from:to}};
  }

  function paint(c,trip,tick,options={},state=locate(trip,tick,options)){
    if(!state)return null;
    const {boat,traveler,peer,seconds,rowing,stage,landing,seed,fade,purpose}=state;
    const {day=1,lite=false,view}=options;
    const crew=peer?.role===3;
    if(view&&(abs(boat.x-view.x)>320/view.z+130||abs(boat.y-view.y)>124/view.z+72)){
      // The host can be visible long before the ferry enters this viewport.
      if(options.life!==true||!peer||abs(peer.x-view.x)>320/view.z+10||
        abs(peer.y-view.y)>124/view.z+22)return state;
    }
    const light=options.light||((sun,moon)=>{
      let color='#';
      for(let i=1;i<7;i+=2){
        const a=parseInt(sun.slice(i,i+2),16),b=parseInt(moon.slice(i,i+2),16);
        color+=round(b+(a-b)*clamp(day)).toString(16).padStart(2,'0');
      }
      return color;
    });
    const ink=light('#20374c','#08152b'),wood=light('#935136','#563649'),
      board=light('#ebb266','#ac754b'),cream=light('#fff1c5','#9ab9ce'),
      foam=light('#d5fff0','#6aa6b7'),blue=light('#315876','#203452'),
      red=light('#ea4935','#be4043'),skin=light('#ffce99','#db9574'),
      gold=light('#ffbe28','#db8c31'),jade=light('#21b49c','#298881'),
      berry=light('#aa4564','#973d67');
    const clock=seconds+((seed*73)&255)/64,stroke=clock*5.7;
    const vest=crew?light('#ff802e','#dd6132'):null, oar=crew?6:-2;
    const X=round(boat.x),Y=round(boat.y+sin(clock*3.6)*(rowing?.92:.55));
    const dir=boat.dir, talk=stage==='talk', alpha=c.globalAlpha;
    // The encounter occupies the existing four-second stop. No gesture owns
    // elapsed state or invents a new event in the town ledger.
    const life=options.life===true;
    const act=life&&talk&&peer?purpose:-1;
    const u=clamp((seconds-18)/4);
    const rhythm=.08*((seed&7)/7-.5);
    const ease=t=>{t=clamp(t);return t*t*(3-2*t)};
    const beat=(inAt,outAt,ramp=.16)=>ease((u-inAt)/ramp)*ease((outAt-u)/ramp);
    const bow=act===1?beat(.03,.94,.22):0;
    const meet=act===1?beat(.17+rhythm,.84+rhythm):0;
    const pass=act===2||act===3?beat(.04,.96,.23):0;
    const basket=purpose===0, slip=purpose===2;
    c.save();
    try{
      // Snap edges in device pixels even during fractional camera zooms.
      const m=c.getTransform();
      c.resetTransform();
      const px=x=>round(m.e+round(x)*m.a),py=y=>round(m.f+round(y)*m.d);
      function box(x,y,w,h,color){
        const l=px(x),v=py(y),r=px(x+w),b=py(y+h);
        if(l===r||v===b)return;
        c.fillStyle=color;c.fillRect(l,v,r-l,b-v);
      }
      function line(x,y,a,b,color){
        const n=max(1,abs(a-x),abs(b-y));
        for(let i=0;i<=n;i++)box(x+(a-x)*i/n,y+(b-y)*i/n,1,1,color);
      }
      function bar(x,y,w,h,color){box(X+x,Y+y,w,h,color)}
      c.globalAlpha=alpha*fade*.38;
      bar(-12,1,25,2,ink);
      if(!lite)for(let i=0;i<3;i++)bar(-10+3*i+sin(clock*4+i)*2,4+i*2,20-i*5,1,i===1?board:ink);
      c.globalAlpha=alpha*fade;
      if(rowing){
        for(let i=0;i<(lite?3:7);i++){
          const d=12+(i*3+clock*12)%22;
          if(d>boat.wake)continue;
          const x=-boat.dx*d,y=-boat.dy*d*.55;
          bar(x-2,y+1+(i%2?1:-1)*d*.12,5-i%3,1,i%3?foam:cream);
        }
      }
      bar(-16,0,6,1,foam);bar(10,1,7,1,foam);
      if(landing){
        const x=round(landing.edge.x),y=round(landing.edge.y),n=Y-4-y;
        // A short removable ladder bridges the tide gap, including low tide.
        for(let j=0;j<=n;j++){
          const u=round(x+(X-x)*j/n);
          box(u-3,y+j,7,1,j%3?wood:board);
          box(u-4,y+j,1,1,ink);box(u+4,y+j,1,1,ink);
        }
      }
      bar(-13,-5,27,5,ink);bar(-11,-5,23,2,wood);
      bar(-10,-6,21,1,board);
      const oarX=round(7*sin(stroke)),oarY=round(1.5+1.5*cos(stroke));
      if(rowing)line(X+oar,Y-8,X+oar+2-oarX,Y-10-oarY,board);
      // One shared prop, with a reversible hand-over from the town side.
      // A seated passenger stows it at the far end, clear of the oars.
      let held=null, produce=null;
      if(life&&(basket||slip||purpose===3)){
        const give=ease((u-.26-rhythm)/.45);
        const weight=basket?0:trip[1]===1?give:1-give;
        const owner=weight>=.5?peer:traveler;
        if(owner){
          const hand=(p,host)=>{
            const bob=p.walking&&round(sin(clock*10+(host?2:0)))?1:0;
            const anchor=point(p.x+(host?-3:basket?4:3),p.y-3-bob);
            return p.aboard?between(anchor,point(X+7,Y-7),p.aboard):anchor;
          };
          const left=hand(traveler,false);
          const obj=peer&&weight?between(left,hand(peer,true),weight):left;
          const x=round(obj.x),y=round(obj.y-(basket?beat(.12,.89):pass));
          held={x,y,owner};
          if(basket&&act===0&&give<1){
            produce=point(round(peer.x-3+(x-peer.x+3)*give),
              round(peer.y-5+(y-peer.y+3)*give-2*sin(Math.PI*give)));
          }
        }
      }
      function person(p,second){
        if(!p)return;
        const {role,aboard,walking}=p, seated=aboard>.85;
        const pool=act===4?beat(second?.02:.15,second?.84:.98,.23):0;
        const face=pool>.2?-1:p.face;
        const x=round(p.x),y=round(p.y+aboard*(Y-boat.y));
        const swing=walking?round(sin(p.stride===undefined?clock*10+(second?2:0):p.stride*1.1)):0;
        const rower=rowing&&second===crew;
        const pull=rower?round(sin(stroke)):round(max(bow,pool));
        const lift=walking&&swing?1:-round(2*pool);
        const coat=[gold,jade,berry,vest][role],trim=[red,cream,gold,blue][role];
        function mark(a,b,w,h,color){box(x+(face>0?a:1-a-w),y-b,w,h,color)}
        if(!aboard){c.globalAlpha=alpha*p.alpha*.36;mark(-3,0,7,1,ink)}
        c.globalAlpha=alpha*p.alpha;
        if(!seated){
          mark(-1-swing,3,1,3,blue);mark(1+swing,3,1,3,ink);
          mark(-1-swing,0,2,1,ink);mark(1+swing,swing?1:0,2,1,ink);
        }
        mark(-2,7+lift,5,5,ink);mark(-2,7+lift,4,4,coat);
        mark(1,7+lift,1,3,trim);mark(-2,8+lift,4,1,trim);
        const nod=act===4?pool:act===1?bow:act===2||act===3?pass*.55:0;
        const h=lift+(act>=0?-round(nod):talk&&sin(clock*4+(second?3:0))>.8?1:0);
        mark(-2+pull,10+h,4,2,ink);mark(-1+pull,10+h,3,2,skin);
        mark(1+pull,10+h,1,1,ink);
        mark(-2+pull,11+h,role===1?4:5,1,role===1?red:ink);
        mark(-1+pull,12+h,3,1,[blue,red,board,cream][role]);
        if(role===0)mark(1+pull,11+h,1,1,gold);
        if(role===1)mark(-3+pull,11+h,1,2,red);
        if(role===2){mark(-3+pull,11+h,7,1,gold);mark(-2+pull,10+h,1,3,ink)}
        if(role===3){
          mark(-2+pull,13+h,4,1,cream);mark(pull,12+h,1,1,blue);
          mark(-2,6+lift,4,1,cream);mark(-2,4+lift,4,1,blue);
          mark(-3,7+lift,1,3,blue);
        }
        const speaking=talk&&act<0&&((floor((seconds-18)*1.5)%2===1)===second);
        const hand=speaking?7+round(sin(clock*9)):rower?6:4+lift;
        mark(-1,6+lift,2,2,coat);
        const salute=act===5?beat(second?.03:.17,second?.81:.96,.15):0;
        const prop=basket&&second?produce:held;
        const reachProp=prop&&aboard<.35&&(p===prop.owner||prop===produce||pass>.1);
        if(reachProp&&abs(prop.x-x)<=6){
          const direction=Math.sign(prop.x-x);
          const gripX=prop.x-direction*(prop===produce?0:2);
          const gripY=prop.y-(basket&&second?0:basket?2:0);
          line(x+direction,y-5-lift,gripX,gripY,coat);
          box(gripX,gripY,1,1,skin);
        }else if(salute>.1){
          const reach=round(4*salute), flick=round(sin(clock*8+(second?0:2))*salute);
          mark(2,6,2,2,coat);mark(3,6+reach,1,reach+1,coat);
          mark(3+flick,7+reach,1,2,skin);
          mark(3,6+reach,1,1,gold);
        }else if(pool>.15){
          // The guide points downslope. The visitor follows and kneels.
          const reach=round(pool*(second?4:2));
          mark(2,5+lift,2,2,coat);
          mark(3,4+lift,reach,1,trim);
          mark(3+reach,3+lift,1,1,skin);
        }else if(meet>.05){
          const grip=round((peer.x+traveler.x)/2), gy=round((peer.y+traveler.y)/2)-5+round(sin(4*Math.PI*u)*meet);
          const elbow=round((abs(grip-x)-2)*meet);
          const level=round(4+(y-gy-4)*meet);
          mark(1,6,2,2,coat);mark(2,level+1,elbow,2,coat);
          mark(2+elbow,level,1,1,skin);
        }else if(p.wave){
          mark(2,8,1,3,coat);mark(3,9,1,2,coat);mark(3+round(sin(clock*9)),10,1,1,skin);
        }else{
          mark(0,hand,2,1,coat);mark(2+swing+pull,hand,1,1,skin);
        }
        if(speaking){
          // Alternating speech tails, with a different rhythm for each errand.
          mark(1,15,2,2,ink);mark(-3,20,10,5,ink);mark(-2,19,8,3,cream);
          const count=1+floor((seconds*6+purpose)%3);
          for(let j=0;j<count;j++)mark(j*2,18,1,1,wood);
        }
      }
      person(peer,true);person(traveler,false);
      if(held){
        const {x,y,owner}=held;
        c.globalAlpha=alpha*owner.alpha;
        if(basket){
          // A bent willow handle and two contrasting colours of produce.
          box(x-2,y-3,1,3,wood);box(x+2,y-3,1,3,wood);box(x-1,y-4,3,1,wood);
          box(x-2,y-1,5,4,ink);box(x-1,y,3,2,board);
          box(x-3,y-1,7,1,wood);box(x-2,y-1,5,1,gold);
          if(produce){
            box(produce.x-1,produce.y,2,2,red);box(produce.x+1,produce.y,1,2,jade);
            box(produce.x,produce.y-1,2,1,jade);
          }else if(u>.5){box(x-1,y-2,2,1,red);box(x+1,y-2,1,1,jade)}
        }else if(slip){
          box(x-2,y-2,5,5,ink);box(x-1,y-2,3,4,cream);
          box(x-1,y-2,3,1,red);box(x-1,y,2,1,blue);
        }else{
          box(x-2,y-2,5,5,ink);box(x-2,y-2,4,4,board);
          box(x-2,y,4,1,wood);box(x-2,y-2,4,1,cream);
          box(x,y-2,1,4,red);box(x-1,y-3,3,1,red);
        }
        if(owner.aboard<.35){
          if(owner===traveler||pass>.1&&x-round(traveler.x)<=6)box(x-2,y-(basket?2:0),1,1,skin);
          if(owner===peer||pass>.1&&round(peer.x)-x<=6)box(x+2,y,1,1,skin);
        }
      }
      c.globalAlpha=alpha*fade;
      bar(-14,-5,29,2,ink);bar(-13,-4,27,1,cream);bar(-12,-3,25,2,wood);
      bar(-11,-3,23,1,red);bar(-10,0,21,1,ink);
      for(const x of [-14,12]){bar(x,-6,3,2,board);bar(x,-7,3,1,ink)}
      if(day<.58){
        bar(10,-10,1,6,ink);bar(9,-10,3,3,'#ffab44');bar(10,-9,1,2,'#fff3a2');
        if(!lite){c.globalAlpha=alpha*fade*.65;bar(8,3,4,1,'#ffd37a');bar(9+sin(clock*5),6,2,1,'#ffa442')}
      }
      c.globalAlpha=alpha*fade;
      if(rowing){
        const x=X+oar+dir*oarX,y=Y+oarY;
        line(X+oar-dir*round(oarX*.5),Y-9,x,y,ink);
        line(X+oar+1-dir*round(oarX*.5),Y-9,x+1,y,board);
        box(x-1,y-1,4,2,wood);box(x,y-1,3,1,board);
        if(oarY>=2){box(x-3,y+1,7,1,foam);box(x-5,y,1,1,cream);box(x+5,y-1,2,1,foam)}
      }else bar(-9,-3,14,1,board);
    }finally{c.restore()}
    return state;
  }
  return Object.freeze({locate,paint});
})();
