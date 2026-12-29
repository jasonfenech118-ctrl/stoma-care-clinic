/* "Return of Foreign Patients" — the Accident & Emergency form AES/0043/01.1.

   A patient whose ID card number ends in A has a button for it on the patient
   profile. Name, age, ID card and address in Malta are filled in; the
   passport, next of kin and insurance can be typed on the lines, the rest is blank: the wording, the order and the places are those of the paper. Nothing typed here is saved or sent anywhere. */
(function(root){
  'use strict';
  const doc=root.document;
  const TITLE='Return of Foreign Patients';
  const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const clean=s=>String(s==null?'':s).replace(/\s+/g,' ').trim();
  const iso=v=>{const m=/^\d{4}-\d{2}-\d{2}/.exec(String(v||''));return m?m[0]:'';};
  const dmy=v=>iso(v).split('-').reverse().join('/');
  const applies=p=>/A$/.test(String(p&&p.id_card||'').toUpperCase().replace(/[^A-Z0-9]/g,''));

  /* The paper, measured from the hospital's own sheet: an A4 page of 1588 × 2246 units.
     Legal document: do not reword, reorder or move anything.
     [wording, from x, to x, height of the line, key, line from x, line to x] */
  const W=1588,H=2246;
  const LINES=[
    ['NAME AND SURNAME',259,504,431,'name',511,965],['CAS. No.',977,1066,431,'cas',1069,1322],
    ['AGE',259,306,480,'age',312,570],['CITIZENSHIP',576,717,480,'citizenship',724,988],['FILE No',991,1074,480,'file',1080,1322],
    ['TEMPORARY ADDRESS IN MALTA',259,633,528,'malta1',646,1320],['',0,0,577,'malta2',257,1319],
    ['PASSPORT NUMBER',258,479,627,'passport',486,846],
    ['PLACE OF ISSUE',258,438,675,'place',445,852],['DATE OF ISSUE',858,1025,675,'issued',1032,1320],
    ['DATE OF ARRIVAL IN MALTA',258,583,723,'arrival',590,858],
    ['NAME AND PERMANENT ADDRESS OF NEXT OF KIN',257,829,772,'kin1',835,1319],['',0,0,821,'kin2',257,1317],['',0,0,870,'kin3',257,1316],
    ['PERMANENT ADDRESS OF PATIENT OVERSEAS',256,774,918,'overseas1',781,1315],['',0,0,967,'overseas2',256,1314],['',0,0,1016,'overseas3',256,1314],
    ['IF INSURED: NAME AND ADDRESS OF INSURANCE',256,806,1068,'insurance1',812,1312],['',0,0,1118,'insurance2',256,1312],
    ['POLICY NUMBER',256,444,1166,'policy',452,857],
    ['ADMITTED TO WARD',256,491,1214,'ward',498,856],['ON',862,895,1214,'admitted',901,1311],
    ['DISCHARGED ON',255,444,1263,'discharged',451,856],
    ['RECEIPT NO.',255,394,1311,'receipt',400,853],['DATE OF RECEIPT',858,1054,1311,'receiptDate',1060,1311],
    ['DIAGNOSIS',255,379,1359,'diagnosis',387,1310],
    ['TREATMENT GIVEN',255,473,1407,'treatment1',480,1310],['',0,0,1456,'treatment2',255,1309],['',0,0,1504,'treatment3',255,1309],
    ['',0,0,1610,'staff1',837,1183],['',0,0,1744,'staff2',837,1183]
  ];
  const DATES=new Set(['issued','arrival']);
  const SAID={malta2:'Temporary address in Malta, second line',kin2:'Next of kin, second line',kin3:'Next of kin, third line',overseas2:'Address overseas, second line',overseas3:'Address overseas, third line',
    insurance2:'Insurance, second line',staff1:'Staff filling particulars, name in block letters'};
  const LINE=Object.fromEntries(LINES.map(l=>[l[4],{key:l[4],label:SAID[l[4]]||l[0],y:l[3],x:l[5],x2:l[6]}]));
  // Used for follow-up patients: only the patient's particulars can be typed. The lines from the ward
  // down (admission, receipt, diagnosis, treatment and who gave it) stay on the form as printed, empty.
  // Name in Block Letters beside the first signature is the nurse signed in; the signature is by hand.
  const HAND=new Set(['ward','admitted','discharged','receipt','receiptDate','diagnosis','treatment1','treatment2','treatment3','staff2']);
  const KEYS=Object.keys(LINE).filter(k=>!HAND.has(k));
  // The next ruled line of the same answer (kin1 → kin2 → kin3).
  const nextLine=k=>{const m=/^(malta|kin|overseas|insurance)(\d)$/.exec(k),n=m&&m[1]+(+m[2]+1);return n&&LINE[n]?n:'';};

  // Only the patient's own details (and the nurse's name, in open) are filled in.
  function values(p,today){
    const v={};KEYS.forEach(k=>{v[k]='';});
    const dob=iso(p.date_of_birth);
    if(dob){let y=today.slice(0,4)-dob.slice(0,4);if(today.slice(5)<dob.slice(5))y--;if(y>=0&&y<130)v.age=String(y);}
    v.name=clean([p.first_name,p.surname].filter(Boolean).join(' '));v.file=clean(p.id_card);
    spread(v,'malta',[p.address,p.locality].map(clean).filter(Boolean).join(', '));
    return v;
  }

  /* ── Letters on the lines ── */
  const SERIF="'Times New Roman',Times,'Liberation Serif',serif",SANS="Arial,Helvetica,'Liberation Sans',sans-serif",SIZE=27,SMALL=13;
  let canvas=null;
  function width(text,size){try{canvas=canvas||doc.createElement('canvas').getContext('2d');canvas.font=size+'px '+SERIF;return canvas.measureText(text).width;}catch(e){return text.length*size*.45;}}
  const room=k=>LINE[k].x2-LINE[k].x-12;
  // One line only: smaller letters when the words are longer than the line.
  const fit=(k,t)=>{let z=SIZE;while(z>SMALL&&width(t,z)>room(k))z--;return z;};
  // What does not fit on this ruled line goes to the start of the next one: [stays, goes].
  function split(k,t){
    if(!nextLine(k)||width(t,SIZE)<=room(k))return [t,''];
    const words=t.split(' ');let keep=words.length-1;
    while(keep>0&&width(words.slice(0,keep).join(' '),SIZE)>room(k))keep--;
    return keep?[words.slice(0,keep).join(' '),words.slice(keep).join(' ')]:[t,''];
  }
  function spread(v,name,text){let k=name+'1',rest=clean(text);while(k&&rest){const [a,b]=split(k,rest);v[k]=a;rest=b;k=nextLine(k);}}

  /* ── The sheet: the same drawing in the window and on paper ── */
  function sheet(logo,v){
    const t=(text,x,x2,y,size,more)=>'<text x="'+x+'" y="'+y+'" font-size="'+size+'"'+(x2?' textLength="'+(x2-x)+'"':'')+(more||'')+'>'+esc(text)+'</text>';
    const line=(x,x2,y,w)=>'<line x1="'+x+'" x2="'+x2+'" y1="'+y+'" y2="'+y+'" stroke="#000" stroke-width="'+(w||2)+'"/>';
    const sans=' font-family="'+SANS+'" font-weight="bold"';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+W+' '+H+'" font-family="'+SERIF+'" fill="#000" style="display:block;width:100%;height:100%">'
      +(logo?'<image href="'+esc(logo)+'" x="272" y="182" width="338" height="141" preserveAspectRatio="xMinYMid meet" style="filter:grayscale(1)"/>':'')
      +t('ACCIDENT & EMERGENCY DEPARTMENT',839,1331,198,21,sans)+t('Mater Dei Hospital',1108,1331,222,21,sans)+t('Msida MSD 2090',1136,1331,247,21,sans)+t('TEL. NO. 2545 4030',1118,1331,294,20,sans)
      +t('RETURN OF FOREIGN PATIENTS',543,1047,350,29,sans)+line(255,1332,363,5)+line(255,1332,373,3)
      +LINES.map(l=>(l[0]?t(l[0],l[1],l[2],l[3]-4,24):'')+line(l[5],l[6],l[3])
        +(v&&v[l[4]]?t(DATES.has(l[4])?dmy(v[l[4]]):v[l[4]],l[5]+6,0,l[3]-6,fit(l[4],v[l[4]]),' class="v" data-k="'+l[4]+'" xml:space="preserve"'
          // Still too long in the smallest letters: pressed together to stay on its line.
          +(!DATES.has(l[4])&&width(v[l[4]],fit(l[4],v[l[4]]))>room(l[4])?' textLength="'+room(l[4])+'" lengthAdjust="spacingAndGlyphs"':'')):'')).join('')
      +line(254,590,1610)+t('Signature (Staff filling Particulars)',254,576,1636,24)+t('Name in Block Letters',837,1046,1636,24)
      +line(254,590,1744)+t('Signature (Staff filling Treatment given)',254,628,1769,24)+t('Name in Block Letters',837,1046,1769,24)
      +'<rect x="229" y="1837" width="1063" height="117" fill="none" stroke="#000" stroke-width="3"/>'
      +t('Data Protection Statement',247,483,1869,21,' font-weight="bold"')
      +t('All personal data is processed in accordance with the Data Protection Act, and as permitted by law.  Further information',247,1274,1917,21)+t('about your data can be obtained on request.',247,608,1942,21)
      +t('AES/0043/01.1',1170,1310,1998,24)+'</svg>';
  }

  /* ── The window: the paper itself, typed on its own lines ── */
  const patient=()=>typeof clrState!=='undefined'&&clrState?clrState.patient:null;
  const box=k=>doc.getElementById('fr-'+k);
  let start='';
  const read=()=>{const v={};KEYS.forEach(k=>{const el=box(k);v[k]=el?(DATES.has(k)?iso(el.value):clean(el.value)):'';});return v;};
  const typed=()=>!!doc.getElementById('fr-form')&&JSON.stringify(read())!==start;
  const unit=n=>(n/W*100).toFixed(3)+'cqw';
  const size=k=>{const el=box(k);if(el&&!DATES.has(k))el.style.fontSize=unit(fit(k,el.value));};
  // Typing past the end of a line goes on to the next line of the same answer, like on paper.
  function flow(k){
    const el=box(k),n=nextLine(k);
    if(k==='staff1'){const a=el.selectionStart,b=el.selectionEnd;el.value=el.value.toUpperCase();el.setSelectionRange(a,b);}
    size(k);if(!n)return;
    const [a,b]=split(k,el.value);if(!b)return;
    const next=box(n),end=el===doc.activeElement&&el.selectionStart>a.length,back=el.value.length-el.selectionStart,had=next.value.trim();
    el.value=a;next.value=b+(had?(/\s$/.test(b)?'':' ')+had:'');size(k);
    if(end){next.focus({preventScroll:true});const at=Math.max(0,b.length-back);next.setSelectionRange(at,at);}
    flow(n);
  }
  const input=k=>{const l=LINE[k],d=DATES.has(k);
    return '<input id="fr-'+k+'" class="fr-in" type="'+(d?'date':'text')+'"'+(d?'':' maxlength="160"')+' autocomplete="off" spellcheck="false" aria-label="'+esc(l.label)+'" style="left:'+(l.x/W*100).toFixed(3)+'%;width:'+((l.x2-l.x)/W*100).toFixed(3)+'%;top:'+((l.y-39)/H*100).toFixed(3)+'%">';};
  const CSS='.fr-scroll{overflow-x:auto;border:1px solid #cbd5e1;background:#fff}.fr-page{position:relative;width:100%;min-width:760px;aspect-ratio:'+W+'/'+H+';container-type:inline-size;background:#fff;color:#000}'
    +'#mb .fr-page input.fr-in{position:absolute;box-sizing:border-box;height:'+(38/H*100).toFixed(3)+'%;min-height:0;margin:0;padding:0 '+unit(6)+';border:0;border-radius:0;box-shadow:none;background:rgba(13,115,119,.09);color:#000;font:'+unit(SIZE)+'/1 '+SERIF+';font-family:'+SERIF+'!important;border-radius:0!important}'
    +'#mb .fr-page input.fr-in:focus{outline:2px solid #0d7377;outline-offset:0;background:#fff}';
  async function open(){
    const p=patient(),mb=doc.getElementById('mb');if(!p||!mb){alert('Open a patient first.');return;}
    const v=values(p,typeof TODAY!=='undefined'?TODAY:new Date().toISOString().slice(0,10));
    const [who,logo]=await Promise.all([Promise.resolve().then(()=>getDischargeSigner()).catch(()=>''),materDeiLogoData()]);v.staff1=clean(who).toUpperCase();
    if(!patient()||String(patient().id)!==String(p.id))return;   // another patient was opened meanwhile
    mb.className='mb mb-wide fr-modal';
    mb.innerHTML='<style>#mb.fr-modal{max-width:960px;width:96vw}'+CSS+'</style><h2>🌍 '+TITLE+'</h2><p class="report-note" style="margin:4px 0 10px;line-height:1.55;">The patient’s details and your name are filled in; the rest is blank. Sign it by hand. You can type the passport, next of kin and insurance on the lines; ward, diagnosis and treatment are left empty for a follow-up. <b>It is not saved in the app.</b></p>'
      +'<div class="fr-scroll"><div class="fr-page" id="fr-form">'+sheet(logo)+KEYS.map(input).join('')+'</div></div>'
      +'<div class="mact"><button type="button" class="btn-cancel" onclick="closeModalGuarded()">Close</button><button type="button" class="btn-save" onclick="ForeignReturn.print()">🖨 Print</button></div>';
    KEYS.forEach(k=>{const el=box(k);el.value=v[k];size(k);if(!DATES.has(k))el.addEventListener('input',()=>flow(k));
      el.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();const n=box(KEYS[KEYS.indexOf(k)+1]);if(n)n.focus();}});});
    openMo();mb.scrollTop=0;start=JSON.stringify(read());
    modalCloseGuard=()=>!typed()||confirm('Close this form? What you typed is not saved.');
  }
  async function print(){
    // The window opens straight away (pop-up blockers), then it is filled.
    const v=read(),w=root.open('','_blank');if(!w){alert('Please allow pop-ups to open the form.');return;}
    const logo=await materDeiLogoData();
    w.document.write('<!doctype html><html lang="en"><head><meta charset="utf-8"><title>'+TITLE+(v.name?' — '+esc(v.name):'')+'</title><style>@page{size:A4;margin:0}html,body{margin:0;background:#fff}'
      +'.bar{font:13px Arial,sans-serif;margin:12px 16px;color:#555}.bar button{font:600 14px/1 Arial,sans-serif;padding:10px 18px;border:1px solid #0d7377;background:#0d7377;color:#fff;border-radius:8px;cursor:pointer;margin-right:10px}'
      +'.p{width:210mm;height:296.5mm;margin:0 auto;overflow:hidden}@media print{.bar{display:none}}</style></head><body>'
      +'<div class="bar"><button onclick="window.print()">🖨 Print / Save as PDF</button>Close this page to go back and correct anything.</div><div class="p">'+sheet(logo,v)+'</div></body></html>');
    w.document.close();w.focus();
  }

  const button=p=>applies(p)?'<button type="button" class="psm-btn" id="pd-foreign-return" title="The Accident &amp; Emergency form for a patient whose ID card ends in A" onclick="ForeignReturn.open()">🌍 '+TITLE+'</button>':'';
  root.ForeignReturn={applies,button,open,print,values};
})(typeof window!=='undefined'?window:globalThis);
