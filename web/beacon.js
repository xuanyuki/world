function paintBeacon({c,X,Y,rect,ellipse,poly,phase,day,weather,behind,priorWeather=weather,weatherBlend=1}){
  // Both passes use the same daylight and weather weights, even on a seek.
  const weight=codes=>Number(codes.includes(priorWeather))*(1-weatherBlend)+Number(codes.includes(weather))*weatherBlend;
  const fog=weight([3,22,29]);
  const storm=weight([10,11,12,13,14,19,20,21,24,26,27,28,30,31,32,33,34]);
  const dusk=Math.max(0,Math.min(1,(.78-day)/.38));
  const dark=dusk*dusk*(3-2*dusk);
  const power=dark+(1-dark)*(.9*fog+.72*storm);
  if(!power)return;
  // Six phase units per second, one turn in seven seconds. A slightly elevated
  // viewpoint projects the horizontal sweep to an ellipse about the lantern.
  const angle=(phase%42)*Math.PI/21,side=Math.cos(angle),depth=Math.sin(angle);
  const y=Y-67,face=Math.max(0,depth),glint=face**22;
  const crossing=Math.max(0,Math.min(1,.5+depth*5));
  const layer=behind?1-crossing:crossing;
  if(behind&&!layer)return;
  c.save();
  if(layer){
    const scale=1/(1-.27*depth),reach=scale*(1-.14*fog);
    const dx=263*side*reach,dy=71*depth*reach;
    const d=Math.hypot(dx,dy);
    const nx=-dy/d,ny=dx/d;
    const radius=(34+6*fog)*scale;
    const intensity=power*layer*(.91+.18*depth+.23*glint)*(1+.34*fog);
    // Nested pixel silhouettes fade out both along and across the optical axis.
    c.globalAlpha=1;
    for(const [width,weight] of [[1.26,.038],[1,.086],[.78,.084],[.54,.066],[.27,.05],[.08,.045]]){
      const length=1-.145*width*width,endX=X+dx*length,endY=y+dy*length;
      const a=width*2.7,b=width*radius*length,alpha=intensity*weight;
      const beam=c.createLinearGradient(X,y,endX,endY);
      beam.addColorStop(0,`rgba(255,254,223,${alpha})`);
      beam.addColorStop(.2,`rgba(255,246,181,${alpha*.87})`);
      beam.addColorStop(.55,`rgba(255,231,154,${alpha*.64})`);
      beam.addColorStop(.85,`rgba(255,226,144,${alpha*.14})`);
      beam.addColorStop(1,'rgba(255,226,144,0)');
      poly([[X+nx*a,y+ny*a],[endX+nx*b,endY+ny*b],
        [endX-nx*b,endY-ny*b],[X-nx*a,y-ny*a]],beam);
    }
  }
  if(!behind){
    // Bake transparency into the bloom itself. Even a full-opacity paint
    // pass must leave the roof, the gallery and the night sky visible.
    const radius=15+6*fog+4*glint;
    const glow=c.createRadialGradient(X+.5,y+.5,1,X+.5,y+.5,radius);
    glow.addColorStop(0,'rgba(255,241,172,.70)');
    glow.addColorStop(.29,'rgba(255,221,123,.34)');
    glow.addColorStop(.60,'rgba(255,199,88,.10)');
    glow.addColorStop(1,'rgba(255,191,80,0)');
    c.globalAlpha=power*(.36+.37*face+.27*glint);
    c.fillStyle=glow;
    c.fillRect(X-21,y-21,43,43);
    c.globalAlpha=power*(.61+.38*face);
    rect(X-3,y-3,7,6,'#ffdb72');
    rect(X-2+side*2,y-2,5,4,'#ffffdb');
    if(glint>.002){
      c.globalAlpha=.32*power*glint;
      rect(X-13,y,27,1,'#fff7b5');
      rect(X,y-9,1,19,'#ffed9a');
      c.globalAlpha=.86*power*glint;
      ellipse(X,y,4,3,'#ffffee');
    }
  }
  c.restore();
}
