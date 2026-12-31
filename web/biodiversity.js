// Tree order is tied to the island seed, independently of drawing depth.
const islandTrees=[
  ["海松","#328069","#246a52","#246a52","#2e665f"],
  ["红枫","#b7ce58","#699746","#e3412b","#8a6462"],
  ["白桦","#abd65c","#74b956","#eeb544","#adbbc4"],
  ["山樱","#f599af","#67ad66","#d57242","#a78386"],
  ["垂柳","#8dcf71","#4c9d65","#cfaa4e","#779899"],
  ["银杏","#afcd57","#81aa48","#f7c23b","#a99e83"],
  ["冷杉","#308681","#24685d","#24685d","#265b58"]
];
const treeOrders=new WeakMap();
function treeOrder(layout){
  if(treeOrders.has(layout))return treeOrders.get(layout);
  const order=[];
  let state=layout.seed;
  while(order.length<layout.sites.length){
    const pool=islandTrees.slice();
    while(pool.length){
      state=(Math.imul(1664525,state)+1013904223)>>>0;
      const i=Math.floor(state/4294967296*pool.length);
      order.push(pool.splice(i,1)[0]);
    }
  }
  treeOrders.set(layout,order);
  return order;
}
function forestSpecies(layout,nTree){
  return treeOrder(layout).slice(0,nTree).map(row=>row[0]);
}
// Each plot has its own flowering, fruiting and leaf-fall windows each year.
// No draw-time random calls: revisiting a frame restores the same trees.
function treeSeason(kind,seed,index,minute){
  const name=kind[0],season=Math.floor(minute/360)%4,age=minute%360/360;
  const evergreen=name==="冷杉"||name==="海松";
  let z=(seed^Math.imul(index+1,0x85ebca6b)^Math.imul(1+Math.floor(minute/1440),0x9e3779b9))>>>0;
  const rand=()=>{
    z=Math.imul(z^(z>>>16),0x7feb352d);
    z=Math.imul(z^(z>>>15),0x846ca68b);
    return ((z^(z>>>16))>>>0)/4294967296;
  };
  const clamp=n=>Math.min(1,Math.max(0,n));
  const delay=rand()*.18,flush=rand()*.15,harvest=rand();
  const turn=season===2&&!evergreen?clamp((age-delay-(name==="垂柳"?.12:0))/.32):0;
  const shed=season===2&&!evergreen?clamp((age-.64-delay)/.18):0;
  const sprout=season===0&&!evergreen?clamp((age-flush)/.23):1;
  const canopy=evergreen?1:season===3?0:sprout*(1-shed);
  const blossom=name==="山樱"&&season===0&&age>flush+.04&&age<.5+delay;
  const laden=harvest>.14 && ((name==="山樱"&&season===1&&age>.04+delay&&age<.78+flush)
    ||(name==="银杏"&&season===2&&age>delay&&age<.78+flush)
    ||(evergreen&&season===2&&age>delay));
  return {canopy,evergreen,turn,shed,blossom,fruit:laden?2+Math.floor(rand()*5):0,delay};
}
// Turn each branch around the break, then rasterize it on the island's pixel
// grid. Rotating a canvas full of tiny fillRects would blur the colour runs.
function fallingPens(pens,x,y,angle,ground,wx=1,wy=0){
  const cos=Math.cos(angle),sin=Math.sin(angle),round=Math.round;
  // The coast is viewed slightly from above. Rotate about the horizontal
  // axis across the wind, projecting the depth component onto the ground.
  const depth=.23*wy;
  const xx=wy===0?cos:1-wx*wx*(1-cos),xy=-wx*sin;
  const yx=wx*(sin-depth*(1-cos)),yy=cos-depth*sin;
  const point=(a,b)=>[round(x+(a-x)*xx+(b-y)*xy),round(y+(a-x)*yx+(b-y)*yy)];
  const resting=(a,b)=>{
    const [u,v]=point(a,b);
    return [u,Math.min(v,ground)];
  };
  const line=(a,b,d,e,color,size=1)=>pens.line(...resting(a,b),...resting(d,e),color,size);
  const poly=(vertices,color)=>pens.poly(vertices.map(([u,v])=>resting(u,v)),color);
  const rect=(a,b,w,h,color)=>{
    for(let j=0;j<h;j++)line(a,b+j,a+w-1,b+j,color);
  };
  // Intersect horizontal scan lines with the rotated ellipse. The short
  // axis stays perpendicular to the long one even on a tilted birch crown.
  const ellipse=(a,b,rx,ry,color)=>{
    const [u,v]=point(a,b),r2=(rx*yx)**2+(ry*yy)**2,r=Math.sqrt(r2);
    if(r<.5){
      const w=round(Math.hypot(xx*rx,xy*ry));
      if(v<=ground)pens.rect(u-w,v,w*2+1,1,color);
      return;
    }
    const shift=wy===0?wx*sin*cos*(rx*rx-ry*ry)/r2:(xx*yx*rx*rx+xy*yy*ry*ry)/r2;
    const half=rx*ry/r*(wy===0?1:Math.abs(xx*yy-xy*yx));
    for(let dy=-round(r);dy<=round(r) && v+dy<=ground;dy++){
      const w=round(half*Math.sqrt(Math.max(0,1-dy*dy/(r2+.1))));
      pens.rect(u+round(dy*shift)-w,v+dy,w*2+1,1,color);
    }
  };
  return {rect,line,poly,ellipse};
}
// Rank the exposed crowns independently of the weather and the scene's RNG.
// Mark only the temporary depth-sorted records, never the saved planting order.
function chooseFestivalTrees(trees,nTree,festival){
  const live=trees.filter(t=>t.i<nTree);
  const choices=live.map((tree,j)=>{
    const [x,y,h]=tree.site;
    let z=festival.seed^Math.imul(tree.i+1,0x9e3779b9);
    z=Math.imul(z^(z>>>16),0x7feb352d);
    z=Math.imul(z^(z>>>15),0x846ca68b);
    z=(z^(z>>>16))>>>0;
    const fir=tree.kind[0]==="冷杉"||tree.kind[0]==="海松";
    let score=h*.5+14*(z/4294967296)+(fir&&festival.kind==="christmas"?50:0);
    for(let k=j+1;k<live.length;k++){
      const [u,v,b]=live[k].site;
      if(Math.abs(x-u)<b*.32+3 && v-b<y-h*.53)score-=v-b<=y-h+4?28:9;
    }
    return {tree,x,z,score};
  }).sort((a,b)=>b.score-a.score);
  const selected=[];
  for(const {tree,x,z} of choices){
    if(selected.some(other=>Math.abs(other-x)<31))continue;
    tree.ornament=z;
    selected.push(x);
    if(selected.length===(nTree<7?1:nTree<20?2:3))break;
  }
}
// Pixel runs use 1 for the outline, 2 for the body, 3 for the accent, 4 for light.
const forestCharms={
  embroider: ["#7e234f","#fd385d","#1ac8af","#ffe453",["..141..",".12321.","1234321","1342431","1234321",".13231.",".2.4.3.","2.242.3"]],
  splash: ["#205793","#40c4ff","#c8e1f8","#f5ffff",["...2...",".2.4.2.","..222..","1434341","1232321",".14331.","..111.."]],
  torch: ["#462238","#e74328","#ffae2c","#ffec97",[".13331.","1223221","1234321","1223221","1213121",".12321.","..121..","...3..."]],
  naadam: ["#19356a","#2277b7","#ee4a3a","#fffae1",["..121.2",".14443.","1433341","1434341","1433341",".14441.","..121.."]],
  autumnDrum: ["#622641","#d7363b","#fba34f","#ffde8c",["2..1..2",".3...3.",".14441.","1333331","1242421","1323231","1434341",".13331."]],
  harvest: ["#745121","#f9b923","#79b044","#ffea78",["..242..",".24322.","24.3.42","2.32..2","..323.2",".3.23..","..333..","...1..."]],
  spring:  ["#90233c","#ee3734","#ff9935","#ffed99",[".13331.","1223321","1234321","1234321","1223321",".13331.","...3...","..222.."]],
  lantern: ["#8b315a","#fa6474","#ffaf48","#fff5bb",["..131..",".12321.","1234321","1344431","1234321",".12321.","..131..","...3..."]],
  arbor:   ["#285540","#6bc54b","#c2f06a","#fff0bc",["....111","11.1331","131121.","12211..",".11211.","...1...","..344.."]],
  qingming:["#436c60","#77aa7c","#c7dfab","#fffae4",["..13.",".1241","1324.","12.4.",".3.3.","..3.."]],
  dragon:  ["#145342","#4eaf64","#f5d571","#fff1ac",["...1...","..141..",".12421.","1223221","1232321",".13331.","...2..."]],
  weave:   ["#762362","#fc548b","#64ddfa","#fff2b0",[".2.....","242....",".21..3.","...1343",".....3."]],
  moon:    ["#a85634","#f7ac39","#ffdb76","#fff9b7",["..131..",".13431.","1344431","1344431","1233321",".12221.","..131.."]],
  nation:  ["#9a253b","#ea272e","#ffae23","#ffe473",["1333331","1224221","1244421","1232321","1222221",".12221.","..121..","...1..."]],
  pumpkin: ["#682938","#f0781c","#ffac23","#fff28c",["...11..",".13231.","1233321","1412141","1233321","1244421",".11211."]],
  solstice:["#aa4436","#e5b68c","#f9dbab","#fffde8",["..111..",".14431.","1444331",".13321.","..111..","...1...","..212.."]],
  snow:    ["#4387b8","#72caf1","#c4f6ff","#ffffff",["...3...",".2.4.2.","..343..","3444443","..343..",".2.4.2.","...3..."]]
};
function paintTreeFestival({kind},z,{X,Y,h,life,name,phase,gust,wx,wy,rect,line,light,mix}){
  const t=phase*.67+(z%71)*.17,round=Math.round;
  if(kind==="christmas" && life.evergreen){
    const fir=name==="冷杉", bulbs=["#ff5055","#ffe266","#68eff7","#ff97d4"];
    const wire=light("#a56d25","#84533c");
    const tiers=h<21?2:3;
    for(let j=0;j<tiers;j++){
      const f=.23+j*(tiers===2?.35:.23),x=X(f),y=Y(f);
      const w=Math.max(2,round(h*(fir?.2:.29)*(1-f*.84)));
      line(x-w,y-1,x,y+1,wire);line(x,y+1,x+w,y-2,wire);
      for(let b=0;b<3;b++){
        const bright=Math.sin(t+j*2+b*1.7)>.24;
        const color=bulbs[(z+j+b)%4];
        const px=x+(b-1)*w,py=y+[-1,1,-2][b];
        rect(px,py,bright?2:1,2,bright?color:mix(color,wire,.57));
        if(bright)rect(px,py,1,1,"#fff9c7");
      }
    }
    const x=X(1),y=Y(1)-2;
    rect(x-2,y-1,5,2,"#f99e22");rect(x-1,y,3,2,"#ffca27");
    rect(x,y-3,1,5,"#ffe65b");rect(x-1,y+2,1,1,"#ffc33a");rect(x+1,y+2,1,1,"#ffc33a");
    rect(x-1,y-1,3,1,Math.sin(t)>.1?"#ffffdb":"#ffdc45");
    return;
  }
  const charm=forestCharms[kind==="christmas"?"snow":kind];
  if(!charm)return;
  const [outline,body,accent,glint,rows]=charm;
  const side=z&1?1:-1;
  // Match a real twig on bare trees and an exposed tier on conifers.
  const f=life.evergreen?(name==="冷杉"?.632:.55):side>0?.809:.706;
  const reach=life.evergreen?(name==="冷杉"?.12:.209):side>0?.181:.199;
  const a=X(f)+side*round(reach*h),b=Y(f)-1;
  const swing=round(wx*(gust*(1.9+1.6*Math.sin(t))+Math.sin(t)*.67));
  const x=a+swing,y=b+2+round(wy*gust*(.7+.42*Math.sin(t)));
  line(a,b,x,y,outline);
  const palette=[outline,body,accent,mix(glint,accent,.24+.22*Math.sin(t*1.7))];
  for(let j=0;j<rows.length;j++){
    const row=rows[j],left=x-(row.length>>1)+round(swing*j*.09);
    for(let k=0;k<row.length;k++){
      if(row[k]!==".")rect(left+k,y+j,1,1,palette[row[k]-1]);
    }
  }
}
// The ranking stays fixed while ice grows, so the first spike shrinks in
// place during a thaw. The branch tips themselves follow the wind each frame.
function paintBranchIce(tips,seed,{ice,thaw,phase,gust,wx,wy,base,h,c,rect,blue,shine}){
  const alpha=c.globalAlpha;
  for(let j=0;j<tips.length;j++){
    let z=seed^Math.imul(j+1,0x9e3779b9);
    z=Math.imul(z^(z>>>16),0x7feb352d);
    tips[j].rank=(z^(z>>>15))>>>0;
  }
  tips.sort((a,b)=>a.rank-b.rank);
  for(let j=0;j<Math.min(tips.length,2);j++){
    const {x,y,rank}=tips[j];
    const threshold=j===0?(seed%43)/100:.55+(seed%50)/100;
    if(ice<=threshold)continue;
    const growth=(ice-threshold)/(1-threshold);
    const len=Math.min(base-y,Math.round(1+growth*Math.min(11,h*.31)*(1+(rank%7-3)*.10)));
    if(len<2)continue;
    const t=phase*.21+(rank%121)/121;
    c.globalAlpha=alpha*.68;
    rect(x,y,1,len,blue);
    if(len>=4)rect(x-1,y,1,Math.ceil(len*.63),blue);
    if(len>=7)rect(x+1,y,1,Math.ceil(len*.32),blue);
    c.globalAlpha=alpha*(.73+.19*Math.sin(t*5));
    rect(x,y,1,Math.max(1,Math.round(len*.48)),shine);
    rect(x,y+len-1,1,1,shine);
    if(thaw && y+len<base){
      const progress=t%1,fall=Math.max(0,(progress-.65)/.35);
      if(progress>.29){
        const px=x+Math.round(wx*gust*fall*2);
        const py=y+len+Math.round((base-y-len)*fall**2*(1+wy*gust*(1-fall)));
        rect(px,py,1,1,shine);
        if(fall && py>y+len+1)rect(px,py-1,1,1,blue);
      }
    }
  }
  c.globalAlpha=alpha;
}
function paintForest({layout,nTree,season,snow:hasSnow,depth=hasSnow?6:0,ice=0,thaw=false,wind,
                      phase,gust,minute=season*360+180,climate,c,impact,festival=null,
                      rect,line,poly,ellipse,light,mix,wood,cream,ink}){
  const order=treeOrder(layout), round=Math.round;
  const wx=wind?.x??1,wy=wind?.y??0;
  const bark=light("#674738","#192f40"),frost=light("#f6fffa","#96b0c2");
  const snow=depth>0,load=Math.floor(depth/8),dust=Math.min(1,Math.sqrt(depth/6));
  const blue=ice>0&&light("#7ec9e9","#5b95c1"),shine=ice>0&&light("#f6ffff","#b8e4ff");
  const colors=new Map();
  const pens={rect,line,poly,ellipse};
  const lost=impact?.trees && impact.seconds>=0 && impact.seconds<9 ? impact.trees : 0;
  const trees=layout.sites.slice(0,nTree+lost).map((site,i)=>({site,kind:order[i],i}));
  trees.sort((a,b)=>a.site[1]-b.site[1]);
  if(festival)chooseFestivalTrees(trees,nTree,festival);
  for(const {site:[x,y,h],kind,i,ornament} of trees){
    const age=i<nTree ? 0 : impact.seconds-(i-nTree)*Math.min(.42,1.7/Math.max(1,lost-1));
    if(age>=6.2)continue;
    const life=treeSeason(kind,layout.seed,i,minute);
    const name=kind[0],base=y-1;
    let leaves=kind[season+1];
    if(season===2)leaves=mix(kind[2],kind[3],round(life.turn*10)/10);
    if(season===0&&!life.blossom&&name==="山樱")leaves=kind[2];
    if(!colors.has(leaves)){
      const night=mix(leaves,"#1c3552",.77);
      colors.set(leaves,[light(mix(leaves,"#253648",.54),"#132f41"),
        light(leaves,night),light(mix(leaves,"#fff7bd",.40),mix(night,"#69829b",.4))]);
    }
    const [shade,leaf,tip]=colors.get(leaves);
    const cap=snow&&dust<1?mix(life.canopy<.58?wood:tip,frost,dust):frost;
    const storm=climate?.gust>=20.8, hinge=base-Math.max(2,round(h*.12));
    function drawTree({rect,line,poly,ellipse},fall=0){
      const breeze=.73+.22*Math.sin(phase*.32+x*.032)+.05*Math.sin(phase*.53+y);
      const lean=(gust*breeze*h*(storm?.29:.17)+(storm?Math.sin(phase*1.6+x)*1.4:0))*(1-fall);
      const X=f=>x+round(wx*lean*f*f),Y=f=>base-round(h*f)+round(wy*lean*.32*f*f);
      // The first exposed plots face the onshore wind. The denser interior
      // collects ice only on scattered trees, independent of planting changes.
      const tips=ice>0 && i<nTree && (i<3 || ((layout.seed^Math.imul(i+1,0x9e3779b9))>>>29)<3)?[]:null;
      const spine=(color,w)=>{
        line(x,fall?hinge:base-w+1,X(.38),Y(.38),color,w);
        line(X(.38),Y(.38),X(.76),Y(.76),color,w);
      };
      spine(bark,h>22?3:2);
      spine(name==="白桦"?cream:wood,h>22?2:1);
      if(!life.evergreen && life.canopy<1){
        const twig=name==="白桦"?cream:wood;
        for(let j=0;j<5;j++){
          const dir=j%2===0?-1:1,branch=.29+.103*j;
          const x1=X(branch+.21)+dir*round(h*(.235-.018*j)),y1=Y(branch+.21);
          line(X(branch),Y(branch),x1,y1,twig);
          line(x1,y1,x1+dir*2,y1-round(h*.13),twig);
          line(x1-dir*2,y1+1,x1+dir*3,y1-2,twig);
          if(snow){
            rect(x1-2,y1-1,depth<2?2:4,1,cap);
            if(load)rect(x1-1,y1-1-load,2+(j%2),load,cap);
          }
          if(tips && life.canopy<.58)tips.push({x:x1+dir,y:y1});
          if(life.canopy>(i*17+j*13)%11/11){
            const radius=round(1+life.canopy*h*.12);
            ellipse(x1,y1,radius,radius,leaf);
            rect(x1-1,y1-radius,2,1,tip);
          }
        }
        if(!fall&&life.shed>0&&!snow){
          for(let j=0;j<5;j++)rect(x+(i*7+j*11)%17-8,base+(j%2),2,1,j%2?tip:leaf);
        }
      }
      if(!fall&&!life.evergreen&&life.canopy>0&&(life.shed>0||storm||life.blossom&&i%2===0)){
        const n=storm?4:1;
        for(let j=0;j<n;j++){
          const p=(phase*(storm?.13:.042)+i*.37+j*.27)%1;
          const drift=p*gust*(storm?29:10);
          const dx=wx*(drift+Math.sin(i+p*7)*3);
          rect(X(.75)+dx,Y(.78)+p*h*.79+wy*drift*.16,1+(j%2),1,life.blossom?cream:j%2?tip:leaf);
        }
      }
      function decorate(){
        if(tips){
          const seed=(layout.seed^Math.imul(i+1,0x85ebca6b)^Math.imul(name.charCodeAt(0),0xc2b2ae35))>>>0;
          paintBranchIce(tips,seed,{ice,thaw,phase,gust,wx,wy,base,h,c,rect,blue,shine});
        }
        if(ornament!==undefined)paintTreeFestival(festival,ornament,{X,Y,h,life,name,phase,gust,wx,wy,rect,line,light,mix});
      }
      if(life.canopy<.58){decorate();return;}
      const crown=(dx,v,rx,ry,side=0)=>{
        const cx=X(v)+round(dx*h),cy=Y(v),a=Math.max(2,round(h*rx)),b=Math.max(2,round(h*ry));
        ellipse(cx,cy,a,b,shade);
        ellipse(cx-1,cy-1,a-1,b-1,leaf);
        rect(cx-a+1,cy-1,Math.max(1,a-1),1,tip);
        rect(cx-round(a*.6),cy-b+1,a,1,tip);
        if(side)rect(cx+side,cy+1,2,1,shade);
        if(snow){
          if(depth>=2)rect(cx-a+1,cy-b+2,a*2-2,1,cap);
          rect(cx-round(a*.6),cy-b,a+1,depth<2?1:2,cap);
          for(let j=1;j<=load;j++){
            const half=Math.max(0,round(a*.68)-j+1);
            rect(cx-half,cy-b-j,2*half+1,1,cap);
          }
        }
        if(tips && side)tips.push({x:cx+Math.sign(side)*round(a*.6),y:cy+round(b*.66)});
      };
      if(name==="海松" || name==="冷杉"){
        const fir=name==="冷杉",tiers=fir?4:3;
        for(let j=0;j<tiers;j++){
          const low=.14+j*(fir ? .164 : .205),high=1-(tiers-1-j)*(fir ? .176 : .198);
          const w=round(h*((fir ? .222 : .327)-j*(fir ? .034 : .059)));
          const a=X(low),b=X(high),u=Y(low),v=Y(high);
          poly([[a-w,u-1],[b,v],[a+w,u],[a+2,u-1],[a,u+1],[a-3,u-1]],shade);
          poly([[a-w+1,u-2],[b,v],[a+w-2,u-2],[a+2,u-3],[a-3,u-2]],leaf);
          line(b,v,a-w+1,u-2,snow?cap:tip);
          if(depth>=2)line(b,v+1,a+round(w*.65),u-4,cream);
          for(let r=1;r<=load;r++){
            line(b,v-r,a-w+1,u-2-r,cap);
            line(b,v+1-r,a+round(w*.65),u-4-r,cap);
          }
          if(tips && j>0)tips.push({x:a-w+1,y:u-1},{x:a+w-1,y:u});
          if(!fir)rect(a-round(w*.6),u-3,Math.max(2,round(w*.55)),1,tip);
        }
      }else if(name==="白桦"){
        for(const s of [-1,1]){
          const f=s<0 ? .58 : .72;
          line(x,fall?hinge:base-2,X(f)+s*round(h*.16),Y(f),cream);
          line(X(f),Y(f),X(.9)+s*round(h*.13),Y(.9),bark);
          crown(s*.14,f,.116,.175,s);
        }
        crown(.02,.80,.132,.21);
        for(let j=3;j<h*.55;j+=4)rect(X(j/h),base-j,1+j%2,1,ink);
      }else if(name==="垂柳"){
        for(const s of [-1,1]){
          line(X(.35),Y(.35),X(.76)+s*round(h*.25),Y(.76),bark);
          crown(s*.17,.71,.19,.16,s);
        }
        crown(0,.82,.21,.15);
        const lift=round(wx*gust*h*.11*(1-fall));
        for(let k=-4;k<=4;k++){
          const dx=round(k*h*.084),end=.23+((k+4)*7%5)*.046;
          const a=X(.72)+dx,b=a+lift+round(wx*Math.sin(k+phase*.26)*gust*(1-fall));
          const v=Y(end)+round(wy*gust*h*.052*(1-fall));
          line(a,Y(.72),b,v,k%2?leaf:shade);
          line(a-1,Y(.7),b-1,v-2,k%2?tip:leaf);
          if(snow)rect(a-1,Y(.72)-load,2,1+load,cap);
        }
      }else if(name==="银杏"){
        for(const s of [-1,1])line(X(.3),Y(.3),X(.72)+s*round(.25*h),Y(.72),bark);
        for(let k=-2;k<=2;k++)crown(.106*k,.77-.04*Math.abs(k),.11,.225-.03*Math.abs(k),k);
        const a=X(.55),b=Y(.55);
        for(let k=-2;k<=2;k++)line(a,b,X(.75)+round(h*.09*k),Y(.78-.035*Math.abs(k)),shade);
      }else{
        const cherry=name==="山樱";
        for(const s of [-1,1]){
          line(X(.26),Y(.26),X(.61)+s*round(h*.225),Y(.61),bark,2);
          crown(s*.22,.59,.164,cherry ? .14 : .167,s);
          crown(s*.155,.732,.154,cherry ? .145 : .18,s);
        }
        crown(0,cherry ? .76 : .81,.2,cherry ? .173 : .21);
        crown(0,.56,.166,.145);
        if(life.blossom){
          const blossom=light("#fff6e6","#c7acb4");
          for(let j=0;j<10;j++){
            const v=.49+(j*7%8)*.046;
            rect(X(v)+round(h*((j*13%9)-4)*.053),Y(v),1+(j%3===0),1,blossom);
          }
        }
        if(!cherry){
          for(const s of [-1,1]){
            const a=X(.69)+s*round(h*.26),v=Y(.69);
            poly([[a-s*3,v],[a+s*5,v-5],[a+s*2,v+2],[a,v+3]],snow?cap:tip);
            const b=X(.82)+s*round(h*.14),z=Y(.82);
            poly([[b-s*2,z],[b+s*3,z-round(h*.14)],[b+s*3,z+2]],snow?cap:tip);
          }
        }
      }
      if(life.fruit){
        const ripe=name==="山樱"?light("#ed2f37","#9f4557"):
          life.evergreen?light("#a55b2e","#6d4d46"):light("#e99228","#9b6c50");
        for(let j=0;j<life.fruit;j++){
          const v=.44+((i+j*7)%5)*.059;
          const px=X(v)+round(h*((i*5+j*13)%11-5)*(life.evergreen?.021:.041)),py=Y(v);
          line(px,py-2,px+1,py,shade);
          rect(px,py,2,life.evergreen?3:2,ripe);
          rect(px,py,1,1,life.evergreen?wood:cream);
        }
      }
      if(!fall&&climate?.hail>0){
        const hit=(phase*.7+i*.31)%1;
        if(hit<.36){
          const hx=X(.83)+3,hy=Y(.83)-Math.sin(hit*8.7)*4;
          rect(hx+hit*9,hy,2,2,frost);rect(hx-hit*8,hy+1,1,1,cream);
        }
      }
      decorate();
    }
    if(age<=0){
      drawTree(pens);
      continue;
    }
    const alpha=c.globalAlpha;
    const fade=(until,duration)=>alpha*Math.min(1,Math.max(0,(until-age)/duration));
    const contact=1.36+h*.014, p=Math.min(1,age/contact);
    const fall=p*(.13+.87*p), landed=Math.max(0,age-contact);
    const bounce=.14*Math.sin(landed*13)*Math.exp(-landed*4.3);
    const angle=(life.canopy<.58?1.49:life.evergreen?1.39:1.26)*fall-bounce;
    const tilted=fallingPens(pens,x,hinge,angle,base+1+round(Math.max(0,wy)*h*.13),wx,wy);
    c.save();
    if(age<4.6){
      c.globalAlpha=fade(4.6,1.8);
      drawTree(tilted,fall);
    }
    // Broken trunk and pale split wood remain after the crown settles.
    c.globalAlpha=fade(6.2,1.2);
    const width=h>22?3:2;
    rect(x,hinge,width,base-hinge+1,bark);
    rect(x,hinge-1,width-1,base-hinge+1,name==="白桦"?cream:wood);
    rect(x,hinge-1,1,1,snow?frost:cream);
    rect(x+width-1,hinge+1,1,1,cream);
    // Independent splinters at the break, then a leeward burst of
    // canopy material. Leafless trees only shed wood and any snow.
    const hash=(layout.seed^impact.at^Math.imul(i+1,0x45d9f3b))>>>0;
    const fragments=round(life.canopy*9)+(snow?4:0);
    for(let j=0;j<5+fragments;j++){
      const woodChip=j<5;
      const z=(Math.imul(hash+j*101,1664525)+1013904223)>>>0;
      const start=woodChip?.08+j*.04:contact-.27+((z>>>6)%11)*.05;
      const duration=woodChip?.58+(z%5)*.07:1.25+(z%9)*.19;
      const u=(age-start)/duration;
      if(u<0||u>=1)continue;
      const reach=woodChip?0:h*(.45+((z>>>12)%7)*.062);
      const px=x+wx*reach;
      const py=hinge-(woodChip?0:((z>>>8)%5)+1);
      const travel=woodChip?5+z%9:14+z%21+gust*13;
      const lift=woodChip?3+z%4:5+z%9;
      const dx=wx*(travel*u+Math.sin(j+u*9)*u*2);
      const dy=(base-py)*u-4*lift*u*(1-u)+wy*(reach+travel*u)*.14;
      c.globalAlpha=alpha*Math.min(1,(1-u)*4);
      const color=woodChip?(j%2?cream:wood):snow&&j<9?frost:life.blossom?cream:j%2?leaf:tip;
      rect(px+dx,py+dy,1+Number(Math.sin(j+u*14)>.3),1,color);
    }
    c.restore();
  }
}

// Hours are local island time. Keep the whole visit in one activity window,
// including windows that cross midnight. Unknown species keep their saved span.
const faunaHours=new Map([
  ["butterfly",[[7.5,17.5]]],["firefly",[[18,30]]],
  ["egret",[[6,18]]],["dolphin",[[6,18]]],["sparrow",[[6,18]]],["dove",[[6,18]]],
  ["otter",[[5,11],[15,21]]],["turtle",[[15,34]]],
  ["whale",[[5,20]]],["seal",[[5,20]]],["crab",[]]
]);
function faunaWeather(kind,w,{wind,rate,gust,hail,rh,t}={}){
  const known=Number.isFinite(w),rain=rate>0 || [2,7,8,15].includes(w);
  if(hail || wind>=10 || rate>=2.5 || known && ![0,1,2,3,5,6,7,8,15,22,23].includes(w))return false;
  switch(kind){
    case "firefly":return !rain && !(wind>=5 || rh!=null && rh<60 || t!=null && (t<15 || t>30));
    case "butterfly":return !rain && (!known || [0,1,5].includes(w)) && !(wind>6 || t!=null && (t<14 || t>32));
    case "egret":return t==null || t>=4 && t<=33;
    case "dolphin":case "whale":return !rain && w!==3 && w!==23 && !(wind>=7);
    case "turtle":return !(wind>=8);
    case "sparrow":case "dove":return (!known || [0,1,5,6,7,15,22].includes(w)) && !(wind>=8 || gust>=12 || rate>=1);
    default:return true;
  }
}
// Search only the visit's part of a chronological packet. At rollover the
// last snapshot for a tick wins, just as it does in climateAt.
function faunaHistoryAllows(kind,at,k,rows,speed,frames){
  if(!Array.isArray(rows))return true;
  const tick=i=>frames?Math.round(rows[i][0]*speed):rows[i][0];
  let lo=0,hi=rows.length;
  while(lo<hi){
    const mid=(lo+hi)>>>1;
    if(tick(mid)<=k)lo=mid+1;else hi=mid;
  }
  for(let i=lo-1;i>=0;){
    const time=tick(i),row=rows[i];
    if(time<at)break;
    if(frames){
      if(!faunaWeather(kind,row[8]))return false;
    }else{
      const [,t,rh,wind,,rate,gust,hail]=row;
      if(!faunaWeather(kind,null,{t,rh,wind,rate,gust,hail}))return false;
    }
    do{i--;}while(i>=0 && tick(i)===time);
  }
  return true;
}
function visibleIslandAnimals(animals,k,hour,weather,climate,weatherHistory){
  if(!Array.isArray(animals))return [];
  const rows=Array.isArray(weatherHistory)?weatherHistory:weatherHistory?.climate;
  const from=weatherHistory?.clockFrom;
  const calendarClock=Number.isFinite(from) && k>=from;
  return animals.filter(({kind,at,until})=>{
    if(!(at<=k && k<until))return false;
    const windows=faunaHours.get(kind);
    if(!windows)return true;
    if(windows.length && Number.isFinite(hour) && !windows.some(([start,end])=>{
      const h=hour<start?hour+24:hour;
      // A legacy sighting carried into the new clock cannot reappear a day later.
      const hours=calendarClock ? (k-Math.max(at,from))*6 : (k-at)/60;
      return h<end && h-start+1e-9>=hours;
    }))return false;
    return faunaWeather(kind,weather,climate??undefined) &&
      faunaHistoryAllows(kind,at,k,rows,1,false) &&
      faunaHistoryAllows(kind,at,k,weatherHistory?.frames,weatherHistory?.speed??1,true);
  });
}

function paintFauna({layout,animals,day,minute,phase,offset,waterLine,rect,line,poly,ellipse,light,mix,ink,foam,c,pierSeconds}){
  const round=Math.round,sin=Math.sin,cos=Math.cos;
  const white=light("#fff9dc","#b7d5e2"),glint=light("#bcf9ef","#6497bc");
  const smooth=p=>{p=Math.min(1,Math.max(0,p));return p*p*(3-2*p);};
  function passingDolphin(u,seed,i,n,z){
    // One visit, one jump per animal. The pod travels together and the
    // trailing dolphins clear the surface slightly later than the leader.
    const dir=seed&1?1:-1,run=218+(seed>>>16)%23;
    const launch=.17+.056*i,flight=.45,land=launch+flight;
    const v=(u-launch)/flight,air=Math.max(0,4*v*(1-v)),height=22+(z>>>8)%6;
    const leave=smooth((u-land)/.245);
    const center=320+(seed>>>8)%43-21+dir*(n-1-2*i)*23;
    const position=p=>round(center+dir*run*(p-.45));
    const surface=round(waterLine+32+7*(i%2));
    const x=position(u),level=surface-round(leave*9);
    const emerge=smooth((u-launch+.07)/.07)*(1-smooth((u-land)/.07));
    const y=level+round((1-emerge)*(3+leave*2+sin(u*22+i)))-round(height*air);
    const pitch=Math.atan2(4*height*(2*v-1),flight*run)*emerge;
    const scale=.8*(1-.24*leave),dx=cos(pitch)*scale,dy=sin(pitch)*scale;
    // Scale submerged depth with the body so the fin clears the same waterline.
    const base=y-round(.2*Math.max(0,y-level));
    const point=(a,b)=>[x+dir*round(a*dx-b*dy),base+round(a*dy+b*dx)];
    const shape=(verts,color)=>poly(verts.map(([a,b])=>point(a,b)),color);
    const stroke=(a,b,h,k,color)=>line(...point(a,b),...point(h,k),color);
    const skin=light("#497fa0","#497397"),belly=light("#c4e5e5","#85b4ca");
    const tail=round(2*sin(24*u+i)*(1-air));
    c.save();
    c.beginPath();c.rect(x-24,level-44,49,45);c.clip();
    shape([[-10,0],[-16,-4+tail],[-15,tail],[-18,3+tail],[-10,2]],ink);
    shape([[-5,-3],[-6,-9],[-2,-8],[2,-4]],ink);
    shape([[-12,0],[-7,-4],[0,-6],[6,-5],[10,-2],[14,-1],[15,1],
      [8,2],[2,4],[-4,3],[-9,1],[-12,2]],ink);
    shape([[-11,0],[-5,-4],[1,-5],[6,-4],[10,0],[5,2],[-2,2]],skin);
    stroke(-4,-3,2,-4,glint);
    stroke(-5,1,2,3,belly);stroke(2,3,9,0,belly);
    stroke(9,0,13,0,skin);rect(...point(7,-2),1,1,ink);
    shape([[0,-1],[4,0],[-2,5]],ink);
    c.restore();
    const alpha=c.globalAlpha;
    if(air<.25){
      c.globalAlpha=alpha*(1-air*4);
      line(x-10*dir,level,x-23*dir,level+2,glint);
      rect(x-10,level,20,1,foam);rect(x-6,level+2,9,1,glint);
    }
    // Spray and rings stay at the contact point as the swimmer moves on.
    for(const landing of [false,true]){
      const contact=landing?land:launch;
      const p=(u-contact)/(landing?.24:.15);
      if(p<0||p>=1)continue;
      const cx=position(contact),width=round(6+24*p),depth=round(1+4*p);
      c.globalAlpha=alpha*(1-p);
      for(const side of [-1,1]){
        line(cx+side*width,surface,cx+side*round(width*.55),surface+depth,foam);
        line(cx+side*width,surface,cx+side*round(width*.55),surface-depth,glint);
        rect(cx+side*round(width*.46)-3,surface+depth,6,1,foam);
      }
      const q=p*1.6;
      if(q>=1)continue;
      for(let j=0;j<(landing?12:6);j++){
        const spread=(j%2?1:-1)*(5+j*1.6);
        const h=(landing?10:6)+((z+j*7)%9)-4;
        rect(cx+spread*q+dir*q*3,surface-4*h*q*(1-q),1+j%2,2,j%3?foam:white);
      }
    }
    c.globalAlpha=alpha;
  }
  for(const {kind,at,until,seed,count,brief} of animals){
    if(minute<at||minute>=until)continue;
    const n=kind==="whale"?Math.min(count,1):count;
    const progress=(minute-at)/(until-at);
    if(brief){
      c.save();
      c.globalAlpha*=smooth((1-progress)/.2);
    }
    for(let i=0;i<n;i++){
      const z=(Math.imul(seed,1664525)+1013904223+Math.imul(i,1846442953))>>>0;
      if(brief && kind==="dolphin"){
        passingDolphin(progress,seed,i,n,z);
        continue;
      }
      const t=phase+(z%91)*.27, direction=z&1?1:-1;
      const wave=round(sin(t*.5)*.92),drift=sin(t*.096+minute*.012);
      const wander=(z>>>16)%11-5;
      let x=0,y=0,face=direction;
      const place=(cx,cy,f=direction)=>{x=round(cx);y=round(cy);face=f;};
      const bar=(dx,dy,w,h,color)=>rect(x+face*dx-(face<0?w-1:0),y+dy,w,h,color);
      const stroke=(a,b,d,e,col,width=1)=>line(x+a*face,y+b,x+d*face,y+e,col,width);
      const oval=(a,b,w,h,col)=>ellipse(x+a*face,y+b,w,h,col);
      const shape=(points,col)=>poly(points.map(([a,b])=>[x+face*a,y+b]),col);
      const ripple=(w,b=1)=>{
        bar(-w,b,w*2,1,glint);
        bar(-w-4-wave,b+2,w,1,foam);
        bar(w-5+wave,b+1,8,1,foam);
      };
      if(kind==="sparrow"||kind==="dove"){
        const dove=kind==="dove", inward=seed&1?1:-1;
        const home=(inward>0?221:434)+inward*(n>1?48*i-24:(z>>>12)%39-19);
        const elapsed=k=>typeof clockElapsed==="function" ? clockElapsed(k)-clockElapsed(at) : (k-at)*10;
        const age=elapsed(minute), land=1.12+.21*(n-1-i), leave=elapsed(until)*.81+.19*i;
        // Rebuild only this visit's stops. Seeking and pausing use the same
        // poses as live playback, independent of the global animation phase.
        let mark=z, start=land, from=-9, to=0, stop=0;
        for(;;){
          mark=(Math.imul(mark,1664525)+1013904223)>>>0;
          const next=start+(dove?4.1:2.95)+(mark>>>24)/145;
          if(age<next || next>leave-2.8)break;
          start=next;from=to;stop++;
          const step=5+(mark>>>10)%(n>1?3:6);
          to=from+(from>0 || (from===0 && (mark&1))?-step:step);
        }
        const local=age-start, wait=.36+(mark>>>16)%42/100, stride=dove?.56:.36;
        const move=Math.min(1,Math.max(0,(local-wait)/stride));
        const hop=dove?1.65*Math.abs(sin(move*Math.PI*2)):4*move*(1-move)*(3+mark%3);
        const probe=local-wait-stride-.48-(mark>>>8)%30/100;
        const nod=s=>smooth(1.2-Math.abs(s)/(dove?.37:.27));
        const peck=Math.max(nod(probe),stop && (mark&4) && leave-start>3.6?nod(probe-.77):0);
        const entry=Math.max(0,land-age), exit=Math.max(0,age-leave);
        const flight=entry+exit, flying=flight>.04;
        const forward=age>leave-.34?-1:Math.sign(to-from);
        const feet=home+inward*round(from+(to-from)*move);
        const grass=u=>(layout?.shore?.slopes?.[u-150]?.[2]??171)-1-(z>>>20)%3;
        const ground=grass(feet);
        const lift=round(hop+7*flight+8*(1-Math.exp(-flight*1.6)));
        const bx=feet-inward*round(19*entry+24*exit);
        const alpha=c.globalAlpha;
        if(lift<12){
          c.globalAlpha=alpha*.37*(1-lift/12);
          ellipse(bx,ground,dove?8:6,1,ink);
          c.globalAlpha=alpha;
        }
        place(bx,ground-lift,inward*forward);
        const edge=light("#392c32","#111f32"), dark=light("#271e25","#07172a");
        const shell=light("#fff1cf","#c0cad6"), grain=light("#ffc352","#c98d4c");
        const back=dove?light("#988788","#686481"):light("#aa6034","#875249");
        const chest=dove?light("#e0a798","#ac8693"):light("#ecc48c","#ad876b");
        const wing=dove?light("#62596a","#444969"):light("#603824","#48313d");
        const cap=dove?light("#bdc6d0","#828fac"):light("#8b452a","#793f41");
        const foot=dove?light("#cb6859","#a76162"):light("#dc9047","#ab7050");
        const body=dove?-7:-6, size=dove?7:5, bend=round(peck*2);
        const tail=body-(dove?1:2)-bend-round(sin(age*3.8+z%29)*.64)+(flying?2:0);
        const tip=dove?-15:-10;
        // Feet fold back on takeoff. The dove takes two low steps per stride.
        if(!flying){
          const step=dove?round(1.5*sin(move*4*Math.PI)):0;
          for(const side of [-1,1]){
            const leg=side*(dove?2:1), toe=leg+side*step;
            stroke(leg,body+2,toe,-1,edge);
            bar(toe,0,2,1,foot);
          }
        }
        shape([[-2,body-2],[tip,tail-1],[tip+1,tail+2],[-3,body+2]],edge);
        stroke(tip+1,tail,-4,body,wing);
        if(dove)bar(tip+1,tail,3,2,shell);
        oval(0,body,size,4,edge);
        oval(1,body,size-1,3,chest);
        bar(-2,body+2,dove?7:5,1,shell);
        const hx=(dove?6:4)+round(3*peck)+(flying?1:0);
        const hy=(dove?-12:-10)+round((dove?9:7)*peck)+(flying?2:0);
        // Flex the neck into the ground stroke, keeping the crown and eye
        // above the bill. The dove's pearl collar stays on the neck.
        shape([[0,body-2],[hx-2,hy-2],[hx+2,hy+1],[hx,hy+3],[3,body+3]],edge);
        shape([[1,body-2],[hx-1,hy-1],[hx+2,hy+1],[hx,hy+2],[3,body+2]],chest);
        oval(hx,hy,3,3,edge);
        oval(hx,hy,2,2,cap);
        if(dove){
          bar(hx-1,hy-2,3,1,white);
          const collar=hy+1-bend;
          bar(hx-3,collar,3,3,dark);
          bar(hx-3,collar,1,1,shell);bar(hx-1,collar,1,1,shell);bar(hx-2,collar+2,1,1,shell);
          bar(hx,hy-1,2,2,foot);
        }else{
          bar(hx-2,hy-2,4,1,back);
          bar(hx-2,hy-1,5,3,shell);bar(hx-1,hy,1,1,dark);
          bar(hx,hy+2,2,1,dark);
          bar(hx+1,hy-2,1,1,chest);
        }
        bar(hx+1,hy-1+round(peck),1,1,dark);
        const bill=hx+(dove?5:4)-round(peck), mouth=hy+round(3*peck);
        stroke(hx+2,hy,bill,mouth,dark);
        if(!dove)bar(hx+2,hy+1,1,1,grain);
        if(flying){
          const flap=sin(age*(dove?15:21)+z%11);
          const span=dove?13:10, height=body+round(span*flap);
          shape([[-5,body+1],[-span,height],[-4,height-1],[2,body-2],[1,body+1]],edge);
          shape([[-4,body],[-span+2,height],[-4,height],[1,body-1]],back);
          stroke(-5,body,-span+3,height,wing);
          stroke(-1,body-1,-5,height,shell);
        }else{
          shape([[-size-1,body+1],[-4,body-3],[1,body-3],[3,body],[-1,body+2]],wing);
          bar(-4,body-2,5,2,back);
          if(dove){
            for(const dx of [-5,-3,-1])bar(dx,body,1,1,edge);
            bar(-4,body-2,1,1,chest);bar(-2,body-2,1,1,chest);
          }else{
            bar(-4,body-1,3,1,shell);bar(-3,body+1,2,1,chest);
          }
        }
        // Each bird takes a single visible grain on its first peck.
        if(!stop && probe<0){
          const sx=home+inward*(dove?13:10);
          const sy=grass(home);
          rect(sx-1,sy,3,1,edge);rect(sx-1,sy-1,2,1,grain);rect(sx,sy-2,1,1,shell);
        }else if(!stop && probe<.53){
          bar(bill,mouth,2,1,grain);bar(bill,mouth-1,1,1,shell);
        }
        continue;
      }
      if(kind==="crab"){
        const spot=(i+seed%3)%3;
        const rx=[199,320,442][spot]+wander;
        const ry=waterLine+[1,4,-3][spot];
        place(rx+sin(t*.24)*2,ry);
        const shell=light("#ed633f","#a34953"),top=light("#ffae62","#e98a60");
        for(const side of [-1,1]){
          const claw=round(sin(t*.56+side));
          stroke(side*3,-2,side*6,-4+claw,shell);
          oval(side*6,-4+claw,1,1,shell);
          bar(side*7,-6+claw,1,2,top);bar(side*5,-6+claw,1,2,shell);
          for(let j=0;j<3;j++){
            const toe=side*(3+j);
            stroke(side*2,-2,toe,-2-j%2,shell);
            stroke(toe,-2-j%2,toe+side,-j%2,shell);
          }
        }
        oval(0,-2,4,2,ink);oval(0,-2,3,1,shell);
        bar(-2,-2,5,2,shell);
        bar(-2,-3,4,1,top);
        for(const s of [-2,2]){bar(s,-4,1,2,top);bar(s,-5,1,1,ink);}
      }else if(kind==="otter"){
        place(165+i*34+drift*4+wander,waterLine+17+wave+i%2*3);
        const fur=light("#94552f","#604350"),nose=light("#eec183","#ba9381");
        stroke(-6,-2,-11,-3+wave,ink,2);
        oval(-2,-2,7,3,ink);oval(-2,-2,6,2,fur);
        oval(-2,-3,4,1,nose);
        for(const a of [2,8])oval(a,-7,1,1,ink);
        oval(5,-5,4,3,ink);oval(5,-5,3,2,fur);
        oval(6,-4,2,1,nose);bar(6,-5,1,1,ink);
        for(const a of [4,7])bar(a,-6,1,1,ink);
        const paw=round(sin(t*.41));
        oval(0,-5+paw,1,2,fur);oval(-4,-5+paw,1,2,fur);
        oval(-2,-6+paw,1,1,white);
        ripple(8);
      }else if(kind==="dolphin"){
        const a=t*.19+i*.9, leap=Math.max(0,sin(a)),rise=round(13*leap);
        const pitch=round(cos(a)*4*leap);
        place(370+i*49+direction*(drift*5-8*cos(a))+wander,waterLine+22+i%2*5-rise);
        const skin=light("#497fa0","#497397"),belly=light("#c4e5e5","#85b4ca");
        shape([[-8,pitch],[-12,pitch-3],[-11,pitch],[-14,pitch+2],[-8,pitch+1]],ink);
        shape([[-4,-2],[-4,-6],[1,-3]],ink);
        shape([[-10,pitch],[-5,-3],[0,-5],[4,-4],[7,-2-pitch],[8,-1-pitch],
          [11,-1-pitch],[11,1-pitch],[6,1-pitch],[2,2],[-2,2],[-7,1+pitch]],ink);
        shape([[-8,pitch],[-3,-3],[1,-4],[5,-3],[8,-pitch],[4,1-pitch],[-1,2]],skin);
        stroke(-2,-3,3,-3,glint);
        stroke(-3,1,2,2,belly);stroke(2,2,7,-pitch,belly);
        stroke(7,-pitch,10,-pitch,skin);bar(6,-2-pitch,1,1,ink);
        shape([[0,-1],[3,0],[-2,4]],ink);
        ripple(8,rise+2);
        for(let k=0;k<4&&rise>1;k++)bar(-9-k*2,rise-((k*5)%4+1),1,2,foam);
      }else if(kind==="turtle"){
        place(266+i*35+drift*4+wander,waterLine+23+wave+i%2*3);
        const shell=light("#54824a","#325862"),skin=light("#8cc584","#589589");
        const flipper=round(sin(t*.36)*2);
        shape([[-4,-1],[-9,1+flipper],[-6,2+flipper],[-3,1]],ink);
        oval(0,-2,6,3,ink);oval(0,-2,5,2,shell);
        bar(-2,-4,5,1,skin);bar(-4,-2,9,1,skin);
        for(const dx of [-3,0,3])stroke(dx,-2,dx-2,-4,ink);
        oval(8,-2+wave,2,2,ink);oval(8,-2+wave,2,1,skin);
        bar(9,-3+wave,1,1,ink);
        ripple(7,2);
        shape([[2,0],[6,-1],[7,3+flipper],[4,2+flipper]],ink);
        stroke(4,0,6,2+flipper,skin);
      }else if(kind==="whale"){
        place(64+drift*10+wander,waterLine+15+wave);
        const skin=light("#406282","#3c658d"),back=light("#749eb9","#6299ba");
        const tail=round(sin(t*.22)*3);
        shape([[-14,0],[-19,-4+tail],[-26,-8+tail],[-21,-8+tail],
          [-18,-6+tail],[-14,-10+tail],[-13,-7+tail],[-16,-4+tail],[-12,-2]],ink);
        shape([[-9,-5],[-11,-9],[-5,-6]],ink);
        oval(2,-3,17,6,ink);oval(4,-3,14,5,skin);
        shape([[-18,-4+tail],[-7,-7],[5,-8],[7,-2],[-10,0],[-16,-2]],skin);
        stroke(-8,-6,4,-8,back);bar(5,-8,5,1,back);
        bar(12,-5,2,2,ink);bar(13,-5,1,1,white);
        stroke(10,-1,18,-2,ink);
        stroke(3,1,14,0,back);
        ripple(16,2);
        shape([[-2,-2],[4,-2],[0,3],[-5,4]],ink);
        const jet=Math.max(0,sin(t*.21)*1.35-.35);
        if(jet>0){
          const peak=round(10*jet);
          stroke(7,-8,6,-8-peak,foam);stroke(8,-8,8,-6-peak,glint);
          for(let j=0;j<8;j++){
            const dx=round(j*jet*.8);
            const py=-8-peak-round((3-j*j*.12)*jet);
            bar(6-dx,py,1,2,foam);bar(8+dx,py+1,1,1,white);
          }
        }
      }else if(kind==="butterfly"){
        place([242,326,415][i]+wander+sin(t*.25)*10,146-i*3+cos(t*.48)*4+sin(t*.17)*5);
        const flap=round(3*Math.abs(cos(t*1.01)));
        const wing=light(["#ffa534","#80e8ff","#ffd655"][z%3],"#b78981");
        // Pin the body to the flight path. Keep both wing glints on whole pixels.
        const rows=[
          ["#..#","*##*","ww#w","ww#w",".w#w","..#."],
          ["#...#","*#.#*","ww#ww","#w#ww",".w#w.",".w#w."],
          ["#....#","*#..#*","ww##ww",".ww#w.",".ww#ww",".w.#.w"],
          [".#....#.","#*#..#*#","#ww##ww#",".#ww#ww.","..ww#ww.","..w.#.w."]
        ][flap];
        const center=rows[0].length>>1;
        for(let j=0;j<rows.length;j++){
          const row=rows[j];
          for(let k=0;k<row.length;k++){
            const p=row[k];
            if(p!==".")bar(k-center,j-4,1,1,p==="w"?wing:p==="*"?white:ink);
          }
        }
      }else if(kind==="firefly"){
        place([270,342,396][i]+wander+sin(t*.24)*13,131+cos(t*.32)*8+sin(t*.13)*6);
        const pulse=.5+.5*sin(t*.57),alpha=c.globalAlpha;
        c.globalAlpha=alpha*(.07+.16*pulse)*(1-.65*day);
        oval(0,0,5,5,"#dcff58");oval(0,0,3,3,"#f9ff6a");
        c.globalAlpha=alpha*(.54+.46*pulse);
        bar(-1,-1,2,2,"#ecff76");bar(0,-1,1,1,"#fffbe4");
        c.globalAlpha=alpha;
      }else if(kind==="egret"){
        const [rx,ry,,rh]=layout.rocks[2];
        const perches=[[144,170],[rx-2,ry-rh],[406,waterLine-5]];
        const hop=i===0 && pierSeconds!=null ? smooth(Math.min(pierSeconds,40-pierSeconds)/2.6) : 0;
        if(hop){
          const arc=sin(hop*Math.PI);
          place(144+48*hop,170-2*hop-12*arc,pierSeconds<20 || hop===1?1:-1);
          if(hop<1){
            const tip=round(8*sin(pierSeconds*10)*arc);
            stroke(-2,-5,-9,-3,ink);
            oval(0,-6,6,2,white);
            shape([[-3,-7],[-7,-9+tip],[1,-7]],white);
            stroke(3,-7,7,-9,white,2);
            bar(7,-9,1,1,ink);bar(8,-9,5,1,light("#fda538","#bb865f"));
            continue;
          }
        }else place(...perches[i],i===0?-1:1);
        const beak=light("#fda538","#bb865f"),shaded=mix(white,ink,.28);
        const nod=round(Math.max(0,sin(t*.24)*4-2));
        for(const dx of [-2,1]){
          stroke(dx,0,dx,-6,ink);bar(dx,0,2,1,beak);
        }
        oval(0,-6,5,2,shaded);oval(1,-7,4,2,white);
        shape([[-2,-8],[-6,-5],[2,-6]],white);
        stroke(2,-7,1,-10,white,2);
        stroke(1,-10,4+nod,-14+nod,white,2);
        oval(5+nod,-14+nod,2,1,white);
        bar(6+nod,-14+nod,1,1,ink);
        stroke(7+nod,-14+nod,11+nod,-13+2*nod,beak);
      }else if(kind==="seal"){
        const [rx,ry,,rh]=layout.rocks[4];
        if(i===0)place(rx-2,ry-rh+2,-1);
        else place(Math.min(619,rx+(i-1)*33-18),Math.min(206,ry+9+3*i)+wave,1);
        const fur=light("#9eacbc","#637899"),muzzle=light("#dedad1","#a5b6c7");
        const head=round(sin(t*.31)),tail=round(sin(t*.42)*2);
        shape([[-4,-1],[-10,-4+tail],[-10,-1],[-12,-2+tail],[-10,0],[-4,0]],ink);
        oval(-1,-3,8,3,ink);oval(-1,-3,7,2,fur);
        oval(5,-6+head,4,4,ink);oval(5,-6+head,3,3,fur);
        oval(7,-5+head,2,2,muzzle);
        bar(5,-8+head,1,2,ink);bar(8,-6+head,2,1,ink);
        stroke(6,-4+head,10,-3+head,white);
        for(const a of [-5,-3,0])bar(a,-3+a%2,1,1,ink);
        stroke(2,-2,-1,-1,ink,2);
        if(i!==0)ripple(7,1);
      }
    }
    if(brief)c.restore();
  }
}
