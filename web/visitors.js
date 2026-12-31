// Each scene is a small original pixel drawing received as inert data.
function visibleVisits(m){
  const sim=Math.round(m*data.speed);
  return (data.episodes||[]).filter(e=>e.at<=sim && sim<e.until);
}
function visitorNames(m){
  return visibleVisits(m).map(e=>e.title.replace(/[,\r\n]/g,'，')).join('、');
}
function paintVisitors(c,elapsed,phase,offset,day,light,rect,ellipse,line,poly,minute){
  for(const e of data.episodes||[]){
    if(minute<e.at || minute>=e.until)continue;
    const p=(minute-e.at)/(e.until-e.at);
    for(const layer of e.layers){
      const x=layer.x+(layer.travel||0)*p+(layer.sway||0)*Math.sin(phase*.13+layer.x);
      const y=layer.y+(layer.rise||0)*p+(layer.float?offset:0)+(layer.bob||0)*Math.sin(phase*.35+layer.x);
      const tile=layer.size||1;
      const rows=layer.frames[Math.floor(phase/(layer.delay||1))%layer.frames.length];
      c.globalAlpha=layer.alpha??1;
      for(let j=0;j<rows.length;j++){
        for(let i=0;i<rows[j].length;i++){
          const ch=rows[j][i];
          if(ch==='.')continue;
          const color=e.palette[ch];
          rect(x+i*tile,y+j*tile,tile,tile,layer.glow?color:light(color));
        }
      }
      c.globalAlpha=1;
    }
  }
}
