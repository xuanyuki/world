// Classic script. Coordinates are native East Town pixels, inclusive bounds.
const paintTownClinic = (() => {
  const {round,sin,min,max}=Math;
  const clamp=n=>max(0,min(1,n));
  const haze=[0,.08,.41,.4,.49,.23,.48,.36,.48,.57,.66,.75,.65,.83,.69,.12,.57,.56,.59,.66,.72,.55,.17,.27,.29,.27,.83,.61,.88,.53,.79,.8,.77,.76,.85];
  const anchors=[null,1,2].map(level=>level && Object.freeze({
    leftEave:Object.freeze([488,level===2?96:104]),rightEave:Object.freeze([514,level===2?96:104]),
    gate:Object.freeze([501,123]),post:Object.freeze([526,117])
  }));
  function paintTownClinic(c,{clinic,repair=false,visits=0,minute=0,hour:localHour,start=0,phase=0,still=false,lite=false,weather=0,atmosphere,climate,eclipseDay}={}){
    if(clinic!==1 && clinic!==2)return;
    const hospital=clinic===2, top=hospital?96:104, t=still?0:phase;
    const hour=localHour??round((((start/3600+minute/60+8)%24+24)%24)*60)/60;
    const f=clamp((sin((hour-6)*Math.PI/12)+.25)*1.96),day=eclipseDay??f*f*(3-2*f);
    const light=.12+.88*day*(1-clamp(atmosphere??haze[weather]??.35)*.28);
    const snow=round(clamp(Math.sqrt(max(0,climate?.snow??0)/5))*6);
    function tone(a,b=0x142740,k=light){
      const channel=s=>round((a>>s&255)*k+(b>>s&255)*(1-k));
      return '#'+(0x1000000+(channel(16)<<16)+(channel(8)<<8)+channel(0)).toString(16).slice(1);
    }
    const ink=tone(0x303745,0x080f23),wall=tone(0xfff6db,0x526287),shade=tone(0xcec6a9,0x354968),
      tile=tone(0x267975,0x103046),ridge=tone(0x55aba0,0x285571),wood=tone(0x915334),oak=tone(0xd99856),
      glass=tone(0x52859a,0xffb34f,day),glint=tone(0xb8e6dd,0xffe498,day),ice=tone(0xf3fcff,0x637ca1),
      path=tone(snow>2?0xdbe4dc:0xe6bd7e),grass=tone(snow>2?0xb9d0da:0x87ac57),leaf=tone(0x336547),
      white=tone(0xfffdf0,0xe6f7da,day),green=tone(0x008454,0x00704c,day);
    const r=(x,y,w,h,color)=>{c.fillStyle=color;c.fillRect(x,y,w,h)};
    function windowPane(x,y){
      r(x,y,6,6,ink);r(x+1,y+1,4,4,glass);r(x+1,y+1,4,1,glint);r(x+3,y+1,1,4,ink);r(x,y+6,6,1,shade);
    }
    function roof(x,y,w,h){
      for(let j=0;j<=h;j++){
        const inset=(h-j+1)>>1;
        r(x+inset,y-h+j,w-2*inset,1,ink);
        if(j<h)r(x+inset+1,y-h+j,w-2*inset-2,1,j<snow?ice:j%3===0?ridge:tile);
      }
    }
    const previous=c.fillStyle;
    try{
      // Garden and switchback to the street, clear of the eastern terraces.
      r(485,111,44,13,leaf);r(486,112,42,11,grass);
      r(480,123,3,13,path);r(484,121,19,3,path);r(480,123,6,2,path);r(498,115,7,8,path);
      r(488,115,28,2,shade);
      for(const x of [507,511,515,519,523,527]){
        r(x-1,120,4,1,wood);r(x,119,1,4,wood);r(x,119,1,1,wall);
      }
      for(const x of [488,510,524]){
        r(x-2,116,5,3,leaf);r(x-1,115,3,2,snow?ice:grass);r(x,116,1,1,glint);
      }
      if(hospital){
        r(513,104,15,12,ink);r(514,105,13,9,shade);windowPane(518,106);roof(512,104,17,5);
      }else{
        r(520,105,2,10,wood);r(517,104,8,6,leaf);r(516,102,9,5,leaf);r(518,100,6,5,snow?ice:grass);
        r(517,113,1,3,ink);r(523,113,1,3,ink);r(516,111,9,2,oak);r(516,114,9,1,wood);
      }
      r(488,top,27,116-top,ink);r(489,top,25,114-top,wall);r(511,top,3,114-top,shade);
      if(hospital){for(const x of [491,498,505])windowPane(x,97);r(489,104,25,1,tile)}
      windowPane(491,106);windowPane(506,106);
      r(498,106,7,10,ink);r(499,107,5,8,wood);r(500,108,3,3,glass);r(503,112,1,1,glint);
      r(497,115,9,2,shade);r(498,115,7,1,wall);
      roof(487,top,29,7);r(497,105,9,2,tile);r(498,105,7,1,ridge);
      // Backlit enamel sign. Keep the whole emblem clear even during repairs.
      r(496,top-11,11,11,ink);r(497,top-10,9,9,white);r(500,top-9,3,7,green);r(498,top-7,7,3,green);
      if(day<.6){r(498,117,7,2,tone(0xb89162,0x665449,day));r(497,119,9,1,tone(0x9a7c5b,0x494343,day))}
      r(526,117,1,4,ink);r(525,116,3,2,glint);
      if(repair){
        const warn=tone(0xffb63e,0xf28528,day);
        for(const x of [508,514])r(x,top-4,1,119-top,wood);
        for(let y=top-3;y<=114;y+=7){
          for(let i=0;i<6;i++)r(509+i,y+i,1,1,oak);
          r(507,y,9,1,wood);r(508,y-1,7,1,oak);
        }
        r(507,114,10,4,ink);for(let i=0;i<4;i++)r(508+i*2,115+i%2,2,2,warn);
      }
      const count=visits>0?min(lite||day<.4?1:3,Math.ceil(visits/4)):0;
      for(let i=0;i<count;i++){
        const x=i===0?round(493+5*sin(t*.55)):i===1?round(502+sin(t*.7)):round(520+sin(t*.6)*2),y=i===0?123:i===1?119:122;
        r(x-1,y-2,1,2,ink);r(x+1,y-2,1,sin(t*3+i)>0?1:2,ink);
        r(x-1,y-5,3,3,[tone(0xc04c36,0x913e32),tone(0x466caa),tone(0xf1ad36)][i]);r(x-1,y-7,3,2,oak);r(x-2,y-8,4,2,ink);
      }
    }finally{c.fillStyle=previous}
    return anchors[clinic];
  }
  paintTownClinic.anchors=Object.freeze(anchors);
  return paintTownClinic;
})();
