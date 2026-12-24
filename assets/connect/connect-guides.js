/* Stoma Care Connect — photograph guides.
   Faint line drawings that show a community nurse what each photograph should
   look like: the empty photo slot shows the outline, the nurse takes the picture
   to match it. Drawn in currentColor so they follow the page colours (light and
   dark), with a very faint skin tone and a pale pink stoma; the page makes them faint. Original drawings, no patient images.
   The same outlines are for the CommCare Power App (docs/connect/commcare-power-app.md):
   each value is a complete SVG and can be saved as an .svg file.
   Kinds: nobag, window (one-piece through the inspection window), flange (two-piece
   flange, bag off), fitted (bag type not chosen yet), skin, abdomen, underside,
   extra; one and two are the small drawings that help tell the bag types apart.
   PICS are the coloured pictures above the answers of the form (24 Dec 2026): the colour
   of the stoma, the stool types 1 to 7, the urine of a urostomy, and a cut hole that fits
   or is too wide. pic(question, answer) gives one; every one is our own drawing (the
   Bristol chart's own pictures and wording are not used). */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;else root.ConnectGuides=api;
})(typeof self!=='undefined'?self:this,function(){
  'use strict';
  const svg=(vb,body)=>'<svg class="cx-guide-svg" xmlns="http://www.w3.org/2000/svg" viewBox="'+vb+'" aria-hidden="true" focusable="false" '+
    'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'+body+'</svg>';
  const T=(x,y,s,anchor)=>'<text x="'+x+'" y="'+y+'"'+(anchor?' text-anchor="'+anchor+'"':'')+' fill="currentColor" stroke="none">'+s+'</text>';
  // Camera frame corners: keep the subject inside them.
  const FRAME='<path d="M12 38V12h26M282 12h26v26M308 202v26h-26M38 228H12v-26" stroke-width="3"/>';
  // Colours: a pale pink stoma on a very faint skin tone; what is stuck on the skin is a lighter patch.
  const PINK='fill="#ee7f95" fill-opacity=".6"',TONE='fill="#f2c4a5" fill-opacity=".42"',PLASTIC='fill="#fff" fill-opacity=".6"';
  const SKIN='<path d="M0 0h320v240H0z" stroke="none" '+TONE+'/>';
  const STOMA=(cx,cy,r)=>'<circle cx="'+cx+'" cy="'+cy+'" r="'+r+'" '+PINK+'/>';
  const W='0 0 320 240';
  const G={
    // 1. The stoma with the bag off: the whole stoma and the skin around it.
    nobag:svg(W,SKIN+FRAME+
      '<circle cx="160" cy="116" r="86" stroke-dasharray="6 7"/>'+
      '<path d="M160 76c24 0 41 17 41 40s-18 41-41 41-40-18-40-41 16-40 40-40z" '+PINK+'/>'+
      '<path d="M134 104c6-12 16-18 28-18" opacity=".6"/><ellipse cx="166" cy="114" rx="9" ry="6"/>'+
      '<path d="M197 99l42-30"/>'+T(242,66,'stoma')+
      '<path d="M100 170l-36 26"/>'+T(20,214,'skin around it')),
    // 2a. One-piece: the new bag on, the cut hole seen through the inspection window.
    window:svg(W,SKIN+FRAME+
      '<path d="M116 18h88c20 0 36 16 36 36v140c0 20-16 36-36 36h-88c-20 0-36-16-36-36V54c0-20 16-36 36-36z" '+PLASTIC+'/>'+
      '<circle cx="160" cy="96" r="58" stroke-dasharray="3 6"/>'+
      '<circle cx="160" cy="96" r="44"/><circle cx="160" cy="96" r="40" opacity=".55"/>'+
      '<circle cx="160" cy="96" r="27" stroke-width="2.5" '+TONE+'/>'+STOMA(160,96,22)+
      '<path d="M119 81L72 60"/>'+T(18,56,'window')+
      '<path d="M185 87l64-26"/>'+T(252,58,'cut hole')+
      '<path d="M179 107l70 26"/>'+T(252,138,'stoma')+
      T(160,192,'new one-piece bag','middle')),
    // 2b. Two-piece: the new flange on, before the bag is clipped on.
    flange:svg(W,SKIN+FRAME+
      '<rect x="74" y="30" width="172" height="172" rx="42" '+PLASTIC+'/>'+
      '<rect x="86" y="42" width="148" height="148" rx="34" stroke-dasharray="3 6"/>'+
      '<circle cx="160" cy="116" r="54" stroke-width="5" stroke-opacity=".5"/><circle cx="160" cy="116" r="47"/>'+
      '<circle cx="160" cy="116" r="29" stroke-width="2.5" '+TONE+'/>'+STOMA(160,116,24)+
      '<path d="M60 52l26-9"/>'+T(14,56,'flange')+
      '<path d="M201 81l50-26"/>'+T(254,52,'ring')+
      '<path d="M189 121l62 20"/>'+T(254,146,'cut hole')+
      '<path d="M137 124l-70 44"/>'+T(18,180,'stoma')+
      T(160,224,'bag not clipped on yet','middle')),
    // 2. Before the bag type is chosen.
    fitted:svg(W,FRAME+
      '<path d="M86 50h44c14 0 24 10 24 24v92c0 14-10 24-24 24H86c-14 0-24-10-24-24V74c0-14 10-24 24-24z"/>'+
      '<circle cx="108" cy="96" r="20"/><circle cx="108" cy="96" r="9" '+PINK+'/>'+
      '<rect x="182" y="66" width="84" height="84" rx="22"/><circle cx="224" cy="108" r="26" stroke-width="4" stroke-opacity=".5"/><circle cx="224" cy="108" r="10" '+PINK+'/>'+
      T(160,222,'choose one-piece or two-piece first','middle')),
    // Extra: the sore skin, close up.
    skin:svg(W,SKIN+FRAME+
      '<path d="M118 70c30-22 78-14 98 10 22 26 22 62 4 84-20 24-58 30-86 16-30-15-46-46-38-74 4-14 10-26 22-36z" stroke-dasharray="5 6"/>'+
      STOMA(160,116,24)+'<ellipse cx="164" cy="114" rx="6" ry="4"/>'+
      '<path d="M128 150l10-8M146 162l10-8M198 84l8 10M212 104l9 6M118 104l-10 4M186 160l8-9" opacity=".7"/>'+
      '<path d="M214 76l36-18"/>'+T(252,56,'sore skin')+
      '<path d="M138 124l-74 50"/>'+T(18,188,'stoma')),
    // Extra: a bulge, from the side with the patient standing.
    abdomen:svg(W,FRAME+
      '<path d="M142 10c-2 30-4 66-8 100-22 8-36 22-36 40s14 34 34 46c2 12 4 24 8 36h98c-4-30 6-60 0-102s-2-80-6-120z" stroke="none" '+TONE+'/>'+
      '<path d="M232 10c4 40 0 80 6 120s-4 70 0 100"/>'+
      '<path d="M142 10c-2 30-4 66-8 100-22 8-36 22-36 40s14 34 34 46c2 12 4 24 8 36"/>'+
      '<path d="M104 142c4-10 12-18 22-22" opacity=".55"/>'+
      '<rect x="16" y="140" width="30" height="20" rx="4"/><circle cx="31" cy="150" r="5"/><path d="M52 150h28M73 143l7 7-7 7"/>'+
      T(18,36,'from the side,')+T(18,54,'patient standing')+
      '<path d="M104 168l-34 30"/>'+T(26,214,'bulge')),
    // Extra: the back of the bag or flange that came off — shows where it leaked.
    underside:svg(W,FRAME+
      '<rect x="80" y="34" width="160" height="160" rx="40"/>'+
      '<circle cx="160" cy="112" r="28"/>'+
      '<path d="M178 130c14 6 18 20 28 28 10 8 22 12 30 24-12 2-26-2-36-10-12-10-18-22-28-30z" fill="currentColor" fill-opacity=".16"/>'+
      '<path d="M70 94l62 12"/>'+T(16,92,'cut hole')+
      '<path d="M218 176l6 22"/>'+T(170,218,'where it leaked')+
      T(160,26,'sticky side towards the camera','middle')),
    // Extra: anything else that helps.
    extra:svg(W,FRAME+
      '<circle cx="160" cy="108" r="40"/><path d="M160 88v40M140 108h40"/>'+
      T(160,186,'anything else that helps','middle')),
    // Small drawings beside the question "Which kind of bag?"
    one:svg('0 0 200 120',
      '<path d="M78 8h44c15 0 26 11 26 26v56c0 15-11 26-26 26H78c-15 0-26-11-26-26V34c0-15 11-26 26-26z"/>'+
      '<circle cx="100" cy="44" r="26" stroke-dasharray="3 5"/><circle cx="100" cy="44" r="10" '+PINK+'/>'),
    two:svg('0 0 200 120',
      '<rect x="10" y="24" width="74" height="74" rx="18"/><circle cx="47" cy="61" r="23" stroke-width="4" stroke-opacity=".55"/><circle cx="47" cy="61" r="9" '+PINK+'/>'+
      '<path d="M90 61h14M98 54l7 7-7 7"/>'+
      '<path d="M130 10h36c12 0 22 10 22 22v58c0 12-10 22-22 22h-36c-12 0-22-10-22-22V32c0-12 10-22 22-22z"/>'+
      '<circle cx="148" cy="47" r="23" stroke-width="4" stroke-opacity=".55"/>')
  };
  /* The coloured pictures above the answers. The colours are fixed (not the page's), on a
     tile of their own, so that they look the same on a light and on a dark page. */
  const art=(w,h,back,body,round)=>{const box=' x=".5" y=".5" width="'+(w-1)+'" height="'+(h-1)+'" rx="'+(round||h*.12)+'"';
    return '<svg class="cx-pic-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+w+' '+h+'" aria-hidden="true" focusable="false" stroke-linecap="round" stroke-linejoin="round"><rect'+box+' fill="'+back+'"/>'+body+
      '<rect'+box+' fill="none" stroke="#6b6078" stroke-opacity=".5" vector-effect="non-scaling-stroke"/></svg>';};
  const tile=(back,body)=>art(64,44,back,body);
  const SKINTONE='#f2d2bd',WHITE='#fbf8f4',shape=(d,fill,more)=>'<path d="'+d+'" fill="'+fill+'"'+(more||'')+'/>',line=(d,c,w,o)=>'<path d="'+d+'" fill="none" stroke="'+c+'" stroke-width="'+w+'"'+(o?' stroke-opacity="'+o+'"':'')+'/>';
  // A stoma seen from the front, in one colour: a round bud, not quite even, with soft folds and the opening in the
  // middle; it shines, because it is moist. budEdge is its outline, k times as large.
  const at=(cx,cy,R,a,k)=>{const t=a*Math.PI/180,q=R*k*(1+.028*Math.cos(2*t+.5)+.016*Math.cos(3*t+1)+.012*Math.cos(5*t));return (cx+q*1.05*Math.cos(t)).toFixed(1)+' '+(cy+q*Math.sin(t)).toFixed(1);};
  const arc=(cx,cy,R,from,to,k,k2)=>{let d='';const n=Math.ceil(Math.abs(to-from)/8);for(let i=0;i<=n;i++)d+=(i?'L':'M')+at(cx,cy,R,from+(to-from)*i/n,k+((k2||k)-k)*i/n);return d;};
  const budEdge=(cx,cy,R,k)=>arc(cx,cy,R,0,360,k)+'Z';
  const bud=(cx,cy,R,c)=>'<path d="'+budEdge(cx,cy,R,1)+'" transform="translate('+R*.04+' '+R*.08+')" fill="#5b2a18" fill-opacity=".22"/>'+shape(budEdge(cx,cy,R,1),c,' stroke="#2a0f14" stroke-opacity=".35" stroke-width="'+R*.025+'"')+
    line(arc(cx,cy,R,-20,75,.42,.5)+arc(cx,cy,R,120,215,.45,.38)+arc(cx,cy,R,235,325,.44,.5)+arc(cx,cy,R,20,85,.7,.66)+arc(cx,cy,R,100,160,.72,.68)+arc(cx,cy,R,-45,5,.7,.74),'#1c060b',R*.045,'.2')+
    '<ellipse cx="'+cx+'" cy="'+cy+'" rx="'+R*.23+'" ry="'+R*.17+'" fill="#1c060b" fill-opacity=".45"/><ellipse cx="'+cx+'" cy="'+(cy+R*.03)+'" rx="'+R*.14+'" ry="'+R*.09+'" fill="#1c060b" fill-opacity=".5"/>'+
    line(arc(cx,cy,R,198,242,.8)+arc(cx,cy,R,254,258,.8),'#ffffff',R*.1,'.6');
  const stoma=c=>art(160,110,SKINTONE,bud(80,55,42,c));
  const asking=(c)=>tile(WHITE,'<circle cx="32" cy="22" r="14" fill="none" stroke="'+c+'" stroke-width="1.6" stroke-dasharray="3 3.500"/>'+line('M28.200 18.600c.4-5 7.800-5 7.700-.3 0 3-3.700 3.200-3.800 6.200',c,2)+'<circle cx="32.100" cy="28.800" r="1.300" fill="'+c+'"/>');
  const nothing=tile(WHITE,'<circle cx="32" cy="22" r="12.500" fill="none" stroke="#7d728a" stroke-width="2"/>'+line('M23.500 31L40.500 13','#7d728a',2));
  // Stool, and urine as a filled window of the bag.
  const B1='#6b3f1d',B2='#4a2a11',B3='#85532a',stool=body=>tile(WHITE,body),dot=(x,y,r,c)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+(c||B1)+'"/>';
  const wave=(c,o)=>line('M5 11c5-3 9 3 14 0s9 3 14 0 9 3 14 0 8 2 12 0',c||'#ffffff',1.300,o||'.75'),urine=(c,body,w)=>tile(c,wave(w)+(body||'')),two=(a,b)=>tile(a,shape('M32 .5h26.200a5.300 5.300 0 0 1 5.300 5.300v32.400a5.300 5.300 0 0 1-5.300 5.300H32z',b)+wave());
  // The cut hole, seen from the front: the skin, the sticky part of the bag stuck on it, the hole cut in it, the stoma.
  // Right: the shape of the stoma with a thin even gap (1 to 2 mm). Too wide: a ring of skin, red and sore. Too tight:
  // the sticky part lies on the edge of the stoma (the dotted line) and presses on it.
  const RED='#d9474f',CUT=' stroke="#7a6846" stroke-width="1.300"',PAPER='#f8f1e2',INK='#4a3a2a';
  const mark=(x,y,t)=>line('M'+x+' '+y+'L101 19',INK,1)+'<circle cx="'+x+'" cy="'+y+'" r="1.700" fill="'+INK+'"/><text x="126" y="14.500" text-anchor="end" font-size="10.500" font-weight="700" font-family="inherit" fill="'+INK+'">'+t+'</text>';
  const round=r=>'M'+(60-r)+' 57a'+r+' '+r+' 0 1 0 '+2*r+' 0a'+r+' '+r+' 0 1 0 -'+2*r+' 0z';
  // under: what lies below the sticky part; cut: the edge of the hole, as a path; over: what lies on top of it.
  const hole=(under,cut,over)=>art(132,106,SKINTONE,under+'<path d="'+round(44)+cut+'" fill="'+PAPER+'" fill-rule="evenodd" stroke="#b7a57e"/><path d="'+round(39.500)+'" fill="none" stroke="#d8caa8" stroke-width=".8"/><path d="'+cut+'" fill="none"'+CUT+'/>'+over,6.500);
  const push=[20,110,200,290].map(t=>{const c=Math.cos(t*Math.PI/180),n=Math.sin(t*Math.PI/180),p=(r,o)=>(60+r*c-(o||0)*n).toFixed(1)+' '+(57+r*n+(o||0)*c).toFixed(1);return line('M'+p(33.500)+'L'+p(24.500)+'M'+p(28,3)+'L'+p(24.500)+'L'+p(28,-3),'#b3261e',1.700);}).join('');
  // Where the stoma is: the tummy as the nurse sees it, so the patient's right side is on the left of the picture.
  const says=(x,t)=>'<text x="'+x+'" y="48" text-anchor="middle" font-size="10.500" font-weight="600" font-family="inherit" fill="#6b6078">'+t+'</text>';
  const tummy=over=>art(132,88,WHITE,shape('M37 .5c0 17 5 28 5 42 0 15-12 23-14 45h76c-2-22-14-30-14-45 0-14 5-25 5-42z',SKINTONE,' stroke="#a97f68" stroke-width="1.200"')+line('M52 .5c3 9 25 9 28 0M28.500 87.500c14-3 27-9 37.500-9s23.500 6 37.500 9','#a97f68',1.100,'.55')+
    '<ellipse cx="66" cy="42" rx="1.900" ry="2.800" fill="#a97f68"/>'+says(15,'right')+says(117,'left')+over,8);
  const place={right:tummy(bud(53,59,8.500,RED)),left:tummy(bud(79,59,8.500,RED)),middle:tummy(bud(66,60,8.500,RED)),
    '?':tummy('<circle cx="66" cy="61" r="10.500" fill="#ffffff" fill-opacity=".75" stroke="#7d728a" stroke-width="1.300" stroke-dasharray="2.600 2.800"/><text x="66" y="66" text-anchor="middle" font-size="14" font-weight="700" font-family="inherit" fill="#6b6078">?</text>')};
  const PICS={
    where:{right:place.right,left:place.left,middle:place.middle},
    colourNow:{healthy:stoma(RED),dusky:stoma('#8b1220'),dark:stoma('#8b1220'),purple:stoma('#7a4a86'),black:stoma('#41133b'),pale:stoma('#fbeeea'),other:asking('#7d728a')},
    outputType:{
      mucus:stool(line('M10 17c6-7 10 5 17 1s6-7 13-4 6 6 13 1M11 27c6-6 9 4 15 1s8-6 14-2 7 4 13-1','#a9b7c0',4.400)+line('M10 17c6-7 10 5 17 1s6-7 13-4 6 6 13 1M11 27c6-6 9 4 15 1s8-6 14-2 7 4 13-1','#f2f7f9',3)),
      t1:stool(dot(14,27,5.4)+dot(25,19,4.700,B2)+dot(27,31,4.900)+dot(38,24,5.300)+dot(47,32,4.400,B2)+dot(50,19,4.900)),
      t2:stool(dot(15,23,6.800)+dot(23,20,7.300)+dot(32,23.500,7.800)+dot(41,20.500,7.300)+dot(49,23.500,6.600)+line('M19 15.500c-1.500 4-1.300 8 .5 12M28 15.500c-1.700 4-1.500 10 .4 14.500M36.500 15c-1.600 4.500-1.400 10 .6 14.500M45 15.500c-1.300 4-1 9 .5 13',B2,1.5)),
      t3:stool('<rect x="9" y="14" width="46" height="16" rx="8" fill="'+B1+'"/>'+line('M17 14.500l2.500 5-2 4M28 14.200l-2 4.500 3 4M38 29.800l1.500-4.500-3-3.500M46.500 14.500l-1.500 5 2 3.500',B2,1.6)),
      t4:stool(line('M13 29c5-13 14-13 19-5.500S46 28 51 15.500',B1,11)+line('M12.500 26.500c5-11.500 13-11.700 18.500-4','#a06a3c',2,'.8')),
      t5:stool(shape('M7 27c-1-6 4-10 9-9s8 5 6 10-6 6-10 5-4.500-3-5-6z',B3)+shape('M24 14c2-6 10-7 14-4s4 9-1 12-9 1-12-1-2-4-1-7z',B3)+shape('M28 33c1-5 6-7 11-5s5 8 0 10-12 0-11-5z',B3)+shape('M44 23c0-6 6-9 11-7s5 9 1 12-12 1-12-5z',B3)+
        line('M10.500 24c1-2.500 3-3.700 5-3.500M27.500 13.500c1.500-2.500 4-3.300 6.500-2.800M47 21.500c.8-2 2.500-3 4.500-3','#b98a5a',1.500,'.85')),
      t6:stool(shape('M8 31c-2-4 3-5 3-8s4-3 6-5 3-5 7-4 5-3 9-2 3 3 7 3 4 3 6 5 5 2 5 5 4 4 3 7-5 2-8 4-6 0-10 1-7 0-11 0-6 1-9-1-7-1-8-5z','#8a5a2c')+
        shape('M20 27c2-3 6-2 8-4s5-1 6 1-2 4-5 4-8 3-9-1zM39 28c1-2 4-2 5 0s-6 3-5 0z','#a8743f')),
      t7:stool(shape('M5 29c4-4 8-1 12-4s6-6 11-5 6 4 11 3 8-2 11 1 8 1 9 5-5 7-12 7-12 2-20 2-14-1-18-3-6-4-4-6z','#c39a55')+line('M17 31c5 1.500 9 1.500 14 0M37 31.500c4 1 7 .8 10-.3','#e3c993',1.6)+dot(23,11,2.200,'#c39a55')+dot(41,13,2.600,'#c39a55')),
      gas:stool('<circle cx="23" cy="25" r="8.500" fill="#dfeaf3" stroke="#6f8fa8" stroke-width="1.500"/><circle cx="39.500" cy="17.500" r="6.500" fill="#dfeaf3" stroke="#6f8fa8" stroke-width="1.500"/><circle cx="42" cy="32" r="4" fill="#dfeaf3" stroke="#6f8fa8" stroke-width="1.500"/>'+
        line('M18.500 23c.6-2 2-3.200 4-3.500M36.500 16c.5-1.400 1.400-2.200 2.700-2.400','#ffffff',1.800)),
      none:nothing,
      urine:stool(shape('M32 6c6 8 11 13 11 19a11 11 0 0 1-22 0c0-6 5-11 11-19z','#f2d648',' stroke="#a88a12" stroke-width="1.200"'))},
    urineLook:{clear:urine('#eef6fa','','#8fb6cb'),pale:urine('#f8ea86'),dark:urine('#dca414'),
      brown:two('#e07f1f','#6b3d17'),
      cloudy:urine('#e4d592','<g fill="#ffffff" fill-opacity=".72"><ellipse cx="20" cy="26" rx="11" ry="6"/><ellipse cx="34" cy="21" rx="11" ry="6"/><ellipse cx="45" cy="31" rx="11" ry="6"/></g>'),
      mucus:urine('#f8ea86',line('M12 22c5-5 8 5 13 1s4-6 9-3M31 33c5-4 7 4 12 1s5-5 9-3M40 21c3-3 5 3 9 0','#ffffff',2.800)),
      blood:two('#f0a0a8','#b3121d'),
      other:asking('#7d728a'),none:nothing},
    opening:{right:hole('',budEdge(60,57,20,1.17),bud(60,57,20,RED)+mark(75.200,41.500,'1–2 mm')),
      wide:hole(shape(round(33),'#f0938a')+line('M37 38l2 1.800M31.500 54l3 .4M35.500 70.500l2.600-1.400M47 83l1.400-2.600M66 86l0-3M82 78.500l-2-2.200M88.500 59l-3 0M68.500 28l-.6 3M50 30.500l1 2.600','#c2453f',1.300,'.7'),round(33),bud(60,57,20,RED)+mark(80,42.500,'too wide')),
      tight:hole(bud(60,57,20,RED),budEdge(60,57,20,.76),'<path d="'+budEdge(60,57,20,1)+'" fill="none" stroke="#a3343b" stroke-width="1.100" stroke-dasharray="1.600 2.600"/>'+push+mark(70.500,46,'no gap'))}
  };
  const pic=(q,v)=>(Object.prototype.hasOwnProperty.call(PICS,q)&&Object.prototype.hasOwnProperty.call(PICS[q],v)&&PICS[q][v])||'';
  /* How to take each photograph, in plain words (shown under the outline). */
  const TIPS={
    nobag:'Take the bag off and clean the skin. Show the whole stoma and the skin around it, straight on.',
    window:'Put the new bag on. Open or look through the inspection window so the cut hole around the stoma shows.',
    flange:'Put the new flange on, but do not clip the bag on yet. Show the cut hole around the stoma.',
    fitted:'First say above whether the patient uses a one-piece or a two-piece bag.',
    skin:'Close up, so the sore area fills the picture.',
    abdomen:'Patient standing, photographed from the side, so the bulge shows.',
    underside:'Turn the bag or flange that came off sticky side up. Show where the output got under it.',
    extra:'Anything else that helps the Stoma Care Team understand the problem.'
  };
  return {place:w=>place[w]||place['?'],svg:k=>G[k]||G.extra,has:k=>Object.prototype.hasOwnProperty.call(G,k),tip:k=>TIPS[k]||TIPS.extra,KINDS:Object.keys(G),TIPS,pic,PICS};
});
