// Classic script, local 640 x 248 town coordinates. No independent animation clock.
var paintEastLight = (() => {
  const clamp = x => Math.max(0, Math.min(1, x));
  const smooth = x => (x = clamp(x), x*x*(3-2*x));
  const fogCodes = [3,22,29];
  const stormCodes = [10,11,12,13,14,19,20,21,24,26,27,28,30,31,32,33,34];
  const full = [[1,.045],[.81,.065],[.63,.078],[.46,.079],[.31,.071],[.17,.054],[.072,.05]];
  const low = [[1,.078],[.61,.14],[.24,.19]];
  let outside, tower;
  function masks(){
    // Disjoint horizontal strips match beacon() including the stepped roof.
    tower = new Path2D();
    tower.rect(591,110,1,4);
    for(let j=0;j<7;j++) tower.rect(591-j,114+j,1+2*j,1);
    tower.rect(586,121,11,8);
    tower.rect(583,129,17,3);
    for(let j=0;j<5;j++) tower.rect(586-j,Math.max(132,131+j*10),11+j*2,j===0?9:j===4?1:10);
    outside = new Path2D(tower);
    outside.rect(0,0,640,248);
  }
  return function paintEastLight(c,{phase=0,day=1,weather=0,grey=0,lite=false,still=false,
                                  priorWeather=weather,weatherBlend=1}={}){
    const blend = clamp(weatherBlend);
    const weight = codes => (1-blend)*codes.includes(priorWeather)+blend*codes.includes(weather);
    const fog = weight(fogCodes), storm = weight(stormCodes);
    const dark = smooth((.78-day)/.38);
    const power = dark+(1-dark)*(.9*fog+.72*storm);
    if(!power) return;
    const angle = (still?19:phase%54)*Math.PI/27;
    const side = Math.cos(angle), depth = Math.sin(angle), face = Math.max(0,depth);
    const flash = face**24, front = smooth((depth+.12)/.24);
    const mist = clamp(.32*grey+.78*fog+.36*storm);
    const scale = 1/(1-.26*depth);
    const dx = 154*side*scale, dy = 46*depth*scale;
    const d = Math.hypot(dx,dy), nx = -dy/d, ny = dx/d;
    const spread = (20+6*mist)*scale;
    // Bound the entire fan, including its outer corners. Smooth minimum keeps
    // the turn continuous where the tip starts following the right margin.
    const limit = Math.max(0,dx+Math.abs(nx)*spread)/46;
    const reach = (1-.26*mist)/(1+limit**6)**(1/6);
    const x = 591, y = 125, alpha = c.globalAlpha*power;
    const intensity = alpha*(.86+.31*depth+.18*flash)*(1+.42*mist);
    if(!outside) masks();
    function fan(mask,opacity){
      c.save();
      if(mask) c.clip(mask,'evenodd');
      c.globalAlpha = 1;
      for(const [width,gain] of lite?low:full){
        const length = reach*(1-.16*width*width);
        const u = x+dx*length, v = y+dy*length;
        const a = width*2.5, b = width*(2.5+spread*length);
        const beam = c.createLinearGradient(x,y,u,v);
        const k = intensity*opacity*gain;
        beam.addColorStop(0,`rgba(255,254,225,${k})`);
        beam.addColorStop(.32,`rgba(255,243,178,${k*.83})`);
        beam.addColorStop(.73,`rgba(255,223,142,${k*.31})`);
        beam.addColorStop(1,'rgba(255,218,135,0)');
        const path = new Path2D();
        path.moveTo(x+nx*a,y+ny*a); path.lineTo(u+nx*b,v+ny*b);
        path.lineTo(u-nx*b,v-ny*b); path.lineTo(x-nx*a,y-ny*a);
        path.closePath(); c.fillStyle = beam; c.fill(path);
      }
      c.restore();
    }
    c.save();
    fan(front===1?null:outside,1);
    if(front>0 && front<1) fan(tower,front);
    const radius = 12+4*mist+5*flash;
    const bloom = c.createRadialGradient(x,y,1,x,y,radius);
    bloom.addColorStop(0,'rgba(255,236,156,.78)');
    bloom.addColorStop(.38,'rgba(255,209,98,.27)');
    bloom.addColorStop(1,'rgba(255,198,82,0)');
    c.globalAlpha = alpha*(.32+.46*face+.22*flash);
    c.fillStyle = bloom;
    c.fillRect(x-radius,y-radius,2*radius,2*radius);
    c.globalAlpha = alpha*(.69+.31*face);
    c.fillStyle = '#ffd271';
    c.fillRect(587,122,4,6); c.fillRect(592,122,4,6);
    c.globalAlpha = alpha*(.48+.52*face);
    c.fillStyle = '#fffde0';
    c.fillRect(590+Math.round(3*side),123,3,4);
    if(flash>.002){
      c.globalAlpha = alpha*flash*.52;
      c.fillRect(578,125,27,1); c.fillRect(591,118,1,15);
      c.globalAlpha = alpha*flash;
      c.fillRect(588,123,7,4);
    }
    c.restore();
  };
})();
