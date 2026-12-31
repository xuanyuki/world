// One transit per visit. The caller owns travel time. Phase drives only the
// water, rigging and lights, so a seek and a live frame share the same route.
function paintVessels({c,W,H,rect,ellipse,line,poly,mix,light,day,phase,minute,
  waterLine,offset=waterLine-184,foam,ink,wind,lite,still,vessels,passageProgress=.18,rear=false,panorama=false}){
  const visit=Array.isArray(vessels)?vessels[0]:vessels;
  const p=passageProgress;
  if(!visit || p<=0 || p>=1)return;
  const pos=panorama?Archipelago.passage(visit,p):null;
  if(panorama && !pos)return;
  const {kind,seed}=visit;
  // Distances from the waterline origin to the bow, transom and wake tip.
  const [bow,stern,trail,inset,heave,rate,heading]={
    yacht:    [35,31, 43,18, .82,.59, 1],
    fishing:  [24,22, 28,16,1.44,.73,-1],
    liner:    [34,32, 24, 0, .53,.31, 1],
    speedboat:[22,19,104,21,1.16,1.34,-1],
    sail:     [15,14, 17,17,1.22,.48, 1]
  }[kind];
  const dir=pos?pos.dir:(seed&1?-heading:heading);
  const far=kind==="liner",fast=kind==="speedboat";
  const round=Math.round,sin=Math.sin;
  const t=still?0:phase, cycle=t*rate+(seed%193)*.23;
  const wx=(wind?.x??0)*dir,wy=wind?.y??0;
  // One linear crossing, including room for the bow and the last wake pixel.
  const behind=pos?pos.rear:rear || far, scale=pos?pos.scale:(behind && !far ? .56 : 1);
  const nose=Math.ceil((bow+3)*scale),tail=Math.ceil((stern+trail+5)*scale);
  const distance=(W+nose+tail)*p-nose;
  const x=pos?pos.x:(dir===1?distance:W-distance);
  const bob=heave*(sin(cycle)+.26*sin(1.76*cycle+.85));
  let y;
  if(pos){
    y=Archipelago.waterY(pos,offset,bob);
  }else if(behind){
    // Tidal motion is smaller at this distance from the shore.
    y=164+offset*.1+bob*scale;
  }else{
    // Bend south around both pairs of foreground reefs at x=150 and 602.
    const d=Math.min(Math.abs(x-150),Math.abs(x-602));
    const bend=Math.min(1,Math.max(0,(96-d)/53));
    y=H-inset+(inset-13)*bend*bend*(3-2*bend)+offset*.42+bob;
  }
  c.save();
  if(scale<1){
    // Snap distant craft to the pixel grid, preserving one-pixel lamps and foam.
    const px=v=>round(v*scale);
    const span=(a,w)=>Math.max(1,px(a+w)-px(a));
    const [r,e,l,f]=[rect,ellipse,line,poly];
    rect=(a,b,w,h,color)=>r(px(a),px(b),span(a,w),span(b,h),color);
    ellipse=(a,b,w,h,color)=>e(px(a),px(b),px(w),px(h),color);
    line=(a,b,m,n,color)=>l(px(a),px(b),px(m),px(n),color);
    poly=(points,color)=>f(points.map(([a,b])=>[px(a),px(b)]),color);
    c.globalAlpha*=.72;
  }
  c.translate(round(x),round(y));
  c.scale(dir,1);
  const alpha=c.globalAlpha;
  const opacity=a=>{c.globalAlpha=alpha*a;};
  const dusk=Math.min(1,Math.max(0,(.78-day)/.5));
  const night=dusk*dusk*(3-2*dusk);
  const white=light("#fffbee","#a2c3d7"),shade=light("#bbd7d7","#4a6785");
  const blue=light("#245377","#183655"),glass=light("#39859a","#27526d");
  const coral=light("#e65337","#a73741"),gold=light("#ffb649","#db7741");
  const window=mix(glass,"#ffcd69",night),gleam=mix(light("#a3e5e3"),"#fff2b2",night);
  const froth=light("#faffef","#9cc9db"),wash=light("#68cecc","#315a80");
  const nav=dir>0?"#68ffbc":"#ff6662";

  function lamp(a,b,color,radius=3){
    if(!night)return;
    if(!lite){
      opacity(.16*night);
      ellipse(a,b,radius,radius,color);
      opacity(.31*night);
      ellipse(a,b,2,1,color);
    }
    opacity(night);
    rect(a,b,1,1,color);
    opacity(1);
  }
  function shimmer(a,color,count){
    const rows=Math.min(lite?2:count,Math.floor((H-round(y)-2)/2));
    for(let j=0;j<rows;j++){
      const k=sin(t*.82+a*.34-2.2*j);
      opacity((1-j/count)*(.65+k*.15)*night);
      rect(a+k*(1+j*.55)-2,2+j*2,3+(j%3)+k,1,color);
    }
    opacity(1);
  }
  function pennant(a,b,len){
    // The apparent wind at the mast includes the ship's own forward speed.
    const side=wx>(kind==="sail"?.18:.78)?1:-1;
    for(let j=1;j<=len;j++){
      const v=j/len,h=round(v*(sin(t*1.06-j*.61)+wy+.35));
      rect(a+side*j,b+h,1,v>.75?1:2,v>.55?coral:gold);
    }
  }
  function wake(){
    const spread=fast?Math.min(7,panorama?Math.max(0,H-5-round(y)):H-5-round(y)):far?2:kind==="sail"?2.5:4;
    const aft=3-stern;
    opacity(far?.27:.4);
    ellipse(-2,1,round((bow+stern)*.48),far?1:2,ink);
    if(!lite){
      opacity(.24);
      rect(-stern+6,3,bow+stern-13,1,blue);
      rect(-stern+3+sin(cycle)*2,5,stern-2,1,wash);
    }
    if(fast){
      opacity(.46);
      poly([[aft,0],[aft-41,-3],[aft-94,-5],[aft-59,0],[aft-96,7],
        [aft-32,5],[aft,2]],wash);
      opacity(.72);
      poly([[aft+6,1],[aft-9,-2],[aft-24,0],[aft-59,2],[aft-23,3]],foam);
    }
    // Two diverging, broken crests. Bubbles advect astern and disappear
    // before wrapping back to the screw.
    const count=Math.ceil(trail/(lite?7:3.6));
    for(const side of [-1,1]){
      for(let i=0;i<count;i++){
        const q=i/count+t*(fast?.082:far?.046:.091)+(side+1)*.161;
        const u=q-Math.floor(q), ripple=sin(cycle-24*u+side*2);
        const width=round(2+(1-u)*5+(1+ripple)*1.75);
        const h=side*(.45+spread*u)+ripple*(fast?1.1:.6);
        opacity((1-u)*(.74+.22*ripple));
        rect(aft-trail*u-width*.55,1+h,width,1,i%3===0?wash:foam);
        if(!lite && (fast || i%2===0)){
          opacity(.52*(1-u));
          rect(aft-trail*u+2,1+h*.47,2+i%4,1,i%3?froth:wash);
        }
      }
    }
    opacity(1);
    if(fast){
      // Rooster tail and discrete drops following short ballistic arcs.
      const crest=round(sin(cycle)*1.4);
      poly([[aft+1,1],[aft-6,-3],[aft-14,-5+crest],[aft-11,-2],
        [aft-26,-3],[aft-20,0],[aft-35,1],[aft-5,2]],foam);
      line(aft-4,-1,aft-12,-5+crest,froth);
      const n=lite?7:19;
      for(let i=0;i<n;i++){
        const q=t*.27+i*.618,u=q-Math.floor(q);
        opacity(1-u*u);
        rect(aft-3-u*(16+i%7*5),1-(4+i%6)*4*u*(1-u),i%3?1:3,1,froth);
      }
      opacity(1);
    }
  }

  function yacht(){
    // Open stern terraces, two glazed decks and a flying bridge.
    rect(-25,-12,31,6,ink);
    rect(-24,-11,11,4,shade);
    for(let i=0;i<3;i++)rect(-29+i*2,-8-i*2,6,1,white);
    line(-11,-18,-8,-25,ink,2);line(-10,-18,-7,-25,white);
    line(-7,-24,-9,-29,ink);rect(-4,-28,1,8,ink);
    const sweep=1+round(3*Math.abs(Math.cos(t*.76)));
    rect(-7-sweep,-25,2*sweep+1,2,ink);
    rect(-7-sweep,-25,2*sweep+1,1,white);
    rect(0,-23,3,4,ink);rect(0,-23,3,2,white);
    poly([[-17,-19],[4,-19],[11,-13],[-18,-12]],ink);
    poly([[-15,-18],[3,-18],[9,-13],[-16,-13]],window);
    rect(-17,-18,4,5,shade);rect(-9,-18,1,5,white);
    line(-3,-18,-1,-14,ink);line(1,-18,5,-14,gleam);
    rect(-20,-20,25,2,ink);rect(-20,-20,24,1,white);
    poly([[-22,-14],[12,-14],[20,-7],[-24,-7]],ink);
    poly([[-20,-13],[11,-13],[17,-7],[-20,-7]],white);
    poly([[-16,-12],[10,-12],[15,-8],[-18,-8]],blue);
    for(let j=0;j<4;j++){
      const a=-15+j*7;
      rect(a,-11,5,3,window);line(a+1,-11,a+3,-9,gleam);
    }
    line(10,-11,13,-9,gleam);
    rect(-25,-14,38,1,white);
    // Stainless foredeck rail, teak trim and a flared clipper bow.
    line(17,-10,33,-12,shade);
    for(let i=0;i<4;i++)rect(18+i*5,-10-Math.floor(i*.65),1,4,shade);
    rect(-32,-12,1,6,ink);pennant(-32,-12,5);
    poly([[-32,-8],[12,-8],[35,-10],[31,-5],[24,1],[-25,1],[-32,-3]],ink);
    poly([[-30,-7],[11,-7],[33,-9],[29,-5],[23,-1],[-25,-1],[-30,-4]],white);
    poly([[-30,-5],[3,-5],[31,-8],[24,-2],[-26,-2]],shade);
    poly([[-28,-4],[7,-4],[30,-7],[23,0],[-24,0]],blue);
    rect(-29,-6,24,1,gold);
    for(let i=0;i<5;i++)rect(-21+5*i,-4,3,2,window);
    for(const a of [11,16,21])rect(a,-5,2,2,gleam);
    rect(-33,-3,7,1,shade);rect(27,-8,3,1,ink);
    lamp(-4,-28,"#fff7d6");lamp(15,-8,nav);lamp(-29,-6,"#ffe6ab");
    if(night){shimmer(-10,"#ffc674",5);shimmer(15,nav,3);}
  }

  function fishing(){
    const timber=light("#a9613b","#69424b"),teal=light("#18767a","#23536a");
    // Derrick, pulley and a mesh bag with cork floats hanging over the stern.
    const swing=round(sin(cycle-.8)*1.55+wx);
    const net=-21+swing;
    line(-20,-24,-4,-30,ink);line(-4,-30,7,-16,ink);
    line(-4,-30,-4,-8,ink,2);line(-4,-29,-4,-9,gold);
    line(-5,-11,-21,-24,ink,2);line(-5,-12,-21,-25,timber);
    rect(-22,-26,3,3,ink);rect(-21,-25,1,1,gold);
    line(-21,-23,net,-19,ink);
    line(net,-19,net-4,-15,ink);line(net,-19,net+4,-15,ink);
    poly([[net-5,-15],[net+5,-15],[net+3,-10],[net,-8],[net-4,-10]],ink);
    for(let j=0;j<4;j++){
      for(let i=-3;i<=3;i++){
        if(Math.abs(i)+j*.6<4 && (i+j)%2===0)rect(net+i,-14+j,1,1,shade);
      }
    }
    for(let i=-4;i<=4;i+=2)rect(net+i,-16,2,2,i%4?white:gold);
    rect(-9,-25,11,1,ink);pennant(-4,-30,6);
    rect(-15,-13,6,6,ink);rect(-14,-12,4,4,teal);
    rect(-15,-11,6,1,gold);rect(-9,-10,6,2,timber);
    // Forward wheelhouse with a visor, chimney and a rail at the prow.
    rect(2,-23,3,7,ink);rect(2,-21,2,3,coral);
    line(10,-17,12,-24,ink);
    rect(0,-18,16,11,ink);rect(1,-17,14,10,white);
    rect(1,-16,3,9,shade);rect(5,-16,9,5,ink);
    rect(6,-15,3,3,window);rect(10,-15,3,3,window);
    rect(10,-15,1,2,gleam);rect(2,-15,2,3,blue);
    rect(-1,-19,19,2,ink);rect(-1,-19,18,1,coral);
    line(16,-11,23,-13,ink);rect(21,-12,1,5,ink);
    poly([[-23,-9],[0,-8],[24,-10],[20,-4],[15,1],[-17,1],[-22,-3]],ink);
    poly([[-21,-8],[-6,-7],[22,-9],[16,-1],[-17,-1]],teal);
    line(-21,-7,2,-7,gold);line(3,-7,22,-9,gold);
    rect(-17,-3,34,3,coral);rect(-18,-4,35,1,white);
    line(16,-4,20,-7,white);rect(16,-7,3,1,ink);
    for(const a of [-15,-8]){
      rect(a,-8,4,6,ink);rect(a+1,-6,2,2,teal);
    }
    rect(0,-10,6,4,coral);rect(1,-11,4,6,coral);
    rect(2,-10,2,4,white);rect(0,-9,6,2,white);rect(2,-9,2,2,ink);
    rect(-10,-24,3,2,gold);
    lamp(-4,-30,nav);lamp(-9,-23,"#ffdc65",5);lamp(15,-16,"#fff8bc");
    if(night){shimmer(-9,"#ffad44",4);shimmer(9,"#ffde97",5);}
  }

  function liner(){
    // A distant packet steamer. The two plumes drift with the wind.
    const smoke=light("#ebf0de","#769bbb");
    for(const a of [-13,-1]){
      const n=lite?2:5;
      for(let j=0;j<n;j++){
        const f=t*.097+a*.071+j/n,u=f-Math.floor(f);
        opacity(.49*(1-u));
        ellipse(a+u*(wx*10-12),-22-u*(2-wy)+.5*sin(u*5),2+round(u*3),1+round(u*2),smoke);
      }
      opacity(1);
      poly([[a-3,-22],[a+2,-22],[a+4,-14],[a-1,-14]],ink);
      rect(a-1,-20,4,5,coral);rect(a,-20,1,5,gold);
      rect(a-3,-22,6,2,ink);
    }
    line(-25,-20,-24,-6,ink);line(20,-23,19,-7,ink);
    line(20,-20,29,-7,shade);line(-25,-19,-16,-12,shade);
    rect(17,-19,7,1,ink);pennant(-25,-20,4);
    rect(-23,-11,46,6,ink);rect(-19,-14,38,6,ink);
    rect(-18,-14,36,4,white);rect(-22,-11,44,5,white);
    rect(7,-16,11,3,white);rect(8,-15,11,1,blue);
    for(let j=0;j<12;j++)rect(j*3-17,-13,2,1,j%5===0?glass:window);
    for(let j=0;j<14;j++)rect(j*3-20,-9,2,2,j%6===2?glass:window);
    for(const a of [-19,-11,-3,5,13]){
      rect(a,-11,6,1,coral);rect(a+1,-10,4,1,gold);
    }
    poly([[-32,-7],[20,-7],[34,-8],[26,1],[-26,1]],ink);
    poly([[-30,-6],[30,-6],[25,0],[-26,0]],blue);
    rect(-31,-7,60,1,white);rect(-26,-2,53,2,coral);
    for(let j=0;j<17;j++)rect(j*3-24,-5,1,1,j%4===0?shade:gleam);
    lamp(-25,-20,"#fff1bc");lamp(20,-23,"#fff1bc");lamp(25,-7,nav);
    if(night){
      for(const a of [-19,-9,1,12,20])shimmer(a,"#ffd277",3);
    }
  }

  function speedboat(){
    const scarlet=light("#ff4a28","#c52b45"),stripe=light("#ffcd35","#ea7c32");
    const lift=round(sin(cycle+.9));
    // Outboard, helmeted driver and swept glass windscreen.
    rect(-20,-7,6,8,ink);rect(-19,-6,4,1,coral);rect(-19,-4,4,1,shade);
    poly([[-12,-10],[-9,-10],[-4,-5],[-12,-5]],blue);
    line(-7,-5,-4,-10,ink,3);line(-4,-9,2,-6,stripe);
    rect(-6,-13,5,5,ink);rect(-5,-14,3,2,white);rect(-6,-13,5,2,white);
    rect(-5,-10,3,1,coral);rect(-2,-12,2,1,gleam);
    poly([[-1,-11],[4,-11],[12,-6],[0,-5]],ink);
    poly([[0,-10],[4,-10],[10,-6],[2,-6]],glass);
    line(4,-10,9,-7,gleam);
    poly([[-16,-7],[6,-7],[22,-9+lift],[20,-6+lift],[9,0],[-14,1]],ink);
    poly([[-15,-6],[6,-6],[20,-8+lift],[9,-1],[-14,0]],scarlet);
    poly([[-15,-6],[5,-6],[20,-8+lift],[5,-3],[-10,-3]],white);
    poly([[-10,-3],[16,-6+lift],[8,-2],[-14,-1]],stripe);
    line(-14,-1,1,-2,coral);line(3,-2,12,-5+lift,coral);
    for(let j=0;j<3;j++)line(-11+j*3,-5,-10+j*3,-4,ink);
    lamp(9,-7,nav);lamp(-17,-6,"#fff3ce");
    if(night)shimmer(8,nav,3);
  }

  function sail(){
    const orange=light("#f5603d","#bc4958"),lemon=light("#ffcf54","#d5784a");
    const luff=round(1.1*sin(cycle+.32)+1.3*wx),heel=round(sin(cycle-.75)-wx);
    // A loose-footed main with two diagonal panels and a small white jib.
    line(heel,-31,0,-4,ink);line(heel,-29,13,-6,shade);
    const foot=-13+luff;
    poly([[heel-1,-28],[-8+luff,-20],[foot,-12],[foot,-8],[-1,-8]],orange);
    poly([[-7+luff,-21],[-2,-17],[-2,-14],[-9+luff,-18]],lemon);
    poly([[-10+luff,-16],[-2,-11],[-2,-9],[-12+luff,-13]],white);
    line(foot,-8,0,-8,ink);
    poly([[heel+2,-25],[8+luff,-17],[12,-8],[2,-8]],white);
    poly([[7+luff,-17],[12,-8],[9,-8]],shade);
    line(2,-10,10,-10,gold);pennant(heel,-31,6);
    rect(-9,-8,3,3,blue);rect(-9,-9,2,2,gold);
    poly([[-14,-6],[15,-7],[10,-1],[6,1],[-10,1]],ink);
    poly([[-13,-5],[13,-6],[9,-1],[-10,-1]],white);
    rect(-10,-3,21,2,orange);rect(-4,-6,9,2,shade);
    for(const a of [-2,2])rect(a,-5,2,1,ink);
    lamp(heel,-31,"#ffe4a8");lamp(9,-6,nav,2);
    if(night)shimmer(1,"#ffc65a",4);
  }

  wake();
  ({yacht,fishing,liner,speedboat,sail})[kind]();
  // A small bow wave sits in front of the waterline, not the deck.
  const cut=bow-(fast?12:far?8:6);
  rect(2-stern,0,stern-5,1,wash);
  line(cut-7,1,cut,-1,foam);
  rect(cut+1,-1,fast?6:3,1,froth);
  if(!lite){
    rect(cut-14+sin(cycle)*2,2,8,1,foam);
    rect(1-stern,1,5,1,froth);
    if(fast || kind==="yacht"){
      for(let i=0;i<(fast?8:3);i++){
        const q=t*.32+i*.382,u=q-Math.floor(q);
        rect(cut+2-u*(7+i),1-(2+i%4)*4*u*(1-u),2,1,froth);
      }
    }
  }
  c.restore();
}
