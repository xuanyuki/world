// Keep the planting order and the tree attributes from the saved island.
// All positions are generated once, independently of the weather animation.
function changeLandscape(layout) {
  let state = (layout.seed ^ 0x58429a17) >>> 0;
  const int = n => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor(state * n / 4294967296);
  };
  const plots = [
    [242,151],[428,151],[211,153],[328,138],[448,157],[263,149],[189,163],[413,149],
    [228,155],[459,162],[252,148],[204,158],[438,154],[177,168],[327,151],[418,161],
    [236,160],[193,155],[451,165],[215,163],[265,159],[429,163],[246,161],[470,168],
    [184,170],[409,156],[223,149],[257,154],[461,170],[198,166],[442,162],[233,151],
    [171,170],[421,146],[208,166],[330,165],[254,160],[455,156],[190,169],[412,166],
    [239,156],[435,149],[219,159],[263,143],[446,169],[203,151],[226,165],[426,157]
  ];
  for (let i = 0; i < plots.length; i++) {
    const [x,y] = plots[i];
    const site = layout.sites[i] ?? [0,0,14+int(12),int(2)===0,int(6)];
    site[0] = x + int(5) - 2;
    site[1] = y + int(3) - 1;
    layout.sites[i] = site;
  }
  layout.rocks = [
    [41,166,13,8],[57,167,7,5],[584,166,15,11],[603,168,9,7],
    [603,217,20,14],[581,219,10,7],[156,225,13,9],[141,227,7,5]
  ].map(([x,y,w,h]) => [x+int(7)-3,y+int(3)-1,w+int(3)-1,h]);

  const ridge = [[145,175],[156,168],[171,165],[189,156],[202,149],[218,146],
    [235,148],[252,141],[267,140],[278,135],[303,136],[317,130],[332,126],
    [347,123],[370,123],[383,127],[400,136],[413,140],[433,142],[450,149],
    [462,155],[475,161],[487,174]];
  const bank = [[145,176],[163,174],[186,175],[203,171],[222,173],[249,168],
    [278,171],[301,170],[319,174],[340,171],[354,173],[378,169],[402,172],
    [422,169],[446,174],[466,173],[481,176],[487,175]];
  function height(points,x) {
    const i = points.findIndex(([u]) => u > x);
    const [a,b] = points[i-1], [d,e] = points[i];
    return Math.round(b+(e-b)*(x-a)/(d-a));
  }
  const grasses = [], ledges = [], stones = [], shoal = [], surf = [];
  for (let i = 0; i < 270; i++) {
    const x = 159+int(320), top = height(ridge,x)+2;
    grasses.push([x,top+int(Math.max(1,height(bank,x)-top-1)),1+int(4),int(8)]);
  }
  for (let x = 146; x < 487;) {
    const w = 8+int(13);
    ledges.push([x,height(bank,x)-3,Math.min(w,487-x),int(6)]);
    x += w;
  }
  for (let x = 151; x < 485; x += 7+int(7))
    stones.push([x,181+int(6),5+int(9),4+int(9)]);
  for (let i = 0; i < 105; i++)
    shoal.push([143+int(348),int(19),2+int(15),int(6)]);
  for (let x = 141; x < 494; x += 4) {
    const depth = Math.round(4.5 - ((x-313)/66)**2 + Math.sin(x*.089)*1.7 + Math.sin(x*.23)*.9);
    surf.push([x,depth,int(5)]);
  }
  // Sample the dry ground once. Only the height of the drifts changes as snow melts.
  const slopes = [];
  const shift = int(200);
  for (let x=150; x<482; x++) {
    const top=height(ridge,x), foot=height(bank,x);
    const drift=.54+.26*Math.sin((x+shift)*.18)+.15*Math.cos(x*.34)+int(3)*.04;
    slopes.push([x,top,foot,drift]);
  }
  // Grow behind the old ridge. Draw these lots last from the layout RNG so
  // the original reefs, plants and snow retain their seed sequence.
  const cape=[];
  const crest=[[461,154],[468,153],[476,149],[482,149],[488,147],[493,149],
    [498,153],[503,154],[506,157],[509,160],[510,161]];
  for(let x=461;x<=509;x++){
    const old=x<487?height(ridge,x):174;
    const lip=Math.round(1.4*Math.sin(x*.49)+.7*Math.cos(x*.91));
    cape.push({x,old,crest:height(crest,x),lip,tuft:int(23),drift:int(12),root:int(7)});
  }
  layout.shore = {ridge,bank,grasses,ledges,stones,shoal,surf,slopes,cape};
}

// The point builds up from fine sand over two island years. The outside
// edge recedes in perspective, leaving water between the cape and the buoy.
function paintEastCape(cape,age,{tide,depth,season,wind,gust,windPhase,lite,
  rect,line,light,mix,foam,turf,turfDark,turfLight,moss,middle,wet,sand,rim,aqua}){
  const round=Math.round,wx=wind?.x??1,wy=wind?.y??0;
  const crust=light("#fffef7","#cde6fd"),powder=light("#e6f3fa","#96b9d9");
  const cover=Math.min(1,depth/9);
  const grass=mix(turf,powder,cover),shade=mix(middle,foam,cover*.6);
  const pale=mix(turfLight,crust,cover),stem=season>=2?light("#b77c38","#714c54"):moss;
  const plume=light(season>=2?"#f9d693":"#fff0c6","#b3b0ae");
  const bud=light(season===0?"#ff8b98":"#f6bc47","#d79182");
  const kelp=light("#337c63","#295264");
  const reach=486+Math.floor(23*age);
  for(const {x,old,crest,lip,tuft,drift,root} of cape){
    if(x>reach)break;
    const back=Math.min(1,Math.max(0,(x-486)/8));
    const inlet=round(back*14);
    const delay=Math.max(0,x-486)*.022;
    const growth=(age-delay)/(1-delay);
    const top=round(old+(crest-old)*growth);
    if(top>=old)continue;
    const water=tide-3-inlet;
    const toe=Math.min(water,x<487?old:183-inlet+lip);
    if(toe<=top)continue;
    const bank=Math.min(x<487?old:183-inlet+lip,round(172-12*back+lip*.55)-Math.max(0,x-504));
    const lipY=Math.max(top,Math.min(toe,bank));
    const grassY=Math.max(top,Math.min(lipY,bank-round(3+3*(1-growth))));
    const frost=depth>.28+drift*.25?round(Math.min(5,depth/5)*(.45+drift*.05)):0;
    if(toe>lipY)rect(x,lipY,1,toe-lipY,wet);
    if(toe>lipY+2)rect(x,lipY,1,Math.min(toe-lipY-2,2+tuft%3),sand);
    const py=bank+3+root%4;
    if(!lite && py>top+2 && py<toe && tuft%3===0){
      rect(x,py,1,1,rim);
      if((tuft%2 || root<2) && x<507){
        line(x,py,x+1,py-2,kelp);
        line(x,py,x-1,py-1,kelp);
      }
    }
    if(toe===water)rect(x,toe,1,1,tuft%4?foam:aqua);
    if(lipY>grassY)rect(x,grassY,1,lipY-grassY,moss);
    if(grassY<=top)continue;
    rect(x,top,1,grassY-top,grass);
    const cut=top+Math.floor((grassY-top)*(.51+Math.sin(x*.41)*.13));
    rect(x,cut,1,grassY-cut,shade);
    rect(x,grassY,1,1,turfDark);
    rect(x,top-frost,1,1+frost,depth>.28+drift*.25?crust:pale);
    if(grassY-top<3 || x<466 || x>504)continue;
    if(!lite && root<4)rect(x,top+1+root,1+tuft%2,1,drift>5?pale:shade);
    // Cattails take root on established plots. The crop of flowers is
    // scenery only, independent of the island's tree and flower counters.
    if(age<.12+drift*.044 || depth>2+root || tuft%4!==1)continue;
    const y=top+1+root%2;
    const size=round((4+tuft%5)*Math.min(1,growth*1.8)*(season===3?.55:1));
    const bend=lite?0:round(wx*gust*(1.8+Math.sin(windPhase*.72+x)));
    const tipX=x+bend,tipY=y-size+round(wy*gust);
    line(x,y,tipX,tipY,stem);
    if(!lite){
      line(x,y,x-2+bend,y-3,stem);
      line(x,y,x+2+bend,y-2,turfLight);
    }
    if(size>=4 && tuft<10){
      rect(tipX,tipY-2,1,3,plume);
      rect(tipX+1,tipY-1,1,2,sand);
    }else if(season<2 && depth<.6 && growth>.38){
      rect(tipX-1,tipY,3,1,bud);
      rect(tipX,tipY-1,1,2,plume);
    }
  }
}

function paintShore({layout,waterLine,offset,c,rect,poly,line,ellipse,light,mix,shoreBatch=draw=>draw(),
  phase,windPhase,snow,depth=snow?6:0,ink,stone,edge,foam,turf,turfDark,turfLight,near,glitter,
  minute,season=Math.floor(minute/360)%4,wind,gust=.35,lite=false}) {
  const {ridge,bank,grasses,ledges,stones,shoal,surf,slopes,cape} = layout.shore;
  const tide = Math.round(waterLine);
  const deep = light("#125c70","#091b32"), aqua = light("#50c8bb","#265472");
  const dark = mix(stone,ink,.55), rim = mix(edge,foam,.32);
  const sand = light("#dbb679","#4c6073"), wet = light("#9d8b6d","#2a485d");
  const path = light("#f4ce88","#586c7e");
  const moss = mix(turfDark,ink,.27), middle = mix(turf,turfDark,.42);
  const facet = [stone,dark,edge,stone,dark,stone];
  c.save();
  c.globalAlpha = .37;
  ellipse(319,tide+3,188,19,aqua);
  c.globalAlpha = .53;
  ellipse(317,tide+1,181,13,deep);
  for (const [x,d,w,k] of shoal) {
    c.globalAlpha = .14 + k*.043;
    rect(x+Math.sin(phase*1.7+x)*2,tide+d,w,1,k<3 ? deep : k===3 ? glitter : aqua);
  }
  c.globalAlpha = 1;
  // The top and facets are fixed to the rock. Only the intersection with
  // the water moves, exposing the lower, darker part of the reef at ebb.
  function rock(x,y,w,h) {
    const top = y-h, left = x-w, right = x+w;
    const a = Math.ceil(w*.53), b = Math.ceil(w*.28);
    poly([[left-2,y+8],[left,y-2],[x-a,top+2],[x-b,top],[x+a,top+1],
      [right-1,top+4],[right+2,y+8]],ink);
    poly([[left,y+2],[left+1,y-2],[x-a,top+2],[x-b,top+1],
      [x+b,top+2],[x,y-1],[x-a,y+3]],stone);
    poly([[x+1,y],[x+b,top+2],[x+a,top+1],[right-2,top+4],[right,y+3]],dark);
    line(x-a,top+2,x-b,top,edge);
    rect(x-b,top,a,1,rim);
    line(x-b-1,top+2,x-a,y-2,edge);
    rect(x-a,y+3,a,1,dark);
  }
  for (const [x,y,w,h] of layout.rocks) {
    const level = Math.round(y+offset);
    if (level <= y-h) continue;
    const span = Math.round(w*Math.min(1.1,.52+(level-y+h)/h*.5));
    c.globalAlpha = .48;
    ellipse(x,level+2,span+3,2,deep);
    c.globalAlpha = 1;
    c.save();
    c.beginPath();
    c.rect(x-w-3,y-h,2*w+7,level-y+h);
    c.clip();
    rock(x,y,w,h);
    c.restore();
    const wave = Math.round(Math.sin(phase*2+x)*2);
    rect(x-span-2+wave,level,span+2,1,foam);
    rect(x+2,level+1,span-wave,1,aqua);
    rect(x-span+wave,level+4,span,1,near);
  }

  c.save();
  c.beginPath();
  for (const [x,d] of surf) c.rect(x,120,4,tide+d-120);
  c.clip();
  shoreBatch(()=>{
    poly([...bank,[493,192],[476,201],[163,201],[141,187]],ink);
    for (const [x,y,w,k] of ledges) {
      poly([[x,y],[x+w,y-1],[x+w+2,185+k],[x+w-5,191+k],[x-3,191]],facet[k]);
      poly([[x,y+2],[x+3,y+3],[x+5,182+k],[x,189+k],[x-3,187]],dark);
      line(x+3,y+2,x+w-3,y+3,rim);
    }
    poly([[144,186],[176,183],[198,184],[229,180],[260,185],[289,184],
      [309,179],[347,181],[373,185],[426,181],[486,184],[480,201],[153,201]],wet);
    poly([[274,180],[310,175],[344,177],[365,184],[329,187],[301,185],[273,187]],sand);
    for (const [x,y,w,h] of stones) rock(x,y,w,h);
    for (const [x,y,w] of [[216,188,12],[267,191,7],[315,190,18],[392,188,11],[434,190,8]]) {
      ellipse(x,y,w+2,3,dark);
      ellipse(x,y,w,2,deep);
      rect(x-w+2,y-1,w+1,1,aqua);
      rect(x+Math.sin(phase+x)*2,y,4,1,glitter);
      rect(x+w+4,y-2,3,2,rim);
      rect(x+w+5,y-3,1,1,foam);
    }
    for (const [x,d,k] of surf) {
      if (k<3) rect(x,185+k*3+d%3,k+1,1,k===0 ? foam : dark);
      if (k===4) rect(x,192+d%3,3,1,sand);
    }
  });
  c.restore();
  for (const [x,d,k] of surf) {
    const swell = Math.sin(phase*1.8+x*.18);
    rect(x,tide+d,4,1,k===0 || swell<-.6 ? aqua : foam);
    if (k===2 || swell>.8) rect(x+swell*2,tide+d+2,3+k,1,aqua);
  }
  if(minute>1440)paintEastCape(cape,Math.min(1,(minute-1440)/2880),
    {tide,depth,season,wind,gust,windPhase,lite,rect,line,light,mix,foam,turf,turfDark,turfLight,
      moss,middle,wet,sand,rim,aqua});

  poly([...ridge,...bank.slice().reverse()],turfDark);
  poly([...ridge,[476,168],[449,170],[422,163],[399,168],[369,161],[353,167],
    [312,170],[263,164],[222,169],[190,171],[158,171]],turf);
  poly([[243,146],[267,140],[278,135],[307,135],[331,126],[363,123],
    [384,128],[404,141],[438,149],[420,154],[389,147],[354,145],[323,153],[270,149]],middle);
  poly([[151,173],[184,161],[217,157],[248,149],[276,150],[260,155],[244,156],
    [215,164],[181,167]],middle);
  poly([[377,165],[410,150],[431,151],[463,159],[473,165],[439,158],[412,157]],middle);
  for (let i = 1; i < ridge.length; i++) line(...ridge[i-1],...ridge[i],turfLight,2);
  for (let i = 1; i < bank.length; i++) line(...bank[i-1],...bank[i],moss,1);
  for (const [x,y,w,k] of grasses) {
    if(depth>0 && depth>=.45+(x*7+y*3+k)%21*.44)continue;
    rect(x,y,w,1,k<4 ? turfLight : turfDark);
    if (k===1 || k===5) {
      const sway=Math.sin(windPhase*1.5+x*.1);
      const bend = Math.round(wind ? wind.x*gust*(1.6+sway) : sway);
      line(x+1,y,x+1+bend,y-2,turfDark);
      line(x+2,y,x+3+bend,y-3,turfLight);
    }
  }
  let track=path, trackEdge=moss, scuff=sand;
  if(depth>0){
    const white=light("#fffef7","#cde6fd"), powder=light("#eff8fb","#96b9d9");
    const blue=light("#c8dfef","#7295b9"), shade=light("#99bbd2","#486682");
    const cover=Math.min(1,depth/9), pack=Math.min(1,depth/20);
    track=mix(path,blue,Math.min(1,depth/7));
    trackEdge=mix(moss,shade,cover);
    scuff=mix(sand,white,Math.min(1,depth/4));
    // Only the land between the ridge and the grass lip receives snow.
    c.save();
    c.beginPath();
    for(const [x,top,foot] of slopes)c.rect(x,top,1,foot-top);
    c.clip();
    c.globalAlpha=cover;
    rect(150,123,332,53,blue);
    c.globalAlpha=1;
    shoreBatch(()=>{
      // The same tufts trap snow on every frame. Patches grow sideways first.
      for(const [x,y,w,k] of grasses){
        const local=depth-((x*5+y*7+k)%29)*.16;
        if(local<=0)continue;
        const size=Math.min(1,Math.sqrt(local/12));
        const width=1+Math.round((w*2+k%3+4)*size);
        const h=Math.round((1+k%3)*size);
        const tint=k<2?blue:k===2?white:powder;
        rect(x-width,y,width*2+1,1,tint);
        if(h>0)rect(x-width+2,y-1,2*width-2,1,tint);
        if(h>1)rect(x-width+4,y-2,width,1,tint);
      }
      // Wind scours the windward slope and leaves a stepped, shaded lee face.
      for(const [x,y,w,k] of grasses){
        if(k!==6 || depth<4+w)continue;
        const size=Math.min(1,(depth-4-w)/15);
        const width=4+Math.round((w+7)*size), h=1+Math.round((2+w%3)*size);
        for(let i=0;i<=h;i++){
          const inset=Math.round(width*(i/h)**2*.78);
          const left=x-width+inset, span=2*width-Math.round(inset*1.8);
          rect(left+2,y-i+1,span,1,i===0?shade:blue);
          rect(left,y-i,span,1,i===h?white:powder);
        }
      }
    });
    c.restore();
    // Grow the crest upwards from its own footprint. The lower fringe never
    // extends beyond the original bank, even at the highest tide.
    for(const [x,top,foot,drift] of slopes){
      if(depth<.12+3*(1-drift))continue;
      const rise=Math.round(drift*Math.min(5,depth/5));
      rect(x,top-rise,1,rise+1,powder);
      rect(x,top-rise,1,1,white);
      if(foot-top>3 && depth>2+6*drift){
        const h=1+Math.round(pack*(1+2*drift));
        rect(x,foot-h,1,h,blue);
        rect(x,foot-h,1,1,white);
        if(h>1)rect(x,foot-1,1,1,shade);
      }
    }
  }
  const road = [[191,171],[212,166],[244,163],[264,161],[298,165],
    [318,162],[336,156],[340,146],[353,136],[355,130],[359,130],[357,139],
    [344,149],[342,157],[365,161],[387,162],[404,166],[382,166],
    [362,165],[338,161],[321,167],[298,169],[263,165],[239,167],[213,171],[194,174]];
  poly(road.map(([x,y]) => [x,y+1]),trackEdge);
  poly(road,track);
  for (const [x,y] of [[210,169],[223,168],[246,165],[266,163],[284,166],
    [308,166],[324,163],[337,158],[342,148],[350,141],[366,163],[381,164]])
    rect(x,y,3,1,scuff);
  c.restore();
}
