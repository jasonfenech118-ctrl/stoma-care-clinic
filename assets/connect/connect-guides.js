/* Stoma Care Connect — photograph guides.
   Faint line drawings that show a community nurse what each photograph should
   look like: the empty photo slot shows the outline, the nurse takes the picture
   to match it. Drawn in currentColor so they follow the page colours (light and
   dark), with a very faint skin tone and a pale pink stoma; the page makes them faint. Original drawings, no patient images.
   The same outlines are for the CommCare Power App (docs/connect/commcare-power-app.md):
   each value is a complete SVG and can be saved as an .svg file.
   Kinds: nobag, window (one-piece through the inspection window), flange (two-piece
   flange, bag off), fitted (bag type not chosen yet), skin, abdomen, underside,
   extra; one and two are the small drawings that help tell the bag types apart. */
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
  return {svg:k=>G[k]||G.extra,has:k=>Object.prototype.hasOwnProperty.call(G,k),tip:k=>TIPS[k]||TIPS.extra,KINDS:Object.keys(G),TIPS};
});
