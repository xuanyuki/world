// A chart is a projection of the retained observation, never a new voyage.
const islandChart=(()=>{
  const cache=new WeakMap();
  const xy=([x,y])=>[310+x*.248,154+y*.243];
  function base(canvas,seed,tide,season,row,lite,panorama,kind){
    const area=Archipelago.terrain(seed,tide),[main,west,east]=area.islands;
    const chart=panorama?Archipelago.projection(area,kind):null;
    const routes=chart?.routes??area.routes;
    const b=document.createElement('canvas');b.width=640;b.height=248;
    const g=b.getContext('2d');
    const ocean=g.createLinearGradient(0,0,180,248);ocean.addColorStop(0,'#10344a');ocean.addColorStop(1,'#14586b');
    g.fillStyle=ocean;g.fillRect(0,0,640,248);
    function stroke(points,color,w=1,closed=false,fill=null){g.beginPath();points.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));if(closed)g.closePath();if(fill){g.fillStyle=fill;g.fill()}if(w){g.lineJoin='round';g.lineCap='round';g.lineWidth=w;g.strokeStyle=color;g.stroke()}}
    const ring=(s,col,w=0,border=col)=>stroke(s.map(xy),border,w,true,col);
    const point=(x,y,r,col)=>{g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fillStyle=col;g.fill()};
    function label(x,y,text,size=12,color='#e7fcf6',align='center'){
      g.textAlign=align;g.textBaseline='middle';g.font=`600 ${size}px "Microsoft YaHei UI",sans-serif`;
      g.lineWidth=3;g.strokeStyle='#123c51';g.strokeText(text,x,y);g.fillStyle=color;g.fillText(text,x,y);
    }
    let state=(seed^887)>>>0;function rand(){state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296}
    for(let i=0;i<580;i++){const x=rand()*640,y=rand()*248;g.fillStyle=i%4?'#8acfd017':'#98efe02a';g.fillRect(x,y,1+rand()*6,1)}
    for(let x=10;x<640;x+=50)stroke([[x,0],[x,248]],'#88e6ef19',.7);
    for(let y=4;y<248;y+=50)stroke([[0,y],[640,y]],'#88e6ef19',.7);
    for(const s of [...area.islands,...area.shoals]){
      for(const [w,col] of [[32,'#2cbbaa16'],[19,'#37c4b921'],[9,'#41c3ba45']])stroke(s.points.map(xy),col,w,true);
    }
    for(const s of area.shoals){ring(s.points,'#3f9993',1,'#65beb2');if(s.dry.length)ring(s.dry,'#efd39c',1,'#f8eaca')}
    for(const r of area.reefs)ring(r.points,'#8fb1ad',1,'#b3e3d2');
    for(const s of area.islands){ring(s.points,'#dbc894',5,'#96ded0');ring(s.points,'#a4bb74',2,'#f3d396')}
    const green=['#5f9a58','#428962','#a88744','#83999a'][season];
    const shade=['#296b58','#225f54','#805b3d','#436976'][season];
    function inset(s,m){return s.points.map(([x,y])=>[s.x+m*(x-s.x),s.y+m*(y-s.y)])}
    ring(inset(main,.8),green);ring(inset(west,.82),'#6b8690');ring(inset(west,.58),'#4a6672');
    for(const forest of east.forests)ring(forest,green);
    stroke(east.valley.map(xy),'#c3efdf',4);stroke(east.valley.map(xy),'#438d9b',2);
    for(const [j,p] of east.mountains.entries()){
      const [x,y]=xy(p),h=10+j%3*3;
      stroke([[x-12,y+4],[x,y-h],[x+11,y+4]],'',0,true,'#596f70');
      stroke([[x-12,y+4],[x,y-h],[x+1,y+4]],'',0,true,'#81918a');
      stroke([[x-5,y-h+7],[x,y-h],[x+4,y-h+6],[x,y-h+4]],'',0,true,'#eaf6e7');
    }
    for(const s of [main,west,east]){
      const [x,y]=xy([s.x,s.y]);const n=s===west?(row?.[5]||0):s===main?15:(row?row[1]+row[2]:40);
      for(let i=0;i<n;i++){
        const a=rand()*6.283,t=Math.sqrt(rand()), dx=Math.cos(a)*t,dy=Math.sin(a)*t;
        let u=x+dx*(s===main?28:s===west?11:49),v=y+dy*(s===main?8:s===west?4:15);
        if(s===east && (Math.abs(dx)<.17||dy<-.3))continue;
        point(u,v,2,shade);point(u-1,v-1,1.4,green);
      }
    }
    const [ex,ey]=xy([east.harbor.x,east.harbor.y]);
    stroke(area.port.pier.map(xy),'#f1d8ae',2.5);
    for(const [x,y] of [[ex-14,ey-8],[ex-20,ey-12],[ex-24,ey-7],[ex+14,ey-10],[ex+20,ey-13]]){
      g.fillStyle='#ffedcd';g.fillRect(x-2,y-2,5,4);g.fillStyle='#bc6349';g.fillRect(x-3,y-3,7,2);
    }
    const [mx,my]=xy([0,0]);g.fillStyle='#fff9db';g.fillRect(mx-2,my-12,5,14);g.fillStyle='#bd5147';g.fillRect(mx-2,my-7,5,3);g.fillRect(mx-4,my-12,9,3);point(mx+.5,my-14,2,'#ffd174');
    g.setLineDash([5,5]);for(const route of [routes.rear,routes.front,chart?.approach??east.harbor.approach])stroke(route.map(xy),'#f3dc998f',1.25);g.setLineDash([]);
    for(const [x,y] of [xy([area.port.x,area.port.y]),[ex,ey]]){point(x,y,4,'#0e4558');point(x,y,2.4,'#fff6b8')}
    const [wx,wy]=xy([west.x,west.y]);
    label(wx-(lite?14:10),wy+19,'西礁',lite?16:12);label(mx+1,my+42,'灯塔岛',lite?16:12);
    label(ex-87,ey-28,'东湾岛',lite?16:13,'#fff0c2');label(ex+16,ey+8,'东湾镇',lite?14:11,'#ffffff','left');
    stroke([[ex-59,ey-26],[ex-39,ey-24]],'#fde6af',1);
    label(23,22,'N',12);stroke([[23,31],[17,51],[23,47],[29,51]],'#caeedf',1,true,'#c7e9d8');
    label(48,22,'潮 汐 群 岛',lite?16:13,'#eafaf0','left');
    if(!lite){label(48,40,'海域示意图',10,'#98c9ca','left');label(26,227,'- - -  航道     ●  港口',11,'#c8dcd3','left')}
    // Approach the reef on the seaward side of the exposed basalt. Keep the
    // launch clear of the shoals, the pier rocks and the names on the chart.
    const channel=xy([650,106]),bend=xy([650,-110]);
    const berths=[
      [xy([area.port.x,area.port.y]),xy([-214,73]),xy([-214,106])],
      [[ex,ey],...east.harbor.approach.slice(0,-1).reverse().map(xy),bend,channel],
      [[wx+13,wy+10],[wx+25,wy+15],[wx+25,channel[1]]]
    ];
    return {chart,image:b,berths,centers:{main:[mx,my],east:[ex,ey-28],west:[wx,wy]}};
  }
  function visitRoute(berths,from,to){
    const turns=berths[from].concat(berths[to].slice().reverse());
    const dist=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1]);
    const mix=(p,q,t)=>[p[0]+(q[0]-p[0])*t,p[1]+(q[1]-p[1])*t];
    const points=[turns[0]];
    for(let i=1;i<turns.length-1;i++){
      const a=turns[i-1],b=turns[i],c=turns[i+1];
      const r=Math.min(7,dist(a,b)*.45,dist(b,c)*.45);
      const start=mix(b,a,r/dist(a,b)),end=mix(b,c,r/dist(b,c));
      for(let j=0;j<=5;j++){
        const u=j/5;
        points.push(mix(mix(start,b,u),mix(b,end,u),u));
      }
    }
    points.push(turns.at(-1));
    const lengths=[0];
    for(let i=1;i<points.length;i++)lengths.push(lengths[i-1]+dist(points[i-1],points[i]));
    return {from,to,points,lengths};
  }
  function drawVisit(c,route,state){
    const {points,lengths}=route,{seconds,rowing,fade}=state;
    // The same launch boards for 3.5 s and lands at 15 s in the panorama.
    // The chart has a longer harbour approach, so measure its own arc length.
    const t=Math.min(seconds,40-seconds),u=Math.max(0,Math.min(1,(t-3.5)/11.5));
    const distance=lengths.at(-1)*(u<.1?5*u*u:u>.9?.9-5*(1-u)**2:u-.05)/.9;
    let i=1;
    while(i<lengths.length-1 && lengths[i]<distance)i++;
    const [x,y]=points[i-1],dx=points[i][0]-x,dy=points[i][1]-y;
    const p=(distance-lengths[i-1])/(lengths[i]-lengths[i-1]);
    c.save();
    c.lineCap='round';c.lineJoin='round';
    c.strokeStyle='#67ffcfdf';c.lineWidth=1.8;c.setLineDash([3,4]);
    c.beginPath();c.moveTo(...points[0]);for(let j=1;j<points.length;j++)c.lineTo(...points[j]);c.stroke();
    c.setLineDash([]);
    for(const point of [points[0],points.at(-1)]){
      c.beginPath();c.arc(...point,4.5,0,2*Math.PI);c.stroke();
    }
    const turn=Math.max(0,Math.min(1,(seconds-19)/2));
    c.translate(x+p*dx,y+p*dy);c.rotate(Math.atan2(dy,dx)+Math.PI*turn*turn*(3-2*turn));
    c.globalAlpha=fade;
    if(rowing){
      c.fillStyle='#a5f8debc';
      const wake=Math.min(9,distance/2,(lengths.at(-1)-distance)/2);
      c.fillRect(-5-wake,-2,wake,1);c.fillRect(-5-wake,1,wake,1);
    }
    c.fillStyle='#38efb8';c.strokeStyle='#09374b';c.lineWidth=1.6;
    c.beginPath();c.moveTo(-6,-3.8);c.lineTo(2,-3.8);c.lineTo(8,0);c.lineTo(2,3.8);c.lineTo(-6,3.8);c.closePath();c.fill();c.stroke();
    c.fillStyle='#fff9d6';c.fillRect(-3,-2,2,4);c.fillRect(1,-2,2,4);
    c.restore();
  }
  function draw(canvas,options){
    const {seed,tide,minute,row,ship,progress,extra,lite,panorama=false,trip,exchangeTick}=options;
    const season=Math.floor(minute/360)%4,h=Math.round(tide),key=[seed,h,season,row?.[0],lite,panorama,panorama?ship?.kind:''].join('/');
    let cached=cache.get(canvas);
    if(cached?.key!==key){cached=base(canvas,seed,h,season,row,lite,panorama,ship?.kind);cached.key=key;cache.set(canvas,cached)}
    const pos=Archipelago.vessel(ship,progress,extra,cached.chart);
    const visit=trip && IslandExchange.locate(trip,exchangeTick,{tide});
    if(!options.force && !pos && !visit && cached.empty)return;
    cached.empty=!pos && !visit;
    const c=canvas.getContext('2d');c.save();c.globalAlpha=1;c.drawImage(cached.image,0,0);
    if(visit){
      if(cached.visit?.from!==trip[1] || cached.visit?.to!==trip[2])
        cached.visit=visitRoute(cached.berths,trip[1],trip[2]);
      drawVisit(c,cached.visit,visit);
    }
    if(pos){
      const [x,y]=xy([pos.x,pos.y]);c.translate(x,y);if(cached.chart)c.rotate(Math.atan(Math.tan(pos.angle)*.243/.248));c.scale(pos.dir,1);
      c.fillStyle='#9cf2e2aa';c.fillRect(-21,-1,18,2);c.fillRect(-14,2,11,1);c.fillRect(-14,-3,11,1);
      c.strokeStyle='#0a3446';c.lineWidth=1.5;c.fillStyle=pos.extended?'#aaf4ff':'#ffb255';c.beginPath();c.moveTo(-7,-3.5);c.lineTo(3,-3.5);c.lineTo(9,0);c.lineTo(3,3.5);c.lineTo(-7,3.5);c.closePath();c.fill();c.stroke();c.fillStyle='#fffbea';c.fillRect(-4,-2,5,4);
    }
    c.restore();
  }
  function hit(canvas,x,y){const centers=cache.get(canvas)?.centers;if(!centers)return;for(const [id,[a,b]] of Object.entries(centers)){const rx=id==='east'?98:id==='west'?34:49,ry=id==='east'?51:34;if(Math.abs(x-a)<rx&&Math.abs(y-b)<ry)return id}}
  return {draw,hit};
})();
