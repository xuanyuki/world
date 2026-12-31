// Classic script. Integer RGB for the town buffer, CSS via the reef's light pen.
const festivalMini = (() => {
  // Body, trim, seven-pixel pier emblem. Smaller fittings use a matching knot.
  const motifs = {
    dragon: [0x339451,0xffda76,['...#...','..#h#..','.#hat#.','.#ata#.','#attta#','#taaat#','.#####.']],
    moon: [0xd3752b,0xffc55a,['..ttt..','.thhht.','thataht','tathtat','thataht','#attta#','.#####.']],
    spring: [0xe83228,0xffc43b,['..ttt..','.aaaaa.','ahatata','ahatata','aaaaaaa','.attta.','...t...']],
    lantern: [0xed628e,0x43bfcb,['...t...','.aataa.','aahhhaa','taahaat','.taaat.','..ttt..','..a.a..']],
    arbor: [0x44a442,0xd98944,['...a...','.ahhaa.','ahhaaaa','aaaaaaa','.aatta.','...t...','..ttt..']],
    qingming: [0x24baba,0xff7346,['...t...','..ata..','.ahtaa.','ttttttt','..ata..','...t...','....a..']],
    weave: [0xed426b,0xb16be3,['.aa.aa.','ahaaaaa','ahaaaaa','.aaaaa.','..ata..','...t...','..t.t..']],
    nation: [0xe52d30,0xffda39,['...t...','..ata..','attttta','aatttaa','atatata','aaaaaaa','.aaaaa.']],
    pumpkin: [0xff8817,0x639b41,['...tt..','.aaaaa.','ahaaaaa','a#aaa#a','aaa#aaa','aa###aa','.aaaaa.']],
    solstice: [0x438bcc,0xf39691,['..h.h..','.......','.hh.th.','hthhhhh','aaaaaaa','.aaaaa.','..ttt..']],
    christmas: [0x228851,0xf33233,['...h...','..ata..','.aahaa.','..aaa..','.ataha.','aaataaa','...t...']],
    snow: [0x60c3f7,0x3a77ce,['...a...','.a.h.a.','..hhh..','ahhthha','..hhh..','.a.h.a.','...a...']],
    embroider: [0xd52669,0x26c5ac,['...t...','..tat..','.tahat.','tahtaht','.tahat.','..tat..','...t...']],
    splash: [0x169bd6,0x98e8ff,['...t...','.t.h.t.','..tat..','t.aha.t','.ahaaa.','attttta','.aaaaa.']],
    torch: [0xef4321,0xffbc32,['...a...','..aa.a.','.atata.','aathata','.attta.','..###..','...#...']],
    naadam: [0x1768a0,0xffac2b,['..ttt..','.tahat.','tahahat','thaaaht','taaaaat','.tatat.','..ttt..']],
    autumnDrum: [0xc83637,0xf9b24e,['h.....h','.t...t.','..ttt..','thhhhht','aaaaaaa','atatata','.ttttt.']],
    harvest: [0xf0ac21,0x568837,['...a...','.a.h.a.','..ata..','.a.t.a.','..ata..','...ttt.','...t...']]
  };
  const knots=[['.t.','aha','.a.'],['.tt.','ahaa','.aa.','.t..'],['..t..','.aaa.','ahtha','.aaa.','..t..']];
  const herbs=[['.t.','aaa','a.a'],['.tt.','.aa.','ahaa','a..a'],['..t..','.aaa.','ahaha','a.a.a','..a..']];
  const parcels=['..#..','.#h#.','#ata#','#tat#','.###.'];
  const cakes=['.ttt.','thath','tahat','#ata#','.###.'];
  return (festival,box,light,ink) => {
    const motif=motifs[festival.kind];
    if(!Array.isArray(motif))return null;
    const [a,t,large]=motif, colors={'#':ink,a:light(a,a>>1&0x7f7f7f),t:light(t,t>>1&0x7f7f7f),h:light(0xfff6ca,0xc6b693)};
    const small=festival.kind==='dragon'?herbs:knots;
    return (x,y,size,pier=false)=>{
      const rows=size===7?large:pier&&festival.kind==='dragon'?parcels:
        pier&&festival.kind==='moon'?cakes:small[size-3];
      for(let j=0;j<rows.length;j++){
        const row=rows[j];
        for(let i=0;i<row.length;){
          const p=row[i],start=i++;
          while(row[i]===p)i++;
          if(p!=='.')box(x+start,y+j,i-start,1,colors[p]);
        }
      }
    };
  };
})();
