/* Proofread — an OFFLINE spelling / grammar / wording helper for the clinical
   review ("Seen" appointment) free-text editor.

   It runs entirely in the browser: NO patient text is ever sent to any external
   service (on purpose — clinical notes stay in this app). It suggests fixes and
   rephrasings but never changes meaning, and it never edits the note on its own —
   the nurse applies each suggestion (or "Apply all" for the safe mechanical ones).

   It has two layers: the quick rules below (stoma words, spacing, capitals,
   clarity tips) and a full British-English spelling & grammar engine (Harper,
   assets/vendor/harper) that runs in a Web Worker — see "Full offline engine".

   window.Proofread.check(text)  -> rules only, instantly: [{start,end,original,suggestion,message,type}]
   window.Proofread.lint(text)   -> Promise of rules + engine issues
   window.Proofread.live(editor,{button}) -> live underlines, right-click fixes, issue count on the button
   window.Proofread.open(editor) -> opens the review panel over the given editor. */
(function(){
  'use strict';

  // ---- Common + clinical misspellings (lower-case key -> correction) ----------
  const MISSPELL={
    recieve:'receive',recieved:'received',seperate:'separate',seperated:'separated',
    definately:'definitely',occured:'occurred',occuring:'occurring',occurence:'occurrence',
    neccessary:'necessary',necessay:'necessary',accomodate:'accommodate',accomodated:'accommodated',
    untill:'until',wich:'which',teh:'the',adn:'and',thier:'their',becuase:'because',
    becasue:'because',alot:'a lot',alpha:'alpha',noticable:'noticeable',
    tolerate:'tolerate',tolarated:'tolerated',reccomend:'recommend',reccommend:'recommend',
    recomend:'recommend',recomended:'recommended',enviroment:'environment',
    goverment:'government',publically:'publicly',refered:'referred',refering:'referring',
    begining:'beginning',beleive:'believe',acheived:'achieved',truely:'truly',
    arguement:'argument',calender:'calendar',concious:'conscious',embarass:'embarrass',
    foriegn:'foreign',gaurd:'guard',harrass:'harass',independant:'independent',
    occassion:'occasion',persistant:'persistent',priviledge:'privilege',
    recepit:'receipt',rythm:'rhythm',succesful:'successful',sucessful:'successful',
    tommorow:'tomorrow',wierd:'weird',writting:'writing',youre:"you're",
    // clinical / stoma-specific
    abdomin:'abdomen',abdominel:'abdominal',abdomenal:'abdominal',
    colostmy:'colostomy',colosotomy:'colostomy',colostmoy:'colostomy',
    ileostmy:'ileostomy',illeostomy:'ileostomy',ileostomoy:'ileostomy',
    urostmy:'urostomy',urostomoy:'urostomy',
    peristomial:'peristomal',peristonal:'peristomal',peristomel:'peristomal',
    paristomal:'parastomal',parastomial:'parastomal',
    dehiscense:'dehiscence',dehisence:'dehiscence',
    erythma:'erythema',erythyma:'erythema',
    granruloma:'granuloma',granuoma:'granuloma',
    excoriaton:'excoriation',excoriaion:'excoriation',excoriatation:'excoriation',
    prolaps:'prolapse',prolpase:'prolapse',
    mucocutanous:'mucocutaneous',mucocutaneus:'mucocutaneous',
    flang:'flange',flanage:'flange',
    effluant:'effluent',
    applaince:'appliance',applience:'appliance',appliace:'appliance',
    accesory:'accessory',accesories:'accessories',accessary:'accessory',
    nures:'nurse',nurseing:'nursing',
    pateint:'patient',patinet:'patient',patien:'patient',
    reveiw:'review',reivew:'review',
    assesment:'assessment',assessement:'assessment',asessment:'assessment',
    hopital:'hospital',hospitel:'hospital',
    dischage:'discharge',discharing:'discharging',dicharge:'discharge',
    henia:'hernia',herina:'hernia',
    bleedin:'bleeding',bleding:'bleeding',
    leakege:'leakage',leackage:'leakage',leakadge:'leakage',
    healthly:'healthy',heathy:'healthy',
    suronding:'surrounding',surounding:'surrounding',sorrounding:'surrounding',
    swellign:'swelling',sweling:'swelling',
    convexed:'convex',
    retracton:'retraction',retracion:'retraction',
    stenosys:'stenosis',stensosis:'stenosis',
    mantained:'maintained',maintaned:'maintained',
    sutured:'sutured',sutre:'suture',
    abcess:'abscess',absess:'abscess',
    diarrhoea:'diarrhoea',diarhoea:'diarrhoea',diarrohea:'diarrhoea',
    constipaton:'constipation',
    comfortabe:'comfortable',comfertable:'comfortable',
    adviced:'advised',advized:'advised',assesed:'assessed',reveiwed:'reviewed',dischared:'discharged',oclock:"o'clock"
  };

  // Short forms typed without the apostrophe, and words run together.
  Object.assign(MISSPELL,{
    dont:"don't",doesnt:"doesn't",didnt:"didn't",cant:"can't",isnt:"isn't",wasnt:"wasn't",arent:"aren't",werent:"weren't",
    hasnt:"hasn't",havent:"haven't",hadnt:"hadn't",shouldnt:"shouldn't",couldnt:"couldn't",wouldnt:"wouldn't",ive:"I've",
    theyre:"they're",thats:"that's",whats:"what's",wouldve:"would've",couldve:"could've",shouldve:"should've",
    incase:'in case',infact:'in fact',aswell:'as well',atleast:'at least',inspite:'in spite',eventhough:'even though',
    alittle:'a little',abit:'a bit',everytime:'every time',infront:'in front',upto:'up to',ontop:'on top',thankyou:'thank you',
    noone:'no one',eachother:'each other',incharge:'in charge',inorder:'in order',
    operitive:'operative',operiteve:'operative',opperative:'operative',postoperitive:'postoperative',
    stomma:'stoma',colostomey:'colostomy',ileostomey:'ileostomy',
    recomended:'recommended',reccomended:'recommended',adviced:'advised',advized:'advised',
    occassionally:'occasionally',occasionaly:'occasionally',ocasionally:'occasionally',
    excelent:'excellent',sucessfully:'successfully',succesfully:'successfully',immediatly:'immediately',
    tommorrow:'tomorrow',tomorow:'tomorrow',yesturday:'yesterday',yesteday:'yesterday',
    discused:'discussed',explaned:'explained',explaind:'explained',informd:'informed',
    procedue:'procedure',proceedure:'procedure',medicaiton:'medication',medicaton:'medication',
    appoinment:'appointment',appointmnet:'appointment',apointment:'appointment',
    bleding:'bleeding',swolen:'swollen',painfull:'painful',carefull:'careful',succesful:'successful',
    independantly:'independently',independendly:'independently'
  });
  // ---- Wordy phrases -> concise, meaning-preserving replacements --------------
  const PHRASES=[
    [/\bin order to\b/gi,'to','Simpler wording'],
    [/\bdue to the fact that\b/gi,'because','Simpler wording'],
    [/\bin the event that\b/gi,'if','Simpler wording'],
    [/\bat this (?:point|moment) in time\b/gi,'now','Simpler wording'],
    [/\bin spite of the fact that\b/gi,'although','Simpler wording'],
    [/\bwith regards? to\b/gi,'regarding','Simpler wording'],
    [/\bin close proximity to\b/gi,'near','Simpler wording'],
    [/\ba large number of\b/gi,'many','Simpler wording'],
    [/\bprior to\b/gi,'before','Simpler wording'],
    [/\bsubsequent to\b/gi,'after','Simpler wording'],
    [/\bis able to\b/gi,'can','Simpler wording'],
    [/\bwas able to\b/gi,'could','Simpler wording'],
    [/\bin the near future\b/gi,'soon','Simpler wording'],
    [/\bon a daily basis\b/gi,'daily','Simpler wording'],
    [/\buntil such time as\b/gi,'until','Simpler wording'],
    [/\bfor the purpose of\b/gi,'for','Simpler wording'],
    [/\bhas the ability to\b/gi,'can','Simpler wording'],
    [/\butilis(e|ed|ing|es)\b/gi,function(m,g){return {e:'use',ed:'used',ing:'using',es:'uses'}[g]||'use';},'Plain word'],
    [/\butiliz(e|ed|ing|es)\b/gi,function(m,g){return {e:'use',ed:'used',ing:'using',es:'uses'}[g]||'use';},'Plain word']
  ];

  const H_EXC=/^(hour|honest|honor|honour|heir)/i;      // silent-h -> vowel sound
  function vowelSound(word){
    const w=String(word||'').toLowerCase();
    if(!w)return false;
    if(/^(eu|ewe|one|once|use|usu|ubi|uti|ur[aeiou]|uk$|ufo)/.test(w))return false; // "a european", "a one", "a usual", "a urostomy"
    if(/^uni/.test(w))return /^un(in|im|il|ir)/.test(w);   // "a unit" but "an uninfected wound"
    if(w[0]==='u')return true;                             // "an upcoming", "an ulcer", "an urgent"
    if(w[0]==='h')return H_EXC.test(w);
    return 'aeio'.indexOf(w[0])>=0;                       // a,e,i,o (not u, handled above)
  }
  function keepCase(src,repl){return /^[A-Z]/.test(src)?repl.charAt(0).toUpperCase()+repl.slice(1):repl;}
  // Valid consonant-only tokens that must never be flagged as non-words.
  const NOVOWEL_OK=new Set(['mmhg','nbm','tds','qds','prn','dvt','cxr','ecg','fbc','gcs','cvs','bnp','mcug','ppi','nsaid','tpn','ctrl','cmd','pkts','mths','bpm','rpm','hrly','mrs','mrsa','xlsx','docx','pptx','html','http','https','xml','json']);
  // A high-precision guess that a word is a typo / non-word (never a real word):
  // 4+ letters with no vowel at all (e.g. "dgsg"), or the same letter 3× in a row.
  // Acronyms (all caps / internal caps), words with an apostrophe, and the known
  // abbreviations above are left alone, so valid words are never flagged.
  function isLikelyNonWord(w){
    if(!w||w.length<4||w.indexOf("'")>=0)return false;
    if(/[A-Z]/.test(w.slice(1))||/^[A-Z]+$/.test(w))return false;   // AcroNyms / ALLCAPS
    const lw=w.toLowerCase();
    if(NOVOWEL_OK.has(lw))return false;
    if(!/[aeiouy]/.test(lw))return true;                           // no vowel at all
    if(/(.)\1\1/.test(lw))return true;                            // same letter 3× in a row
    return false;
  }

  function check(text){
    text=String(text||'');
    const issues=[];let m;
    // 1) spelling
    const wordRe=/[A-Za-z]+(?:'[A-Za-z]+)?/g;
    while((m=wordRe.exec(text))){
      const w=m[0],key=w.toLowerCase();
      if(Object.prototype.hasOwnProperty.call(MISSPELL,key)){
        const sug=keepCase(w,MISSPELL[key]);
        if(sug!==w)issues.push({start:m.index,end:m.index+w.length,original:w,suggestion:sug,message:'Spelling: “'+w+'” → “'+sug+'”',type:'spelling'});
      }else if(isLikelyNonWord(w)){
        // High-precision catch for obvious non-words / typing slips (e.g. "dgsg").
        // No correction is known, so it is advice only — the nurse rewords it.
        issues.push({start:m.index,end:m.index+w.length,original:w,message:'Possible misspelling — check “'+w+'”.',type:'spelling',advice:true});
      }
    }
    // 1b) "post operative" is one word ("postoperative"); "post op" takes a hyphen
    const hyp=/\b(post|pre)\s+(op|operative|operatively)\b/gi;
    while((m=hyp.exec(text))){
      const op=m[2].toLowerCase()==='op',sug=op?m[1]+'-'+m[2]:m[1]+m[2].toLowerCase();
      issues.push({start:m.index,end:m.index+m[0].length,original:m[0],suggestion:sug,suggestions:op?[sug]:[sug,m[1]+'-'+m[2].toLowerCase()],message:op?'Write “'+sug+'” with a hyphen.':'Write “'+sug.toLowerCase()+'” (or “'+m[1].toLowerCase()+'-'+m[2].toLowerCase()+'”).',type:'spelling'});
    }
    // 1c) "3 o clock" -> "3 o'clock"
    const ock=/\bo\s+clock\b/gi;
    while((m=ock.exec(text))){issues.push({start:m.index,end:m.index+m[0].length,original:m[0],suggestion:"o'clock",message:'Spelling: “'+m[0]+'” → “o\'clock”',type:'spelling'});}
    // 2) repeated word ("the the")
    const repRe=/\b([A-Za-z]{2,})(\s+)(\1)\b/gi;
    while((m=repRe.exec(text))){
      issues.push({start:m.index,end:m.index+m[0].length,original:m[0],suggestion:m[1],message:'Repeated word “'+m[1]+'”',type:'grammar'});
    }
    // 3) extra spaces (not across line breaks)
    const dsp=/[ \t]{2,}/g;
    while((m=dsp.exec(text))){issues.push({start:m.index,end:m.index+m[0].length,original:m[0],suggestion:' ',message:'Extra spaces',type:'mechanics'});}
    // 4) space before , ; : .
    const spb=/[ \t]+([,;:.])/g;
    while((m=spb.exec(text))){issues.push({start:m.index,end:m.index+m[0].length,original:m[0],suggestion:m[1],message:'Space before “'+m[1]+'”',type:'mechanics'});}
    // 5) missing space after , or ; (not inside numbers like 1,000)
    const msp=/([,;])(?=[A-Za-z])/g;
    while((m=msp.exec(text))){issues.push({start:m.index,end:m.index+1,original:m[1],suggestion:m[1]+' ',message:'Missing space after “'+m[1]+'”',type:'mechanics'});}
    // 6) missing space after a sentence period ("seen.The")
    const mspP=/([a-z]{2,})\.([A-Z])/g;
    while((m=mspP.exec(text))){const s=m.index+m[1].length;issues.push({start:s,end:s+2,original:'.'+m[2],suggestion:'. '+m[2],message:'Missing space after “.”',type:'mechanics'});}
    // 6b) missing space after a period before a lower-case word ("protect.the") —
    //     skip anything that looks like an email, URL or dotted name (a.b.c).
    const mspLow=/([a-z]{2,})\.([a-z])([a-z]+)/g;
    while((m=mspLow.exec(text))){
      const after=m.index+m[0].length;
      if(/[@/:]/.test(text.slice(Math.max(0,m.index-1),after+2)))continue;
      if(text[after]==='.')continue;
      const s=m.index+m[1].length;
      issues.push({start:s,end:s+2,original:'.'+m[2],suggestion:'. '+m[2].toUpperCase(),message:'Missing space after “.”',type:'mechanics'});
    }
    // 7) lower-case word starting a new sentence ("seen. the patient")
    const capRe=/\b([a-z]{3,})\.(\s+)([a-z])([a-z]{2,})/g;
    while((m=capRe.exec(text))){
      // abbreviations that end in a full stop (etc. approx. hrs.) do not end the sentence
      if(/^(etc|approx|incl|vs|dept|esp|fig|nos|ref|wks|hrs|mins|yrs|mths|tabs|caps|amps|sec|secs|max|min|resp|appt|appts|cont|freq|req|reqd)$/.test(m[1]))continue;
      const s=m.index+m[1].length+1+m[2].length;
      issues.push({start:s,end:s+1,original:m[3],suggestion:m[3].toUpperCase(),message:'Start the sentence with a capital',type:'grammar'});
    }
    // 8) first letter of the text
    const fm=/^(\s*)([a-z])/.exec(text);
    if(fm){const s=fm[1].length;issues.push({start:s,end:s+1,original:fm[2],suggestion:fm[2].toUpperCase(),message:'Start with a capital letter',type:'grammar'});}
    // 9) a / an (skip acronyms in ALL-CAPS)
    const art=/\b(an?)\s+([A-Za-z]+)/gi;
    while((m=art.exec(text))){
      const a=m[1],w=m[2];
      if(/^[A-Z]{2,}$/.test(w))continue;                 // "a MRI" etc — leave acronyms
      if(a==='A'&&!atSentenceStart(text,m.index))continue;   // the letter A (A–Z), not the article
      if(/[–\-\/→]\s*$/.test(text.slice(Math.max(0,m.index-2),m.index)))continue;
      const isAn=a.toLowerCase()==='an',vs=vowelSound(w);
      if(isAn&&!vs){const sug=keepCase(a,'a');issues.push({start:m.index,end:m.index+a.length,original:a,suggestion:sug,message:'“'+a+' '+w+'” → “'+sug+' '+w+'”',type:'grammar'});}
      else if(!isAn&&vs){const sug=keepCase(a,'an');issues.push({start:m.index,end:m.index+a.length,original:a,suggestion:sug,message:'“'+a+' '+w+'” → “'+sug+' '+w+'”',type:'grammar'});}
    }
    // 10) wordy phrases
    PHRASES.forEach(function(rule){
      const re=new RegExp(rule[0].source,rule[0].flags);
      while((m=re.exec(text))){
        const orig=m[0];let sug=typeof rule[1]==='function'?rule[1].apply(null,m):rule[1];
        sug=keepCase(orig,String(sug));
        if(sug.toLowerCase()!==orig.toLowerCase())issues.push({start:m.index,end:m.index+orig.length,original:orig,suggestion:sug,message:rule[2]+': “'+orig+'” → “'+sug+'”',type:'style'});
        if(re.lastIndex===m.index)re.lastIndex++;
      }
    });
    // 10b) clinical-note grammar (agreement, tenses, articles, apostrophes …)
    clinicalGrammar(text).forEach(function(i){issues.push(i);});
    clinicalGrammar2(text).forEach(function(i){issues.push(i);});
    textbookGrammar(text).forEach(function(i){issues.push(i);});
    // 11) clarity — advisory notes on unclear sentences and the whole paragraph.
    clarity(text).forEach(function(i){issues.push(i);});
    // de-duplicate exact overlaps, keep earliest, sort by position
    issues.sort(function(a,b){return a.start-b.start||a.end-b.end;});
    const out=[];const seen=new Set();
    issues.forEach(function(i){const k=i.start+'|'+i.end+'|'+i.type+'|'+(i.advice?i.message:'');if(!seen.has(k)){seen.add(k);out.push(i);}});
    // a fix inside a bigger fix of the same kind adds nothing ("Patient" inside "Patient seen");
    // nothing inside an e-mail address, link or file name (nurse@stomma.org stays as typed)
    const zones=skipZones(text);
    return out.filter(function(i){
      if(i.advice||i.paragraph)return true;
      if(zones.some(function(z){return i.start<z[1]&&i.end>z[0];}))return false;
      return !out.some(function(o){return o!==i&&!o.advice&&!o.paragraph&&o.type===i.type&&o.start<=i.start&&o.end>=i.end&&(o.end-o.start)>(i.end-i.start);});
    });
  }

  // ---- Clinical-note grammar ----------------------------------------------------
  // Common slips in ward notes that the dictionary engine does not catch
  // ("Patient were seen", "was advise to", "visit patient", "patients stoma",
  // "in 3 month", "no complains"). Each rule needs a clear trigger so that
  // correct sentences are left alone; every fix is only a suggestion.
  const DETERMINERS=new Set('the a an this that these those each every our his her their my your its any no another same other one'.split(' '));
  const PREPS=new Set('of around near under at on in with from to beside below above over behind inside outside within without into onto between along across about for by'.split(' '));
  const INTRO_PHRASE='On (?:assessment|examination|inspection|review|arrival|removal|observation)|Overall|However|Therefore|Otherwise|Furthermore|Moreover|Unfortunately|Fortunately|In addition|As a result|Following (?:discussion|assessment|review)';
  const INTRO_ONLY=new RegExp('^(?:'+INTRO_PHRASE+')$','i');
  function prevWords(text,idx,n){
    const before=text.slice(Math.max(0,idx-80),idx);
    const w=before.match(/[A-Za-z']+/g)||[];
    // a sentence break between the words means there is no previous word
    const tail=before.replace(/[ \t]+$/,'');
    if(!tail||/[.!?:;\n\u2022]$/.test(tail))return [];
    return w.slice(-n).map(function(x){return x.toLowerCase();});
  }
  // Start of a clause: start of text/sentence/line, after a comma, or right after
  // an introductory phrase ("On assessment patient …").
  function clauseStart(text,idx){
    const before=text.slice(0,idx).replace(/[ \t]+$/,'');
    if(!before||/[.!?:;,\n\u2022(]$/.test(before))return true;
    const cut=Math.max(before.lastIndexOf('.'),before.lastIndexOf('!'),before.lastIndexOf('?'),before.lastIndexOf('\n'))+1;
    return INTRO_ONLY.test(before.slice(cut).trim());
  }
  function atSentenceStart(text,idx){const before=text.slice(0,idx).replace(/[ \t"'\u201C\u2018(\[]+$/,'');return !before||/[.!?\n\u2022]$/.test(before);}
  function nextWord(text,idx){const m=/^\s+([A-Za-z']+)/.exec(text.slice(idx));return m?{word:m[1],len:m[0].length}:null;}

  const SING_SUBJ='patient|stoma|skin|output|appliance|bag|pouch|flange|wound|site|wife|husband|partner|daughter|son|carer|mother|father|abdomen|leak|leakage|baseplate|wafer|bleeding|pain';
  const AGREE={were:'was',are:'is',have:'has',do:'does',"don't":"doesn't",dont:"doesn't"};
  // Verbs that are only verbs: wrong after was/is/been in any position.
  const BASE_PP={advise:'advised',explain:'explained',inform:'informed',refer:'referred',admit:'admitted',teach:'taught',give:'given',
    tell:'told',educate:'educated',instruct:'instructed',reassure:'reassured',provide:'provided',apply:'applied',remove:'removed',
    encourage:'encouraged',prescribe:'prescribed',see:'seen',examine:'examined',demonstrate:'demonstrated',arrange:'arranged',
    send:'sent',observe:'observed',ask:'asked',assess:'assessed',reassess:'reassessed',resite:'resited',refashion:'refashioned',irrigate:'irrigated',teached:'taught'};
  // Words that are also nouns ("the plan is review in 3 months"): only after was/were/been/be.
  const BASE_PP_NOUNISH={review:'reviewed',change:'changed',order:'ordered',book:'booked',call:'called',contact:'contacted',update:'updated',
    record:'recorded',document:'documented',schedule:'scheduled',offer:'offered',supply:'supplied',monitor:'monitored',treat:'treated',
    cancel:'cancelled',show:'shown',rebook:'rebooked',measure:'measured',discharge:'discharged',reschedule:'rescheduled'};
  const NOUNISH_PREV=new Set('plan aim goal outcome intention step priority recommendation there it this that what which next'.split(' '));
  const PAST_BASE={attended:'attend',changed:'change',used:'use',emptied:'empty',came:'come',went:'go',had:'have',gave:'give',took:'take',
    saw:'see',showed:'show',explained:'explain',advised:'advise',reported:'report',applied:'apply',removed:'remove',called:'call',
    contacted:'contact',wore:'wear',ate:'eat',drank:'drink',kept:'keep',needed:'need',wanted:'want',felt:'feel',knew:'know',
    managed:'manage',tried:'try',started:'start',stopped:'stop',noticed:'notice',complained:'complain',refused:'refuse',agreed:'agree',
    understood:'understand',followed:'follow',continued:'continue',coped:'cope',slept:'sleep',walked:'walk',bought:'buy',brought:'bring',
    ordered:'order',received:'receive',leaked:'leak',bled:'bleed',healed:'heal',was:'be',were:'be'};
  // after "to" only words that cannot be adjectives ("due to increased output" is right)
  const TO_PAST=['came','went','gave','took','saw','ate','drank','wore','attended','emptied','showed','explained','contacted','coped','bought','brought','slept','changed','used','applied','removed','advised','called'];
  const ING_BASE={changing:'change',emptying:'empty',using:'use',coping:'cope',managing:'manage',attending:'attend',applying:'apply',
    removing:'remove',cutting:'cut',eating:'eat',drinking:'drink',walking:'walk',wearing:'wear',doing:'do',going:'go',coming:'come',
    taking:'take',giving:'give',caring:'care',looking:'look',cleaning:'clean',measuring:'measure',irrigating:'irrigate',fitting:'fit',
    ordering:'order',contacting:'contact',calling:'call',moving:'move',mobilising:'mobilise',mobilizing:'mobilize',understanding:'understand'};
  const PT_ADJUNCT=new Set('care education safety consent record records note notes information leaflet leaflets choice centred centered needs experience feedback satisfaction comfort dignity privacy file files list lists transport booklet pack passport journey group groups support liaison details id identity identifier confidentiality preference preferences population cohort charter advocacy day days handbook involvement held reported outcome outcomes flow name names number numbers age address phone contact demographics count letter letters label labels sticker stickers band wristband chart charts folder profile profiles row rows view search correspondence consultation communication communications survey pathway pathways complaint complaints queue queues waiting portal access account accounts'.split(' '));
  const POSSESSED=new Set('stoma stomas skin appliance appliances bag bags pouch pouches wife husband partner daughter son sons daughters children child carer carers family relative relatives own home house abdomen wound output diet weight mobility dexterity eyesight condition mother father brother sister gp consultant medication medications request wishes concerns bowel bowels urine supplies pharmacy niece nephew'.split(' '));
  const BEFORE_PT=new Set('visit visits visited visiting see sees saw seen seeing advise advised advising educate educated educating teach taught teaching instruct instructed instructing inform informed informing reassure reassured reassuring review reviewed reviewing assess assessed assessing refer referred referring tell told telling show showed shown showing remind reminded encourage encouraged ask asked call called contact contacted phone phoned help helped assist assisted discharge discharged examine examined admit admitted meet met give gave given supply supplied provide provided for to with by from about'.split(' '));
  // Telegraphic note → full sentence (optional wording advice).
  const TELE_SUBJ='peristomal skin|mucocutaneous junction|suture line|wound site|patient|stoma|skin|output|appliance|bag|pouch|flange|wound|site|abdomen|baseplate';
  const STATE_ADJ=new Set('healthy pink red moist dusky pale dark black purple oedematous swollen flush intact clean dry sore erythematous weepy well good fine stable happy independent comfortable settled soft loose watery liquid thick thin high low normal minimal active patent viable ok okay secure adequate satisfactory unremarkable tender painful warm itchy raw slightly very mildly'.split(' '));
  const STATE_PP=new Set('excoriated retracted prolapsed inflamed irritated macerated broken raised closed separated detached blocked stenosed flattened recessed budded spouted sited marked'.split(' '));
  const PT_PASSIVE=new Set('seen given shown taught told advised reviewed assessed informed educated reassured referred discharged admitted instructed encouraged examined booked rebooked contacted phoned called sited marked fitted'.split(' '));
  const VERBISH=/\b(is|are|was|were|be|been|being|has|have|had|appears?|appeared|looks?|looked|seems?|seemed|remains?|remained|feels?|felt|became|becomes?|does|did|do|can|could|will|would|should|must|may|might|states?|stated|reports?|reported|says?|said|denies|denied|complains?|complained)\b/i;

  function clinicalGrammar(text){
    const out=[];let m;
    const push=function(start,end,suggestion,message,type){if(suggestion===text.slice(start,end))return;out.push({start:start,end:end,original:text.slice(start,end),suggestion:suggestion,message:message,type:type||'grammar'});};
    // A) "Patient were / stoma are / output have" → was / is / has
    const agreeRe=new RegExp('\\b('+SING_SUBJ+')\\s+(were|are|have|do|don\'t|dont)\\b','gi');
    while((m=agreeRe.exec(text))){
      const pw=prevWords(text,m.index,2);
      const p1=pw[pw.length-1]||'',p2=pw.length>1?pw[pw.length-2]:'';
      if(p1==='and'||p1==='or'||p1==='if'||p1==='nor'||p1==='both'||/^(two|three|several|many|\d+)$/.test(p1)||PREPS.has(p1))continue;     // "patient and wife were", "around the stoma are"
      if(DETERMINERS.has(p1)&&(PREPS.has(p2)||p2==='and'||p2==='or'))continue;      // "edges of the stoma are"
      if(/^(his|her|their|my|your|our)$/.test(p1)&&p2==='and')continue;
      const verb=m[2],vs=m.index+m[0].length-verb.length,fix=AGREE[verb.toLowerCase()];
      push(vs,vs+verb.length,keepCase(verb,fix),'“'+m[1].toLowerCase()+'” is one person or thing, so use “'+fix+'”.');
    }
    const whoRe=/\b(wife|husband|daughter|son|carer|mother|father|partner|patient|man|woman|lady|gentleman|nurse)\s+who\s+(are|were|have|do|don't)\b/gi;
    while((m=whoRe.exec(text))){
      const verb=m[2],vs=m.index+m[0].length-verb.length,fix={are:'is',were:'was',have:'has',do:'does',"don't":"doesn't"}[verb.toLowerCase()];
      push(vs,vs+verb.length,keepCase(verb,fix),'“Who” stands for one person (“'+m[1].toLowerCase()+'”), so use “'+fix+'”.');
    }
    // B) "was advise / is explain / been refer" → advised / explained / referred
    const ppAll=Object.assign({},BASE_PP,BASE_PP_NOUNISH);
    const ppRe=new RegExp('\\b(was|were|is|are|been|be|being)\\s+(not\\s+)?('+Object.keys(ppAll).join('|')+')\\b','gi');
    while((m=ppRe.exec(text))){
      const aux=m[1].toLowerCase(),verb=m[3],key=verb.toLowerCase();
      const after=text.slice(m.index+m[0].length);
      if(/^\s+of\b/i.test(after))continue;                              // "was review of …" — a noun
      const pw=prevWords(text,m.index,1);
      if(BASE_PP_NOUNISH[key]){
        if(aux==='is'||aux==='are')continue;                            // "plan is review in 3 months"
        if(NOUNISH_PREV.has(pw[0]||''))continue;
      }
      const fix=ppAll[key],vs=m.index+m[0].length-verb.length;
      push(vs,vs+verb.length,keepCase(verb,fix),'After “'+aux+'”, use “'+fix+'” (for example “was '+fix+'”).');
    }
    // C) "didn't attended / will changed / to came" → base form
    const modalRe=new RegExp('\\b(did|didn\'t|didnt|does|doesn\'t|doesnt|do|don\'t|dont|can|can\'t|cant|cannot|could|couldn\'t|couldnt|will|won\'t|wont|would|wouldn\'t|wouldnt|should|shouldn\'t|shouldnt|must|mustn\'t)\\s+(not\\s+)?('+Object.keys(PAST_BASE).join('|')+')\\b','gi');
    while((m=modalRe.exec(text))){
      const verb=m[3],key=verb.toLowerCase();
      if((key==='was'||key==='were')&&!/^(will|would|should|could|must|can|cannot)$/i.test(m[1]))continue;
      const fix=PAST_BASE[key],vs=m.index+m[0].length-verb.length;
      push(vs,vs+verb.length,keepCase(verb,fix),'After “'+m[1].toLowerCase()+'”, use the plain verb “'+fix+'”.');
    }
    const mayRe=new RegExp('\\b(may|might)\\s+(not\\s+)?('+Object.keys(PAST_BASE).filter(function(k){return k!=='was'&&k!=='were';}).join('|')+')\\b','g');
    while((m=mayRe.exec(text))){const verb=m[3],vs=m.index+m[0].length-verb.length;push(vs,vs+verb.length,PAST_BASE[verb],'After “'+m[1]+'”, use the plain verb “'+PAST_BASE[verb]+'”.');}
    const toRe=new RegExp('\\bto\\s+('+TO_PAST.join('|')+')\\b','gi');
    while((m=toRe.exec(text))){
      const pw=prevWords(text,m.index,1)[0]||'';
      if(/^(due|owing|secondary|related|attributed|according|prior|compared|similar|leading|contributing|next|close|subsequent)$/.test(pw))continue;
      const verb=m[1],fix=PAST_BASE[verb.toLowerCase()],vs=m.index+m[0].length-verb.length;
      push(vs,vs+verb.length,keepCase(verb,fix),'After “to”, use the plain verb “'+fix+'”.');
    }
    // D) "able to changing" → "able to change"; "is suffer from" → "is suffering from"
    const ableRe=new RegExp('\\b(able|unable)\\s+to\\s+('+Object.keys(ING_BASE).join('|')+')\\b','gi');
    while((m=ableRe.exec(text))){const verb=m[2],fix=ING_BASE[verb.toLowerCase()],vs=m.index+m[0].length-verb.length;push(vs,vs+verb.length,keepCase(verb,fix),'After “able to”, use the plain verb “'+fix+'”.');}
    const ingRe=/\b(is|are|was|were)\s+(suffer|complain|cope|manage|struggle)\s+(?=from|of|with|well|badly|better)/gi;
    while((m=ingRe.exec(text))){
      const verb=m[2],key=verb.toLowerCase(),fix={suffer:'suffering',complain:'complaining',cope:'coping',manage:'managing',struggle:'struggling'}[key];
      const vs=m.index+m[1].length+m[0].slice(m[1].length).indexOf(verb);
      push(vs,vs+verb.length,keepCase(verb,fix),'Use “'+m[1].toLowerCase()+' '+fix+'”.');
    }
    // E) "coping good" → "coping well"
    const advRe=/\b(coping|doing|managing|healing|sleeping|mobilising|mobilizing|progressing|recovering|settling|adapting|adjusting)\s+(very\s+)?(good|bad)\b/gi;
    while((m=advRe.exec(text))){
      const nw=nextWord(text,m.index+m[0].length);
      if(nw&&!/^(with|and|at|today|overall|now|so|since|post|after|on|in|but|following)$/i.test(nw.word))continue;   // "eating good food"
      const w=m[3],fix=w.toLowerCase()==='good'?'well':'badly',vs=m.index+m[0].length-w.length;
      push(vs,vs+w.length,keepCase(w,fix),'Say how something is done with “'+fix+'”, not “'+w.toLowerCase()+'”.');
    }
    // F) "visit patient" → "visit the patient"; "patients stoma" → "the patient's stoma"
    const ptRe=/\b(patients?)\b(?!['’])/gi;
    while((m=ptRe.exec(text))){
      const w=m[1],st=m.index,en=st+w.length;
      if(/^P/.test(w)&&!atSentenceStart(text,st))continue;                  // a label such as "Discharge Patient"
      if(/^[-\u2010]/.test(text.slice(en)))continue;                           // "patient-centred"
      const nw=nextWord(text,en),next=nw?nw.word.toLowerCase():'';
      if(nw&&PT_ADJUNCT.has(next))continue;                               // "patient education"
      const plural=w.toLowerCase()==='patients';
      const poss=!!nw&&POSSESSED.has(next)&&!/['\u2019]/.test(nw.word);
      if(plural&&!poss)continue;                                          // a normal plural
      const p1=prevWords(text,st,1)[0]||'';
      if(labelWord(text,st))continue;                                      // Discharge patient (a button name)
      if(!poss&&/^\s*(,|\bor\b|\band\b|\/)/i.test(text.slice(en)))continue;  // search by patient, nurse or field
      const start=clauseStart(text,st);
      const hasDet=!start&&DETERMINERS.has(p1);
      const needThe=!hasDet&&(start||BEFORE_PT.has(p1));
      if(!needThe&&!poss)continue;
      const cap=atSentenceStart(text,st);
      const the=needThe?(cap?'The ':'the '):'';
      if(poss){
        const end2=en+nw.len;
        const subj=(needThe?'':(cap?'Patient':'patient'));
        const titleLike=cap&&!VERBISH.test(splitSentences(text).filter(function(x){return st>=x.start&&st<x.end;}).map(function(x){return x.text;})[0]||'');
        if(titleLike){push(st,end2,(the?the+'patient':subj)+"'s "+nw.word,'Optional: “the patient\'s '+next+'”.','style');continue;}
        push(st,end2,(the?the+'patient':subj)+"'s "+nw.word,needThe?'Add “the” and an apostrophe: “the patient\'s '+next+'” (it belongs to the patient).':'Add an apostrophe: “patient\'s '+next+'” (it belongs to the patient).');
      }else{
        // "Patient was seen …" at the start of a note is accepted shorthand — offered as wording only.
        push(st,en,the+'patient','Add “the” before “patient”'+(p1&&!start?' (“'+p1+' the patient”)':'')+'.',start||noteStyle(text,st)?'style':'grammar');
      }
    }
    // F3) "continue with same appliance" → "with the same"
    const sameRe=/\b(with|continue|continued|continuing|use|used|using|on|in|keep|kept|stay|stays|stayed|remain|remains|remained)\s+(same)\b/gi;
    while((m=sameRe.exec(text))){if(/^[A-Z]/.test(m[1])&&!atSentenceStart(text,m.index))continue;const vs=m.index+m[0].length-m[2].length;push(vs,vs+m[2].length,'the '+m[2],'Use “the same” (for example “with the same appliance”).');}
    // G) "in 3 month" → "in 3 months"; "1 months" → "1 month"
    const pluRe=/\b([2-9]|[1-9]\d+|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|several|few|many)\s+(day|week|month|year|hour|minute|time|bag|pouch|appliance|flange|visit|session|stool|episode|litre|liter)\b/gi;
    while((m=pluRe.exec(text))){
      const after=text.slice(m.index+m[0].length);
      if(/^[-\u2010]/.test(after))continue;                                    // "3-month review"
      const nw=nextWord(text,m.index+m[0].length);
      if(nw&&!/^(ago|later|time|post|after|before|and|or|of|for|in|at|with|to|from|since|on|daily|apart|old|only|each|per|prior|follow|followup|a)$/i.test(nw.word))continue;  // "3 month review" — adjective use
      const n=m[2],fix=n+(/(ch|sh|s|x)$/i.test(n)?'es':'s'),vs=m.index+m[0].length-n.length;
      push(vs,vs+n.length,fix,'More than one, so use “'+fix.toLowerCase()+'”.');
    }
    const singRe=/\b(1|one|a|an|each|every|per)\s+(days|weeks|months|years|hours|minutes|bags|pouches|appliances|visits|patients|stomas)\b(?!['’])/gi;
    while((m=singRe.exec(text))){
      const n=m[2],fix=n.replace(/(ches|shes|ses|xes)$/i,function(e){return e.slice(0,-2);}).replace(/s$/i,''),vs=m.index+m[0].length-n.length;
      push(vs,vs+n.length,fix,'Only one, so use “'+fix.toLowerCase()+'”.');
    }
    // H) common word slips
    const hRules=[
      [/\b(complain(?:s|ed|ing)?)\s+(for)\b/gi,function(m){return m[1]+' of';},'In notes we write “complaining of …”.'],
      [/\blost of (weight|appetite|consciousness|blood|function|sensation)\b/gi,function(m){return 'loss of '+m[1];},'Use the noun “loss”: “loss of '+'…”.'],
      [/\b(no|any|without|new|other|some|further|several|few)\s+(complains)\b/gi,function(m){return m[1]+' complaints';},'The noun is “complaints” (“complains” is the verb).'],
      [/\b(an?)\s+(advice)\b/gi,function(m){return keepCase(m[1],'some')+' advice';},'“Advice” has no “a/an”: write “advice” or “some advice”.'],
      [/\b(was|were|is|are|been|be|being)\s+(advice)\b/gi,function(m){return m[1]+' advised';},'The verb is “advised” (“advice” is the noun).'],
      [/\b(advised|encouraged|instructed|told|asked|reminded)\s+(use|change|empty|apply|contact|call|continue|keep|drink|eat|avoid|wear|cut|monitor|attend|come|return|increase|reduce|start|stop|take|measure|clean|check|bring|order|phone|ring)\b/gi,function(m){return m[1]+' to '+m[2];},'Add “to”: “advised to use …”.'],
      [/\b(explain(?:s|ed|ing)?)\s+(him|her|them|the patient|patient|wife|husband|carer|family|relatives)\b(?=\s+(?:how|that|the|about|what|why|when|where|which|all|everything|again)\b|\s*[.,;]|\s*$)/gi,function(m){return m[1]+' to '+(m[2].toLowerCase()==='patient'?'the patient':m[2]);},'You explain something “to” someone: “explained to him”.'],
      [/\b(equipments|feedbacks|stuffs)\b/gi,function(m){return m[1].replace(/s$/i,'');},'This word has no plural “s”.'],
      [/\b(its)\s+(?=(?:a|an|the|very|not|been|ok|okay|fine|now|still|also|too|quite|slightly|getting|going|leaking|working|bleeding|improving|improved|reduced|important|difficult|likely|possible)\b|due\s+(?:to|for|on|in|at|soon|today|tomorrow|now|back)\b|(?:healthy|pink|red|moist|good|clear|sore|painful|itchy|better|worse|bigger|smaller)\b\s*(?:[.,;!?]|and\b|but\b|today\b|now\b|$))/gi,function(m){return keepCase(m[1],"it's");},'“It’s” means “it is”; “its” means “belonging to it”.']
    ];
    hRules.forEach(function(r){
      const re=new RegExp(r[0].source,r[0].flags);
      while((m=re.exec(text))){
        const orig=m[0].replace(/\s+$/,''),sug=r[1](m);
        push(m.index,m.index+orig.length,/^[A-Z]/.test(orig)?sug.charAt(0).toUpperCase()+sug.slice(1):sug,r[2]);
        if(re.lastIndex===m.index)re.lastIndex++;
      }
    });
    // I) comma after an introductory phrase: "On assessment patient …" → "On assessment, …"
    const introRe=new RegExp('(^|[.!?\\n]\\s*)('+INTRO_PHRASE+')(?=\\s+(?!(?:of|by|with|in|at|on|to|from|for)\\b)[A-Za-z])','gi');
    while((m=introRe.exec(text))){const s=m.index+m[1].length;push(s,s+m[2].length,m[2]+',','Put a comma after “'+m[2]+'”.','mechanics');}
    // J) word order: "first review post op" → "first post-operative review"
    const orderRe=/\b(first|second|third|initial|routine|final|1st|2nd|3rd)\s+review\s+post[\s-]?op(?:erative)?\b/gi;
    while((m=orderRe.exec(text))){push(m.index,m.index+m[0].length,m[1]+' postoperative review','Put the describing word first: “'+m[1].toLowerCase()+' postoperative review”.');}
    // K) telegraphic note → full sentence (optional, wording only)
    splitSentences(text).forEach(function(se){
      const mainClause=se.text.split(/\b(?:who|which|that|whose|because|but|and|while|whilst|as)\b|[,;(]/i)[0];
      if(VERBISH.test(mainClause))return;
      const km=new RegExp('^(the\\s+)?('+TELE_SUBJ+')\\s+([A-Za-z]+)','i').exec(se.text);
      if(!km)return;
      const subj=km[2].toLowerCase(),w=km[3],wl=w.toLowerCase();
      let aux='';
      if(subj==='patient'){
        // a person: "Patient attended / changed the bag" is already a sentence;
        // only words that can only mean something done TO the patient get "was"
        if(PT_PASSIVE.has(wl))aux='was';
        else if(/ing$/.test(wl)||/^(well|happy|independent|comfortable|stable|settled|anxious|keen|pleased|unwell|confident|competent|able|unable|tearful|upset|worried)$/.test(wl))aux='is';
      }
      else if(/^(healed|improved|reduced|increased|settled|resolved|worsened|decreased|stopped|started|returned|recovered)$/.test(wl))aux='has';
      else if(STATE_ADJ.has(wl)||STATE_PP.has(wl))aux='is';
      else if(/ing$/.test(wl))aux='is';
      else if(/ed$/.test(wl)||/^(seen|given|shown|taught|told|done|made|sent|kept|left|cut|put|brought|found|reviewed)$/.test(wl))aux='was';
      if(!aux)return;
      const subjText=subj==='patient'?'patient':subj;
      push(se.start,se.start+km[0].length,'The '+subjText+' '+aux+' '+w,'Optional: write it as a full sentence (“The '+subjText+' '+aux+' '+wl+' …”).','style');
    });
    return out;
  }

  // ---- More grammar: the wider set ----------------------------------------------
  // Agreement, articles, prepositions, verb patterns, tenses with time words,
  // look-alike words, double negatives and medication-safety notation. Same
  // principle as above: a rule fires only on a clear pattern.
  const VERB3={agree:'agrees',know:'knows',understand:'understands',want:'wants',need:'needs',live:'lives',prefer:'prefers',feel:'feels',
    seem:'seems',belong:'belongs',depend:'depends',remember:'remembers',forget:'forgets',believe:'believes',think:'thinks',refuse:'refuses',
    accept:'accepts',require:'requires',deny:'denies',use:'uses',wear:'wears',empty:'empties',change:'changes',attend:'attends',eat:'eats',
    drink:'drinks',sleep:'sleeps',walk:'walks',smoke:'smokes',apply:'applies',cut:'cuts',clean:'cleans',replace:'replaces',manage:'manages',
    cope:'copes',go:'goes',come:'comes',take:'takes',get:'gets',keep:'keeps',try:'tries',say:'says',complain:'complains',leak:'leaks',
    bleed:'bleeds',hurt:'hurts',work:'works',look:'looks',struggle:'struggles',worry:'worries',care:'cares',help:'helps',
    order:'orders',call:'calls',phone:'phones',visit:'visits',stay:'stays',report:'reports',mention:'mentions',state:'states',drive:'drives'};
  const VERB3_BACK={};Object.keys(VERB3).forEach(function(k){VERB3_BACK[VERB3[k]]=k;});
  // "the bag is use daily" → "is used" ("is empty / clean / fit / cut" are fine as they are)
  const PASSIVE_OF={use:'used',wear:'worn',change:'changed',apply:'applied',replace:'replaced',order:'ordered',supply:'supplied',measure:'measured'};
  const SAME_PAST=new Set(['cut','hurt','put','let','set','cost','hit','shut','spread']);
  const NOUNISH3=new Set(['changes','visits','calls','orders','reports','looks','works','cares','helps','states','leaks','drives','needs','uses','bleeds','phones','stays','mentions']);
  const STATIVE=['agree','know','understand','want','need','live','prefer','feel','seem','belong','depend','remember','forget','believe','refuse','accept','require','deny'];
  const PERSON=new Set('he she patient wife husband daughter son carer nurse mother father partner man woman lady gentleman who'.split(' '));
  const PART_PAST={seen:'saw',been:'was',done:'did',gone:'went',come:'came',taken:'took',given:'gave',had:'had',eaten:'ate',drunk:'drank',worn:'wore',
    written:'wrote',spoken:'spoke',told:'told',taught:'taught',brought:'brought',bought:'bought',felt:'felt',kept:'kept',left:'left',made:'made',
    sent:'sent',slept:'slept',found:'found',said:'said',cut:'cut',put:'put'};
  const ING={change:'changing',empty:'emptying',use:'using',apply:'applying',remove:'removing',cut:'cutting',clean:'cleaning',eat:'eating',
    drink:'drinking',wear:'wearing',take:'taking',go:'going',come:'coming',see:'seeing',do:'doing',make:'making',have:'having',irrigate:'irrigating',
    measure:'measuring',order:'ordering',contact:'contacting',call:'calling',attend:'attending',start:'starting',stop:'stopping',meet:'meeting',hear:'hearing',
    walk:'walking',smoke:'smoking',lift:'lifting',shower:'showering',bathe:'bathing',swim:'swimming',drive:'driving',work:'working',sleep:'sleeping'};
  const BASE_FROM_ING={};Object.keys(ING).forEach(function(k){BASE_FROM_ING[ING[k]]=k;});Object.keys(ING_BASE).forEach(function(k){BASE_FROM_ING[k]=ING_BASE[k];});
  const PLURAL_NOUNS='bags|pouches|appliances|flanges|baseplates|stomas|patients|nurses|problems|issues|episodes|stools|leaks|changes|wipes|sprays|seals|rings|belts|sachets|symptoms|granulomas|ulcers|blisters|lesions|areas|days|weeks|months|years|hours|times|supplies|questions|concerns|sutures|clips|staples|signs|tablets|capsules|doses|visits|appointments|results|options|products|accessories';
  const SING_NOUNS='bag|pouch|appliance|flange|baseplate|stoma|patient|nurse|problem|issue|episode|stool|leak|change|wipe|spray|seal|ring|belt|sachet|symptom|granuloma|ulcer|blister|lesion|area|day|week|month|year|hour|time|question|concern|suture|clip|staple|sign|tablet|capsule|dose|visit|appointment|result|option|product|accessory|side|reason|kidney|ureter';
  const UNCOUNT='leakage|bleeding|pain|output|discharge|redness|swelling|erythema|excoriation|irritation|evidence|improvement|advice|information|equipment|blood|pus|slough|odour|smell|faeces|urine|mucus|flatus|wind|skin|progress|fluid|water|food|weight|stock|paste|powder';
  // countable things in notes that need "a/an/the" in a full sentence
  const COUNT_NOUN='stoma|colostomy|ileostomy|urostomy|appliance|bag|pouch|flange|baseplate|wafer|seal|ring|belt|garment|template|prescription|referral|appointment|leaflet|booklet|sample|swab|dressing|wound|granuloma|hernia|prolapse|abscess|fistula|ulcer|rash|blister|leak|rod|bridge|catheter|stent|drain|cannula|plan|letter|card|kit|mirror|pump|cap|plug|filter|follow-up|phone call|stoma bag|night bag|leg bag|hernia belt|support belt|support garment|convex appliance|seal ring';
  const NOUN_ADJ='new|convex|flat|soft|deep|light|firm|small|large|big|high-output|two-piece|one-piece|drainable|closed|urostomy|mouldable|moldable|pre-cut|precut|cut-to-fit|transparent|opaque|night|leg|hernia|support|barrier|stoma|silicone|hydrocolloid|mini|midi|maxi|further|repeat|telephone|routine|urgent|written|second|larger|smaller|different|suitable';
  const COMPOUND_SKIP=new Set('care education supplies products management services service nurse nurses team clinic history'.split(' '));
  const VERB_A='has|have|had|got|uses|use|used|using|wears|wear|wearing|wore|order|ordered|ordering|need|needs|needed|requires|required|require|developed|develops|develop|noted|noticed|booked|book|fitted|supplied|prescribed|recommended|suggested|tried|trialled|trialed|given|gave|offered|sent|received|bought|showed|shown|found|applied|apply|applying|arranged|requested|request|made|make';
  const VERB_THE='changed|change|changes|changing|emptied|empty|empties|emptying|removed|remove|removing|cleaned|clean|cleaning|checked|check|checking|measured|measure|measuring|replaced|replace|replacing|reviewed|review|reviewing|assessed|assess|assessing|examined|examine|inspected|inspect|resited|refashioned|cut';
  const LOC_PREP='around|near|under|above|below|beside|behind|inside|into|onto|over|from|on|in';
  const LOC_NOUN='stoma|bag|appliance|pouch|flange|baseplate|wafer|wound|abdomen|umbilicus|incision|scar|rod|bridge|stoma site';

  // A note line with no subject ("Changed appliance and emptied bag.", "Review
  // stoma in 2 weeks.") is accepted shorthand: its missing "a/the" is only a tip.
  const VERB_BASES_LIST=new Set('remove clean empty apply change check measure cut wash dry assemble fit attach open close seal dispose replace cover record press tick select choose pick add delete use keep'.split(' '));
  const TELE_START=new RegExp('^(?:'+VERB_A+'|'+VERB_THE+'|seen|noted|plan|for|to|then|also|and|discharge|visit|refer|advise|educate|teach|reassure|contact|phone|call|book|arrange|continue|monitor|encourage|explain|inform|keep|press|tick|select|choose|pick|open|add|use)$','i');
  function noteStyle(text,idx){
    const before=text.slice(0,idx);
    const cut=Math.max(before.lastIndexOf('.'),before.lastIndexOf('!'),before.lastIndexOf('?'),before.lastIndexOf('\n'),before.lastIndexOf(':'),before.lastIndexOf(';'))+1;
    const first=(/^[^A-Za-z]*([A-Za-z']+)/.exec(text.slice(cut))||[])[1]||'';
    if(TELE_START.test(first)||/ed$/i.test(first))return true;
    // an instruction in a list: "(seen stoma, remove old bag, clean stoma …)"
    const here=(/^([A-Za-z]+)/.exec(text.slice(idx))||[])[1]||'';
    return /(?:[(,;\u2022]|\band|\bor)\s*$/.test(before)&&VERB_BASES_LIST.has(here.toLowerCase());
  }
  function labelWord(text,idx){
    // the word just before idx starts with a capital letter in mid-sentence (a button or menu name)
    const b=text.slice(0,idx).replace(/[ \t]+$/,'');
    const m=/([A-Za-z]+)$/.exec(b);if(!m)return false;
    return /^[A-Z][a-z]/.test(m[1])&&!atSentenceStart(text,b.length-m[1].length);
  }
  function clinicalGrammar2(text){
    const out=[];let m;
    const push=function(start,end,sug,message,type){
      const list=(Array.isArray(sug)?sug:[sug]).filter(function(x){return x!==text.slice(start,end);});
      if(!list.length)return;
      out.push({start:start,end:end,original:text.slice(start,end),suggestion:list[0],suggestions:list,message:message,type:type||'grammar'});
    };
    const capFirst=function(orig,s){return /^[A-Z]/.test(orig)?s.charAt(0).toUpperCase()+s.slice(1):s;};
    const rule=function(re,fn,msg,type){
      const r=new RegExp(re.source,re.flags.indexOf('g')<0?re.flags+'g':re.flags);
      while((m=r.exec(text))){
        const res=fn(m);
        if(res){const st=m.index+(res.offset||0),len=res.len!=null?res.len:m[0].length;
          push(st,st+len,Array.isArray(res.sug)?res.sug.map(function(x){return capFirst(text.slice(st,st+len),x);}):capFirst(text.slice(st,st+len),res.sug),res.msg||msg,res.type||type);}
        if(r.lastIndex===m.index)r.lastIndex++;
      }
    };
    const word=function(s){return String(s||'').toLowerCase();};

    // 1) "there is 2 granulomas" → are; "there are no leakage" → is
    rule(new RegExp('\\bthere\\s+(is|was)\\s+(?:\\d*[02-9]|\\d{2,}|two|three|four|five|six|seven|eight|nine|ten|several|many|few|multiple|numerous|some)\\s+(?:\\w+\\s+)?('+PLURAL_NOUNS+')\\b','gi'),function(m){
      const fix=word(m[1])==='is'?'are':'were';return {offset:6,len:m[1].length,sug:fix,msg:'More than one follows, so use “there '+fix+'”.'};});
    rule(/\bthere\s+(is|was)\s+(?:no\s+)?(?=(?:stools|leaks|problems|issues|episodes|concerns|granulomas|ulcers|blisters|lesions|signs|symptoms|questions)\b)/gi,function(m){
      const fix=word(m[1])==='is'?'are':'were';return {offset:6,len:m[1].length,sug:fix,msg:'More than one follows, so use “there '+fix+'”.'};});
    rule(new RegExp('\\bthere\\s+(are|were)\\s+(?:no\\s+|some\\s+|much\\s+|little\\s+|a\\s+lot\\s+of\\s+)?('+UNCOUNT+')\\b(?!\\s+(?:folds|creases|tags|changes|samples|bags|levels|problems|issues))','gi'),function(m){
      const fix=word(m[1])==='are'?'is':'was';
      return {offset:6,len:m[1].length,sug:fix,msg:'“'+word(m[2])+'” is counted as one thing, so use “there '+fix+'”.'};
    });
    rule(/\bthere\s+(are|were)\s+(?=(?:a|an|one)\s+(?!lot\b|few\b|number\b|couple\b))/gi,function(m){
      const fix=word(m[1])==='are'?'is':'was';
      return {offset:6,len:m[1].length,sug:fix,msg:'One thing follows, so use “there '+fix+'”.'};
    });
    // 2) "he is agree / she is live alone" → agrees / lives; "bag is use daily" → is used
    rule(new RegExp('\\b(is|are|am)\\s+(not\\s+)?('+STATIVE.concat(Object.keys(PASSIVE_OF)).join('|')+')\\b(?!\\s+of\\b)','gi'),function(m){
      const pw=prevWords(text,m.index,1)[0]||'';
      if(/^(there|what|this|that|which|it's|here)$/.test(pw)&&STATIVE.indexOf(word(m[3]))>=0)return null;
      const v=word(m[3]),aux=word(m[1]);
      const animate=PERSON.has(pw)||/^(i|we|they|you)$/.test(pw);
      if(PASSIVE_OF[v]&&!animate){const vs=m[0].length-m[3].length;return {offset:vs,len:m[3].length,sug:PASSIVE_OF[v],msg:'It is done to it: “'+aux+' '+PASSIVE_OF[v]+'”.'};}
      if(m[2])return null;                                                    // "is not agree" — leave to the reader
      if(v==='live'&&!/^\s+(alone|with|in|at|on|by|near|independently|locally|abroad|nearby)\b/i.test(text.slice(m.index+m[0].length)))return null;
      if(!animate&&STATIVE.indexOf(v)<0)return null;
      const fix=aux==='is'?VERB3[v]:v;
      if(STATIVE.indexOf(v)>=0)return {sug:fix,msg:'Drop “'+aux+'”: “'+fix+'”.'};
      return {sug:[fix,aux+' '+(ING[v]||(v.replace(/e$/,'')+'ing'))],msg:'Drop “'+aux+'” (“'+fix+'”) or use “'+aux+' '+(ING[v]||(v.replace(/e$/,'')+'ing'))+'”.'};
    });
    // 3) "he change the bag" → changes (not in questions: "does he change …?")
    rule(new RegExp('\\b(he|she|it)\\s+((?:always|usually|still|now|also|often|never|sometimes|only|really|normally|regularly)\\s+)?('+Object.keys(VERB3).join('|')+')\\b','gi'),function(m){
      const pw=prevWords(text,m.index,1)[0]||'';
      if(/^(does|did|do|can|could|will|would|should|must|may|might|shall|let|help|make|made|helped|watched|saw|seen|that|if|whether|why|how|when|where|what)$/.test(pw))return null;
      const after=text.slice(m.index+m[0].length);
      if(/^\s*\?/.test(after))return null;
      if(word(m[1])==='it'&&!/^(leak|leaks|bleed|hurt|work|look|seem|need|feel|depend|belong|come|go|stay|change|keep|get)$/.test(word(m[3])))return null;
      const v=word(m[3]);if(VERB3[v]===v||SAME_PAST.has(v))return null;
      if(/^(need|dare)$/.test(v)&&/^\s+not\b/i.test(after))return null;
      const vs=m[0].length-m[3].length;
      return {offset:vs,len:m[3].length,sug:VERB3[v],msg:'With “'+word(m[1])+'”, add “-s”: “'+word(m[1])+' '+VERB3[v]+'”.'};
    });
    // 3e) "Patient change the bag daily" → changes (a person at the start of a clause)
    rule(new RegExp('\\b(?:the\\s+)?(patient|wife|husband|daughter|son|carer|mother|father|partner)\\s+((?:always|usually|still|now|also|often|never|sometimes|only|normally|regularly)\\s+)?('+Object.keys(VERB3).join('|')+')\\s+(?=[a-z])','gi'),function(m){
      if(!clauseStart(text,m.index))return null;
      const v=word(m[3]);if(VERB3[v]===v||SAME_PAST.has(v))return null;
      const after=text.slice(m.index+m[0].length);
      if(/^(to|and|or)\b/i.test(after))return null;
      const vs=m[0].indexOf(m[3],m[1].length);
      return {offset:vs,len:m[3].length,sug:VERB3[v],msg:'One person, so add “-s”: “'+word(m[1])+' '+VERB3[v]+'”.'};
    });
    // 3b) "doesn't wants / didn't changes / can uses" → base form
    rule(new RegExp('\\b(do|does|did|don\'t|doesn\'t|didn\'t|dont|doesnt|didnt|can|can\'t|cannot|will|won\'t|should|must|could|would|might)\\s+(not\\s+)?('+Object.keys(VERB3_BACK).filter(function(k){return VERB3_BACK[k]!==k;}).join('|')+')\\b','gi'),function(m){
      const v=word(m[3]);const vs=m[0].length-m[3].length;
      if(/^(do|does|did|don't|doesn't|didn't|dont|doesnt|didnt)$/.test(word(m[1]))&&NOUNISH3.has(v))return null;   // "nurses do visits"
      if(/^will$/i.test(m[1])&&prevWords(text,m.index,1)[0]==='his')return null;
      return {offset:vs,len:m[3].length,sug:VERB3_BACK[v],msg:'After “'+word(m[1])+'”, use the plain verb “'+VERB3_BACK[v]+'”.'};
    });
    // 3b2) "wants talk to the nurse" → "wants to talk" (only verbs that are not also nouns)
    rule(/\b(want|wants|wanted|need|needs|needed|refuse|refuses|refused|try|tries|tried|decide|decides|decided|agree|agrees|agreed|plan|plans|planned|hope|hopes|hoped|would like|'d like|wish|wishes|wished|forgot|forget|forgets|learn|learns|learned|learnt|seem|seems|seemed|prefer|prefers|preferred|intend|intends|intended|expect|expects|expected|promise|promised|fail|fails|failed)\s+(go|come|see|speak|talk|eat|drink|empty|attend|apply|remove|discuss|know|understand|leave|return|irrigate|cope|wear|take|get|give|buy|bring|contact|do|be|have|make|stay|sit|lie|rest|wait|ask|tell|say)\b/gi,function(m){
      const off=m[0].length-m[2].length;return {offset:off,len:m[2].length,sug:'to '+m[2],msg:'Add “to”: “'+word(m[1])+' to '+word(m[2])+'”.'};});
    // 3c) "can to change / must to empty" → no "to"
    rule(/\b(can|could|must|should|will|would|may|might|shall)\s+to\s+(?=[a-z])/gi,function(m){
      return {sug:m[1]+' ',msg:'No “to” after “'+word(m[1])+'”.'};
    });
    // 3d) "has change / had use / has attend" → changed / used / attended
    rule(/\b(has|had)\s+(not\s+)?(change|use|empty|attend|contact|apply|remove|start|stop|develop|improve|reduce|settle|heal|finish|arrange|explain|discuss|inform|advise|assess|refer|admit|cancel|reschedule|resolve|worsen|notice|complain|manage|cope|learn|agree|refuse|decide|receive|ask|see|teach|tell|give|take|go|come|eat|drink|wear|do)\b(?!\s+(?:of|to)\b)/gi,function(m){
      const v=word(m[3]);
      const pp={change:'changed',use:'used',empty:'emptied',attend:'attended',contact:'contacted',apply:'applied',remove:'removed',start:'started',stop:'stopped',develop:'developed',improve:'improved',reduce:'reduced',increase:'increased',settle:'settled',heal:'healed',finish:'finished',complete:'completed',arrange:'arranged',explain:'explained',discuss:'discussed',inform:'informed',advise:'advised',assess:'assessed',refer:'referred',admit:'admitted',discharge:'discharged',cancel:'cancelled',reschedule:'rescheduled',resolve:'resolved',worsen:'worsened',decrease:'decreased',notice:'noticed',complain:'complained',manage:'managed',cope:'coped',learn:'learnt',agree:'agreed',refuse:'refused',decide:'decided',receive:'received',leak:'leaked',bleed:'bled',try:'tried',ask:'asked',show:'shown',see:'seen',teach:'taught',tell:'told',give:'given',take:'taken',go:'gone',come:'come',eat:'eaten',drink:'drunk',wear:'worn',do:'done'}[v];
      if(!pp||pp===v)return null;
      const vs=m[0].length-m[3].length;
      return {offset:vs,len:m[3].length,sug:pp,msg:'After “'+word(m[1])+'”, use “'+pp+'”.'};
    });
    // 4) missing "a/an": "uses convex appliance" → "uses a convex appliance"
    rule(new RegExp('\\b('+VERB_A+')\\s+((?:(?:'+NOUN_ADJ+')\\s+){0,2})('+COUNT_NOUN+')\\b(?![\'\u2019-])','gi'),function(m){
      const nw=nextWord(text,m.index+m[0].length);
      if(nw&&COMPOUND_SKIP.has(word(nw.word)))return null;               // "has stoma care"
      if(/^(follow-up)$/i.test(m[3])&&!m[2])return null;
      if(/^\s*s\b/.test(text.slice(m.index+m[0].length)))return null;
      const pw=prevWords(text,m.index,1)[0]||'';
      if(DETERMINERS.has(pw)||/^(new|recently|newly|already|previously|being|been|upcoming|recent|next|last|first|second|planned|future|past|other|earlier|later|only|single|existing|current|original|any|no|or|and|unused|unopened)$/.test(pw))return null;   // "the requested appliance"
      const first=(m[2]||m[3]).trim().split(/\s+/)[0];
      const art=vowelSound(first)?'an':'a';
      const vs=m[1].length+1;
      return {offset:vs,len:m[0].length-vs,sug:art+' '+m[0].slice(vs),msg:'Add “'+art+'”: “'+word(m[1])+' '+art+' '+word(m[0].slice(vs))+'”.',type:noteStyle(text,m.index)?'style':'grammar'};
    });
    // 4b) missing "the": "changed appliance / emptied bag / reviewed stoma"
    rule(new RegExp('\\b('+VERB_THE+')\\s+((?:(?:'+NOUN_ADJ+')\\s+){0,2})('+COUNT_NOUN+')\\b(?![\'\u2019-])','gi'),function(m){
      if(/^\s*s\b/.test(text.slice(m.index+m[0].length)))return null;
      const nw=nextWord(text,m.index+m[0].length);
      if(nw&&/^(care|education|supplies|products|management|services|service)$/i.test(nw.word))return null;
      if(/^follow-up$/i.test(m[3]))return null;
      const pw=prevWords(text,m.index,1)[0]||'';
      if(DETERMINERS.has(pw)||/^(or|and|newly|recently|already|new|old|previously)$/.test(pw))return null;                                   // "an empty bag", "the changed appliance"
      const vs=m[1].length+1;
      return {offset:vs,len:m[0].length-vs,sug:'the '+m[0].slice(vs),msg:'Add “the”: “'+word(m[1])+' the '+word(m[0].slice(vs))+'”.',type:noteStyle(text,m.index)?'style':'grammar'};
    });
    // 4c) "around stoma / from bag / on stoma" → "around the stoma"
    rule(new RegExp('\\b('+LOC_PREP+')\\s+('+LOC_NOUN+')\\b(?![\'\u2019-]|s\\b)','gi'),function(m){
      const nw=nextWord(text,m.index+m[0].length);
      if(nw&&/^(care|education|supplies|products|management|services|service|nurse|nurses|team|clinic|formation|surgery|reversal|siting|output)$/i.test(nw.word))return null;
      if(/^(in|on)$/i.test(m[1])&&/^(stoma)$/i.test(m[2])&&nw&&/^(clinic|care|nurse)$/i.test(nw.word))return null;
      const pw=prevWords(text,m.index,1)[0]||'';
      if(/^(the|a|an|his|her|their|its|this|that)$/.test(pw))return null;
      const vs=m[1].length+1;
      return {offset:vs,len:m[2].length,sug:'the '+m[2],msg:'Add “the”: “'+word(m[1])+' the '+word(m[2])+'”.'};
    });
    // 5) prepositions and fixed phrases
    const P=[
      [/\badmitted\s+(in)\s+(?=hospital|the hospital|mater dei|ward|the ward)/gi,'to','You are admitted “to” hospital.'],
      [/\b(at)\s+the\s+ward\b/gi,'on','Use “on the ward”.'],
      [/\bmarried\s+(with)\b/gi,'to','“Married to”.'],
      [/\bdepend(?:s|ed|ing)?\s+(from|of)\b/gi,'on','“Depends on”.'],
      [/\binterested\s+(on|for)\b/gi,'in','“Interested in”.'],
      [/\baccording\s+(with)\b/gi,'to','“According to”.'],
      [/\b(?:afraid|scared|frightened)\s+(from)\b/gi,'of','“Afraid of”.'],
      [/\bworried\s+(for)\b/gi,'about','“Worried about”.'],
      [/\baware\s+(about)\b/gi,'of','“Aware of”.'],
      [/\b(?:satisfied|happy|pleased|content)\s+(from)\b/gi,'with','“Happy with”.'],
      [/\bindependent\s+(from)\b/gi,'of','“Independent of”.'],
      [/\ballergic\s+(from|for|on|with)\b/gi,'to','“Allergic to”.'],
      [/\bsuffer(?:s|ed|ing)?\s+(of)\b/gi,'from','“Suffering from”.'],
      [/\bresult(?:s|ed)?\s+(to)\b(?!\s+(?:the|be)\b)/gi,'in','“Resulted in”.'],
      [/\b(?:capable)\s+(to)\b/gi,'of','“Capable of …ing”.'],
      [/\b(?:able|unable)\s+(of)\b/gi,'to','“Able to”.'],
      [/\barriv(?:e|es|ed|ing)\s+(to)\s+(?=clinic|the clinic|hospital|the hospital|the ward|ward|outpatients|opd|mater|a&e|the appointment)/gi,'at','You arrive “at” a place.'],
      [/\bgood\s+(in)\s+(?=\w+ing\b)/gi,'at','“Good at …ing”.']
    ];
    P.forEach(function(p){
      rule(p[0],function(m){const g=m[1];const off=m[0].toLowerCase().lastIndexOf(g.toLowerCase());return {offset:off,len:g.length,sug:p[1],msg:p[2]};});
    });
    rule(/\b(in)\s+the\s+ward\b/gi,function(){return {len:2,sug:'on',msg:'In British English we say “on the ward”.',type:'style'};});
    rule(/\b(?:went|go|goes|going|gone|came|come|comes|coming|returned|return|returns|returning|sent|send|arrived|arrive)\s+(to\s+)home\b/gi,function(m){const off=m[0].toLowerCase().lastIndexOf('to home');return {offset:off,len:7,sug:'home',msg:'No “to” before “home”: “went home”.'};});
    rule(/\bin\s+home\b/gi,function(){return {sug:'at home',msg:'“At home”.'};});
    rule(/\bin\s+the\s+night\b/gi,function(){return {sug:'at night',msg:'“At night” (or “during the night”).'};});
    rule(/\bin\s+(?:the\s+)?weekends?\b/gi,function(m){return {sug:/s$/i.test(m[0])?'at weekends':'at the weekend',msg:'In British English: “at the weekend”.'};});
    rule(/\b(in)\s+(?=(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)s?\b)/gi,function(){return {len:2,sug:'on',msg:'Days take “on”: “on Monday”.'};});
    rule(/\b(on|at)\s+the\s+(morning|afternoon|evening)\b(?!\s+of\b)/gi,function(m){return {sug:'in the '+m[2],msg:'“In the '+word(m[2])+'”.'};});
    rule(/\bat\s+morning\b/gi,function(){return {sug:'in the morning',msg:'“In the morning”.'};});
    rule(/\b(in)\s+(this|the)\s+moment\b/gi,function(){return {sug:'at the moment',msg:'“At the moment”.'};});
    rule(/\bin\s+the\s+same\s+time\b/gi,function(){return {sug:'at the same time',msg:'“At the same time”.'};});
    rule(/\bfrom\s+(?=(?:\d+|two|three|four|five|six|seven|a\s+few|few|several)\s+(?:days|weeks|months|years|hours)\b(?!\s+(?:ago|before|after|later|to|until|till|post)\b))/gi,function(){return {len:4,sug:'for',msg:'For a length of time use “for”: “for 3 days”.'};});
    rule(/\bbefore\s+((?:\d+|two|three|four|five|six|a\s+few|few|several)\s+(?:days|weeks|months|years|hours))\b(?!\s+(?:of|the|his|her|their|surgery|discharge|operation|admission|it|we|he|she|they|you|i)\b)/gi,function(m){return {sug:m[1]+' ago',msg:'For time back from now use “ago”: “'+word(m[1])+' ago”.'};});
    rule(/\b(\d+|two|three|four|five|six|a\s+few|few|several)\s+(weeks|days|months|years)\s+time\b/gi,function(m){return {sug:m[1]+' '+m[2]+"' time",msg:'Add an apostrophe: “'+word(m[1])+' '+word(m[2])+'\' time”.',type:'mechanics'};});
    rule(/\b(1|one|a)\s+(week|day|month|year)\s+time\b/gi,function(m){return {sug:m[1]+' '+m[2]+"'s time",msg:'Add “’s”: “a '+word(m[2])+'\'s time”.',type:'mechanics'};});
    rule(/\bduring\s+(\w+ing)\b/gi,function(m){if(!BASE_FROM_ING[word(m[1])])return null;return {sug:'while '+m[1],msg:'Before an “-ing” word use “while”: “while '+word(m[1])+'”.'};});
    rule(/\b(?:cope|copes|coped|coping)\s+(up\s+)with\b/gi,function(m){const off=m[0].toLowerCase().indexOf('up ');return {offset:off,len:3,sug:'',msg:'Just “cope with”.'};});
    rule(/\b(?:return|returns|returned|returning|revert|reverts|reverted|reply|replies|replied)\s+(back)\b/gi,function(m){const off=m[0].toLowerCase().lastIndexOf(' back');return {offset:off,len:5,sug:'',msg:'“Back” is already in the meaning — drop it.',type:'style'};});
    rule(/\b(?:explain|explains|explained|explaining|mention|mentions|mentioned|mentioning|describe|describes|described|describing)\s+(about)\s+/gi,function(m){const off=m[0].toLowerCase().lastIndexOf('about');return {offset:off,len:6,sug:'',msg:'No “about” here: “explained the …”.'};});
    rule(/\b(?:emphasi[sz]e|emphasi[sz]es|emphasi[sz]ed)\s+(on)\b/gi,function(m){const off=m[0].toLowerCase().lastIndexOf(' on');return {offset:off,len:3,sug:'',msg:'No “on” after “emphasise”.'};});
    rule(/\b(?:reach|reaches|reached)\s+(to)\s+(?=the|his|her|their)/gi,function(m){const off=m[0].toLowerCase().lastIndexOf('to ');return {offset:off,len:3,sug:'',msg:'No “to” after “reach”.'};});
    rule(/\b(?:contacted|contacting|contact|phoned|phone|phoning|rang|ring|called|call)\s+(to|with)\s+(?=him|her|them|the patient|patient|his|the gp|gp|the family|family)/gi,function(m){
      const pw=prevWords(text,m.index,1)[0]||'';
      if(/^(in|into|no|close|regular|direct|good|some|any|phone|telephone|further|eye|skin)$/.test(pw))return null;   // "in contact with him"
      if(/^call/i.test(m[0])&&word(m[1])==='to')return null;                 // "called to the ward / to see"
      const off=m[0].toLowerCase().lastIndexOf(m[1].toLowerCase()+' ');return {offset:off,len:m[1].length+1,sug:'',msg:'No “'+word(m[1])+'” here: “phoned him”.'};});
    rule(/\b(told|asked)\s+(to)\s+(?=him|her|them|the patient|patient|his wife|her husband|the family)/gi,function(m){const off=m[1].length+1;return {offset:off,len:3,sug:'',msg:'No “to”: “'+word(m[1])+' him”.'};});
    rule(/\b(said)\s+(?=(?:him|her|them|the patient|patient)\b)/gi,function(){return {len:4,sug:'told',msg:'“Told him” (or “said to him”).'};});
    rule(/\b(explain|explained)\s+(me|us)\b/gi,function(m){return {sug:m[1]+' to '+m[2],msg:'“Explained to me”.'};});
    rule(/\b(attend|attends|attended|attending)\s+(to)\s+(?=(?:the\s+)?(?:clinic|appointment|outpatients|opd|stoma clinic)\b)/gi,function(m){const off=m[1].length+1;return {offset:off,len:3,sug:'',msg:'You “attend clinic” (“attend to” means look after).'};});
    rule(/\b(suggest|suggests|suggested|recommend|recommends|recommended|avoid|avoids|avoided|consider|considers|considered|enjoy|enjoys|enjoyed|finish|finished)\s+to\s+(change|empty|use|apply|remove|cut|clean|eat|drink|wear|take|go|irrigate|measure|order|contact|call|attend|start|stop|lift|walk|smoke|drive|shower|swim|work)\b/gi,function(m){return {sug:m[1]+' '+(ING[word(m[2])]||m[2]+'ing'),msg:'After “'+word(m[1])+'” use “-ing”: “'+word(m[1])+' '+(ING[word(m[2])]||m[2]+'ing')+'”.'};});
    rule(/\b(make|makes|made|let|lets)\s+(him|her|them|the patient|patient|his wife|her husband)\s+(to)\s+(?=[a-z])/gi,function(m){const off=m[0].toLowerCase().lastIndexOf('to ');return {offset:off,len:3,sug:'',msg:'No “to” after “'+word(m[1])+' him”.'};});
    rule(/\blook(?:s|ed|ing)?\s+forward\s+to\s+(see|meet|hear|speak|start|go)\b/gi,function(m){const off=m[0].length-m[1].length;return {offset:off,len:m[1].length,sug:ING[word(m[1])]||word(m[1])+'ing',msg:'“Look forward to seeing”.'};});
    rule(/\b(before|after|without|instead of|by|for|about)\s+(change|empty|use|apply|remove|cut|clean|eat|drink|wear|take|go|come|see|do|make|have|irrigate|measure|order|contact|call|attend|start|stop|shower|lift|walk|drive)\s+(?=the|his|her|a|an|their|it|them|him|this|that)\b/gi,function(m){
      const off=m[1].length+1;return {offset:off,len:m[2].length,sug:ING[word(m[2])],msg:'After “'+word(m[1])+'” use “-ing”: “'+word(m[1])+' '+ING[word(m[2])]+'”.'};});
    rule(/\b(advised|told|asked|taught|shown|able|unable|trying|tried|try|want|wants|wanted|need|needs|needed|learn|learnt|learned|decided|plans|planned|started|began|continue|continues|continued|encouraged|reminded|instructed|going|went)\s+to\s+(\w+ing)\b/gi,function(m){
      const b=BASE_FROM_ING[word(m[2])];if(!b)return null;const off=m[0].length-m[2].length;return {offset:off,len:m[2].length,sug:b,msg:'After “to” use the plain verb: “to '+b+'”.'};});
    // 6) tense with time words
    rule(/\b(has|have)\s+(been\s+)?(\w+ed|seen|done|gone|come|taken|given|had|eaten|worn|written|told|taught|brought|bought|felt|kept|left|made|sent|slept|found|said)\s+((?:\w+\s+){0,3}?)(yesterday|last\s+(?:night|week|month|year|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|(?:\d+|two|three|four|five|a\s+few|few|several)\s+(?:days|weeks|months|years|hours)\s+ago)\b/gi,function(m){
      if(m[2]||/\b(since|until|till|from|for)\b/i.test(m[4]))return null;
      const pp=word(m[3]);const past=PART_PAST[pp]||(/ed$/.test(pp)?pp:null);if(!past)return null;
      const len=m[1].length+1+m[3].length;
      return {len:len,sug:past,msg:'With “'+word(m[5])+'”, use the simple past: “'+past+'”.'};
    });
    rule(/\b(is|are)\s+(\w+ing)\s+(?=since\b)/gi,function(m){if(!BASE_FROM_ING[word(m[2])]&&!/^(leaking|bleeding|complaining|having|feeling|suffering|using|wearing|taking|getting|struggling|coping|managing|waiting|staying|living)$/i.test(m[2]))return null;
      return {len:m[1].length+1+m[2].length,sug:(word(m[1])==='is'?'has':'have')+' been '+m[2],msg:'With “since”, use “'+(word(m[1])==='is'?'has':'have')+' been '+word(m[2])+'”.'};});
    rule(/\b(is|are)\s+(?=(?:here|in hospital|an inpatient|inpatient|admitted|on the ward|in the ward|at home|unwell|well|independent|stable|constipated|off work|on antibiotics)\s+since\b)/gi,function(m){
      return {len:m[1].length,sug:word(m[1])==='is'?'has been':'have been',msg:'With “since”, use “has been”.'};});
    // 7) look-alike words
    rule(/\bstoma\s+(sight)\b/gi,function(m){return {offset:6,len:5,sug:'site',msg:'“Site” = a place; “sight” = seeing.'};});
    rule(/\b(loosing)\b/gi,function(){return {sug:'losing',msg:'“Losing” (to lose); “loose” means not tight.'};});
    rule(/\b(loose)\s+(?=weight|appetite|interest|confidence|blood)\b/gi,function(){return {len:5,sug:'lose',msg:'“Lose weight”; “loose” means not tight.'};});
    rule(/\b(past)\s+(?=(?:urine|flatus|wind|stool|stools|blood|clots?|faeces|mucus)\b)/gi,function(m){
      if(/^(the|in|over|for|during)$/.test(prevWords(text,m.index,1)[0]||''))return null;   // "in the past urine output was …"
      return {len:4,sug:'passed',msg:'“Passed urine/flatus” (the verb); “past” is about time.'};});
    rule(/\b(passed)\s+(?=(?:medical|surgical|history|week|month|year|few)\b)/gi,function(){return {len:6,sug:'past',msg:'“Past history / past week” (time); “passed” is the verb.'};});
    rule(/\b(is|are|was|were|be|been|seems?|looks?|feels?|getting|got|became|become|far|way|bit|little|slightly|much)\s+(to)\s+(?=(?:much|many|high|low|big|small|tight|loose|soon|early|late|long|short|large|thick|thin|watery|frequent|hard|soft|tired|weak|painful|sore|red|deep|shallow|close|far)\b)/gi,function(m){return {offset:m[1].length+1,len:2,sug:'too',msg:'“Too” = more than wanted (“too high”).'};});
    rule(/\b(breath)\s+(?=(?:normally|deeply|in|out|slowly|easily|well)\b)/gi,function(m){
      if(/^(of|shortness|short|deep|a|the|his|her|bad)$/.test(prevWords(text,m.index,1)[0]||''))return null;   // "short of breath in the morning"
      return {len:6,sug:'breathe',msg:'The verb is “breathe”; “breath” is the noun.'};});
    rule(/\beffected\s+(?=(?:area|skin|side|site|areas|limb|leg|arm)\b)/gi,function(){return {len:8,sug:'affected',msg:'“Affected” (to affect = to act on).'};});
    rule(/\bside\s+(affects)\b/gi,function(){return {offset:5,len:7,sug:'effects',msg:'“Side effects” (the noun is “effect”).'};});
    rule(/\b(no|any|little|an)\s+(affect)\b/gi,function(m){return {offset:m[1].length+1,len:6,sug:'effect',msg:'The noun is “effect”.'};});
    rule(/\bweather\s+(?=or\s+not\b)/gi,function(){return {len:7,sug:'whether',msg:'“Whether or not”; “weather” is rain and sun.'};});
    rule(/\b(dose)\s+(?=(?:not|he|she|it|the patient|this|that)\b)/gi,function(m){
      if(/^(the|a|this|that|his|her|their|first|second|next|evening|morning|night|daily|missed|last|each|same|new|full|half|usual|loading|single)$/.test(prevWords(text,m.index,1)[0]||''))return null;   // "the dose not given"
      return {len:4,sug:'does',msg:'“Does” (verb); “dose” is an amount of medicine.'};});
    rule(/\bit's\s+(own)\b/gi,function(){return {len:4,sug:'its',msg:'“Its own” (belonging to it).'};});
    rule(/\bwho's\s+(?=(?:bag|stoma|wife|husband|appliance|daughter|son|carer|mother|father|partner|family)\b)/gi,function(){return {len:5,sug:'whose',msg:'“Whose” = belonging to whom; “who’s” = who is.'};});
    rule(/\b(should|could|would|must|might|may)\s+(of)\b/gi,function(m){return {offset:m[1].length+1,len:2,sug:'have',msg:'“Should have” (not “should of”).'};});
    rule(/(^|[.!?]\s+)(Were)\s+(?=(?:is|are|was|does|did|can)\b)/g,function(m){return {offset:m[1].length,len:4,sug:'Where',msg:'“Where” asks about a place.'};});
    rule(/\b(there)\s+(?=(?:stoma|bag|appliance|skin|wife|husband|son|daughter|children|carer|family|own|home|supplies)\b)/gi,function(m){
      if(/^(is|are|was|were|isn't|aren't|wasn't|weren't|no|any|out|in|over|from|get|got|go|went|be|been)$/.test(prevWords(text,m.index,1)[0]||''))return null;   // "Is there stoma bleeding?"
      if(atSentenceStart(text,m.index))return null;
      return {len:5,sug:'their',msg:'“Their” = belonging to them.'};});
    rule(/\b(their)\s+(?=(?:going|coming|doing|not|very|still|always|never|getting|being|having|feeling|looking|waiting|planning|trying|happy|fine|ok|okay|ready|able|unable|aware|leaving|staying|keen|managing|coping|worried|concerned)\b)/gi,function(m){return {len:5,sug:"they're",msg:'“They’re” = they are; “their” = belonging to them.'};});
    rule(/\b(they're|theyre)\s+(?=(?:bag|bags|stoma|appliance|wife|husband|son|daughter|children|carer|family|home|house|car|supplies|own|doctor|gp|nurse|appointment|skin|output|medication|medications|tablets)\b)/gi,function(m){return {len:m[1].length,sug:'their',msg:'“Their” = belonging to them; “they’re” = they are.'};});
    rule(/\beveryday\b(?=\s*(?:[.,;!?]|$|and\b|or\b|but\b|at\b|in\b|for\b|from\b|since\b|until\b|with\b|before\b|after\b|he\b|she\b|they\b|the\b))/gi,function(){return {sug:'every day',msg:'“Every day” (each day); “everyday” means ordinary.'};});
    // 8) double negatives and doubled subjects
    rule(/\b(\w+n't|not|never)\s+(have|has|had|get|got|feel|felt|see|saw|need|needed|report|reported|use|used|want|wanted|do|did|find|found|notice|noticed|experience|experienced|take|took|eat|ate|drink|drank|say|said|tell|told)\s+(no|nothing|nobody|none|nowhere)\b/gi,function(m){
      const map={no:'any',nothing:'anything',nobody:'anybody',none:'any',nowhere:'anywhere'};const off=m[0].length-m[3].length;
      return {offset:off,len:m[3].length,sug:map[word(m[3])],msg:'Two negatives cancel out — use “'+map[word(m[3])]+'”.'};});
    rule(/\b(can't|cannot|couldn't|can not)\s+(hardly|barely|scarcely)\b/gi,function(m){return {sug:(/couldn/i.test(m[1])?'could ':'can ')+m[2],msg:'“Hardly” is already negative: “can hardly”.'};});
    rule(/\b(wife|husband|patient|daughter|son|carer|mother|father|partner|nurse|gp|doctor|surgeon|consultant)\s+(he|she|they)\s+(?=(?:is|are|was|were|has|have|had|said|says|states|stated|reported|reports|can|cannot|will|would|does|did|feels|felt|wants|wanted|helps|helped|changes|changed|lives)\b)/gi,function(m){
      const pw=prevWords(text,m.index,3).join(' ');
      if(/\b(told|informed|reassured|advised|explained|asked|reminded|assured|showed|warned|taught|whose|which|what|whichever|whatever)\b/.test(pw))return null;   // "told the patient he was …"
      const off=m[1].length+1;return {offset:off,len:m[2].length+1,sug:'',msg:'The subject is already “'+word(m[1])+'” — drop “'+word(m[2])+'”.'};});
    rule(/\b(patient|wife|husband|daughter|son|carer|nurse|man|woman|lady|gentleman|doctor|surgeon|gp|mother|father|partner|person)(\s*,?\s+)(which)\b/gi,function(m){const off=m[1].length+m[2].length;return {offset:off,len:5,sug:'who',msg:'For people use “who”.'};});
    // 9) quantities and determiners
    rule(new RegExp('\\bone\\s+of\\s+(the|his|her|their|our|my)\\s+('+SING_NOUNS+')\\b(?![\'\u2019])','gi'),function(m){const off=m[0].length-m[2].length;const pl=m[2]+(/(ch|sh|s|x)$/i.test(m[2])?'es':(/y$/i.test(m[2])&&!/[aeiou]y$/i.test(m[2])?'':'s'));
      const fix=/y$/i.test(m[2])&&!/[aeiou]y$/i.test(m[2])?m[2].slice(0,-1)+'ies':pl;return {offset:off,len:m[2].length,sug:fix,msg:'“One of the '+word(fix)+'” — use the plural.'};});
    rule(new RegExp('\\b(this)\\s+('+PLURAL_NOUNS+')\\b','gi'),function(m){return {len:4,sug:'these',msg:'More than one: “these '+word(m[2])+'”.'};});
    rule(new RegExp('\\b(these|those)\\s+('+SING_NOUNS+')\\b(?![\'\u2019s])','gi'),function(m){const fix=word(m[1])==='these'?'this':'that';return {len:m[1].length,sug:fix,msg:'Only one: “'+fix+' '+word(m[2])+'”.'};});
    rule(/\bmany\s+(?=(pain|output|leakage|bleeding|discharge|redness|swelling|advice|information|equipment|excoriation|irritation|improvement|evidence|faeces|urine|mucus|flatus|wind)\b(?!\s+(?:changes|levels|samples|bags|problems|issues|episodes|leaks)\b))/gi,function(m){return {len:4,sug:'much',msg:'“'+word(m[1])+'” is not counted one by one: “much”.'};});
    rule(new RegExp('\\bmuch\\s+(?=('+PLURAL_NOUNS+')\\b)','gi'),function(m){return {len:4,sug:'many',msg:'Things you count take “many”.'};});
    rule(/\bless\s+(?=(?:bags|stools|episodes|leaks|changes|times|problems|patients|appliances|tablets|visits)\b)/gi,function(){return {len:4,sug:'fewer',msg:'Things you count take “fewer”.',type:'style'};});
    rule(new RegExp('\\b(a|an)\\s+(stools|problems|issues|episodes|changes|leaks|wipes|sprays|seals|rings|belts|symptoms|supplies|accessories)\\b','gi'),function(m){
      const s=word(m[2]).replace(/ies$/,'y').replace(/(ch|sh|x)es$/,'$1').replace(/s$/,'');return {sug:(vowelSound(s)?'an':'a')+' '+s,msg:'“'+word(m[1])+'” goes with one thing: “'+(vowelSound(s)?'an':'a')+' '+s+'”.'};});
    rule(/\bboth\s+(stoma|bag|appliance|side|leg|arm|hand|kidney|ureter|nurse|patient)\b(?!['\u2019s]|\s+and\b)/gi,function(m){return {offset:5,len:m[1].length,sug:m[1]+'s',msg:'“Both” means two: “both '+word(m[1])+'s”.'};});
    rule(/\bthe\s+(both|all)\s+(?=(?:the|his|her|stomas|bags|patients|nurses|sides)\b)/gi,function(m){return {len:4+m[1].length,sug:m[1],msg:'“'+word(m[1])+' the …” (no “the” in front).'};});
    rule(/\bthe\s+most\s+of\b/gi,function(){return {sug:'most of',msg:'“Most of” (no “the”).'};});
    rule(/\b(more|most)\s+(better|worse|bigger|smaller|higher|lower|softer|harder|thicker|thinner|longer|shorter|easier|larger|wider|tighter|looser|drier|wetter|best|worst|biggest|smallest|highest|lowest|easiest|largest)\b/gi,function(m){return {sug:m[2],msg:'“'+word(m[2])+'” already compares — drop “'+word(m[1])+'”.'};});
    rule(/\benough\s+(big|small|large|long|short|tight|loose|good|clear|soft|firm|deep|wide|thick|strong|warm)\b/gi,function(m){return {sug:m[1]+' enough',msg:'“Enough” goes after: “'+word(m[1])+' enough”.'};});
    rule(/\b(always|usually|often|never|sometimes|rarely|seldom|normally)\s+(is|are|was|were)\b/gi,function(m){const pw=prevWords(text,m.index,1)[0]||'';if(!pw||/^(and|but|as|that|which|who)$/.test(pw))return null;return {sug:m[2]+' '+m[1],msg:'Put “'+word(m[1])+'” after “'+word(m[2])+'”.'};});
    // 10) adverbs: "changes the bag good" → well
    rule(/\b(did|does|done|copes|coped|manages|managed|understands|understood|heals|healed|slept|sleeps|recovered|progressed|tolerated|tolerates|tolerating)\s+(very\s+)?(good)\b(?!\s+(?:food|news|care|quality|amount|job)\b)/gi,function(m){const off=m[0].length-4;return {offset:off,len:4,sug:'well',msg:'Say how something is done with “well”.'};});
    // 11) half sentences: "Because the bag was leaking." on its own
    splitSentences(text).forEach(function(se){
      const fm=/^(Because|Although|Though|Whereas)\b/.exec(se.text);
      if(!fm||/,/.test(se.text)||/\?$/.test(se.text))return;
      const before=text.slice(0,se.start);
      const pm=/([.!])(\s+)$/.exec(before);
      if(pm&&se.start-pm[0].length>0){
        const st=se.start-pm[0].length;
        push(st,se.start+fm[1].length,' '+fm[1].toLowerCase(),'This is only half a sentence — join it to the sentence before: “… '+fm[1].toLowerCase()+' …”.');
      }else{
        out.push({start:se.start,end:se.start+fm[1].length,original:fm[1],message:'This is only half a sentence — add what happened, e.g. “Because the bag was leaking, it was changed.”',type:'grammar',advice:true});
      }
    });
    // 12) a missing subject: "Was seen in clinic." → "The patient was seen …" (optional)
    splitSentences(text).forEach(function(se){
      const sm=/^(Was|Is|Has|Had)\s+(seen|reviewed|given|taught|advised|shown|referred|coping|managing|tolerating|independent|happy|well|been|admitted|discharged|informed|reassured|a|an)\b/.exec(se.text);
      if(!sm||/\?$/.test(se.text))return;
      push(se.start,se.start+sm[1].length,'The patient '+sm[1].toLowerCase(),'Say who: “The patient '+sm[1].toLowerCase()+' …”.','style');
    });
    // 12b) "Stoma is healthy." → "The stoma is healthy." (optional)
    splitSentences(text).forEach(function(se){
      const sm=/^(peristomal skin|mucocutaneous junction|stoma|skin|output|appliance|bag|pouch|flange|wound|site|abdomen|baseplate)\s+(is|are|was|were|has|had|looks|appears|remains|seems|needs|requires)\b/i.exec(se.text);
      if(!sm)return;
      push(se.start,se.start+sm[1].length,'The '+sm[1].toLowerCase(),'Optional: start with “The” — “The '+sm[1].toLowerCase()+' '+sm[2].toLowerCase()+' …”.','style');
    });
    // 13) capitals: days, months, "i", place names and common abbreviations
    rule(/\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|april|june|july|august|september|october|november|december)\b/g,function(m){return {sug:m[1].charAt(0).toUpperCase()+m[1].slice(1),msg:'Days and months start with a capital letter.',type:'mechanics'};});
    rule(/(^|[\s(])(i)(?=[\s,;:!?)]|'m|'ve|'ll|'d|$)/g,function(m){return {offset:m[1].length,len:1,sug:'I',msg:'“I” is always a capital letter.',type:'mechanics'};});
    rule(/\b(mater dei|gozo|malta|comcare|samoc|poyc)\b/g,function(m){const fix={'mater dei':'Mater Dei',gozo:'Gozo',malta:'Malta',comcare:'Comcare',samoc:'SAMOC',poyc:'POYC'}[m[1]];return {sug:fix,msg:'Names start with a capital letter.',type:'mechanics'};});
    rule(/\b(gp|mri|ecg|nbm|tpn|ogd|ercp|crp|fbc|mdt|opd|a&e|icu|itu|hdu)\b/g,function(m){return {sug:m[1].toUpperCase(),msg:'Abbreviations like “'+m[1].toUpperCase()+'” are written in capitals.',type:'mechanics'};});
    // 14) punctuation
    rule(/([,;:!?])\1+/g,function(m){return {sug:m[1],msg:'One “'+m[1]+'” is enough.',type:'mechanics'};});
    rule(/(?<![.])\.\.(?!\.)/g,function(){return {sug:'.',msg:'One full stop is enough (or “…” for a pause).',type:'mechanics'};});
    rule(/,\.|\.,/g,function(){return {sug:'.',msg:'Use one mark here.',type:'mechanics'};});
    rule(/\(\s+/g,function(){return {sug:'(',msg:'No space after “(”.',type:'mechanics'};});
    rule(/\s+\)/g,function(){return {sug:')',msg:'No space before “)”.',type:'mechanics'};});
    rule(/\)(?=[A-Za-z])/g,function(){return {sug:') ',msg:'Add a space after “)”.',type:'mechanics'};});
    rule(/\b(e\.g|i\.e)(?!\.)\b/gi,function(m){return {sug:m[1]+'.',msg:'Write “'+word(m[1])+'.” with a full stop at the end.',type:'mechanics'};});
    rule(/\b(etc)(?![.\w])/gi,function(m){return {sug:m[1]+'.',msg:'Write “etc.” with a full stop.',type:'mechanics'};});
    // 15) medication-safety notation (write-out rules used in hospitals)
    rule(/\b(\d+)\s?(u)\b(?![./])/g,function(m){return {offset:m[1].length,len:m[0].length-m[1].length,sug:' units',msg:'Write “units” in full — “u” can be misread as 0.',type:'mechanics'};});
    rule(/\b(\d+)\.0\s?(mg|mcg|g|ml|mL|units?|micrograms?)\b/g,function(m){return {sug:m[1]+' '+m[2],msg:'No trailing “.0” — “1.0 mg” can be misread as 10 mg.',type:'mechanics'};});
    rule(/(^|[\s(])\.(\d+)\s?(mg|mcg|g|ml|mL)\b/g,function(m){return {offset:m[1].length,len:m[0].length-m[1].length,sug:'0.'+m[2]+' '+m[3],msg:'Put a 0 before the point: “0.'+m[2]+' '+m[3]+'”.',type:'mechanics'};});
    rule(/\b(\d+(?:\.\d+)?)(mg|mcg|ml|mL|g|kg|mmol|units)\b/g,function(m){if(/^\d+(?:\.\d+)?$/.test(m[1])&&m[2]==='g'&&/\d{2,}/.test(m[1])===false)return null;return {sug:m[1]+' '+m[2],msg:'Leave a space between the number and the unit: “'+m[1]+' '+m[2]+'”.',type:'style'};});
    rule(/\b(\d+)\s?cc\b/g,function(m){return {sug:m[1]+' mL',msg:'Write “mL” instead of “cc”.',type:'mechanics'};});
    return out;
  }

  // ---- Grammar by the textbook ---------------------------------------------------
  // The rest of a standard British grammar syllabus, driven by full verb tables:
  // irregular verbs, tenses and agreement, be/have/do, conditionals, time clauses,
  // pronouns, plurals, quantities, comparatives, conjunction pairs, question word
  // order, time/place prepositions, look-alike words, British spelling.
  const IRREG_DATA='arise arose arisen|awake awoke awoken|bear bore borne|beat beat beaten|become became become|begin began begun|bend bent bent|bind bound bound|bite bit bitten|bleed bled bled|blow blew blown|break broke broken|breed bred bred|bring brought brought|build built built|buy bought bought|catch caught caught|choose chose chosen|cling clung clung|come came come|creep crept crept|deal dealt dealt|dig dug dug|do did done|draw drew drawn|drink drank drunk|drive drove driven|eat ate eaten|fall fell fallen|feed fed fed|feel felt felt|fight fought fought|find found found|flee fled fled|fling flung flung|fly flew flown|forbid forbade forbidden|forget forgot forgotten|forgive forgave forgiven|freeze froze frozen|get got got|give gave given|go went gone|grind ground ground|grow grew grown|have had had|hear heard heard|hide hid hidden|hold held held|keep kept kept|know knew known|lay laid laid|lead led led|leave left left|lend lent lent|lie lay lain|lose lost lost|make made made|mean meant meant|meet met met|mistake mistook mistaken|overcome overcame overcome|overtake overtook overtaken|pay paid paid|ride rode ridden|ring rang rung|rise rose risen|run ran run|say said said|see saw seen|seek sought sought|sell sold sold|send sent sent|shake shook shaken|shoot shot shot|shrink shrank shrunk|sing sang sung|sink sank sunk|sit sat sat|sleep slept slept|slide slid slid|speak spoke spoken|spend spent spent|spin spun spun|spring sprang sprung|stand stood stood|steal stole stolen|stick stuck stuck|sting stung stung|stink stank stunk|strike struck struck|swear swore sworn|sweep swept swept|swim swam swum|swing swung swung|take took taken|teach taught taught|tear tore torn|tell told told|think thought thought|throw threw thrown|tread trod trodden|understand understood understood|undertake undertook undertaken|wake woke woken|wear wore worn|weep wept wept|win won won|withdraw withdrew withdrawn|wring wrung wrung|write wrote written|undergo underwent undergone|withhold withheld withheld|mislead misled misled|misunderstand misunderstood misunderstood|foresee foresaw foreseen|oversee oversaw overseen|rewrite rewrote rewritten|retake retook retaken|redo redid redone|forsake forsook forsaken|sew sewed sewn|show showed shown|swell swelled swollen';
  const IRREG={},PAST_TO_BASE={},PP_TO_BASE={};
  IRREG_DATA.split('|').forEach(function(t){const p=t.split(' ');IRREG[p[0]]={past:p[1],pp:p[2]};if(!PAST_TO_BASE[p[1]])PAST_TO_BASE[p[1]]=p[0];if(!PP_TO_BASE[p[2]])PP_TO_BASE[p[2]]=p[0];});
  // verbs whose past and participle are the same as the base (left alone)
  const SAME3=new Set('cut hit put set let shut cost hurt spread quit read bet burst cast split thrust broadcast upset'.split(' '));
  // regular forms that are also correct (burnt/burned …) or are other words (singed, lighted)
  const REG_OK=new Set('burned dreamed leaned leaped learned smelled spelled spilled spoiled kneeled lighted proved quitted shined speeded strived swelled winded hanged costed waked weaved sewed showed laid bended dived lied ringed leaded'.split(' '));
  function edForm(v){
    if(/e$/.test(v))return v+'d';
    if(/[^aeiou]y$/.test(v))return v.slice(0,-1)+'ied';
    if(DOUBLE.has(v)||/^[^aeiou]*[aeiou][^aeiouwxy]$/.test(v))return v+v.slice(-1)+'ed';
    return v+'ed';
  }
  function ingForm(v){
    if(/ie$/.test(v))return v.slice(0,-2)+'ying';
    if(/[^e]e$/.test(v)&&!/(ee|ye|oe)$/.test(v))return v.slice(0,-1)+'ing';
    if(DOUBLE.has(v)||/^[^aeiou]*[aeiou][^aeiouwxy]$/.test(v))return v+v.slice(-1)+'ing';
    return v+'ing';
  }
  function thirdForm(v){
    if(v==='have')return 'has';if(v==='do')return 'does';if(v==='go')return 'goes';if(v==='be')return 'is';
    if(/(s|x|z|ch|sh|o)$/.test(v))return v+'es';
    if(/[^aeiou]y$/.test(v))return v.slice(0,-1)+'ies';
    return v+'s';
  }
  // British doubling: travelled, cancelled, referred …
  const DOUBLE=new Set('travel cancel label model level signal total fuel dial quarrel marvel tunnel counsel equal refuel unravel control patrol compel propel excel expel repel rebel fulfil enrol instil distil appal commit admit omit permit submit transmit emit regret occur refer prefer transfer confer defer deter incur recur concur equip worship kidnap handicap'.split(' '));
  const REG_DATA='accept accompany achieve add admire admit adopt advise affect afford agree aim allow alter amend analyse announce annoy answer apologise appear apply appoint appreciate approach approve argue arrange arrest arrive ask assess assist assume attach attack attempt attend attract avoid bake balance bathe behave believe belong boil book borrow bother breathe brush burn calculate call calm cancel care carry cause celebrate change charge chase chat check cheer chew clean clear climb close collapse collect comb combine comfort comment commit communicate compare compete complain complete concentrate concern confirm connect consider consist contact contain continue control convince cook cope copy correct cough count cover crash crawl create cross cry cure damage dance decide declare decrease defend delay deliver demand deny depend describe deserve design destroy detect determine develop die disagree disappear discharge discover discuss dislike divide doubt drag dress drop dry earn educate embarrass empty encourage end enjoy ensure enter escape establish estimate evaluate examine exercise exist expand expect experience explain explore express extend fail fasten fear fill finish fix flow fold follow force form gather glance greet guess guide handle happen hate heal heat help hope hug hurry identify ignore imagine impress improve include increase indicate inform inject insert insist inspect install intend interrupt introduce invite involve irritate itch jog join joke judge jump kick kill kiss knock label land last laugh learn lift like limit link listen live load locate lock look love maintain manage mark marry match measure mention miss mix monitor move name need note notice obey object observe obtain occur offer open operate order organise own pack paint park pass pause perform persuade phone pick place plan plant play please point possess post pour practise pray prefer prepare prescribe present press pretend prevent print produce promise protect provide pull pump push question raise reach realise receive recognise recommend record recover reduce refer reflect refuse regret relax release remain remember remind remove repair repeat replace reply report request require rescue resist respect respond rest retire return review rinse risk rub rush satisfy save scratch scream search seem select separate serve settle share shave shout shower sign smile smoke sneeze solve sort sound start state stay step stop store study succeed suffer suggest supply support suppose surprise surround survive suspect swallow switch talk taste tend test thank tidy touch train transfer translate travel treat trust try turn type unpack use visit vomit wait walk want warm warn wash waste watch weigh welcome whisper wipe wish wonder work worry wrap yawn administer aspirate cleanse debride drain flush immobilise infuse intubate irrigate mobilise palpate rehydrate resuscitate retract sedate sterilise suture transfuse ventilate cope tolerate';
  const REG=REG_DATA.split(' ');
  const VERB_BASES=new Set(REG.concat(Object.keys(IRREG)));
  const THIRD_TO_BASE={},ING_TO_BASE={},REGPAST_TO_BASE={};
  VERB_BASES.forEach(function(v){THIRD_TO_BASE[thirdForm(v)]=v;ING_TO_BASE[ingForm(v)]=v;if(!IRREG[v])REGPAST_TO_BASE[edForm(v)]=v;});
  // past simple → participle where they differ (took → taken)
  const PAST_NOT_PP={};Object.keys(IRREG).forEach(function(b){const f=IRREG[b];if(f.past!==f.pp&&f.past!==b)PAST_NOT_PP[f.past]=f.pp;});
  // participle → past simple where they differ (seen → saw)
  const PP_NOT_PAST={};Object.keys(IRREG).forEach(function(b){const f=IRREG[b];if(f.past!==f.pp&&f.pp!==b)PP_NOT_PAST[f.pp]=f.past;});
  // wrong regular forms of irregular verbs: bringed, teached, buyed …
  const REGULARISED={};Object.keys(IRREG).forEach(function(b){if(SAME3.has(b))return;const w=edForm(b);if(!REG_OK.has(w)&&w!==IRREG[b].past)REGULARISED[w]=b;});
  Object.assign(REGULARISED,{bringed:'bring',buyed:'buy',catched:'catch',teached:'teach',thinked:'think',goed:'go',eated:'eat',drinked:'drink',runned:'run',writed:'write',breaked:'break',choosed:'choose',falled:'fall',feeled:'feel',keeped:'keep',leaved:'leave',losed:'lose',meeted:'meet',payed:'pay',sayed:'say',selled:'sell',sended:'send',sitted:'sit',sleeped:'sleep',standed:'stand',swimmed:'swim',taked:'take',telled:'tell',understanded:'understand',weared:'wear',winned:'win',throwed:'throw',growed:'grow',knowed:'know',drawed:'draw',flied:'fly',forgetted:'forget',getted:'get',gived:'give',hided:'hide',holded:'hold',hurted:'hurt',layed:'lay',maked:'make',putted:'put',readed:'read',rided:'ride',ringed:'ring',rised:'rise',seeked:'seek',shaked:'shake',shooted:'shoot',shutted:'shut',sinked:'sink',spended:'spend',stealed:'steal',sticked:'stick',striked:'strike',swinged:'swing',teared:'tear',bited:'bite',blowed:'blow',builded:'build',cutted:'cut',digged:'dig',drived:'drive',feeded:'feed',fighted:'fight',finded:'find',freezed:'freeze',hitted:'hit',lended:'lend',letted:'let',meaned:'mean',speaked:'speak',spitted:'spit',splitted:'split',spreaded:'spread',stinked:'stink',sweeped:'sweep',weeped:'weep',beated:'beat',becomed:'become',begined:'begin',bleeded:'bleed',breeded:'breed',creeped:'creep',dealed:'deal',fleed:'flee',forbidded:'forbid',forgived:'forgive',grinded:'grind',overcomed:'overcome',shrinked:'shrink',slided:'slide',undergoed:'undergo',withdrawed:'withdraw',comed:'come',doed:'do',haved:'have',seed:'see',seened:'see',taken_:'take'});
  delete REGULARISED.taken_;delete REGULARISED.seed;
  const PRON_SUBJ='i|he|she|it|we|they|you';
  const NOUN_PLURALS='bags|pouches|appliances|flanges|baseplates|stomas|patients|nurses|doctors|surgeons|stools|results|symptoms|signs|problems|issues|episodes|leaks|wipes|sprays|seals|rings|belts|sachets|supplies|tablets|capsules|doses|visits|appointments|options|products|accessories|edges|areas|sides|legs|arms|hands|feet|teeth|children|people|men|women|staff|days|weeks|months|years|hours|minutes|times|things|questions|concerns|changes|levels|tests|bloods|scans|drains|sutures|clips|staples|dressings|wounds|ulcers|granulomas|blisters|lesions|folds|creases|scars|kidneys|lungs|eyes|ears|nails|parents|relatives|carers|sons|daughters|friends|colleagues|instructions|leaflets|forms|letters|notes|records|reviews|plans|goals|risks|benefits|outputs|stomas';
  const UNCOUNT2='advice|information|equipment|furniture|luggage|baggage|progress|news|feedback|research|knowledge|homework|weather|evidence|bread|traffic|accommodation|machinery|scenery|clothing|jewellery|software|hardware|money|music|rice|sand|milk|fun|health|safety|nutrition|hygiene|leakage|bleeding|diarrhoea|constipation|urine|faeces|mucus|pus|output|pain|weight|stock|paste|powder|cotton|plastic|soap|water|fluid|food|dietary advice';
  const NATIONS='english|british|maltese|italian|french|german|spanish|arabic|european|african|american|asian|irish|scottish|welsh|chinese|indian|polish|filipino|serbian|bulgarian|romanian|ukrainian|russian|christmas|easter|ramadan|catholic|muslim|christian|jewish';
  // American spellings → British (general words; medical ones are converted by usToUk)
  const US_WORDS={tumor:'tumour',tumors:'tumours',labor:'labour',favor:'favour',favorite:'favourite',honor:'honour',neighbor:'neighbour',neighbors:'neighbours',humor:'humour',rumor:'rumour',vapor:'vapour',harbor:'harbour',flavor:'flavour',behavior:'behaviour',behaviors:'behaviours',odor:'odour',odors:'odours',malodor:'malodour',color:'colour',colored:'coloured',colors:'colours',center:'centre',centers:'centres',centered:'centred',theater:'theatre',liter:'litre',liters:'litres',milliliter:'millilitre',milliliters:'millilitres',fiber:'fibre',fibers:'fibres',caliber:'calibre',gray:'grey',catalog:'catalogue',analog:'analogue',defense:'defence',offense:'offence',skeptical:'sceptical',aging:'ageing',fulfill:'fulfil',enroll:'enrol',enrollment:'enrolment',skillful:'skilful',willful:'wilful',installment:'instalment',traveled:'travelled',traveling:'travelling',traveler:'traveller',canceled:'cancelled',canceling:'cancelling',labeled:'labelled',labeling:'labelling',modeled:'modelled',leveled:'levelled',signaled:'signalled',totaled:'totalled',fueled:'fuelled',counseling:'counselling',counselor:'counsellor',jewelry:'jewellery',pajamas:'pyjamas',mold:'mould',plow:'plough',artifact:'artefact',mustache:'moustache',cozy:'cosy',math:'maths',edema:'oedema',edematous:'oedematous',anemia:'anaemia',anemic:'anaemic',diarrhea:'diarrhoea',feces:'faeces',fecal:'faecal',hemorrhage:'haemorrhage',hematoma:'haematoma',esophagus:'oesophagus',esophageal:'oesophageal',estrogen:'oestrogen',pediatric:'paediatric',orthopedic:'orthopaedic',gynecology:'gynaecology',anesthesia:'anaesthesia',anesthetic:'anaesthetic',ischemia:'ischaemia',ischemic:'ischaemic',leukemia:'leukaemia',septicemia:'septicaemia',hemoglobin:'haemoglobin',cecum:'caecum',celiac:'coeliac',dyspnea:'dyspnoea',apnea:'apnoea',maneuver:'manoeuvre',aluminum:'aluminium',program:'programme',programs:'programmes',check:'check',tire:'tire',ameba:'amoeba'};
  delete US_WORDS.check;delete US_WORDS.tire;delete US_WORDS.program;delete US_WORDS.programs;

  function textbookGrammar(text){
    const out=[];let m;
    const push=function(start,end,sug,message,type){
      const list=(Array.isArray(sug)?sug:[sug]).filter(function(x){return x!==text.slice(start,end);});
      if(!list.length)return;
      out.push({start:start,end:end,original:text.slice(start,end),suggestion:list[0],suggestions:list,message:message,type:type||'grammar'});
    };
    const cap=function(orig,s){return /^[A-Z]/.test(orig)&&s?s.charAt(0).toUpperCase()+s.slice(1):s;};
    const rule=function(re,fn){
      const r=new RegExp(re.source,re.flags.indexOf('g')<0?re.flags+'g':re.flags);
      while((m=r.exec(text))){
        const res=fn(m);
        if(res){const st=m.index+(res.offset||0),len=res.len!=null?res.len:m[0].length,orig=text.slice(st,st+len);
          push(st,st+len,Array.isArray(res.sug)?res.sug.map(function(x){return cap(orig,x);}):cap(orig,res.sug),res.msg,res.type);}
        if(r.lastIndex===m.index)r.lastIndex++;
      }
    };
    const lw=function(s){return String(s||'').toLowerCase();};
    const prev1=function(i){return prevWords(text,i,1)[0]||'';};
    const after=function(m){return text.slice(m.index+m[0].length);};

    // 1) irregular verbs: "bringed / teached / buyed" → brought / taught / bought
    rule(/\b([A-Za-z]+ed)\b/g,function(m){
      const w=lw(m[1]);const b=REGULARISED[w];if(!b)return null;
      const pw=prev1(m.index);
      const usePP=/^(has|have|had|having|been|be|being|was|were|is|are|am|get|got|gets|getting)$/.test(pw);
      const fix=usePP?IRREG[b].pp:IRREG[b].past;
      return {sug:fix,msg:'“'+b+'” is irregular: '+(usePP?'participle “'+IRREG[b].pp+'”':'past “'+IRREG[b].past+'”')+'.',type:'grammar'};
    });
    // 2) has/have/had + past simple → participle: "has went / have took / had wrote"
    rule(new RegExp('\\b(has|have|had|having|\'ve|\'s)\\s+(not\\s+|never\\s+|just\\s+|already\\s+|always\\s+|ever\\s+)?('+Object.keys(PAST_NOT_PP).join('|')+')\\b','gi'),function(m){
      const v=lw(m[3]);if(v==='broke'||v==='bit')return null;
      if(m[1]==="'s"&&!/^(went|came|took|gave|ate|wrote|spoke|drove|rode|began|swam|rang|sang|sank|drank|flew|grew|knew|threw|drew|wore|tore|chose|froze|stole|woke|hid|fell|rose|forgot|forgave|shook|mistook)$/.test(v))return null;
      const off=m[0].length-m[3].length;return {offset:off,len:m[3].length,sug:PAST_NOT_PP[v],msg:'After “have/has/had”, use the participle “'+PAST_NOT_PP[v]+'”.'};
    });
    // 3) be + past simple → participle: "was took / were gave / been wrote"
    rule(new RegExp('\\b(was|were|been|being|be|is|are|am|get|got|gets|getting)\\s+(not\\s+|never\\s+|just\\s+|already\\s+)?('+Object.keys(PAST_NOT_PP).filter(function(k){return !/^(broke|bit|shook|lay|fell|rose|came|went|ran|became)$/.test(k);}).join('|')+')\\b','gi'),function(m){
      const v=lw(m[3]);const off=m[0].length-m[3].length;return {offset:off,len:m[3].length,sug:PAST_NOT_PP[v],msg:'For the passive use the participle: “'+lw(m[1])+' '+PAST_NOT_PP[v]+'”.'};
    });
    // 4) "I seen / he done / they gone" → saw / did / went (or add have)
    rule(new RegExp('\\b('+PRON_SUBJ+')\\s+(seen|done|gone|been|taken|given|eaten|written|spoken|driven|ridden|broken|chosen|stolen|frozen|forgotten|hidden|drawn|thrown|blown|grown|known|worn|torn|begun|sung|rung|swum|sunk|drunk|flown|fallen|risen|woken|forgiven|mistaken|shaken)\\b','gi'),function(m){
      const pw=prev1(m.index);
      if(/^(have|has|had|having|get|got|gets|getting|let|make|made|see|saw|seen|keep|kept|leave|left|want|wanted|need|needed|like|liked|is|are|was|were|be|been|being)$/.test(pw))return null;   // "had it done", "is it known"
      if(lw(m[2])==='known'&&/^\s+(as|by|to|for)\b/i.test(after(m)))return null;   // "… they known as"
      const s=lw(m[1]),v=lw(m[2]);const third=/^(he|she|it)$/.test(s);
      const past=PP_NOT_PAST[v]||(v==='been'?(third||s==='i'?'was':'were'):null);
      const perf=(third?'has ':'have ')+v;
      const off=m[1].length+1;
      return {offset:off,len:m[2].length,sug:past?[past,perf]:[perf],msg:'“'+v+'” needs “have/has” (“'+s+' '+perf+'”) — or use the past “'+(past||v)+'”.'};
    });
    // 5) agreement with he/she/it: "he change / she go / it look" → changes / goes / looks
    rule(new RegExp('\\b(he|she|it)\\s+((?:always|usually|still|now|also|often|never|sometimes|only|really|normally|regularly|just|then)\\s+)?('+Array.from(VERB_BASES).filter(function(v){return !SAME3.has(v)&&v!=='be'&&v!=='do'&&v!=='have';}).join('|')+')\\b','gi'),function(m){
      const pw=prev1(m.index);
      if(/^(does|did|do|can|could|will|would|should|must|may|might|shall|let|lets|help|helps|make|makes|made|helped|watch|watched|watches|see|sees|saw|seen|hear|heard|feel|felt|notice|noticed|have|has|had|get|got|leave|left|keep|kept|want|wanted|need|needed|that|why|how|when|where|what|to|not|lest|whom|and|or)$/.test(pw))return null;
      if(/^\s*\?/.test(after(m)))return null;
      const v=lw(m[3]);
      if(PAST_TO_BASE[v]&&PAST_TO_BASE[v]!==v)return null;              // a past form, e.g. he lay down
      if(/^(need|dare)$/.test(v)&&/^\s+not\b/i.test(after(m)))return null;   // she need not
      const fix=thirdForm(v);if(fix===v)return null;
      const off=m[0].length-m[3].length;return {offset:off,len:m[3].length,sug:fix,msg:'With “'+lw(m[1])+'”, the verb takes “-s”: “'+lw(m[1])+' '+fix+'”.'};
    });
    // 6) agreement with I/you/we/they: "they changes / we goes" → change / go
    rule(new RegExp('\\b(i|you|we|they)\\s+((?:always|usually|still|now|also|often|never|sometimes|only|really|normally|regularly|just|then)\\s+)?('+Object.keys(THIRD_TO_BASE).join('|')+')\\b','gi'),function(m){
      const v=lw(m[3]);const b=THIRD_TO_BASE[v];if(!b||b===v)return null;
   // plural nouns after "they"
      if(/^(and|or|that|whom)$/.test(prev1(m.index))&&lw(m[1])==='you')return null;
      const off=m[0].length-m[3].length;return {offset:off,len:m[3].length,sug:b,msg:'With “'+lw(m[1])+'”, the verb has no “-s”: “'+lw(m[1])+' '+b+'”.'};
    });
    // 7) be / have / do with pronouns: "I is / they was / he were / we has / they does"
    const IF_BEFORE=function(i){return /\b(if|wish|wished|as if|as though|even if|suppose|imagine|rather)\s+$/i.test(text.slice(Math.max(0,i-14),i));};
    rule(/\b(I)\s+(is|are)\b/g,function(m){if(/^(and|or|nor)$/.test(prev1(m.index)))return null;return {offset:2,len:m[2].length,sug:'am',msg:'“I am”.'};});
    rule(/\b(you|we|they)\s+(is|was)\b(?!\s+(?:it|he|she)\b)/gi,function(m){const fix=lw(m[2])==='is'?'are':'were';return {offset:m[1].length+1,len:m[2].length,sug:fix,msg:'“'+lw(m[1])+' '+fix+'”.'};});
    rule(/\b(he|she|it)\s+(are|were)\b/gi,function(m){if(IF_BEFORE(m.index)||/^as\s+it$/i.test(text.slice(Math.max(0,m.index-3),m.index+2)))return null;
      if(lw(m[1])==='it'&&/\bas\s+$/i.test(text.slice(Math.max(0,m.index-3),m.index)))return null;
      const fix=lw(m[2])==='are'?'is':'was';return {offset:m[1].length+1,len:m[2].length,sug:fix,msg:'“'+lw(m[1])+' '+fix+'”.'};});
    rule(/\b(I)\s+(were)\b/g,function(m){if(IF_BEFORE(m.index))return null;return {offset:2,len:4,sug:'was',msg:'“I was” (“I were” only after “if” or “wish”).'};});
    rule(/\b(i|you|we|they)\s+(has|does|doesn't|doesnt)\b/gi,function(m){
      if(lw(m[1])==='i'&&m[1]!=='I')return null;
      const fix={has:'have',does:'do',"doesn't":"don't",doesnt:"don't"}[lw(m[2])];return {offset:m[1].length+1,len:m[2].length,sug:fix,msg:'“'+lw(m[1])+' '+fix+'”.'};});
    rule(/\b(he|she|it)\s+(do|don't|dont)\b(?!\s*\?)/gi,function(m){const pw=prev1(m.index);if(/^(why|what|how|where|when|did|does|can|will|that|if)$/.test(pw))return null;
      const fix=lw(m[2])==='do'?'does':"doesn't";return {offset:m[1].length+1,len:m[2].length,sug:fix,msg:'“'+lw(m[1])+' '+fix+'”.'};});
    rule(/\b(does|did|doesn't|didn't|do|don't)\s+(he|she|it|the patient|patient|you|they|we|i)\s+(has|had|goes|went|wants|wanted|needs|needed|knows|knew|feels|felt|uses|used|changes|changed|empties|emptied|takes|took|gets|got|says|said|comes|came|sees|saw|eats|ate|drinks|drank)\b/gi,function(m){
      const v=lw(m[3]);const b=THIRD_TO_BASE[v]||PAST_TO_BASE[v]||REGPAST_TO_BASE[v]||(v==='had'?'have':v==='used'?'use':null);if(!b)return null;
      const off=m[0].length-m[3].length;return {offset:off,len:m[3].length,sug:b,msg:'After “'+lw(m[1])+'”, use the plain verb “'+b+'”.'};});
    // 8) plural subject + singular verb: "the bags is / these results was"
    rule(new RegExp('\\b(the|these|those|his|her|their|my|our|your|both|many|several|some|all|two|three|four|five|six|\\d+)\\s+(?:\\w+\\s+)?('+NOUN_PLURALS+')\\s+(is|was|has|does|doesn\'t)\\b','gi'),function(m){
      const pw=lw(m[1]);const n=lw(m[2]);
      const before1=prev1(m.index);
      if(before1&&(PREPS.has(before1)||/^(that|which|who|whom|whose|than|as|has|have|had|see|saw|seen|shows|showed|includes|included|contains|contained|reviewed|treated|seeing|having)$/.test(before1)||/ed$/.test(before1)))return null;
      if(/^(staff|people)$/.test(n)&&/^(the|his|her|their|my|our|your)$/.test(pw)&&n==='staff')return null;
      if(/\bof\s+the\b/i.test(text.slice(Math.max(0,m.index-7),m.index+3)))return null;      // "one of the bags is"
      if(/\b(one|each|every|neither|either|none)\s+of\s+$/i.test(text.slice(Math.max(0,m.index-16),m.index)))return null;
      const v=lw(m[3]);const fix={is:'are',was:'were',has:'have',does:'do',"doesn't":"don't"}[v];
      const off=m[0].length-m[3].length;return {offset:off,len:m[3].length,sug:fix,msg:'“'+n+'” is plural, so use “'+fix+'”.'};});
    // 9) everyone / nobody / each + plural verb
    rule(/\b(everyone|everybody|everything|nobody|no one|nothing|someone|somebody|something|anyone|anybody|anything|each|every one)\s+(are|were|have|do|don't)\b/gi,function(m){
      const fix={are:'is',were:'was',have:'has',do:'does',"don't":"doesn't"}[lw(m[2])];return {offset:m[0].length-m[2].length,len:m[2].length,sug:fix,msg:'“'+lw(m[1])+'” takes a singular verb: “'+fix+'”.'};});
    rule(/\b(people|children|police|cattle)\s+(is|was|has)\b/gi,function(m){const fix={is:'are',was:'were',has:'have'}[lw(m[2])];return {offset:m[0].length-m[2].length,len:m[2].length,sug:fix,msg:'“'+lw(m[1])+'” is plural: “'+fix+'”.'};});
    rule(/\b(news|information|advice|equipment|furniture|progress|evidence|research|knowledge|luggage|homework)\s+(are|were|have)\b/gi,function(m){const fix={are:'is',were:'was',have:'has'}[lw(m[2])];return {offset:m[0].length-m[2].length,len:m[2].length,sug:fix,msg:'“'+lw(m[1])+'” is uncountable — singular verb: “'+fix+'”.'};});
    rule(/\bthere's\s+(?=(?:two|three|four|five|six|several|many|\d+)\s)/gi,function(){return {len:7,sug:'there are',msg:'More than one: “there are”.'};});
    rule(/\b(there)\s+(have|has|had)\s+(?!been\b|got\b|to\b|not\b|never\b|always\b|already\b|just\b)(?=\w)/gi,function(m){
      const fix={have:'are',has:'is',had:'were'}[lw(m[2])];return {len:m[0].length-1,sug:'there '+fix,msg:'To say something exists, use “there '+fix+'”.'};});
    // 10) missing "it": "Is important to …" → "It is important to …"
    rule(/(^|[.!?]\s+)(Is|Was)\s+(?=(?:important|necessary|possible|impossible|difficult|easy|better|good|essential|advisable|recommended|normal|common|likely|unlikely|clear|unclear|hard|nice|safe|unsafe)\b)/g,function(m){return {offset:m[1].length,len:m[2].length,sug:'It '+lw(m[2]),msg:'A sentence needs a subject: “It '+lw(m[2])+' …”.'};});
    // 11) conditionals and time clauses: "If he will come" → "If he comes"
    rule(/\b(if|when|as soon as|once|until|unless|before|after)\s+(he|she|it|i|you|we|they|the patient|patient)\s+will\s+([a-z]+)\b/gi,function(m){
      const conj=lw(m[1]);
      if(conj==='if'&&lw(m[2])==='you')return null;                         // polite: if you will wait here
      if(prevWords(text,m.index,3).some(function(w){return /^(know|knows|knew|ask|asked|asks|wonder|wondered|sure|unsure|tell|told|say|said|unclear|clear|decide|decided|check|checked|see|doubt|certain|confirm|confirmed|idea|question|depends|depend|find|found|out|whether|uncertain|inquire|enquire|enquired)$/.test(w);}))return null;   // I don't know when he will come
      const v=lw(m[3]);if(!VERB_BASES.has(v)&&v!=='be')return null;
      const s=lw(m[2]);const third=/^(he|she|it|the patient|patient)$/.test(s);
      const fix=v==='be'?(third||s==='i'?(s==='i'?'am':'is'):'are'):(third?thirdForm(v):v);
      const st=m[0].toLowerCase().lastIndexOf('will ');return {offset:st,len:m[0].length-st,sug:fix,msg:'After “'+conj+'”, use the present for the future: “'+conj+' '+s+' '+fix+'”.'};});
    rule(/\bif\s+(he|she|it|i|you|we|they|the patient|patient)\s+would\s+have\s+/gi,function(m){const st=m[0].toLowerCase().indexOf('would have');return {offset:st,len:10,sug:'had',msg:'In the “if” part use “had”: “if '+lw(m[1])+' had …”.'};});
    // 12) used to
    rule(/\b(didn't|did not|did)\s+used\s+to\b/gi,function(m){const off=m[0].toLowerCase().indexOf('used');return {offset:off,len:4,sug:'use',msg:'After “did”, write “use to”.'};});
    rule(/\b(I|he|she|we|they|you)\s+use\s+to\s+(?=[a-z])/g,function(m){return {offset:m[1].length+1,len:3,sug:'used',msg:'For a past habit: “used to”.'};});
    // 13) modal + -ing / -ed: "can changing / should changed" → change
    rule(/\b(can|could|will|would|should|must|might|shall|cannot|can't|won't|wouldn't|shouldn't|couldn't|mustn't)\s+(not\s+)?([a-z]+ing)\b/gi,function(m){
      const b=ING_TO_BASE[lw(m[3])];if(!b)return null;const off=m[0].length-m[3].length;return {offset:off,len:m[3].length,sug:b,msg:'After “'+lw(m[1])+'”, use the plain verb “'+b+'”.'};});
    rule(/\b(may)\s+(not\s+)?([a-z]+ing)\b/g,function(m){const b=ING_TO_BASE[lw(m[3])];if(!b)return null;const off=m[0].length-m[3].length;return {offset:off,len:m[3].length,sug:b,msg:'After “may”, use the plain verb “'+b+'”.'};});
    rule(/\b(can|could|will|would|should|must|might|shall|cannot|can't|won't|wouldn't|shouldn't|couldn't|mustn't|did|didn't|does|doesn't)\s+(not\s+)?([a-z]+ed)\b/gi,function(m){
      const v=lw(m[3]);const b=REGPAST_TO_BASE[v];if(!b)return null;if(/^(need|used|tired|interested|concerned|worried|scared|bored|pleased|surprised|excited|confused)$/.test(v))return null;
      const off=m[0].length-m[3].length;return {offset:off,len:m[3].length,sug:b,msg:'After “'+lw(m[1])+'”, use the plain verb “'+b+'”.'};});
    rule(new RegExp('\\b(can|could|will|would|should|must|might|shall|cannot|can\'t|won\'t|wouldn\'t|shouldn\'t|couldn\'t|did|didn\'t|does|doesn\'t)\\s+(not\\s+)?('+Object.keys(PAST_TO_BASE).filter(function(p){return PAST_TO_BASE[p]!==p&&!/^(lay|found|ground|wound|felt|left|bound|lit)$/.test(p);}).join('|')+')\\b','gi'),function(m){
      const v=lw(m[3]);const b=PAST_TO_BASE[v];const off=m[0].length-m[3].length;return {offset:off,len:m[3].length,sug:b,msg:'After “'+lw(m[1])+'”, use the plain verb “'+b+'”.'};});
    // 14) verb patterns: "advised him change / allowed her go" → to change / to go
    rule(/\b(advised|advise|told|tell|asked|ask|reminded|remind|encouraged|encourage|instructed|instruct|taught|teach|wanted|want|allowed|allow|expected|expect|persuaded|persuade|warned|warn)\s+(him|her|them|me|us|the patient|patient|his wife|her husband|the family)\s+([a-z]+)\b/gi,function(m){
      const v=lw(m[3]);if(!VERB_BASES.has(v)||/^(to|not|that|about|for|how|what|when|why|where|if|whether)$/.test(v))return null;
      if(!/^(go|come|eat|drink|shower|bathe|swim|drive|work|lift|leave|use|change|empty|apply|call|contact|attend|return|keep|avoid|take|wear|cut|clean|measure|monitor|continue|stop|start|increase|reduce|bring|order|phone|walk|rest|sit|stand|wait|try|check|follow|record|report|inform|tell|ask|make|get|give|see|stay|carry|remove|replace|wash|dry|cover|protect|exercise|mobilise|seek)$/.test(v))return null;
      const off=m[0].length-m[3].length;return {offset:off,len:m[3].length,sug:'to '+v,msg:'Add “to”: “'+lw(m[1])+' '+lw(m[2])+' to '+v+'”.'};});
    rule(/\b(suggested|suggest|suggests|recommended|recommend|recommends|proposed)\s+(him|her|them|me|us)\s+to\s+/gi,function(m){
      const pr={him:'he',her:'she',them:'they',me:'I',us:'we'}[lw(m[2])];return {len:m[0].length-1,sug:m[1]+' that '+pr,msg:'“'+lw(m[1])+' that '+pr+' …” (or “'+lw(m[1])+' using …”).'};});
    rule(/\b(mind|minds|minded|deny|denies|denied|delay|delays|delayed|postpone|postponed|practise|practised|risk|risked|imagine|imagined|miss|missed|resist|resisted|quit)\s+to\s+([a-z]+)\b/gi,function(m){
      const v=lw(m[2]);if(!VERB_BASES.has(v))return null;if(/^(miss|missed)$/i.test(m[1]))return null;
      return {sug:m[1]+' '+ingForm(v),msg:'After “'+lw(m[1])+'”, use “-ing”: “'+lw(m[1])+' '+ingForm(v)+'”.'};});
    // 15) present perfect with since: "lives here since 2019" → has lived
    rule(/\b(he|she|it|i|we|they|you|the patient|patient)\s+(lives|live|works|work|knows|know|uses|use|wears|wear|has|have|is|are|am)\s+((?:\w+\s+){0,3}?)since\s+(?=(?:19|20)\d\d|last|yesterday|childhood|birth|january|february|march|april|may|june|july|august|september|october|november|december|monday|tuesday|wednesday|thursday|friday|saturday|sunday|then|surgery|the operation|discharge|his|her|their)/gi,function(m){
      const s=lw(m[1]),v=lw(m[2]);const third=/^(he|she|it|the patient|patient)$/.test(s);
      if(/^(has|have)$/.test(v))return null;
      if(s==='it'&&v==='is')return null;                                     // It is a year since surgery
      const base=THIRD_TO_BASE[v]||v;const aux=third?'has':'have';
      const pp=base==='is'||base==='are'||base==='am'?'been':(IRREG[base]?IRREG[base].pp:edForm(base));
      const off=m[1].length+1;return {offset:off,len:m[2].length,sug:aux+' '+pp,msg:'With “since”, use the present perfect: “'+s+' '+aux+' '+pp+' … since”.'};});
    // 16) quantities: "few advice / a few information" → little; "a information"
    rule(new RegExp('\\b(a\\s+)?few\\s+(?=('+UNCOUNT2+')\\b)','gi'),function(m){return {sug:(m[1]?'a little ':'little '),len:m[0].length,msg:'“'+lw(m[2])+'” is uncountable — use “'+(m[1]?'a little':'little')+'”.'};});
    rule(new RegExp('\\b(a|an)\\s+('+UNCOUNT2+')\\b(?=\\s*(?:[.,;:!?)]|$)|\\s+(?:on|about|for|from|to|of|and|or|with|at|in|was|is|were|are|has|had|given|provided|received|regarding|by|that|which)\\b)','gi'),function(m){
      const n=lw(m[2]);if(/^(pain|weight|fluid|food|water|output|bread|plastic|paste|powder|leakage|bleeding|stock)$/.test(n))return null;   // "a pain in …", "a weight of …" are fine
      return {sug:['some '+m[2],m[2]],msg:'“'+n+'” is uncountable — no “'+lw(m[1])+'” (use “some '+n+'”).'};});
    rule(new RegExp('\\bamount\\s+of\\s+(?=('+NOUN_PLURALS+')\\b)','gi'),function(m){return {len:6,sug:'number',msg:'Use “number of” with things you count (“number of '+lw(m[1])+'”).'};});
    // 17) irregular plurals and possessives
    const PLUR={childs:'children',childrens:'children\'s',mans:'men',womans:'women',mens:'men\'s',womens:'women\'s',foots:'feet',feets:'feet',tooths:'teeth',teeths:'teeth',mouses:'mice',sheeps:'sheep',datas:'data',criterias:'criteria',phenomenons:'phenomena',diagnosises:'diagnoses',analysises:'analyses',crisises:'crises',thesises:'theses',bacterias:'bacteria',vertebras:'vertebrae',stimuluses:'stimuli',nucleuses:'nuclei',informations:'information',advices:'advice',furnitures:'furniture',luggages:'luggage',knowledges:'knowledge',homeworks:'homework',equipments:'equipment',feedbacks:'feedback',hisself:'himself',theirselves:'themselves',themself:'themselves',ourself:'ourselves'};
    rule(/\b([A-Za-z]+)\b/g,function(m){const w=lw(m[1]);if(!Object.prototype.hasOwnProperty.call(PLUR,w))return null;return {sug:PLUR[w],msg:'The correct form is “'+PLUR[w]+'”.'};});
    rule(new RegExp('\\b([a-z]+)\'s\\s+(are|were|have)\\b','gi'),function(m){
      const w=lw(m[1]);if(/^(it|that|there|what|he|she|who|let|here|where|how|this|one)$/.test(w))return null;
      if(!VERB_BASES.has(w)&&!/(bag|stoma|appliance|patient|nurse|result|test|leak|symptom|sign|stool|wipe|spray|seal|ring|belt|sachet|tablet|day|week|month|year|change|visit|appointment|wound|drain|suture|clip)$/.test(w))return null;
      return {len:m[1].length+2,sug:w+'s',msg:'Plurals take no apostrophe: “'+w+'s '+lw(m[2])+'”.'};});
    // 18) pronouns: "me and him went", "between you and I", "contact myself"
    rule(/(^|[.!?]\s+)(Me|Him|Her|Us|Them)\s+and\s+(I|me|him|her|he|she|us|them|my\s+\w+|his\s+\w+|her\s+\w+|the\s+\w+)\s+(?=(?:went|go|are|were|was|have|had|did|will|can|could|met|saw|came|come|agreed|decided)\b)/g,function(m){
      const map={me:'I',him:'he',her:'she',us:'we',them:'they'};const a=map[lw(m[2])];let b=m[3];const bl=lw(b);if(map[bl])b=map[bl];
      const first=a==='I'?b+' and I':(a.charAt(0).toUpperCase()+a.slice(1))+' and '+b;return {offset:m[1].length,len:m[0].length-m[1].length,sug:first.charAt(0).toUpperCase()+first.slice(1)+' ',msg:'As the subject use “I/he/she/we/they” (and put “I” last).'};});
    rule(/\bbetween\s+(you|him|her|them|us)\s+and\s+(I)\b/gi,function(m){return {offset:m[0].length-1,len:1,sug:'me',msg:'After “between” use “me”: “between you and me”.'};});
    rule(/\b(contact|call|phone|ring|tell|ask|inform|email|e-mail|see|give|send|help|told|asked|gave|sent|informed|contacted|called|phoned)\s+(myself)\b(?!\s+(?:as|that)\b)/gi,function(m){return {offset:m[1].length+1,len:6,sug:'me',msg:'Use “me” here (“myself” only refers back to “I”).'};});
    rule(/(^|[.!?]\s+)(Myself)\s+and\s+/g,function(m){return {offset:m[1].length,len:6,sug:'I',msg:'As a subject use “I” (put it last: “… and I”).'};});
    rule(/(^|[.!?]\s+)(Him|Her)\s+and\s+(his|her|their)\s+\w+\s+(?=(?:were|are|went|have|had|did|came|agreed|said)\b)/g,function(m){return {offset:m[1].length,len:m[2].length,sug:lw(m[2])==='him'?'He':'She',msg:'As the subject use “'+(lw(m[2])==='him'?'he':'she')+'”.'};});
    // 19) relative clauses and question word order
    rule(/\b(everything|something|anything|nothing|all|the\s+(?:thing|things|only\s+thing))\s+(what)\b/gi,function(m){return {offset:m[0].length-4,len:4,sug:'that',msg:'Use “that” here (“everything that …”).'};});
    rule(/\b(know|knows|knew|tell me|told me|wonder|wondered|asked|ask|explain|explained|understand|remember|find out|show me|showed me)\s+(where|what|when|why|how|who)\s+(is|are|was|were)\s+(the|his|her|my|your|their|this|that)\s+(\w+)\b(?=\s*(?:[.,;!?]|$))/gi,function(m){
      const st=m[0].toLowerCase().indexOf(lw(m[2])+' ');const seg=m[0].slice(st);return {offset:st,len:seg.length,sug:m[2]+' '+m[4]+' '+m[5]+' '+m[3],msg:'In a statement the verb goes after: “'+lw(m[2])+' '+lw(m[4])+' '+lw(m[5])+' '+lw(m[3])+'”.'};});
    // 20) conjunction pairs: "Although …, but" / "Because …, so" / "neither … or"
    rule(/\b(Although|Though|Even though|Because|As|Since)\b([^.!?,;:—]*?),\s*(but|so|yet)\s+/g,function(m){
      if(/^(As|Since)$/.test(m[1])&&lw(m[3])!=='so')return null;
      const st=m[0].length-m[3].length-1-(m[0].length-m[0].trimEnd().length);
      const off=m[0].lastIndexOf(m[3]);return {offset:off,len:m[3].length+1,sug:'',msg:'“'+m[1]+'” already joins the two parts — drop “'+lw(m[3])+'”.'};});
    rule(/\bneither\b([^.!?]*?)\bor\b/gi,function(m){if(/\bnor\b/i.test(m[1]))return null;const off=m[0].length-2;return {offset:off,len:2,sug:'nor',msg:'“Neither … nor”.'};});
    rule(/\beither\b([^.!?]*?)\bnor\b/gi,function(m){const off=m[0].length-3;return {offset:off,len:3,sug:'or',msg:'“Either … or”.'};});
    rule(/\bdespite\s+(?=(?:he|she|they|it|the patient|patient|we|i)\s+(?:was|is|were|are|had|has|did|does|being)\b)/gi,function(){return {len:7,sug:'although',msg:'Before a full clause use “although” (“despite” takes a noun or “-ing”).'};});
    rule(/(^|[.!?]\s+)(After),\s+/g,function(m){return {offset:m[1].length,len:5,sug:'Afterwards',msg:'On its own at the start, use “Afterwards,”.'};});
    // 21) comparatives
    rule(/\b(more|most)\s+(good|bad)\b(?=\s+than\b(?!\s+harm)|\s*[.,;!?]|\s*$)/gi,function(m){const fix=lw(m[1])==='more'?(lw(m[2])==='good'?'better':'worse'):(lw(m[2])==='good'?'best':'worst');return {sug:fix,msg:'The comparative is “'+fix+'”.'};});
    rule(/\b(gooder|goodest|badder|baddest|worser|worsest|bestest|funner|funnest)\b/gi,function(m){const fix={gooder:'better',goodest:'best',badder:'worse',baddest:'worst',worser:'worse',worsest:'worst',bestest:'best',funner:'more fun',funnest:'most fun'}[lw(m[1])];return {sug:fix,msg:'The correct form is “'+fix+'”.'};});
    rule(/\b(the\s+)?most\s+(big|small|high|low|soft|hard|thick|thin|long|short|large|wide|tight|loose|dry|wet|red|deep|easy|happy|early|late|quick|slow|fast|old|young|new|full|clean|bright|weak|strong)\b(?!\s+(?:and|or)\b)/gi,function(m){
      const a=lw(m[2]);const sup=a==='easy'?'easiest':a==='happy'?'happiest':a==='early'?'earliest':/e$/.test(a)?a+'st':/^(big|thin|wet|red|hot)$/.test(a)?a+a.slice(-1)+'est':/y$/.test(a)?a.slice(0,-1)+'iest':a+'est';
      const st=m[0].toLowerCase().indexOf('most');return {offset:st,len:m[0].length-st,sug:sup,msg:'Short adjectives take “-est”: “'+sup+'”.'};});
    rule(/\bvery\s+(better|worse|bigger|smaller|higher|lower|more|less|easier|larger|faster|slower|softer|harder|thicker|thinner)\b/gi,function(m){return {len:4,sug:'much',msg:'With a comparative use “much”: “much '+lw(m[1])+'”.'};});
    rule(/\bas\s+(\w+)\s+than\b/gi,function(m){if(/^(well|soon|long|far|much|many|little|few|rather|other)$/i.test(m[1]))return null;const off=m[0].length-4;return {offset:off,len:4,sug:'as',msg:'“as '+lw(m[1])+' as” (or “'+lw(m[1])+'er than”).'};});
    // 22) adverbs and word order
    rule(/\breal\s+(?=(?:good|bad|well|quick|quickly|slow|slowly|nice|sore|painful|happy|tired|hard|easy|soon|big|small|red)\b)/gi,function(){return {len:4,sug:'really',msg:'Use the adverb “really”.'};});
    rule(/\b(walks?|walked|moves?|moved|heals?|healed|changes?|changed|empties|emptied|works?|worked|breathes?|breathed|speaks?|spoke|eats?|ate|responded|responds?|recovered|recovers?|improved|improves?|healing|recovering|improving|progressing|progressed)\s+(very\s+)?(quick|slow|careful|easy|bad|gentle|proper|correct|regular|frequent|independent|nice|rapid|steady|gradual)\b(?!\s+\w)/gi,function(m){
      const a=lw(m[3]);const adv=a==='easy'?'easily':a==='gentle'?'gently':a==='bad'?'badly':/le$/.test(a)?a.slice(0,-1)+'y':a+'ly';const off=m[0].length-m[3].length;
      return {offset:off,len:m[3].length,sug:adv,msg:'To say how something is done use the adverb “'+adv+'”.'};});
    rule(/\b(i|he|she|we|they|patient|the patient)\s+very\s+(like|likes|liked|enjoy|enjoys|enjoyed|want|wants|wanted|appreciate|appreciates|appreciated|love|loves|loved)\b/gi,function(m){const st=m[0].toLowerCase().indexOf('very');return {offset:st,len:4,sug:'really',msg:'“Very” cannot go before a verb — “really '+lw(m[2])+'” (or “… very much”).'};});
    // 23) prepositions of time and place
    rule(/\bin\s+(?=(?:\d{1,2}(?:[:.]\d\d)?\s*(?:o'clock|am|pm|a\.m\.|p\.m\.))\b)/gi,function(){return {len:2,sug:'at',msg:'Clock times take “at”: “at 3 pm”.'};});
    rule(/\bon\s+(?=(?:19|20)\d\d\b(?!\s*[-/]))/gi,function(){return {len:2,sug:'in',msg:'Years take “in”: “in 2024”.'};});
    rule(/\bin\s+(?=\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:January|February|March|April|May|June|July|August|September|October|November|December)\b)/g,function(){return {len:2,sug:'on',msg:'Dates take “on”: “on 3 March”.'};});
    rule(/\b(at|on)\s+(?=(?:January|February|March|April|June|July|August|September|October|November|December)\b(?!\s+\d))/g,function(m){return {len:2,sug:'in',msg:'Months take “in”: “in January”.'};});
    rule(/\bin\s+night\b/gi,function(){return {sug:'at night',msg:'“At night”.'};});
    rule(/\bon\s+the\s+end\s+of\b/gi,function(){return {sug:'at the end of',msg:'“At the end of”.'};});
    rule(/\bduring\s+(?=(?:\d+|two|three|four|five|six|several|a\s+few)\s+(?:days|weeks|months|years|hours|minutes)\b)/gi,function(){return {len:6,sug:'for',msg:'For how long, use “for”: “for 3 days”.'};});
    rule(/\b(listen|listens|listened|listening)\s+(?=(?:the|his|her|my|music|me|him|them|it|carefully\s+to)\b)/gi,function(m){if(/^\s*carefully/.test(text.slice(m.index+m[0].length)))return null;return {len:m[1].length,sug:m[1]+' to',msg:'“Listen to …”.'};});
    rule(/\b(wait|waits|waited|waiting)\s+(?=(?:him|her|them|me|us|the patient|the doctor|the nurse|the results|the result)\b)/gi,function(m){return {len:m[1].length,sug:m[1]+' for',msg:'“Wait for …”.'};});
    rule(/\b(enter|enters|entered|entering)\s+(in|into)\s+(?=(?:the|his|her)\s+(?:room|clinic|ward|building|house|office|theatre)\b)/gi,function(m){return {len:m[0].length,sug:m[1]+' ',msg:'“Enter the room” — no preposition.'};});
    rule(/\b(responsible)\s+(of)\b/gi,function(){return {offset:12,len:2,sug:'for',msg:'“Responsible for”.'};});
    rule(/\b(proud)\s+(for|on)\b/gi,function(m){return {offset:6,len:m[2].length,sug:'of',msg:'“Proud of”.'};});
    rule(/\b(full)\s+(with)\b/gi,function(m){if(prev1(m.index)==='in')return null;return {offset:5,len:4,sug:'of',msg:'“Full of”.'};});
    rule(/\b(similar)\s+(with)\b/gi,function(){return {offset:8,len:4,sug:'to',msg:'“Similar to”.'};});
    rule(/\b(consist|consists|consisted)\s+(on|from)\b/gi,function(m){const off=m[0].length-m[2].length;return {offset:off,len:m[2].length,sug:'of',msg:'“Consists of”.'};});
    // 24) look-alike words
    rule(/\b(take|took|taken|taking|takes|turn|turned|turns|turning|switch|switched|switches|switching|peel|peeled|peels|peeling|wipe|wiped|wipes|wiping|wash|washed|log|logged|drop|dropped)\s+(of)\s+(?=(?:the|his|her|their|it|them)\b)/gi,function(m){
      if(/^(the|a|an)$/.test(prev1(m.index)))return null;return {offset:m[1].length+1,len:2,sug:'off',msg:'“'+lw(m[1])+' off” (remove); “of” shows belonging.'};});
    rule(/\b(come|over|in|out|from|up|down|right)\s+(hear)\b(?!\s+(?:him|her|them|it|the|a|about|from|that|me|you|us)\b)/gi,function(m){return {offset:m[1].length+1,len:4,sug:'here',msg:'“Here” = this place; “hear” = with your ears.'};});
    rule(/\b(can|can't|cannot|could|couldn't|to|didn't|did not|doesn't|does not|will|won't)\s+(here)\b/gi,function(m){return {offset:m[0].length-4,len:4,sug:'hear',msg:'“Hear” = with your ears.'};});
    rule(/\b(be|was|is|are|were|keep|kept|stay|stayed|remain|remained|very|so|too)\s+(quite)\s*(?=[.!?,;]|$)/gi,function(m){return {offset:m[1].length+1,len:5,sug:'quiet',msg:'“Quiet” = not noisy; “quite” = fairly.'};});
    rule(/\b(quiet)\s+(?=(?:good|well|high|low|large|small|often|a lot|sure|different|difficult|easy|red|sore|painful|bad|big|long|short|soon|tired|anxious|happy|independent|comfortable|healthy)\b)/gi,function(){return {len:5,sug:'quite',msg:'“Quite” = fairly; “quiet” = not noisy.'};});
    rule(/\b(has|have|had|was|were)\s+(lead)\b/gi,function(m){return {offset:m[1].length+1,len:4,sug:'led',msg:'The past of “lead” is “led”.'};});
    rule(/\b(lays|laying)\s+(?=(?:down|flat|on\s+(?:the|his|her)\s+(?:bed|back|side|couch|floor))\b)/gi,function(m){const fix=lw(m[1])==='lays'?'lies':'lying';return {len:m[1].length,sug:fix,msg:'To rest your body is “lie” (“'+fix+' down”); “lay” needs an object.'};});
    rule(/\bto\s+lay\s+(?=(?:down|flat)(?:\s*[.,;!?]|\s*$|\s+(?:on|in|for|with|and|after|to|because|until|while)\b))/gi,function(){return {offset:3,len:3,sug:'lie',msg:'“To lie down”.'};});
    rule(/\b(to|will|would|should|must|can|could|please)\s+(practice)\b/gi,function(m){return {offset:m[1].length+1,len:8,sug:'practise',msg:'British verb: “practise” (“practice” is the noun).'};});
    rule(/\b(practiced|practicing|practices)\b(?!\s+(?:of|in|are|were|is)\b)/gi,function(m){const w=lw(m[1]);if(w==='practices')return null;return {sug:w.replace('practic','practis'),msg:'British verb: “'+w.replace('practic','practis')+'”.'};});
    rule(/\b(the|a|good|clinical|nursing|best|general|medical|private|in|common|usual|standard|safe)\s+(practise)\b/gi,function(m){return {offset:m[1].length+1,len:8,sug:'practice',msg:'British noun: “practice”.'};});
    rule(/\b(driving|a|the|his|her|your|valid|nursing)\s+(license)\b/gi,function(m){return {offset:m[1].length+1,len:7,sug:'licence',msg:'British noun: “licence”.'};});
    rule(/\b(received|receive|receives|gave|give|gives|given|giving|some|the|any|further|dietary|written|verbal|good|expert|medical|nursing|this|that|for|of|on|seek|sought|took|take|follow|followed|following|appropriate|general|stoma)\s+(advise)\b/gi,function(m){return {offset:m[1].length+1,len:6,sug:'advice',msg:'The noun is “advice” (“advise” is the verb).'};});
    rule(/\b(will|would|should|must|can|could|I|we)\s+(advice)\b/g,function(m){return {offset:m[1].length+1,len:6,sug:'advise',msg:'The verb is “advise” (“advice” is the noun).'};});
    rule(/\b(to|will|would|did|didn't|can|cannot|could|refused to|agreed to|happy to|unable to)\s+(except)\b/gi,function(m){return {offset:m[0].length-6,len:6,sug:'accept',msg:'“Accept” = agree to take; “except” = apart from.'};});
    rule(/\b(two)\s+(much|many|late|early|soon|big|small|high|low|tight|loose)\b/gi,function(m){
      if(!/^(much|many)$/i.test(m[2])&&!/^\s*(?:[.,;!?]|$|to\b|for\b|and\b)/i.test(text.slice(m.index+m[0].length)))return null;   // "two small granulomas"
      return {len:3,sug:'too',msg:'“Too” = more than wanted.'};});
    rule(/\b(too)\s+(?=(?:change|empty|use|go|come|see|eat|drink|take|make|get|give|help|call|contact|be|have|do|keep|stop|start|attend|wear|apply)\s+(?:the|a|an|his|her|their|it|them|him|me|us|to|up|out|home|back)\b)/gi,function(){return {len:3,sug:'to',msg:'Before a verb use “to”.'};});
    rule(/\b(it|this|that|he|she|there|they|which)\s+(maybe)\s+(?=(?:due|a|an|the|related|caused|because|that|necessary|needed|required|better|worse|possible|helpful|useful|infected|ok|okay|fine)\b)/gi,function(m){return {offset:m[1].length+1,len:5,sug:'may be',msg:'Here “may be” is two words (verb); “maybe” = perhaps.'};});
    rule(/(^|[.!?]\s+)(May be)\s+(?=(?:he|she|it|they|the|we|i)\b)/g,function(m){return {offset:m[1].length,len:6,sug:'Maybe',msg:'“Maybe” = perhaps.'};});
    rule(/\b(bare)\s+(?=in\s+mind\b)/gi,function(){return {len:4,sug:'bear',msg:'“Bear in mind”.'};});
    rule(/\b(a|short|coffee|tea|lunch)\s+(brake)\b/gi,function(m){return {offset:m[1].length+1,len:5,sug:'break',msg:'A pause is a “break”.'};});
    rule(/\b(a|one|each|every)\s+(peace)\s+(?=of\b)/gi,function(m){return {offset:m[1].length+1,len:5,sug:'piece',msg:'“A piece of …”.'};});
    rule(/\b(not|be|is|are|was|were)\s+(aloud)\s+(?=to\b)/gi,function(m){return {offset:m[1].length+1,len:5,sug:'allowed',msg:'“Allowed” = permitted.'};});
    rule(/\b(I|we|he|she|they)\s+(wander)\s+(?=(?:if|whether|why|how|what|when)\b)/g,function(m){return {offset:m[1].length+1,len:6,sug:'wonder',msg:'“Wonder” = ask yourself; “wander” = walk about.'};});
    rule(/\b(wondering)\s+(?=(?:around|about|off|the\s+ward|the\s+corridor|the\s+streets)\b)/gi,function(){return {len:9,sug:'wandering',msg:'“Wandering” = walking about.'};});
    rule(/\b(borrow|borrows|borrowed)\s+(me|him|her|us|them)\b/gi,function(m){const fix={borrow:'lend',borrows:'lends',borrowed:'lent'}[lw(m[1])];return {len:m[1].length,sug:fix,msg:'You “lend” to someone; you “borrow” from someone.'};});
    rule(/\b(he|she|they|i|we|you|patient|the patient)\s+(told)\s+(that)\s+(?=(?:he|she|it|they|the|his|her|there|i|we|you)\b)/gi,function(m){return {offset:m[1].length+1,len:4,sug:'said',msg:'“Said that …” (“told” needs a person: “told him that …”).'};});
    rule(/\b(do|does|did|doing|done)\s+((?:a|an|the|some|many|any|his|her|this)\s+)?(mistake|mistakes|decision|decisions|appointment|appointments|effort|noise|suggestion|complaint|phone call|plans?|choice|choices|arrangement|arrangements|promise)\b/gi,function(m){
      const fix={do:'make',does:'makes',did:'made',doing:'making',done:'made'}[lw(m[1])];return {len:m[1].length,sug:fix,msg:'We say “'+fix+' a '+lw(m[3]).replace(/s$/,'')+'”.'};});
    rule(/\b(make|makes|made|making)\s+((?:a|an|the|some|his|her|my)\s+)?(homework|exercises?|housework|shopping|research|damage|harm|favour|dishes|washing)\b/gi,function(m){
      const fix={make:'do',makes:'does',made:'did',making:'doing'}[lw(m[1])];return {len:m[1].length,sug:fix,msg:'We say “'+fix+' '+lw(m[3])+'”.'};});
    rule(/\b(rise|rises|rised|rising)\s+(?=(?:the|his|her|their|your|my)\s+\w+)/gi,function(m){const fix={rise:'raise',rises:'raises',rised:'raised',rising:'raising'}[lw(m[1])];return {len:m[1].length,sug:fix,msg:'“Raise” takes an object (“raise the leg”); “rise” does not.'};});
    rule(/\b(fell)\s+(?=(?:pain|better|worse|unwell|dizzy|tired|happy|sad|nauseous|nauseated|weak|anxious|cold|hot|sore)\b)/gi,function(){return {len:4,sug:'felt',msg:'The past of “feel” is “felt” (“fell” is from “fall”).'};});
    // 25) questions without a question mark
    splitSentences(text).forEach(function(se){
      if(!/\.$/.test(se.text)||/,/.test(se.text)||/^Were\s+it\b/.test(se.text))return;   // "Should you have any questions, …" is a condition
      if(!/^(Do|Does|Did|Is|Are|Was|Were|Can|Could|Will|Would|Should|Has|Have|Shall)\s+(he|she|it|they|you|we|I|there)\s+\w/.test(se.text))return;
      push(se.end-1,se.end,'?','A question ends with a question mark.','mechanics');
    });
    // 26) unbalanced brackets in a sentence
    splitSentences(text).forEach(function(se){
      const o=(se.text.match(/\(/g)||[]).length,c=(se.text.match(/\)/g)||[]).length;
      if(o>c)out.push({start:se.start,end:se.end,original:se.text,message:'A bracket “(” is not closed.',type:'mechanics',advice:true});
      else if(c>o)out.push({start:se.start,end:se.end,original:se.text,message:'A closing bracket “)” has no opening one.',type:'mechanics',advice:true});
    });
    // 27) ordinals and capitals
    rule(/\b(\d+)(th|st|nd|rd)\b/gi,function(m){const n=parseInt(m[1],10);const t=n%100;const suf=(t>=11&&t<=13)?'th':({1:'st',2:'nd',3:'rd'}[n%10]||'th');if(lw(m[2])===suf)return null;return {sug:m[1]+suf,msg:'The ending is “'+m[1]+suf+'”.',type:'mechanics'};});
    rule(new RegExp('\\b('+NATIONS+')\\b','g'),function(m){return {sug:m[1].charAt(0).toUpperCase()+m[1].slice(1),msg:'Nationalities, languages and festivals start with a capital letter.',type:'mechanics'};});
    // 28) British spelling
    rule(/\b([A-Za-z][a-z]+)\b/g,function(m){
      const w=m[1].toLowerCase();
      if(Object.prototype.hasOwnProperty.call(US_WORDS,w))return {sug:US_WORDS[w],msg:'British spelling: “'+US_WORDS[w]+'”.',type:'spelling'};
      if(w.length>4&&typeof accepted!=='undefined'&&accepted.size>1000){const uk=usToUk(w);if(uk!==w&&accepted.has(uk)&&!accepted.has(w)&&!/iz(e|es|ed|ing|ation|ations)$/.test(w))return {sug:uk,msg:'British spelling: “'+uk+'”.',type:'spelling'};}
      if(/^[a-z]{3,}(ize|izes|ized|izing|ization|izations)$/.test(w)&&!/(size|sizes|sized|sizing|prize|prizes|seize|seized|seizes|seizing|capsize|baize|maize|assize|citizen)$/.test(w))return {sug:w.replace(/iz(e|es|ed|ing|ation|ations)$/,'is$1'),msg:'Optional: the usual British spelling is “'+w.replace(/iz(e|es|ed|ing|ation|ations)$/,'is$1')+'”.',type:'style'};
      return null;
    });
    return out;
  }

  // ---- Clarity: sentence- and paragraph-level advice (no silent rewrite) -------
  // Sentence ends: . ! ? or a new line — but not the full stop in "e.g.", "i.e.",
  // "etc.", "approx.", "Dr.", "No. 3", a decimal ("2.5") or an initial ("J. Borg").
  const ABBREV=/(?:^|[\s(])(?:e\.g|i\.e|etc|approx|vs|dr|mr|mrs|ms|no|nos|st|fig|ref|wk|wks|hrs|mins|yrs|mths|tabs|caps|max|min|cont|appt|appts|est|dept|incl|resp|freq|[A-Za-z])$/i;
  function splitSentences(text){
    const out=[];let start=0;const n=text.length;
    const flush=function(end){
      const raw=text.slice(start,end);const lead=raw.length-raw.replace(/^\s+/,'').length;
      const content=raw.trim();if(content)out.push({text:content,start:start+lead,end:start+lead+content.length});
    };
    for(let i=0;i<n;i++){
      const c=text.charAt(i);
      if(c==='\n'){flush(i);start=i+1;continue;}
      if(c!=='.'&&c!=='!'&&c!=='?')continue;
      let j=i;while(j+1<n&&/[.!?]/.test(text.charAt(j+1)))j++;          // "?!", "..."
      while(j+1<n&&/["'\u201d\u2019)\]]/.test(text.charAt(j+1)))j++;      // closing quotes and brackets
      const next=text.charAt(j+1);
      if(j+1<n&&!/\s/.test(next)){i=j;continue;}                            // "2.5", "e.g.x", "file.pdf"
      if(c==='.'&&ABBREV.test(text.slice(Math.max(0,i-8),i))){
        const after=text.slice(j+1).replace(/^[ \t]+/,'');
        const tok=((/(\S+)$/.exec(text.slice(0,i))||[])[1]||'').replace(/^\(/,'');
        if(!/^[A-Z]/.test(after)||/^(?:e\.g|i\.e|dr|mr|mrs|ms|prof|st|no|nos|fig|ref)$/i.test(tok))continue;   // "e.g. a ring", "Dr. Borg" carry on
        if(/(?:^|[\s(])[A-Za-z]$/.test(text.slice(Math.max(0,i-3),i))&&/^[A-Z][a-z]/.test(after))continue;   // "J. Borg"
      }
      flush(j+1);start=j+1;i=j;
    }
    flush(n);
    return out;
  }
  function clarity(text){
    const out=[];
    const sents=splitSentences(text);
    sents.forEach(function(se){
      const words=se.text.split(/\s+/).filter(Boolean);
      const wc=words.length;
      const commas=(se.text.match(/,/g)||[]).length;
      const conj=(se.text.match(/\b(and|but|which|because|so|then|also|however|therefore|whilst|while|although)\b/gi)||[]).length;
      if(wc>=28)
        out.push({start:se.start,end:se.end,message:'Long sentence ('+wc+' words) — consider splitting it into shorter sentences for clarity.',type:'clarity',advice:true});
      else if(commas>=4||conj>=4)
        out.push({start:se.start,end:se.end,message:'This sentence packs in many clauses — consider breaking it up.',type:'clarity',advice:true});
      const dn=se.text.match(/\bnot\s+un\w+|\bnot\s+without\b|\bnever\s+not\b|\bnot\s+never\b/i);
      if(dn){const s=se.start+se.text.toLowerCase().indexOf(dn[0].toLowerCase());out.push({start:s,end:s+dn[0].length,message:'Possible double negative — reword it as a positive statement for clarity.',type:'clarity',advice:true});}
    });
    // whole-paragraph advice
    const totalWords=(text.match(/\S+/g)||[]).length;
    const hasTerminal=/[.!?]/.test(text);
    if(totalWords>=25&&!hasTerminal){
      out.push({start:0,end:0,paragraph:true,message:'This note is one long block with no full stops — break it into short, separate sentences.',type:'clarity',advice:true});
    }else if(sents.length>=2&&totalWords>=60&&(totalWords/sents.length)>=22){
      out.push({start:0,end:0,paragraph:true,message:'The sentences are long on average ('+Math.round(totalWords/sents.length)+' words) — shorter sentences read more clearly.',type:'clarity',advice:true});
    }
    return out;
  }

  // ---- Map plain-text offsets to DOM positions in the editor ------------------
  function buildModel(root){
    let text='';const map=[];       // map[i] = {node,off} for char i, or {node:null}
    (function walk(node){
      node.childNodes.forEach(function(ch){
        if(ch.nodeType===3){
          const v=ch.nodeValue;
          for(let i=0;i<v.length;i++)map.push({node:ch,off:i});
          text+=v;
        }else if(ch.nodeType===1){
          const tag=ch.tagName.toLowerCase();
          if(tag==='br'){text+='\n';map.push({node:null});}
          else{
            if(/^(div|p|li)$/.test(tag)&&text&&!text.endsWith('\n')){text+='\n';map.push({node:null});}
            walk(ch);
          }
        }
      });
    })(root);
    return {text:text,map:map};
  }
  function applyFix(root,start,end,repl){
    const model=buildModel(root);
    if(start<0||end>model.map.length||end<=start)return false;
    for(let i=start;i<end;i++){if(!model.map[i]||!model.map[i].node)return false;}
    const s=model.map[start],e=model.map[end-1];
    try{
      const r=document.createRange();
      r.setStart(s.node,s.off);
      r.setEnd(e.node,e.off+1);
      r.deleteContents();
      if(repl)r.insertNode(document.createTextNode(repl));
      root.normalize();
      root.dispatchEvent(new Event('input',{bubbles:true}));
      return true;
    }catch(_){return false;}
  }

  // ---- Full offline spelling & grammar engine (Harper, in a Web Worker) ------
  // The rules above know only a short list of slips. The engine adds a complete
  // British-English dictionary and real grammar checks ("Their is", "she have").
  // It runs inside the browser: the 8 MB engine file is downloaded once from this
  // site and cached; NO note text is ever sent anywhere. If it cannot start (very
  // old browser, WebAssembly blocked) the rules above still work and the browser's
  // own spell-check is left on.
  const SCRIPT_SRC=(document.currentScript&&document.currentScript.src)||'';
  const ASSET_BASE=SCRIPT_SRC?new URL('./',SCRIPT_SRC).href:new URL('assets/',location.href).href;
  const ASSET_VER=(SCRIPT_SRC.match(/[?&]v=([^&#]+)/)||[])[1]||'1';
  const DICT_KEY='pf:words';                 // words this browser added ("Add to dictionary")
  function myWords(){try{const a=JSON.parse(localStorage.getItem(DICT_KEY)||'[]');return Array.isArray(a)?a.map(String):[];}catch(_){return [];}}
  const myDict=new Set(myWords().map(function(w){return w.toLowerCase();}));
  function saveMyWord(w){myDict.add(w.toLowerCase());try{const a=myWords();if(a.indexOf(w)<0){a.push(w);localStorage.setItem(DICT_KEY,JSON.stringify(a.slice(-2000)));}}catch(_){}}
  const accepted=new Set();                  // every accepted word (lower-case), for filtering
  const acceptedExact=new Set();             // as written (for capitalisation checks)
  function noteAccepted(list){(list||[]).forEach(function(w){w=String(w||'').trim();if(!w)return;accepted.add(w.toLowerCase());acceptedExact.add(w);});}
  noteAccepted(myWords());

  const Engine=(function(){
    let worker=null,readyP=null,state='idle',seq=0;
    const pending=new Map(),cache=new Map(),queued=[];
    function setState(s){state=s;try{document.dispatchEvent(new CustomEvent('proofread-engine',{detail:{state:s}}));}catch(_){}}
    // Words the app knows (complication terms, nurses, localities) — read where
    // they exist; each list is optional.
    function appWords(){
      const out=[];
      const add=function(v){String(v||'').split(/[\s\/(),.;:+&-]+/).forEach(function(w){if(/^[A-Za-z\u00C0-\u017E\u010A\u010B\u0120\u0121\u0126\u0127\u017B\u017C']{2,}$/.test(w))out.push(w);});};
      try{if(typeof LOCALITIES_DEFAULT!=='undefined')LOCALITIES_DEFAULT.forEach(add);}catch(_){}
      try{if(typeof complicationTypesList!=='undefined')complicationTypesList.forEach(function(c){add(typeof c==='string'?c:(c&&c.name));});}catch(_){}
      try{if(typeof staffList!=='undefined')staffList.forEach(function(s){add(s&&s.full_name);});}catch(_){}
      return out;
    }
    // Word lists accepted on top of the engine's own dictionary: clinic words,
    // general medical vocabulary, a large medical-terms list and the rest of the
    // British English dictionary (SCOWL). Each file is optional.
    const LISTS=['clinical-words.txt','medical-words.txt','medical-terms.txt','british-extra.txt'];
    // groups: where each list sits in the words, so auto-correct can tell an
    // everyday clinic word from a rare medical term.
    async function wordList(){
      const parts=await Promise.all(LISTS.map(function(f){
        return fetch(new URL('spell/'+f+'?v='+ASSET_VER,ASSET_BASE).href).then(function(r){return r.ok?r.text():'';}).catch(function(){return '';});
      }));
      let words=[];const groups=[];
      const addGroup=function(name,list){groups.push({name:name,start:words.length,end:words.length+list.length});words=words.concat(list);};
      parts.forEach(function(t,k){addGroup(LISTS[k],t.split(/\r?\n/).map(function(s){return s.trim();}).filter(function(s){return s&&s.charAt(0)!=='#';}));});
      addGroup('app',appWords());addGroup('mine',myWords());
      return {words:words,groups:groups};
    }
    function start(){
      if(readyP)return readyP;
      if(typeof Worker==='undefined'||typeof WebAssembly==='undefined'||typeof fetch==='undefined'){
        setState('unavailable');readyP=Promise.reject(new Error('unsupported'));readyP.catch(function(){});return readyP;
      }
      setState('loading');
      readyP=(async function(){
        const wl=await wordList(),words=wl.words;
        noteAccepted(words);
        worker=new Worker(new URL('spell/harper-worker.js?v='+ASSET_VER,ASSET_BASE).href,{type:'module'});
        await new Promise(function(resolve,reject){
          const timer=setTimeout(function(){reject(new Error('The spelling engine took too long to start.'));},120000);
          worker.onmessage=function(e){
            const d=e.data||{};
            if(d.type==='ready'){clearTimeout(timer);resolve();return;}
            if(d.id&&pending.has(d.id)){const p=pending.get(d.id);pending.delete(d.id);if(d.type==='lints')p.resolve(d.lints||[]);else if(d.type==='correct')p.resolve(d.fix||null);else p.reject(new Error(d.message||'check failed'));return;}
            if(d.type==='error'&&!d.id){clearTimeout(timer);reject(new Error(d.message||'engine error'));}
          };
          worker.onerror=function(e){clearTimeout(timer);reject(new Error((e&&e.message)||'The spelling engine could not start.'));};
          worker.postMessage({type:'init',words:words,groups:wl.groups});
        });
        if(queued.length){worker.postMessage({type:'words',words:queued.splice(0)});}
        setState('ready');
      })().catch(function(err){
        try{worker&&worker.terminate();}catch(_){}
        worker=null;setState('unavailable');
        pending.forEach(function(p){p.reject(err);});pending.clear();
        try{console.warn('Proofread: full spelling & grammar engine unavailable —',err&&err.message);}catch(_){}
        throw err;
      });
      readyP.catch(function(){});
      return readyP;
    }
    function lint(text){
      text=String(text||'');
      if(cache.has(text))return cache.get(text);
      const p=start().then(function(){
        return new Promise(function(resolve,reject){const id=++seq;pending.set(id,{resolve:resolve,reject:reject});worker.postMessage({type:'lint',id:id,text:text});});
      });
      cache.set(text,p);
      p.catch(function(){cache.delete(text);});
      if(cache.size>40)cache.delete(cache.keys().next().value);
      return p;
    }
    // Auto-correct: the one sure correction of a word, or null (never throws).
    function correct(word,context){
      if(state!=='ready'||!worker)return Promise.resolve(null);
      return new Promise(function(resolve){
        const id=++seq;pending.set(id,{resolve:resolve,reject:function(){resolve(null);}});
        worker.postMessage({type:'correct',id:id,word:word,context:context||[]});
      });
    }
    function addWords(list){
      list=(list||[]).map(String).filter(Boolean);if(!list.length)return;
      noteAccepted(list);cache.clear();
      if(state==='ready'&&worker)worker.postMessage({type:'words',words:list});else queued.push.apply(queued,list);
    }
    return {start:start,lint:lint,correct:correct,addWords:addWords,state:function(){return state;}};
  })();

  // American medical spellings → British ("hemorrhage" → "haemorrhage"), used to
  // offer the British word first when the engine does not know the American one.
  const US_UK=[
    [/^hemat/,'haemat'],[/^hemo(?!id)/,'haemo'],[/^hemor/,'haemor'],[/^hemang/,'haemang'],[/^hemol/,'haemol'],[/^hemop/,'haemop'],[/^hemos/,'haemos'],
    [/(hypo|hyper|an|poly|pan|micro|intra|peri|retro|endo|epi|neo|pseudo|non|post|pre|sub|para|hydro|pneumo|py|pyo|lipo|myo|hemi)hem(at|o|or|ang|ol|op|os)/,'$1haem$2'],
    [/([^aeiou ])emia$/,'$1aemia'],[/([^aeiou ])emias$/,'$1aemias'],[/([^aeiou ])emic$/,'$1aemic'],
    [/edem/,'oedem'],[/esophag/,'oesophag'],[/^estr(o|a|i|u)/,'oestr$1'],[/rrhea/,'rrhoea'],[/rrheic/,'rrhoeic'],[/rrhe(al)/,'rrhoe$1'],
    [/^fec(al|es|alith|aloma)/,'faec$1'],[/^cec(um|al|ostomy|opexy)/,'caec$1'],[/celiac/,'coeliac'],[/pedia/,'paedia'],[/orthoped/,'orthopaed'],
    [/gynec/,'gynaec'],[/anesth/,'anaesth'],[/^etiolog/,'aetiolog'],[/pnea$/,'pnoea'],[/pneic$/,'pnoeic'],[/ameb/,'amoeb'],[/maneuver/,'manoeuvre'],
    [/aluminum/,'aluminium'],[/tumor/,'tumour'],[/^color/,'colour'],[/behavior/,'behaviour'],[/odor(?!ant)/,'odour'],[/fiber/,'fibre'],
    [/([^aeiou])ter$/,'$1tre'],[/iz(e|es|ed|ing|ation|ations)$/,'is$1'],[/yz(e|es|ed|ing)$/,'ys$1'],[/ischem/,'ischaem'],[/leukem/,'leukaem'],[/septicem/,'septicaem']
  ];
  function usToUk(w){let s=String(w||'');US_UK.forEach(function(r){s=s.replace(r[0],r[1]);});return s;}
  // Harper's categories → the panel's (spelling = red, grammar = orange,
  // spacing/punctuation = blue, wording = panel only).
  const KIND_TYPE={Spelling:'spelling',Typo:'spelling',Punctuation:'mechanics',Formatting:'mechanics',
    Style:'style',Readability:'style',Redundancy:'style',Enhancement:'style',Regionalism:'style'};
  function engineType(kind){return KIND_TYPE[kind]||'grammar';}
  function tidyMessage(m){return String(m||'').replace(/`([^`]*)`/g,'“$1”');}
  // Spans of e-mail addresses and links — never checked.
  // Never checked: e-mail addresses, links, file paths (sql/add-x.sql), +ve / -ve
  // results and superscript ordinals.
  function skipZones(text){const z=[];const re=/\S+@\S+|https?:\/\/\S+|www\.\S+|[A-Za-z0-9_.-]+\/[A-Za-z0-9_\/.-]*[.-][A-Za-z0-9_\/.-]*|[+\-]ve\b|[\u02b0-\u02ff\u1d00-\u1dbf]+/gi;let m;while((m=re.exec(text)))z.push([m.index,m.index+m[0].length]);return z;}
  const BRITISH_T=new Set('spelt learnt burnt dreamt leapt spoilt spilt smelt knelt dwelt leant misspelt unlearnt'.split(' '));
  function sentenceStart(text,i){const before=text.slice(0,i).replace(/[ \t"'\u201C\u2018(\[]+$/,'');return !before||/[.!?:\n\u2022]$/.test(before);}
  function fromEngine(text,lints){
    const zones=skipZones(text),out=[];
    (lints||[]).forEach(function(l){
      const start=l.start,end=l.end;
      if(!(end>start)||end>text.length)return;
      if(zones.some(function(z){return start<z[1]&&end>z[0];}))return;
      const original=text.slice(start,end);
      const type=engineType(l.kind);
      if(/^[A-Za-z]$/.test(original)&&original!=='i')return;                  // a single letter (A–Z, "press B")
      if(type!=='spelling'&&/^[A-Z][a-z]/.test(original)&&!sentenceStart(text,start))return;   // a button or menu name
      if(l.kind==='Agreement'&&(BRITISH_T.has(original.toLowerCase())||PAST_TO_BASE[original.toLowerCase()]||/ed$/i.test(original)))return;   // a past form: she lent, he spelt
      if(original.toLowerCase()==='broke'&&/\b(was|were|is|are|am|be|been|go|went|gone)\s+$/i.test(text.slice(Math.max(0,start-8),start)))return;   // "was broke" (no money)   // British past forms: he spelt, she learnt
      if(type==='spelling'){
        const base=original.replace(/['\u2019]s$/i,'');                        // possessive of a known word: stoma's
        if(base!==original&&(accepted.has(base.toLowerCase())||/^[a-z]+$/i.test(base)&&base.length>2&&!/['\u2019]/.test(base)&&accepted.size<1000))return;
        if(/\d/.test(original))return;                                     // 2mg, 3x
        if(/^[A-Z]{2,}$/.test(original)||/[A-Z]/.test(original.slice(1)))return;   // NBM, SenSura
        if(/^[A-Z]/.test(original)&&!sentenceStart(text,start)&&!l.clinic)return;   // names / places mid-sentence (unless it is a slip of a clinic word: Volvsus)
        if(accepted.has(original.toLowerCase())&&original.toLowerCase()===original)return;
        if(original.toLowerCase()==='o'&&/^\s*['\u2019]?\s*clock/i.test(text.slice(end)))return;  // "3 o clock" — own rule below
      }else if((l.kind==='Capitalization'||l.kind==='WordChoice')&&acceptedExact.has(original.trim())){
        return;                                                             // "Mater Dei", surnames
      }
      const seen=new Set();const suggestions=[];
      let message=tidyMessage(l.message);
      if(type==='spelling'&&/^[a-z]/.test(original)){
        const uk=usToUk(original);
        if(uk!==original&&accepted.has(uk.toLowerCase())){suggestions.push(uk);seen.add(uk);message='British spelling: “'+uk+'”.';}
      }
      (l.suggestions||[]).forEach(function(s){
        const repl=s.kind===1?'':(s.kind===2?original+s.text:s.text);
        if(repl===original||seen.has(repl))return;seen.add(repl);suggestions.push(repl);
      });
      // "advice's" / "There's" for a word with no apostrophe is rarely meant.
      if(original.indexOf("'")<0&&original.indexOf('’')<0){
        const plain=suggestions.filter(function(s){return !/['\u2019]s$/i.test(s);});
        if(plain.length)suggestions.splice(0,suggestions.length,...plain);
      }
      // several engine rules can flag the same words: keep one
      if(out.some(function(o){return o.start===start&&o.end===end&&o.type===type;}))return;
      out.push({start:start,end:end,original:original,suggestion:suggestions[0],suggestions:suggestions,
        message:message,type:type,source:'engine',advice:!suggestions.length});
    });
    return out;
  }
  // Keep earlier engine results usable while the nurse types: issues before the
  // edit keep their place, issues after it move with the text, and anything in
  // the edited stretch waits for the next check (a few hundred ms later).
  function carry(deep,text){
    const a=deep.text,b=text;if(a===b)return deep.issues;
    const n=Math.min(a.length,b.length);let p=0;while(p<n&&a.charCodeAt(p)===b.charCodeAt(p))p++;
    let s=0;while(s<n-p&&a.charCodeAt(a.length-1-s)===b.charCodeAt(b.length-1-s))s++;
    const d=b.length-a.length,sufA=a.length-s,out=[];
    deep.issues.forEach(function(i){
      if(i.end<p)out.push(i);
      else if(i.start>sufA)out.push(Object.assign({},i,{start:i.start+d,end:i.end+d}));
    });
    return out;
  }
  const ignored=new Set();      // "Ignore" for this session (all editors)
  function sig(i){return i.advice&&i.type==='clarity'?(i.type+'|advice|'+i.message):(i.type+'|'+String(i.original||'').toLowerCase());}
  function overlaps(a,b){return a.start<b.end&&b.start<a.end;}
  function merge(rules,eng){
    const out=rules.map(function(r){const c=Object.assign({},r);if(!c.suggestions)c.suggestions=c.suggestion!=null?[c.suggestion]:[];return c;});
    eng.forEach(function(e){
      const k=out.findIndex(function(r){return r.type!=='clarity'&&!r.paragraph&&overlaps(r,e)&&(r.type===e.type||(r.type!=='style'&&e.type!=='style'));});
      if(k<0){out.push(e);return;}
      // A clinic rule's fix and explanation are written for notes, so it wins —
      // unless it only flagged a possible non-word and the engine has a real fix.
      if(out[k].advice&&!e.advice)out[k]=e;
    });
    out.sort(function(a,b){return a.start-b.start||a.end-b.end;});
    return out;
  }
  function issuesFor(ed,text){
    let eng=[];
    const deep=ed&&ed._pfDeep;
    if(deep)eng=carry(deep,text).filter(function(i){return text.slice(i.start,i.end)===i.original;});
    let list=merge(check(text),eng).filter(function(i){
      if(ignored.has(sig(i)))return false;
      if(i.type==='spelling'&&myDict.has(String(i.original||'').toLowerCase()))return false;   // "Add to dictionary"
      return true;
    });
    if(ignoredSentences.size){
      const kept=splitSentences(text).filter(function(x){return ignoredSentences.has(x.text);});
      if(kept.length)list=list.filter(function(i){return !kept.some(function(x){return i.start>=x.start&&i.start<x.end;});});
    }
    return list;
  }

  // ---- Suggested rewrite of a whole sentence ------------------------------------
  // Applies the sure fixes a round at a time (clinic rules + engine) and checks
  // again after each round, so "First review post operiteve in clinic today."
  // becomes "First post-operative review in clinic today." A spelling the engine
  // is only guessing at is left as written and listed for the nurse instead.
  const ignoredSentences=new Set();   // "Keep mine" (this session)
  let prefsVer=0;                     // changes when the nurse ignores a fix or adds a word
  const rewriteCache=new Map();
  function sureFix(i){
    if(i.advice||i.paragraph||i.type==='clarity'||!i.suggestions||!i.suggestions.length)return false;
    if(ignored.has(sig(i)))return false;
    if(i.type==='spelling'&&myDict.has(String(i.original||'').toLowerCase()))return false;
    if(i.source==='engine'&&i.type==='spelling'&&/this way/i.test(i.message||'')&&i.suggestions.length>1)return false;   // only a guess
    return true;
  }
  async function lintSentence(text,useEngine){
    let eng=[];
    if(useEngine){try{eng=fromEngine(text,await Engine.lint(text));}catch(_){}}
    return merge(check(text),eng);
  }
  // A sentence of 28+ words is split at the "and / ; / but" nearest the middle.
  function splitLong(t){
    if(((t.match(/\S+/g)||[]).length)<28)return null;
    const re=/(,\s*and|;|,\s*but|,\s*so|\s+and)\s+(?=[A-Za-z])/g;let m,best=null;const mid=t.length/2;
    while((m=re.exec(t))){
      const left=t.slice(0,m.index),right=t.slice(m.index+m[0].length);
      if((left.match(/\S+/g)||[]).length<8||(right.match(/\S+/g)||[]).length<8)continue;
      if(!best||Math.abs(m.index-mid)<Math.abs(best.index-mid))best={index:m.index,len:m[0].length,joint:m[1]};
    }
    if(!best)return null;
    const left=t.slice(0,best.index).replace(/[,;\s]+$/,'');
    let right=t.slice(best.index+best.len);
    const lead=/but/i.test(best.joint)?'However, ':(/so/i.test(best.joint)?'Therefore, ':'');
    right=lead?lead+right:right.charAt(0).toUpperCase()+right.slice(1);
    return left+'. '+right;
  }
  async function rewriteSentence(sentence,useEngine){
    let cur=sentence;const later=[];
    for(let round=0;round<5;round++){
      const fixes=(await lintSentence(cur,useEngine)).filter(sureFix);
      if(!fixes.length)break;
      const chosen=[];
      fixes.slice().sort(function(a,b){return (b.end-b.start)-(a.end-a.start)||a.start-b.start;})
        .forEach(function(i){if(!chosen.some(function(c){return overlaps(c,i)||(c.start===i.start&&c.end===i.end);}))chosen.push(i);});
      chosen.sort(function(a,b){return b.start-a.start;});
      let next=cur;
      chosen.forEach(function(i){next=next.slice(0,i.start)+i.suggestions[0]+next.slice(i.end);});
      // fixes that only show up once the first ones are made are explained too
      if(round>0)chosen.slice().reverse().forEach(function(i){later.push({original:i.original,suggestion:i.suggestions[0],message:i.message,type:i.type});});
      if(next===cur)break;
      cur=next;
    }
    const split=splitLong(cur);
    return {text:split||cur,split:!!split,later:later};
  }
  function rwKey(t){return (Engine.state()==='ready'?'E':'R')+prefsVer+'|'+t;}
  function getRewrite(t){const v=rewriteCache.get(rwKey(t));return v&&typeof v.then!=='function'?v:null;}
  function requestRewrite(t,cb){
    const k=rwKey(t),v=rewriteCache.get(k);
    if(v){if(typeof v.then==='function')v.then(cb);else cb(v);return;}
    const p=rewriteSentence(t,Engine.state()==='ready').then(function(r){rewriteCache.set(k,r);return r;},function(){const r={text:t,split:false};rewriteCache.set(k,r);return r;});
    rewriteCache.set(k,p);
    if(rewriteCache.size>300)rewriteCache.delete(rewriteCache.keys().next().value);
    p.then(cb);
  }
  // Word-level difference between the sentence and its rewrite.
  function tokens(t){return t.match(/[A-Za-z0-9\u00C0-\u017E'\u2019]+|\s+|[^\sA-Za-z0-9\u00C0-\u017E'\u2019]/g)||[];}
  function diffOps(a,b){
    const A=tokens(a),B=tokens(b),n=A.length,m=B.length;
    const L=[];for(let i=0;i<=n;i++)L.push(new Uint16Array(m+1));
    for(let i=n-1;i>=0;i--)for(let j=m-1;j>=0;j--)L[i][j]=A[i]===B[j]?L[i+1][j+1]+1:Math.max(L[i+1][j],L[i][j+1]);
    const ops=[];let i=0,j=0;
    while(i<n&&j<m){if(A[i]===B[j]){ops.push({t:'=',a:A[i]});i++;j++;}else if(L[i+1][j]>=L[i][j+1]){ops.push({t:'-',a:A[i]});i++;}else{ops.push({t:'+',b:B[j]});j++;}}
    while(i<n)ops.push({t:'-',a:A[i++]});
    while(j<m)ops.push({t:'+',b:B[j++]});
    return ops;
  }
  function hunks(a,b){
    const out=[];let pos=0,cur=null;
    diffOps(a,b).forEach(function(o){
      if(o.t==='='){if(cur){out.push(cur);cur=null;}pos+=o.a.length;return;}
      if(!cur)cur={start:pos,end:pos,repl:''};
      if(o.t==='-'){pos+=o.a.length;cur.end=pos;}else cur.repl+=o.b;
    });
    if(cur)out.push(cur);
    // a pure insertion takes the next (or previous) unchanged piece with it, so
    // there is always some text to replace
    return out.map(function(h){
      if(h.end>h.start)return h;
      const after=/^(\s+|[A-Za-z0-9\u00C0-\u017E'\u2019]+|[^\s])/.exec(a.slice(h.start));
      if(after)return {start:h.start,end:h.start+after[0].length,repl:h.repl+after[0]};
      const before=/(\s+|[A-Za-z0-9\u00C0-\u017E'\u2019]+|[^\s])$/.exec(a.slice(0,h.start));
      if(before)return {start:h.start-before[0].length,end:h.start,repl:before[0]+h.repl};
      return h;
    });
  }
  // Put the rewrite into the note, changing only the words that differ (so bold,
  // colour and the rest of the note are kept).
  function useSentence(editor,start,original,next){
    const text=textOf(editor);
    if(text.slice(start,start+original.length)!==original){const k=text.indexOf(original);if(k<0)return false;start=k;}
    const hs=hunks(original,next);
    for(let x=hs.length-1;x>=0;x--){const h=hs[x];fixIn(editor,start+h.start,start+h.end,h.repl);}
    return true;
  }
  function rewriteMarkup(a,b){
    return diffOps(a,b).map(function(o){
      if(o.t==='=')return esc(o.a);
      if(o.t==='+')return /^\s+$/.test(o.b)?o.b:'<b style="color:#166534;background:#dcfce7;border-radius:3px;padding:0 1px;">'+esc(o.b)+'</b>';
      return '';
    }).join('');
  }
  // Run the engine on an editor's text (debounced) and repaint when it answers.
  function scheduleDeep(ed,delay){
    if(Engine.state()==='unavailable')return;
    clearTimeout(ed._pfDeepTimer);
    ed._pfDeepTimer=setTimeout(function(){runDeep(ed);},delay==null?450:delay);
  }
  function runDeep(ed){
    if(!ed.isConnected&&!(panel&&panel._editor===ed))return;
    const text=textOf(ed);
    if(ed._pfDeep&&ed._pfDeep.text===text)return;
    if(ed._pfBusy===text)return;
    ed._pfBusy=text;
    Engine.lint(text).then(function(lints){
      ed._pfDeep={text:text,issues:fromEngine(text,lints)};
    }).catch(function(){}).then(function(){
      if(ed._pfBusy===text)ed._pfBusy=null;
      paint();
      if(panel&&panel.style.display!=='none'&&panel._editor===ed)render();
    });
  }

  // ---- The review panel (an overlay; the visit modal stays open beneath) ------
  const TYPE_LABEL={spelling:'Spelling',grammar:'Grammar',mechanics:'Spacing',style:'Wording',clarity:'Clarity'};
  const TYPE_COLOUR={spelling:'#b91c1c',grammar:'#9a3412',mechanics:'#1d4ed8',style:'#7c3aed',clarity:'#0f766e'};
  const SAFE=new Set(['spelling','grammar','mechanics']);  // "Apply all" leaves wording to the nurse
  let panel=null;
  function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
  // "Apply all" takes only the sure fixes: the clinic's own word list and the
  // spacing / capital-letter rules. Dictionary suggestions are chosen one by one,
  // because a clinical word the dictionary does not know must never be swapped.
  function isSure(i){return SAFE.has(i.type)&&!i.advice&&i.source!=='engine';}

  function ensurePanel(){
    if(panel)return panel;
    panel=document.createElement('div');
    panel.className='pf-panel';
    panel.style.cssText='position:fixed;right:16px;bottom:16px;width:430px;max-width:calc(100vw - 32px);max-height:75vh;z-index:2147483000;'
      +'background:#fff;border:1px solid #cbd5e1;border-radius:14px;box-shadow:0 12px 40px rgba(15,23,42,.28);display:none;flex-direction:column;'
      +'font-family:inherit;color:#0f172a;overflow:hidden;';
    document.body.appendChild(panel);
    return panel;
  }
  function engineNote(ed,text){
    const st=Engine.state();
    if(st==='unavailable')return 'Basic check only — the full spelling &amp; grammar checker could not start on this computer.';
    if(st==='idle'||st==='loading')return '⏳ Loading the full spelling &amp; grammar checker (first time only)…';
    if(!ed._pfDeep||ed._pfDeep.text!==text)return '⏳ Checking spelling &amp; grammar…';
    return '';
  }
  function suggestionButtons(i,idx){
    return (i.suggestions||[]).slice(0,4).map(function(s,k){
      const label=s===''?'Remove':(/^\s+$/.test(s)?'one space':esc(s));
      return '<button type="button" data-pf-apply="'+idx+'" data-pf-sug="'+k+'" style="border:none;background:#0d7377;color:#fff;font-weight:700;font-size:12px;border-radius:7px;padding:5px 10px;cursor:pointer;">'+(k===0?'Apply: ':'')+label+'</button>';
    }).join('');
  }
  // Sentences with something to fix, each with its problems and a suggested rewrite.
  function sentenceGroups(text,issues){
    const sents=splitSentences(text),groups=[],general=[];
    issues.forEach(function(i){
      if(i.paragraph){general.push(i);return;}
      const s=sents.find(function(x){return i.start>=x.start&&i.start<x.end;});
      if(!s){general.push(i);return;}
      let g=groups.find(function(x){return x.s===s;});
      if(!g){g={s:s,issues:[]};groups.push(g);}
      g.issues.push(i);
    });
    groups.sort(function(a,b){return a.s.start-b.s.start;});
    return {groups:groups,general:general};
  }
  function markSentence(s,issues){
    const spans=issues.filter(function(i){return !i.paragraph&&i.type!=='clarity'&&i.end>i.start;})
      .map(function(i){return {a:Math.max(0,i.start-s.start),b:Math.min(s.text.length,i.end-s.start),type:i.type};})
      .sort(function(x,y){return x.a-y.a||(y.b-y.a)-(x.b-x.a);});
    let out='',pos=0;
    spans.forEach(function(sp){
      if(sp.a<pos)return;
      out+=esc(s.text.slice(pos,sp.a));
      const col=sp.type==='spelling'?'#dc2626':sp.type==='grammar'?'#d97706':sp.type==='mechanics'?'#2563eb':'#7c3aed';
      out+='<span style="text-decoration:'+col+' wavy underline;text-decoration-skip-ink:none;">'+esc(s.text.slice(sp.a,sp.b))+'</span>';
      pos=sp.b;
    });
    return out+esc(s.text.slice(pos));
  }
  const BTN='border:1px solid #cbd5e1;background:#fff;color:#475569;font-weight:600;font-size:12px;border-radius:7px;padding:4px 10px;cursor:pointer;';
  const BTN_GO='border:none;background:#0d7377;color:#fff;font-weight:700;font-size:12.5px;border-radius:7px;padding:6px 12px;cursor:pointer;';
  function issueRow(i,idx){
    const col=TYPE_COLOUR[i.type]||'#334155',label=esc(TYPE_LABEL[i.type]||i.type);
    const head='<span style="font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.4px;color:'+col+';">';
    if(i.advice){
      const isClar=i.type==='clarity';
      return '<li style="margin:7px 0;list-style:none;">'+head+(isClar?'💡 ':'✎ ')+label+'</span> '
        +'<span style="font-size:12.5px;color:#334155;">'+(isClar||!i.original?'':'“'+esc(i.original)+'” — ')+esc(i.message)+'</span>'
        +'<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px;"><button type="button" data-pf-ignore="'+idx+'" style="'+BTN+'">Dismiss</button>'
        +(i.type==='spelling'&&i.original?'<button type="button" data-pf-addword="'+idx+'" style="'+BTN+'color:#0f766e;font-weight:700;">Add to dictionary</button>':'')+'</div></li>';
    }
    const sug=i.suggestions[0];
    return '<li style="margin:7px 0;list-style:none;">'+head+label+(i.type==='style'?' · optional':'')+'</span> '
      +'<span style="font-size:12.5px;"><span style="text-decoration:line-through;color:#b91c1c;">'+esc(i.original)+'</span> → <b style="color:#166534;">'+(sug===''?'<i>remove</i>':esc(sug))+'</b></span>'
      +'<div style="font-size:12px;color:#475569;margin:2px 0 4px;">'+esc(i.message)+'</div>'
      +'<div style="display:flex;gap:6px;flex-wrap:wrap;">'+suggestionButtons(i,idx)
      +'<button type="button" data-pf-ignore="'+idx+'" style="'+BTN+'">Ignore</button>'
      +(i.type==='spelling'?'<button type="button" data-pf-addword="'+idx+'" style="'+BTN+'color:#0f766e;font-weight:700;">Add to dictionary</button>':'')
      +'</div></li>';
  }
  let renderTimer=null;
  function scheduleRender(){clearTimeout(renderTimer);renderTimer=setTimeout(function(){if(panel&&panel.style.display!=='none')render();},60);}
  function render(){
    const editor=panel._editor;if(!editor)return;
    const text=textOf(editor);
    const issues=issuesFor(editor,text);
    scheduleDeep(editor,0);
    panel._issues=issues;
    const sg=sentenceGroups(text,issues);
    panel._groups=sg.groups;
    const safeCount=issues.filter(isSure).length;
    const note=engineNote(editor,text);
    const toFix=sg.groups.filter(function(g){return g.issues.some(function(i){return i.type!=='style'&&i.type!=='clarity';});}).length;
    let rows='';
    if(!issues.length){
      rows='<div style="padding:22px 16px;text-align:center;color:#15803d;font-weight:700;">'+(note?'No issues found so far.':'✓ No issues found — the text reads well.')+'</div>';
    }else{
      sg.groups.forEach(function(g,gi){
        const optional=g.issues.every(function(i){return i.type==='style'||i.type==='clarity';});
        const rw=getRewrite(g.s.text);
        if(!rw)requestRewrite(g.s.text,scheduleRender);
        let sugHtml;
        if(!rw)sugHtml='<div style="font-size:12.5px;color:#64748b;">⏳ Working out a better sentence…</div>';
        else if(rw.text===g.s.text)sugHtml='<div style="font-size:12.5px;color:#64748b;">No sure rewrite for this one — see the points below and reword it yourself.</div>';
        else sugHtml='<div style="font-size:13.5px;line-height:1.55;color:#0f172a;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:7px 9px;">'+rewriteMarkup(g.s.text,rw.text)+'</div>'
          +(rw.split?'<div style="font-size:11.5px;color:#0f766e;margin-top:4px;">💡 The long sentence is split into two to read more clearly.</div>':'')
          +'<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;"><button type="button" data-pf-usesent="'+gi+'" style="'+BTN_GO+'">✓ Use this sentence</button><button type="button" data-pf-keepsent="'+gi+'" style="'+BTN+'">Keep mine</button></div>';
        rows+='<div class="pf-card" style="padding:11px 12px;border-top:1px solid #eef2f7;'+(optional?'background:#faf5ff;':'')+'">'
          +'<div style="font-size:10.5px;font-weight:800;text-transform:uppercase;letter-spacing:.4px;color:'+(optional?'#7c3aed':'#334155')+';margin-bottom:4px;">Sentence '+(gi+1)+(optional?' · optional wording':'')+'</div>'
          +'<div style="font-size:13px;line-height:1.55;color:#334155;margin-bottom:7px;">'+markSentence(g.s,g.issues)+'</div>'
          +'<div style="font-size:10.5px;font-weight:800;text-transform:uppercase;letter-spacing:.4px;color:#166534;margin-bottom:3px;">Suggested rewrite</div>'
          +sugHtml
          +'<details style="margin-top:7px;"'+(g.issues.length<=3?' open':'')+'><summary style="cursor:pointer;font-size:12px;font-weight:700;color:#475569;">Why — '+(g.issues.length+(rw&&rw.later?rw.later.length:0))+' point'+((g.issues.length+(rw&&rw.later?rw.later.length:0))===1?'':'s')+'</summary><ul style="margin:2px 0 0;padding:0;">'
          +g.issues.map(function(i){return issueRow(i,issues.indexOf(i));}).join('')
          +(rw&&rw.later&&rw.later.length?rw.later.map(function(c){return '<li style="margin:7px 0;list-style:none;"><span style="font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.4px;color:'+(TYPE_COLOUR[c.type]||'#334155')+';">Then · '+esc(TYPE_LABEL[c.type]||c.type)+'</span> <span style="font-size:12.5px;"><span style="text-decoration:line-through;color:#b91c1c;">'+esc(c.original)+'</span> → <b style="color:#166534;">'+(c.suggestion===''?'<i>remove</i>':esc(c.suggestion))+'</b></span><div style="font-size:12px;color:#475569;margin-top:2px;">'+esc(c.message)+'</div></li>';}).join(''):'')
          +'</ul></details>'
          +'</div>';
      });
      sg.general.forEach(function(i){
        rows+='<div class="pf-card" style="padding:10px 12px;border-top:1px solid #eef2f7;background:#f0fdfa;"><ul style="margin:0;padding:0;">'+issueRow(i,issues.indexOf(i))+'</ul></div>';
      });
    }
    panel.innerHTML=
      '<div style="display:flex;align-items:center;gap:8px;padding:12px 14px;background:#0f766e;color:#fff;">'
        +'<span style="font-weight:800;font-size:14px;">✓ Proofread</span>'
        +'<span style="font-size:12px;opacity:.9;">'+(toFix?toFix+' sentence'+(toFix===1?'':'s')+' to fix':(issues.length?'wording tips only':'all clear'))+'</span>'
        +'<button type="button" data-pf-close="1" aria-label="Close" style="margin-left:auto;border:none;background:rgba(255,255,255,.18);color:#fff;font-weight:800;font-size:15px;border-radius:7px;width:28px;height:28px;cursor:pointer;">✕</button>'
      +'</div>'
      +(note?'<div class="pf-engine-note" style="padding:7px 12px;font-size:11.5px;color:#92400e;background:#fffbeb;border-bottom:1px solid #fde68a;">'+note+'</div>':'')
      +(issues.length?'<div style="padding:8px 12px;font-size:11px;color:#64748b;border-bottom:1px solid #eef2f7;line-height:1.4;">Each sentence with a mistake has a <b>suggested rewrite</b> (changes in green) and <b>why</b>. Nothing changes until you press a button. Tip: <b>right-click</b> an underlined word in the note for quick fixes. Runs offline; no note text leaves this app.</div>':'')
      +'<div class="pf-list" style="overflow:auto;flex:1;">'+rows+'</div>'
      +(safeCount?'<div style="padding:10px 12px;border-top:1px solid #eef2f7;background:#f8fafc;"><button type="button" data-pf-applyall="1" title="Clinic rules only (word list, grammar, spacing, capitals) — check each dictionary suggestion and optional wording yourself" style="width:100%;border:none;background:#1a2e4a;color:#fff;font-weight:800;font-size:13px;border-radius:8px;padding:9px;cursor:pointer;">Apply all sure fixes ('+safeCount+')</button></div>':'');
  }

  function open(editor){
    if(!editor){alert('Open a clinical review note first, then press Proofread.');return;}
    ensurePanel();
    panel._editor=editor;
    Engine.start();
    render();
    panel.style.display='flex';
  }
  function close(){if(panel)panel.style.display='none';}

  function addToDictionary(word){
    word=String(word||'').trim();if(!word)return;
    saveMyWord(word);Engine.addWords([word]);prefsVer++;
    liveEditors.forEach(function(ed){ed._pfDeep=null;});
    if(panel&&panel._editor)panel._editor._pfDeep=null;
    paint();
  }
  // Re-find an issue in the current text (it may have moved slightly) and fix it.
  function applyAt(editor,issue,repl){
    const text=textOf(editor);
    let s=issue.start;
    if(text.slice(s,s+issue.original.length)!==issue.original){
      let best=-1;const from=Math.max(0,issue.start-40);
      let k=text.indexOf(issue.original,from);
      while(k>=0&&k<=issue.start+40){if(best<0||Math.abs(k-issue.start)<Math.abs(best-issue.start))best=k;k=text.indexOf(issue.original,k+1);}
      if(best<0)return false;s=best;
    }
    return fixIn(editor,s,s+issue.original.length,repl);
  }

  // delegated clicks on the panel
  document.addEventListener('click',function(e){
    if(!panel||panel.style.display==='none')return;
    const t=e.target.closest&&e.target.closest('[data-pf-close],[data-pf-apply],[data-pf-ignore],[data-pf-applyall],[data-pf-addword],[data-pf-usesent],[data-pf-keepsent]');
    if(!t||!panel.contains(t))return;
    if(t.hasAttribute('data-pf-close')){close();return;}
    const issues=panel._issues||[];
    if(t.hasAttribute('data-pf-apply')){
      const i=issues[Number(t.getAttribute('data-pf-apply'))];
      const k=Number(t.getAttribute('data-pf-sug')||0);
      if(i&&i.suggestions&&i.suggestions[k]!=null){applyAt(panel._editor,i,i.suggestions[k]);}
      render();
      return;
    }
    if(t.hasAttribute('data-pf-ignore')){
      const i=issues[Number(t.getAttribute('data-pf-ignore'))];
      if(i){ignored.add(sig(i));prefsVer++;paint();render();}
      return;
    }
    if(t.hasAttribute('data-pf-usesent')){
      const g=(panel._groups||[])[Number(t.getAttribute('data-pf-usesent'))];
      const rw=g&&getRewrite(g.s.text);
      if(g&&rw&&rw.text!==g.s.text)useSentence(panel._editor,g.s.start,g.s.text,rw.text);
      paint();render();
      return;
    }
    if(t.hasAttribute('data-pf-keepsent')){
      const g=(panel._groups||[])[Number(t.getAttribute('data-pf-keepsent'))];
      if(g){ignoredSentences.add(g.s.text);prefsVer++;}
      paint();render();
      return;
    }
    if(t.hasAttribute('data-pf-addword')){
      const i=issues[Number(t.getAttribute('data-pf-addword'))];
      if(i){addToDictionary(i.original);render();}
      return;
    }
    if(t.hasAttribute('data-pf-applyall')){applyAllSafe();return;}
  });

  function applyAllSafe(){
    const editor=panel._editor;if(!editor)return;let guard=0;
    while(guard++<800){
      const issues=check(textOf(editor)).filter(function(i){return SAFE.has(i.type)&&!i.advice&&!ignored.has(sig(i));});
      let did=false;
      for(let k=0;k<issues.length;k++){const it=issues[k];if(fixIn(editor,it.start,it.end,it.suggestion)){did=true;break;}}
      if(!did)break;
    }
    render();
  }

  // ---- Live underlining as you type (CSS Custom Highlight API) ----------------
  // Draws a wavy underline under spelling / grammar / spacing issues over the real
  // text — no DOM or caret changes, so typing is never disturbed. Where the API is
  // unsupported it does nothing (the ✓ Proofread button still works).
  const LIVE_TYPES=['spelling','grammar','mechanics'];   // wording (style) stays button-only
  const liveEditors=new Set();
  let liveTimer=null,styleInjected=false;
  function supportsHighlight(){return typeof CSS!=='undefined'&&CSS.highlights&&typeof Highlight!=='undefined'&&typeof Range!=='undefined';}
  function injectStyle(){
    if(styleInjected||!document.head)return;styleInjected=true;
    const st=document.createElement('style');
    st.textContent='::highlight(pf-spelling){text-decoration:red wavy underline;text-decoration-skip-ink:none;}'
      +'::highlight(pf-grammar){text-decoration:#d97706 wavy underline;text-decoration-skip-ink:none;}'
      +'::highlight(pf-mechanics){text-decoration:#2563eb wavy underline;text-decoration-skip-ink:none;}'
      +'.pf-badge{display:inline-block;margin-left:6px;min-width:18px;padding:0 5px;border-radius:9px;font-size:11px;font-weight:800;line-height:18px;text-align:center;color:#fff;background:#dc2626;vertical-align:middle;}'
      +'.pf-badge.pf-ok{background:#16a34a;}.pf-badge.pf-wait{background:#94a3b8;}'
      +'.pf-mirror .pf-u{text-decoration-line:underline;text-decoration-style:wavy;text-decoration-skip-ink:none;}'
      +'.pf-mirror .pf-u-spelling{text-decoration-color:#dc2626;}.pf-mirror .pf-u-grammar{text-decoration-color:#d97706;}.pf-mirror .pf-u-mechanics{text-decoration-color:#2563eb;}'
      +'.pf-bar{margin:6px 0 4px;padding:7px 10px;border:1px solid #e2e8f0;border-left:3px solid #0d7377;border-radius:8px;background:#f8fafc;font-size:12.5px;line-height:1.45;color:#0f172a;max-height:260px;overflow:auto;text-align:left;font-weight:400;}'
      +'.pf-bar-head{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;color:#334155;}.pf-bar-head.pf-ok{color:#15803d;font-weight:600;}'
      +'.pf-bar .pf-sp{flex:1;}.pf-bar-item{padding:6px 0 3px;border-top:1px solid #e9eef5;margin-top:6px;}'
      +'.pf-bar-sent{font-size:13px;color:#0f172a;}.pf-bar-row{display:flex;gap:8px;align-items:baseline;margin-top:3px;flex-wrap:wrap;}'
      +'.pf-bar-why{color:#64748b;font-size:12px;}.pf-bar-more{color:#64748b;font-size:12px;margin-top:4px;}'
      +'.pf-bar .pf-go{border:none;background:#0d7377;color:#fff;font-weight:700;font-size:12px;border-radius:6px;padding:3px 10px;cursor:pointer;}'
      +'.pf-bar .pf-link{border:none;background:none;color:#0f766e;font-weight:700;font-size:12px;cursor:pointer;padding:0 2px;text-decoration:underline;}'
      +'.pf-bar .pf-auto{color:#64748b;font-weight:600;}'
      +'.pf-toast{margin-top:5px;padding:4px 8px;background:#ecfdf5;border-radius:6px;color:#065f46;font-size:12px;}'
      +'::highlight(pf-autofix){background-color:rgba(16,185,129,.22);}'
      +'@media print{.pf-bar,.pf-mirror,.pf-menu,.pf-panel{display:none!important;}}';
    document.head.appendChild(st);
  }
  function ensureHighlights(){
    if(!supportsHighlight())return false;
    LIVE_TYPES.forEach(function(t){if(!CSS.highlights.has('pf-'+t))CSS.highlights.set('pf-'+t,new Highlight());});
    return true;
  }
  function updateBadge(ed,issues){
    const b=ed._pfButton;if(!b||!b.isConnected)return;
    let badge=b.querySelector('.pf-badge');
    if(!badge){badge=document.createElement('span');badge.className='pf-badge';badge.setAttribute('aria-hidden','true');b.appendChild(badge);}
    const n=issues.filter(function(i){return LIVE_TYPES.indexOf(i.type)>=0;}).length;
    const st=Engine.state();
    const waiting=st==='loading'||st==='idle';
    badge.textContent=n?String(n):(waiting?'…':'✓');
    badge.className='pf-badge'+(n?'':(waiting?' pf-wait':' pf-ok'));
    b.title=(n?n+' spelling / grammar issue'+(n===1?'':'s')+' — press to review (or right-click an underlined word)':(waiting?'Loading the spelling & grammar checker…':'No spelling or grammar issues found'))
      +(st==='unavailable'?' · basic check only on this computer':'');
  }
  // Use our own checker instead of the browser's (which flags "stoma", "peristomal"…)
  // once ours is running; the browser's stays on as the fallback.
  function syncNativeSpellcheck(ed){
    if(Engine.state()==='ready'&&(isTA(ed)||supportsHighlight()))ed.setAttribute('spellcheck','false');
    else if(ed.dataset.pfSpell)ed.setAttribute('spellcheck',ed.dataset.pfSpell);
  }
  function paint(){
    const live=ensureHighlights();
    const byType={spelling:[],grammar:[],mechanics:[]};
    Array.from(liveEditors).forEach(function(ed){
      if(!ed.isConnected){liveEditors.delete(ed);if(ed._pfBar)ed._pfBar.remove();if(ed._pfMirror)ed._pfMirror.remove();return;}
      if(isTA(ed)){
        const tt=textOf(ed);
        const tis=issuesFor(ed,tt);
        ed._pfIssues={text:tt,issues:tis};
        renderMirror(ed,tis);
        updateBadge(ed,tis);
        renderBar(ed,tt,tis);
        if(!ed._pfDeep||ed._pfDeep.text!==tt)scheduleDeep(ed);
        return;
      }
      const model=buildModel(ed);
      const issues=issuesFor(ed,model.text);
      ed._pfIssues={text:model.text,issues:issues};
      renderBar(ed,model.text,issues);
      if(live)issues.forEach(function(i){
        if(!byType[i.type])return;                       // skip wording etc.
        const a=model.map[i.start],b=model.map[i.end-1];
        if(!a||!a.node||!b||!b.node)return;
        try{const r=document.createRange();r.setStart(a.node,a.off);r.setEnd(b.node,b.off+1);byType[i.type].push(r);}catch(_){}
      });
      updateBadge(ed,issues);
      if(!ed._pfDeep||ed._pfDeep.text!==model.text)scheduleDeep(ed);
    });
    if(live)LIVE_TYPES.forEach(function(t){const h=CSS.highlights.get('pf-'+t);if(h){h.clear();byType[t].forEach(function(r){h.add(r);});}});
  }
  const rebuildHighlights=paint;
  function refreshLive(){clearTimeout(liveTimer);liveTimer=setTimeout(paint,200);closeMenu();}
  function live(editor,opts){
    if(!editor)return;
    injectStyle();
    if(opts&&opts.button)editor._pfButton=opts.button;
    if(!editor.dataset.pfLive){
      editor.dataset.pfLive='1';
      if(!editor.dataset.pfSpell)editor.dataset.pfSpell=editor.getAttribute('spellcheck')||'true';
      editor.addEventListener('beforeinput',onAutoBefore);
      editor.addEventListener('input',onAutoInput);
      editor.addEventListener('input',refreshLive);
      editor.addEventListener('blur',refreshLive);
      editor.addEventListener('contextmenu',onContextMenu);
      liveEditors.add(editor);
    }
    if(isTA(editor)||editor.isContentEditable||editor.getAttribute('contenteditable')==='true')Engine.start();
    syncNativeSpellcheck(editor);
    paint();
  }
  document.addEventListener('proofread-engine',function(){
    liveEditors.forEach(syncNativeSpellcheck);
    paint();
    if(panel&&panel.style.display!=='none')render();
  });

  // ---- Right-click an underlined word for suggestions --------------------------
  let menu=null;
  function closeMenu(){if(menu){menu.remove();menu=null;}}
  function caretAt(x,y){
    try{
      if(document.caretPositionFromPoint){const p=document.caretPositionFromPoint(x,y);if(p)return {node:p.offsetNode,off:p.offset};}
      if(document.caretRangeFromPoint){const r=document.caretRangeFromPoint(x,y);if(r)return {node:r.startContainer,off:r.startOffset};}
    }catch(_){}
    return null;
  }
  function offsetOf(model,node,off){
    let last=-1;
    for(let i=0;i<model.map.length;i++){
      const m=model.map[i];
      if(m.node===node){if(m.off===off)return i;last=i;}
    }
    return last>=0&&node.nodeType===3&&off>=node.nodeValue.length?last+1:-1;
  }
  function onContextMenu(e){
    const ed=e.currentTarget;
    let idx=-1,text='';
    if(isTA(ed)){text=textOf(ed);idx=taOffsetAt(ed,e.clientX,e.clientY);}
    else{
      const pos=caretAt(e.clientX,e.clientY);if(!pos)return;
      const model=buildModel(ed);text=model.text;
      idx=offsetOf(model,pos.node,pos.off);
    }
    if(idx<0)return;
    const issues=(ed._pfIssues&&ed._pfIssues.text===text?ed._pfIssues.issues:issuesFor(ed,text))
      .filter(function(i){return LIVE_TYPES.indexOf(i.type)>=0&&!i.paragraph&&idx>=i.start&&idx<=i.end;});
    if(!issues.length)return;
    issues.sort(function(a,b){return (a.end-a.start)-(b.end-b.start);});
    e.preventDefault();
    showMenu(ed,issues[0],e.clientX,e.clientY);
  }
  function showMenu(ed,i,x,y){
    closeMenu();
    menu=document.createElement('div');
    menu.className='pf-menu';
    menu.setAttribute('role','menu');
    menu.style.cssText='position:fixed;z-index:2147483001;min-width:220px;max-width:340px;background:#fff;border:1px solid #cbd5e1;border-radius:10px;'
      +'box-shadow:0 10px 30px rgba(15,23,42,.25);padding:8px;font-family:inherit;font-size:13px;color:#0f172a;';
    const sugs=(i.suggestions||[]).slice(0,5);
    menu.innerHTML='<div style="font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.4px;color:'+(TYPE_COLOUR[i.type]||'#334155')+';margin:0 2px 3px;">'+esc(TYPE_LABEL[i.type]||i.type)+'</div>'
      +'<div style="font-size:12px;color:#475569;margin:0 2px 6px;line-height:1.4;">'+esc(i.message)+'</div>'
      +(sugs.length?sugs.map(function(s,k){return '<button type="button" role="menuitem" data-pf-menu-sug="'+k+'" style="display:block;width:100%;text-align:left;border:none;background:'+(k===0?'#ecfdf5':'#fff')+';color:#065f46;font-weight:700;font-size:13px;border-radius:6px;padding:6px 8px;cursor:pointer;">'+(s===''?'<i>Remove</i>':esc(s))+'</button>';}).join(''):'<div style="font-size:12px;color:#64748b;margin:0 2px 6px;">No suggestion — reword it yourself.</div>')
      +'<div class="pf-menu-sent" style="display:none;margin-top:6px;border-top:1px solid #eef2f7;padding-top:6px;"></div>'
      +'<div style="display:flex;gap:6px;margin-top:6px;border-top:1px solid #eef2f7;padding-top:6px;">'
        +'<button type="button" role="menuitem" data-pf-menu-ignore="1" style="flex:1;border:1px solid #cbd5e1;background:#fff;color:#475569;font-weight:600;font-size:12px;border-radius:7px;padding:5px 8px;cursor:pointer;">Ignore</button>'
        +(i.type==='spelling'?'<button type="button" role="menuitem" data-pf-menu-add="1" style="flex:1;border:1px solid #cbd5e1;background:#fff;color:#0f766e;font-weight:700;font-size:12px;border-radius:7px;padding:5px 8px;cursor:pointer;">Add to dictionary</button>':'')
      +'</div>';
    document.body.appendChild(menu);
    const place=function(){
      const w=menu.offsetWidth,h=menu.offsetHeight;
      menu.style.left=Math.max(8,Math.min(x,window.innerWidth-w-8))+'px';
      menu.style.top=Math.max(8,(y+h+8>window.innerHeight?y-h-4:y+4))+'px';
    };
    place();
    menu._ed=ed;menu._issue=i;
    // The whole sentence, rewritten with every sure fix — offered under the word fixes.
    const here=splitSentences(textOf(ed)).find(function(x){return i.start>=x.start&&i.start<x.end;});
    if(here)requestRewrite(here.text,function(r){
      if(!menu||menu._issue!==i||!r||r.text===here.text)return;
      const box=menu.querySelector('.pf-menu-sent');if(!box)return;
      box.innerHTML='<div style="font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.4px;color:#166534;margin:0 2px 3px;">✎ Suggested sentence</div>'
        +'<div style="font-size:12.5px;line-height:1.5;margin:0 2px 6px;color:#0f172a;">'+rewriteMarkup(here.text,r.text)+'</div>'
        +'<button type="button" role="menuitem" data-pf-menu-sent="1" style="display:block;width:100%;border:none;background:#0d7377;color:#fff;font-weight:700;font-size:12.5px;border-radius:7px;padding:6px 8px;cursor:pointer;">Use this sentence</button>';
      box.style.display='block';menu._sent={s:here,r:r};place();
    });
    menu.addEventListener('mousedown',function(ev){ev.preventDefault();});   // keep the caret in the note
    menu.addEventListener('click',function(ev){
      const t=ev.target.closest('button');if(!t)return;
      if(t.hasAttribute('data-pf-menu-sug')){const s=sugs[Number(t.getAttribute('data-pf-menu-sug'))];if(s!=null)applyAt(ed,i,s);}
      else if(t.hasAttribute('data-pf-menu-sent')&&menu._sent){useSentence(ed,menu._sent.s.start,menu._sent.s.text,menu._sent.r.text);}
      else if(t.hasAttribute('data-pf-menu-ignore')){ignored.add(sig(i));prefsVer++;}
      else if(t.hasAttribute('data-pf-menu-add')){addToDictionary(i.original);}
      closeMenu();paint();
      if(panel&&panel.style.display!=='none'&&panel._editor===ed)render();
    });
  }
  document.addEventListener('mousedown',function(e){if(menu&&!menu.contains(e.target))closeMenu();},true);
  document.addEventListener('keydown',function(e){if(menu&&e.key==='Escape')closeMenu();},true);
  window.addEventListener('scroll',function(){closeMenu();},true);
  window.addEventListener('resize',function(){closeMenu();});

  // ---- Plain text boxes (<textarea>) --------------------------------------------
  // A textarea's text is not in the page, so its underlines are drawn on a see-
  // through copy laid exactly over it (the "mirror"); fixes go through
  // setRangeText so the caret stays where it was.
  function isTA(ed){return !!ed&&ed.tagName==='TEXTAREA';}
  function textOf(ed){return isTA(ed)?String(ed.value||''):buildModel(ed).text;}
  function fixIn(ed,start,end,repl){
    if(!isTA(ed))return applyFix(ed,start,end,repl);
    const v=String(ed.value||'');
    if(start<0||end>v.length||end<start)return false;
    try{ed.setRangeText(repl,start,end,'preserve');}catch(_){ed.value=v.slice(0,start)+repl+v.slice(end);}
    ed.dispatchEvent(new Event('input',{bubbles:true}));
    ed.dispatchEvent(new Event('change',{bubbles:true}));
    return true;
  }
  const taEditors=new Set();let mirrorTimer=null,mirrorRaf=0;
  function mirrorFor(ta){
    let m=ta._pfMirror;
    if(m&&m.isConnected)return m;
    m=document.createElement('div');m.className='pf-mirror';m.setAttribute('aria-hidden','true');
    m.style.cssText='position:fixed;pointer-events:none;color:transparent;background:transparent;white-space:pre-wrap;overflow-wrap:break-word;overflow:hidden;box-sizing:border-box;margin:0;border:0;display:none;';
    document.body.appendChild(m);ta._pfMirror=m;
    if(!ta._pfScrollBound){ta._pfScrollBound=true;ta.addEventListener('scroll',function(){placeMirror(ta);});}
    taEditors.add(ta);
    if(!mirrorTimer)mirrorTimer=setInterval(function(){
      taEditors.forEach(function(t){if(!t.isConnected){if(t._pfMirror)t._pfMirror.remove();taEditors.delete(t);return;}placeMirror(t);});
      if(!taEditors.size){clearInterval(mirrorTimer);mirrorTimer=null;}
    },400);
    return m;
  }
  function placeAllMirrors(){if(mirrorRaf)return;mirrorRaf=requestAnimationFrame(function(){mirrorRaf=0;taEditors.forEach(placeMirror);});}
  window.addEventListener('scroll',placeAllMirrors,true);
  window.addEventListener('resize',placeAllMirrors);
  function zIndexFor(el){let z=0;for(let p=el;p&&p!==document.body;p=p.parentElement){const s=getComputedStyle(p);const v=parseInt(s.zIndex,10);if(!isNaN(v)&&s.position!=='static')z=Math.max(z,v);}return z+1;}
  function placeMirror(ta){
    const m=ta._pfMirror;if(!m)return;
    const r=ta.getBoundingClientRect();
    const cs=getComputedStyle(ta);
    if(!ta.isConnected||!r.width||!r.height||cs.visibility==='hidden'||cs.display==='none'){m.style.display='none';return;}
    const bl=parseFloat(cs.borderLeftWidth)||0,bt=parseFloat(cs.borderTopWidth)||0;
    const left=r.left+bl,top=r.top+bt,w=ta.clientWidth,h=ta.clientHeight;
    // clip to the scrolling boxes around the textarea, so lines never show outside them
    let cl=0,ct=0,cr=window.innerWidth,cb=window.innerHeight;
    for(let p=ta.parentElement;p&&p!==document.body&&p!==document.documentElement;p=p.parentElement){
      const s=getComputedStyle(p);
      if(/(auto|scroll|hidden|clip)/.test(s.overflow+' '+s.overflowX+' '+s.overflowY)){const pr=p.getBoundingClientRect();cl=Math.max(cl,pr.left);ct=Math.max(ct,pr.top);cr=Math.min(cr,pr.right);cb=Math.min(cb,pr.bottom);}
    }
    const s=m.style;
    s.display='block';s.left=left+'px';s.top=top+'px';s.width=w+'px';s.height=h+'px';
    s.padding=cs.paddingTop+' '+cs.paddingRight+' '+cs.paddingBottom+' '+cs.paddingLeft;
    s.font=cs.font;s.letterSpacing=cs.letterSpacing;s.wordSpacing=cs.wordSpacing;s.lineHeight=cs.lineHeight;
    s.textAlign=cs.textAlign;s.textIndent=cs.textIndent;s.textTransform=cs.textTransform;s.tabSize=cs.tabSize;s.direction=cs.direction;
    s.zIndex=String(zIndexFor(ta));
    s.clipPath='inset('+Math.max(0,ct-top)+'px '+Math.max(0,left+w-cr)+'px '+Math.max(0,top+h-cb)+'px '+Math.max(0,cl-left)+'px)';
    m.scrollTop=ta.scrollTop;m.scrollLeft=ta.scrollLeft;
  }
  function renderMirror(ta,issues){
    const m=mirrorFor(ta),t=String(ta.value||'');
    const spans=issues.filter(function(i){return LIVE_TYPES.indexOf(i.type)>=0&&!i.paragraph&&i.end>i.start;})
      .sort(function(a,b){return a.start-b.start||(b.end-b.start)-(a.end-a.start);});
    let html='',pos=0;
    spans.forEach(function(sp){if(sp.start<pos)return;html+=esc(t.slice(pos,sp.start))+'<span class="pf-u pf-u-'+sp.type+'">'+esc(t.slice(sp.start,sp.end))+'</span>';pos=sp.end;});
    html+=esc(t.slice(pos))+'​';
    if(m._html!==html){m.innerHTML=html;m._html=html;}
    placeMirror(ta);
  }
  // Which character of the textarea is under the mouse (via the mirror).
  function taOffsetAt(ta,x,y){
    const m=ta._pfMirror;if(!m||m.style.display==='none')return -1;
    const prev=m.style.pointerEvents;m.style.pointerEvents='auto';
    let pos=null;try{pos=caretAt(x,y);}catch(_){}finally{m.style.pointerEvents=prev||'none';}
    if(!pos||!m.contains(pos.node))return -1;
    let off=0;const w=document.createTreeWalker(m,NodeFilter.SHOW_TEXT);let n;
    while((n=w.nextNode())){if(n===pos.node)return off+pos.off;off+=n.nodeValue.length;}
    return -1;
  }

  // ---- Automatic suggestions under each text box ---------------------------------
  // As you type, a strip under the box lists every sentence with a mistake, its
  // corrected version (changes in green), why, and a one-click "Use". Nothing is
  // changed until a button is pressed.
  const BAR_MAX=4;
  function barFor(ed){
    let bar=ed._pfBar;
    if(bar&&bar.isConnected)return bar;
    bar=document.createElement('div');
    bar.className='pf-bar';
    bar.setAttribute('role','region');bar.setAttribute('aria-label','Spelling and grammar suggestions');
    let anchor=ed;const parent=ed.parentElement;
    if(parent){try{const ps=getComputedStyle(parent);if((/flex/.test(ps.display)&&!/column/.test(ps.flexDirection))||/grid/.test(ps.display))anchor=parent;}catch(_){}}
    anchor.insertAdjacentElement('afterend',bar);
    bar.addEventListener('mousedown',function(e){if(e.target.closest&&e.target.closest('button'))e.preventDefault();});   // keep the caret in the note
    bar.addEventListener('click',function(e){onBarClick(ed,e);});
    bar._ed=ed;ed._pfBar=bar;
    return bar;
  }
  function scheduleBar(ed){
    clearTimeout(ed._pfBarT);
    ed._pfBarT=setTimeout(function(){
      if(!ed.isConnected)return;
      const text=textOf(ed);
      const issues=ed._pfIssues&&ed._pfIssues.text===text?ed._pfIssues.issues:issuesFor(ed,text);
      renderBar(ed,text,issues);
    },120);
  }
  function renderBar(ed,text,issues){
    if(ed._pfNoBar)return;
    const bar=barFor(ed);
    const sg=sentenceGroups(text,issues);
    const fixGroups=sg.groups.filter(function(g){return g.issues.some(function(i){return LIVE_TYPES.indexOf(i.type)>=0;});});
    const optional=sg.groups.length-fixGroups.length;
    const st=Engine.state(),loading=st==='idle'||st==='loading';
    const words=(text.match(/\S+/g)||[]).length;
    ed._pfBarGroups=fixGroups;
    const toast=ed._pfToast&&Date.now()-ed._pfToast.at<8000?ed._pfToast:null;
    const autoBtn='<button type="button" class="pf-link pf-auto" data-pf-bar-auto="1" title="Corrects clear misspellings as you type (pateint → patient, operiteve → operative, tumor → tumour). Words it is not sure about stay underlined.">Auto-correct: '+(autoOn()?'on':'off')+'</button>';
    const toastHtml=toast?'<div class="pf-toast" role="status">Auto-corrected “'+esc(toast.from)+'” → “'+esc(toast.to)+'” <button type="button" class="pf-link" data-pf-bar-undo="1">Undo</button>'
      +(toast.from.toLowerCase()!=='i'?' · <button type="button" class="pf-link" data-pf-bar-keep="1" title="Put “'+esc(toast.from)+'” back and add it to this computer\'s dictionary">Keep “'+esc(toast.from)+'”</button>':'')+'</div>':'';
    let html='';
    if(!fixGroups.length){
      if(words<3&&!toast){bar.style.display='none';bar._html='';return;}
      html='<div class="pf-bar-head pf-ok"><span>✓ No spelling or grammar mistakes'+(loading?' so far (loading the full checker…)':'')+'</span>'
        +(optional?'<button type="button" class="pf-link" data-pf-bar-open="1">'+optional+' optional wording tip'+(optional===1?'':'s')+'</button>':'')
        +'<span class="pf-sp"></span>'+autoBtn+'</div>'+toastHtml;
    }else{
      const collapsed=!!ed._pfBarCollapsed;
      let usable=0;
      const items=fixGroups.slice(0,BAR_MAX).map(function(g,gi){
        const rw=getRewrite(g.s.text);
        if(!rw)requestRewrite(g.s.text,function(){scheduleBar(ed);});
        const why=g.issues.filter(function(i){return LIVE_TYPES.indexOf(i.type)>=0;}).map(function(i){return i.message;}).filter(Boolean);
        const whyTxt=esc(why.slice(0,3).join(' · '))+(why.length>3?' …':'');
        if(rw&&rw.text!==g.s.text){
          usable++;
          return '<div class="pf-bar-item"><div class="pf-bar-sent">'+rewriteMarkup(g.s.text,rw.text)+'</div>'
            +'<div class="pf-bar-row"><button type="button" class="pf-go" data-pf-bar-use="'+gi+'">✓ Use</button><span class="pf-bar-why">'+whyTxt+'</span></div></div>';
        }
        return '<div class="pf-bar-item"><div class="pf-bar-sent">'+markSentence(g.s,g.issues)+'</div>'
          +'<div class="pf-bar-row"><span class="pf-bar-why">'+(rw?whyTxt+' — right-click the underlined word to choose.':'⏳ Working out a better sentence…')+'</span></div></div>';
      }).join('');
      html='<div class="pf-bar-head"><b>✎ '+fixGroups.length+' sentence'+(fixGroups.length===1?'':'s')+' to fix</b>'
        +(usable>1?'<button type="button" class="pf-go" data-pf-bar-useall="1">✓ Use all</button>':'')
        +'<button type="button" class="pf-link" data-pf-bar-open="1">Details</button>'
        +'<button type="button" class="pf-link" data-pf-bar-toggle="1">'+(collapsed?'Show':'Hide')+'</button>'
        +'<span class="pf-sp"></span>'+autoBtn+'</div>'+toastHtml
        +(collapsed?'':items+(fixGroups.length>BAR_MAX?'<div class="pf-bar-more">+'+(fixGroups.length-BAR_MAX)+' more — press Details.</div>':''));
    }
    if(bar._html!==html){bar.innerHTML=html;bar._html=html;}
    bar.style.display='block';
  }
  function onBarClick(ed,e){
    const t=e.target.closest&&e.target.closest('button');if(!t)return;
    e.preventDefault();
    if(t.hasAttribute('data-pf-bar-use')){
      const g=(ed._pfBarGroups||[])[Number(t.getAttribute('data-pf-bar-use'))];
      const rw=g&&getRewrite(g.s.text);
      if(g&&rw&&rw.text!==g.s.text)useSentence(ed,g.s.start,g.s.text,rw.text);
    }else if(t.hasAttribute('data-pf-bar-useall')){
      (ed._pfBarGroups||[]).slice(0,BAR_MAX).slice().sort(function(a,b){return b.s.start-a.s.start;}).forEach(function(g){
        const rw=getRewrite(g.s.text);if(rw&&rw.text!==g.s.text)useSentence(ed,g.s.start,g.s.text,rw.text);
      });
    }else if(t.hasAttribute('data-pf-bar-open')){open(ed);return;}
    else if(t.hasAttribute('data-pf-bar-toggle')){ed._pfBarCollapsed=!ed._pfBarCollapsed;}
    else if(t.hasAttribute('data-pf-bar-auto')){setAuto(!autoOn());}
    else if(t.hasAttribute('data-pf-bar-undo')){undoAuto(ed);}
    else if(t.hasAttribute('data-pf-bar-keep')){keepAuto(ed);}
    paint();
    if(panel&&panel.style.display!=='none'&&panel._editor===ed)render();
  }

  // ---- Auto-correct as you type -------------------------------------------------
  // When a word is finished (space, punctuation or Enter) it is corrected if the
  // fix is sure: the clinic's typo list (pateint), short forms without the
  // apostrophe (dont), a lone "i", American spellings (tumor → tumour) and, once
  // the full checker is running, a misspelling with ONE clear correction
  // (operiteve → operative; spell/corrector.js, right ~99.5% of the time on
  // ~24,000 test misspellings). Anything less sure stays underlined. Never
  // touched: words with capitals (names, places, short forms), words of 1–3
  // letters, a name after Mr/Dr, links, e-mail addresses and file names. Each fix
  // can be undone (Undo, or Ctrl+Z), "Keep" adds the word to this browser's
  // dictionary, and auto-correct can be switched off.
  const AUTO_KEY='pf:autocorrect';
  function autoOn(){try{return localStorage.getItem(AUTO_KEY)!=='0';}catch(_){return true;}}
  function setAuto(on){try{localStorage.setItem(AUTO_KEY,on?'1':'0');}catch(_){}}
  const noAuto=new Set();
  const AUTO_US_SKIP=new Set(['gray']);              // also the unit of radiation dose
  function autoFix(word,atStart){
    const lw=word.toLowerCase();
    if(noAuto.has(lw)||myDict.has(lw))return null;
    if(word==='i')return 'I';
    if(/^[A-Z]{2,}$/.test(word))return null;           // headings and abbreviations
    if(Object.prototype.hasOwnProperty.call(MISSPELL,lw)){
      const fix=MISSPELL[lw];
      return fix&&fix.toLowerCase()!==lw?keepCase(word,fix):null;
    }
    if(word!==lw&&!atStart)return null;                // a name or title, not a spelling
    if(Object.prototype.hasOwnProperty.call(US_WORDS,lw)&&!AUTO_US_SKIP.has(lw))return keepCase(word,US_WORDS[lw]);
    if(lw.length>4&&accepted.size>1000&&!/iz(e|es|ed|ing|ation|ations)$/.test(lw)){
      const uk=usToUk(lw);
      if(uk!==lw&&accepted.has(uk)&&!accepted.has(lw))return keepCase(word,uk);
    }
    return null;
  }
  // (a letter of any alphabet next to it — Maltese ċ ġ ħ ż — means it is part of a longer word)
  const WORD_END=/(^|[^\p{L}\p{N}'\u2019@\/\\.:_])([A-Za-z'\u2019]+)$/u;
  const TITLE_BEFORE=/\b(mr|mrs|ms|miss|mx|dr|prof|sr|sister|nurse|madam|sir)\.?\s+$/i;
  // The word just before the caret, ignoring the `typed` character(s) after it.
  function wordBefore(ed,typed){
    let text,caret;
    if(isTA(ed)){caret=ed.selectionStart;if(caret==null||ed.selectionEnd!==caret)return null;text=String(ed.value||'');}
    else{
      const sel=window.getSelection&&window.getSelection();
      if(!sel||!sel.rangeCount||!sel.isCollapsed||!sel.anchorNode||sel.anchorNode.nodeType!==3||!ed.contains(sel.anchorNode))return null;
      const model=buildModel(ed);text=model.text;caret=offsetOf(model,sel.anchorNode,sel.anchorOffset);
    }
    if(caret<typed+1)return null;
    const m=WORD_END.exec(text.slice(0,caret-typed));if(!m)return null;
    let start=caret-typed-m[2].length,w=m[2];
    const lead=/^['\u2019]+/.exec(w);if(lead){start+=lead[0].length;w=w.slice(lead[0].length);}
    w=w.replace(/['\u2019]+$/,'');                     // a closing quote is not part of the word
    return w?{w:w,start:start}:null;
  }
  function inZone(text,i){return skipZones(text).some(function(z){return i>=z[0]&&i<z[1];});}
  function noteWords(text,w){const out=new Set();(text.toLowerCase().match(/[a-z]{4,}/g)||[]).forEach(function(x){if(x!==w&&out.size<400)out.add(x);});return Array.from(out);}
  function edFocused(ed){const a=document.activeElement;return a===ed||(!!a&&ed.contains(a));}
  // What to do with a finished word: a sure fix now, ask the full checker
  // ('guess'), or leave it. Shared by typing and by autoCorrections() below.
  function autoPlan(text,w,start,boundary){
    if(!w||text.slice(start,start+w.length)!==w||inZone(text,start))return null;
    if(boundary==='.'&&w.toLowerCase()==='i')return null;    // "i.e."
    const fix=autoFix(w,sentenceStart(text,start));
    if(fix)return {fix:fix};
    // the full checker's sure corrections: plain lower-case words, or the
    // capitalised first word of a sentence (judged more strictly: it may be a name)
    const lw=w.toLowerCase();
    const stem=w.replace(/['\u2019]s$/,'');                  // a possessive is judged on its stem (Harmtann's)
    if(!(/^[a-z]{4,}$/.test(stem)||(/^[A-Z][a-z]{4,}$/.test(stem)&&sentenceStart(text,start)))||!/[aeiouy]/.test(lw))return null;
    if(boundary==='.'&&w.length<=5)return null;              // may be a short form (appt., obs.)
    if(TITLE_BEFORE.test(text.slice(Math.max(0,start-12),start)))return null;
    if(accepted.has(lw)||myDict.has(lw)||noAuto.has(lw)||(stem!==w&&accepted.has(stem.toLowerCase())))return null;
    return {guess:lw};
  }
  function guessCase(w,fix){return /^[A-Z]/.test(fix)?fix:keepCase(w,fix);}
  function onWordEnd(ed,w,start,boundary){
    if(!w||!autoOn())return;
    const text=textOf(ed);
    const plan=autoPlan(text,w,start,boundary);if(!plan)return;
    if(plan.fix){replaceWord(ed,start,w,plan.fix,'typo');return;}
    if(Engine.state()!=='ready')return;
    const lw=plan.guess;
    Engine.correct(w,noteWords(text,lw)).then(function(fix){
      if(!fix||!autoOn()||noAuto.has(lw)||myDict.has(lw)||!edFocused(ed))return;   // left the box: stays underlined
      const now=textOf(ed);
      if(now.slice(start,start+w.length)!==w)return;    // changed meanwhile
      if(/[\p{L}\p{N}'\u2019]/u.test(now.charAt(start+w.length))||(start>0&&/[\p{L}\p{N}'\u2019]/u.test(now.charAt(start-1))))return;
      replaceWord(ed,start,w,guessCase(w,fix),'guess');
    });
  }
  // Every change auto-correct would make if this text were typed (for tests and
  // checks; nothing is changed).
  async function autoCorrections(text){
    text=String(text||'');const out=[];
    for(let i=1;i<text.length;i++){
      const bnd=text.charAt(i);
      if(!/[\s.,;:!?)]/.test(bnd)||!/[A-Za-z'\u2019]/.test(text.charAt(i-1)))continue;
      const m=WORD_END.exec(text.slice(0,i));if(!m)continue;
      let start=i-m[2].length,w=m[2];
      const lead=/^['\u2019]+/.exec(w);if(lead){start+=lead[0].length;w=w.slice(lead[0].length);}
      w=w.replace(/['\u2019]+$/,'');if(!w)continue;
      const plan=autoPlan(text,w,start,bnd);if(!plan)continue;
      if(plan.fix){out.push({start:start,from:w,to:plan.fix,kind:'typo'});continue;}
      if(Engine.state()!=='ready')continue;
      const fix=await Engine.correct(w,noteWords(text,plan.guess));
      if(fix)out.push({start:start,from:w,to:guessCase(w,fix),kind:'guess'});
    }
    return out;
  }
  function onAutoBefore(e){
    const ed=e.currentTarget;
    if(e.inputType!=='insertParagraph'&&e.inputType!=='insertLineBreak'){return;}
    ed._pfEnter=null;
    if(!autoOn()||e.isComposing)return;
    const wb=wordBefore(ed,0);
    if(wb)ed._pfEnter={w:wb.w,start:wb.start,at:Date.now()};
  }
  function onAutoInput(e){
    const ed=e.currentTarget;
    if(!e||e.isComposing)return;
    if(e.inputType==='historyUndo'){                    // Ctrl+Z straight after a correction
      const t=ed._pfToast;
      if(t&&Date.now()-t.at<60000&&textOf(ed).slice(t.start,t.start+t.from.length)===t.from){
        noAuto.add(t.from.toLowerCase());ed._pfToast=null;scheduleBar(ed);
        // the browser leaves the restored word selected; put the caret back where the nurse was typing
        const pos=t.start+t.from.length+Math.max(0,t.tail||0);
        if(isTA(ed)){try{ed.setSelectionRange(pos,pos);}catch(_){}}else setCaretAt(ed,pos);
      }
      return;
    }
    if(e.inputType==='insertParagraph'||e.inputType==='insertLineBreak'){
      const p=ed._pfEnter;ed._pfEnter=null;
      if(p&&Date.now()-p.at<1500)onWordEnd(ed,p.w,p.start,'\n');
      return;
    }
    if(e.inputType!=='insertText'||!e.data||!/^[\s.,;:!?)]$/.test(e.data))return;
    const wb=wordBefore(ed,1);
    if(wb)onWordEnd(ed,wb.w,wb.start,e.data);
  }
  // Put a corrected word in place through the browser's own editing, so Ctrl+Z
  // undoes it; the caret stays where the nurse is typing.
  function replaceWord(ed,start,from,to,kind){
    const end=start+from.length,d=to.length-from.length;
    let ok=false,tail=-1;
    if(isTA(ed)){
      const s0=ed.selectionStart,e0=ed.selectionEnd;
      tail=s0-end;
      if(document.activeElement===ed){try{ed.setSelectionRange(start,end);ok=document.execCommand('insertText',false,to)&&ed.value.slice(start,start+to.length)===to;}catch(_){ok=false;}}
      if(!ok&&ed.value.slice(start,end)===from){
        try{ed.setRangeText(to,start,end,'preserve');}catch(_){ed.value=ed.value.slice(0,start)+to+ed.value.slice(end);}
        ed.dispatchEvent(new Event('input',{bubbles:true}));ok=true;
      }
      const mv=function(p){return p>=end?p+d:(p>start?start+to.length:p);};
      try{ed.setSelectionRange(mv(s0),mv(e0));}catch(_){}
    }else{
      const model=buildModel(ed),a=model.map[start],b=model.map[end-1];
      if(!a||!a.node||!b||!b.node)return false;
      const sel=window.getSelection();
      const keep=sel&&sel.rangeCount&&ed.contains(sel.anchorNode)?sel.getRangeAt(0).cloneRange():null;   // follows the edit
      if(keep&&sel.anchorNode.nodeType===3){const c=offsetOf(model,sel.anchorNode,sel.anchorOffset);if(c>=end)tail=c-end;}
      if(edFocused(ed)&&sel){
        try{
          const r=document.createRange();r.setStart(a.node,a.off);r.setEnd(b.node,b.off+1);
          sel.removeAllRanges();sel.addRange(r);
          ok=document.execCommand('insertText',false,to)&&textOf(ed).slice(start,start+to.length)===to;
        }catch(_){ok=false;}
      }
      if(!ok&&textOf(ed).slice(start,end)===from)ok=applyFix(ed,start,end,to);
      if(keep){try{sel.removeAllRanges();sel.addRange(keep);}catch(_){}}
    }
    if(!ok)return false;
    ed._pfToast={at:Date.now(),from:from,to:to,start:start,kind:kind,tail:tail};
    flashFix(ed,start,to.length);
    scheduleBar(ed);
    setTimeout(function(){scheduleBar(ed);},8200);      // let the note fade
    return true;
  }
  // Caret at a plain-text offset of a rich-text box (after the character before it).
  function setCaretAt(ed,pos){
    const sel=window.getSelection();if(!sel)return;
    const m=buildModel(ed),prev=m.map[pos-1],next=m.map[pos];
    let node=null,off=0;
    if(prev&&prev.node){node=prev.node;off=prev.off+1;}
    else if(next&&next.node){node=next.node;off=next.off;}
    try{
      if(!node){sel.collapseToEnd();return;}
      const r=document.createRange();r.setStart(node,off);r.collapse(true);sel.removeAllRanges();sel.addRange(r);
    }catch(_){}
  }
  // A short green glow on the corrected word (rich-text boxes).
  function flashFix(ed,start,len){
    if(isTA(ed)||!supportsHighlight())return;
    const m=buildModel(ed),a=m.map[start],b=m.map[start+len-1];
    if(!a||!a.node||!b||!b.node)return;
    try{
      const r=document.createRange();r.setStart(a.node,a.off);r.setEnd(b.node,b.off+1);
      let h=CSS.highlights.get('pf-autofix');if(!h){h=new Highlight();CSS.highlights.set('pf-autofix',h);}
      h.add(r);setTimeout(function(){try{h.delete(r);}catch(_){}},2500);
    }catch(_){}
  }
  function undoAuto(ed){
    const t=ed._pfToast;if(!t)return null;
    const text=textOf(ed);
    if(t.start>=0&&text.slice(t.start,t.start+t.to.length)===t.to)fixIn(ed,t.start,t.start+t.to.length,t.from);
    noAuto.add(t.from.toLowerCase());
    ed._pfToast=null;
    return t.from;
  }
  // "Keep": put the nurse's word back and add it to this browser's dictionary.
  function keepAuto(ed){const w=undoAuto(ed);if(w&&w.toLowerCase()!=='i')addToDictionary(w);}

  // ---- Check every free-text box automatically -----------------------------------
  // Any note box (rich text or textarea) is checked as soon as it is clicked into.
  // Paste boxes for outside documents are left alone; data-proofread="off" opts out.
  const SKIP_IDS=new Set(['ch-paste','ec-paste','cf-fb']);
  function eligible(el){
    if(!el||el.nodeType!==1||(el.dataset&&el.dataset.pfLive))return false;
    if(el.closest('.pf-panel,.pf-menu,.pf-bar,[data-proofread="off"]'))return false;
    if(el.tagName==='TEXTAREA'){
      if(el.readOnly||el.disabled)return false;
      if(SKIP_IDS.has(el.id)||el.classList.contains('ch-paste'))return false;
      if(el.getAttribute('spellcheck')==='false')return false;
      return true;
    }
    return el.isContentEditable&&el.getAttribute('contenteditable')==='true';
  }
  document.addEventListener('focusin',function(e){const el=e.target;if(eligible(el))live(el);},true);

  // Async full check (rules + engine) — used by tests and other screens.
  async function lintText(text){
    text=String(text||'');
    let eng=[];
    try{eng=fromEngine(text,await Engine.lint(text));}catch(_){}
    return merge(check(text),eng);
  }

  window.Proofread={autoCorrect:function(on){if(on!=null)setAuto(!!on);return autoOn();},autoCorrections:autoCorrections,check:check,lint:lintText,rewrite:function(t){return rewriteSentence(String(t||''),Engine.state()==='ready');},open:open,close:close,live:live,refreshLive:refreshLive,rebuildHighlights:rebuildHighlights,
    addWords:function(list){Engine.addWords(list);},engineState:function(){return Engine.state();},startEngine:function(){return Engine.start();}};
})();
