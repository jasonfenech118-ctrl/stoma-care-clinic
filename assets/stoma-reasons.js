/* ── WHY A STOMA WAS FORMED ───────────────────────────────────────────────────
   One short clinical list of reasons, and the reading of the recorded operation
   and findings in the clinic's own words: abbreviations (Ca, SBO, APR), spelling
   slips ("anastamosis", "recurrance") and joined words ("anastomoticleak").

   One main reason for each stoma, chosen the same way every time:
     1. the illness comes before the emergency it caused ("large bowel obstruction
        secondary to rectal cancer" is cancer);
     2. what stands after "due to", "for" or "secondary to" comes before the rest;
     3. what was treated earlier ("post hemicolectomy for cancer") is background,
        used only when nothing else is written;
     4. "no", "not" and "without" are not counted, and a question mark
        ("? malignancy") is only a suggestion for the nurse to confirm.
   What the words do not say is never invented: read() answers ''.

   Fixed rules inside this page: nothing is sent anywhere. Used by the stoma and
   patient forms and by the Annual Report (assets/annual-report.js).             */
(function(root){
'use strict';
const CANCER='Cancer / tumour',DIV='Diverticular disease',IBD='Inflammatory bowel disease',COLITIS='Other colitis',
  OBST='Bowel obstruction / adhesions',VOLV='Volvulus',PERF='Bowel perforation / abdominal sepsis',ISCH='Ischaemic bowel',
  LEAK='Anastomotic leak / surgical complication',FIST='Fistula',PERI='Perineal infection / wound',INJ='Injury',
  FUNC='Faecal incontinence / constipation',BLAD='Bladder problem (not cancer)',CONG='Congenital condition',OTHER='Other reason';
const LIST=[CANCER,DIV,IBD,COLITIS,OBST,VOLV,PERF,ISCH,LEAK,FIST,PERI,INJ,FUNC,BLAD,CONG,OTHER];
// The names of the first list (builds 1127 to 1131), where a nurse chose one.
const WAS={'Cancer':CANCER,'Tumour / mass (malignancy not stated)':CANCER,'Complicated diverticulitis':DIV,'Colitis (other / unspecified)':COLITIS,
  'Adhesions':OBST,'Anastomotic leak / postoperative complication':LEAK,'Perineal infection / wound diversion':PERI,'Faecal incontinence':FUNC,'Congenital conditions':CONG};

/* ── SPELLING ─────────────────────────────────────────────────────────────────
   A word that is one slip away from one of these (two in a long word) is read as
   that word. REAL holds the proper words that stand as near: they stay as they are. */
const KEYS=('cancer cancerous carcinoma adenocarcinoma carcinomatosis malignant malignancy metastasis metastatic metastases lymphoma sarcoma melanoma tumour tumours tumor neoplasm neoplastic neoplasia '
  +'recurrence recurrent polyps polyposis adenoma lesion crohn crohns ulcerative colitis pancolitis proctitis inflammatory diverticulitis diverticular diverticulum diverticulosis diverticula '
  +'obstruction obstructed obstructing obstructive perforation perforated perforating peritonitis ischaemia ischaemic ischemia ischemic necrosis necrotic necrotising gangrene gangrenous infarction infarcted '
  +'volvulus strangulated incarcerated intussusception adhesions adhesional adhesiolysis adherent stricture stenosis hernia prolapse anastomosis anastomotic leakage dehiscence breakdown complication complications iatrogenic '
  +'fistula fistulae fistulating mucous mucus abscess abscesses sepsis septic collection perineal perianal perirectal ischiorectal sacral decubitus fournier fourniers fasciitis '
  +'incontinence incontinent constipation neurogenic hirschsprungs hirschsprung imperforate congenital malformation atresia traumatic trauma injury injuries injured '
  +'radiation radiotherapy chemotherapy neoadjuvant endometriosis megacolon pseudomembranous clostridium appendicitis pancreatitis haemorrhage haemorrhagic '
  +'abdominoperineal anterior resection cystectomy exenteration mesorectal proctocolectomy colectomy hartmann hartmanns secondary previous suspected retraction retracted bladder rectal sigmoid').split(' ');
const REAL=new Set(('cancel cancels canker canter canner caner colostomy colotomy colpotomy colpectomy colpitis corpectomy cystostomy cystotomy collecting collective collector connection '
  +'correction collation confection convection compilation constitution congenial crown crowns croon croons endometritis eventration exoneration fascists founders furriers '
  +'gangrenosum impersonate infected infection infections inflicted inflected infliction inflection infraction inaction insured inured lesson lessons legion legions leafage '
  +'maligning mesocolon neurosis neurotic neutropenic nephrogenic neoclassic parotitis pararectal performed performing perforator perforators perirenal peroneal personated percolated percolating '
  +'percolation peroration preformation polypoid precious pervious reaction reactions reception reduction reductions reflection rejection rejections retention redaction '
  +'refraction resected resecting retraced retreated reenacted restricted restriction refracted retrained redacted retractor retractors recital rental resurgence resurgent recumbent sacra '
  +'sceptic secondly seconder structure structures structured stricter scripture subjected suspended tutor tutors ulcerated ulcerating ulceration uncreative narcotising bladed blander '
  +'abscessed adenocarcinomas adenomas adhesion adhesives anastomoses anastomose anastomosed anastomosing bladders breakdowns cancers carcinoid carcinomas carcinomatous complicated complicating constipated constipating dehisced dehiscences dehiscent '
  +'endometrioma endometriotic endometrioid fistulas fistulated fistulation haemorrhages haemorrhaged haemorrhaging hernias herniae herniated herniation incarcerate infarct infarcts infarctions injure injuring injurious intussusceptions leakages lesions '
  +'lymphomas malformations malignancies melanomas necrosing necroses neoplasms obstruct obstructs obstructions perforate perforates perforations polyp prolapsed prolapses prolapsing recurrences recurring recurred resections retract retracts retracting '
  +'sarcomas stenoses stenosed stenosing stenotic strangulate strictures strictured stricturing traumas accesses assesses radiating radiates pericaecal pericecal pericolic pericolonic pericolitis prerectal periductal appendagitis').split(' '));
// Two words written as one are parted only when both are words of this kind ("anastomoticleak", never "cholecystectomy").
const KEYSET=new Set(KEYS),LONG=KEYS.filter(k=>k.length>6),SMALL=new Set('due to dueto for from with and the of leak leaks loop end bowel colon rectum caecal caecum large small pelvic anal distal proximal low mid upper'.split(' '));
// The slips between two words: a letter wrong, missing, added, or two changed over.
function slips(a,b,max){
  const n=a.length,m=b.length;if(Math.abs(n-m)>max)return max+1;
  let p2=[],p1=Array.from({length:m+1},(_,j)=>j),c=[];
  for(let i=1;i<=n;i++){
    c=[i];let low=i;
    for(let j=1;j<=m;j++){
      c[j]=Math.min(p1[j]+1,c[j-1]+1,p1[j-1]+(a[i-1]===b[j-1]?0:1));
      if(i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1])c[j]=Math.min(c[j],p2[j-2]+1);
      if(c[j]<low)low=c[j];
    }
    if(low>max)return max+1;
    p2=p1;p1=c;
  }
  return c[m];
}
const spelt=new Map();
function spell(w){
  if(w.length<5||KEYSET.has(w)||REAL.has(w))return w;
  const had=spelt.get(w);if(had!==undefined)return had;
  let best=w,least=9;
  for(const k of KEYS){
    if(k[0]!==w[0])continue;
    const max=k.length>=9&&w.length>=8?2:1,d=slips(w,k,max);
    if(d<=max&&d<least){least=d;best=k;}
  }
  if(best===w&&w.length>8){
    const word=x=>SMALL.has(x)||KEYSET.has(x);
    for(const k of LONG){
      if(w.startsWith(k)&&word(w.slice(k.length))){best=k+' '+w.slice(k.length);break;}
      if(w.endsWith(k)&&word(w.slice(0,-k.length))){best=w.slice(0,-k.length)+' '+k;break;}
    }
  }
  spelt.set(w,best);return best;
}

/* ── THE RULES ────────────────────────────────────────────────────────────────
   Illnesses, in the order they count when more than one is written.           */
const any=(...r)=>new RegExp(r.map(x=>x.source).join('|'));
const LEAKING='(?:leak\\w*|dehisc\\w*|break\\s?down|broken?\\s+down|disrupt\\w*)',JOIN='(?:anastomo\\w*|staple\\s?line|suture\\s?line|stump)';
const SURGICAL=any(new RegExp('\\b'+JOIN+'\\s+(?:(?:was|had|has|is|with|site|line)\\s+){0,2}(?:an?\\s+|been\\s+)?(?:\\w+\\s+)?(?:'+LEAKING+'|fail\\w*|blow\\s?-?\\s?out)\\b'),
  new RegExp('\\b'+LEAKING+'\\b(?:\\s+\\w+){0,4}?\\s+(?:'+JOIN+'|revers\\w*|closure|closed|ileostomy|colostomy|urostomy|stoma|conduit|hartmann\\w*|colectomy|hemicolectomy|resection)\\b'),
  /\banastomotic\s+(?:necro\w*|strictur\w*|stenos\w*)|\b(?:strictur\w*|stenosis|necrosis|failure)\s+(?:of|at|in)\s+(?:\w+\s+){0,3}?anastomo\w*|\b(?:failed|strictured|stenosed|necrotic)\s+(?:\w+\s+)?anastomo\w*/,
  /\b(?:staple\s?line|suture\s?line|stump|reversal|closure)\s+(?:leak\w*|dehisc\w*|break\s?down)\b/,
  /\bcomplicated\s+by\s+(?:an?\s+)?(?:\w+\s+)?(?:leak\w*|dehiscence|break\s?down)\b|\bpost\s?-?\s?op\w*\s+(?:\w+\s+){0,2}(?:leak\w*|complications?|collections?|abscess|sepsis|bleed\w*|haemorrhage|peritonitis|perforation|obstruction)\b/,/\bcomplications?\s+(?:of|from|after|post|following)\b/,/\bsurgical\s+complications?\b/,
  /\biatrogenic\b|\b(?:inadvertent|accidental)\s+(?:\w+\s+)?(?:enterotom\w*|injur\w*|perforat\w*)/,
  /\b(?:injur\w*|perforat\w*|damage)\b(?:\s+\w+){0,4}?\s+(?:during|post|after|following)\s+(?:\w+\s+){0,3}?(?:surgery|operation|procedure|adhesiolysis|insertion|stent\w*|dilat\w*|biops\w*|caesar\w*|\w+oscopy|\w+ectomy|\w+otomy)\b/,/\bat\s+(?:colonoscopy|endoscopy)\b/,/\bpost\s?-?\s?(?:colonoscopy|polypectomy|endoscopy|ercp)\s+(?:\w+\s+)?perforat\w*/,/\bburst\s+abdomen\b/,
  // Trouble of an earlier stoma that needed a new one.
  /\bparastomal\b|\bperistomal\b|\b(?:stoma|stomal|ileostomy|colostomy|urostomy|conduit)\s+(?:retract\w*|prolaps\w*|necro\w*|stenos\w*|hernia\w*|ischa?em\w*|strictur\w*|complication\w*|separation)|\b(?:retract(?:ed|ion|ing)|prolaps(?:e|ed|ing)|necro(?:tic|sis)|stenos(?:ed|is)|strictured?|ischa?emic|sloughy|non\s?-?functioning)\s+(?:of\s+)?(?:the\s+|an?\s+)?(?:end\s+|loop\s+)?(?:stoma|ileostomy|colostomy|urostomy|conduit)\b/);
const ILLNESS=[
  [OTHER,/\bradiation\s+(?:induced\s+)?(?:\w+\s+)?(?:proctitis|enteritis|colitis|proctocolitis|damage|necrosis|stricture|stenosis|fistula\w*|enteropathy)\b|\bradionecrosis\b/],
  [CANCER,any(/\w*(?:cancer|carcinom)\w*/,/\badeno\s?-?ca\b/,/\bmalignan\w*/,/\b(?:crc|scc|tcc|gist|mets?)\b/,/\bca\b(?!\s*-?\d)/,/\b(?:lymphoma|sarcoma|melanoma|myeloma|carcinoid|mesothelioma|teratoma|seminoma|chordoma|pseudomyxoma)\b/,
    /\bmetasta\w*/,/\burothelial\b/,/\bneuro\s?-?endocrine\b/,/\bperitoneal\s+(?:deposits|disease|nodules)\b/,/\bomental\s+cake\b/,/\b[cpy]{0,2}t[1-4][a-d]?\s?n[0-3x]/,/\bdukes?\s+[a-d]\d?\b/)],
  [IBD,/\bcrohns?\b|\bulcerative\s+(?:\w+\s+)?(?:pan\s?-?)?(?:colitis|proctitis|proctocolitis)\b|\bibd\b|\binflammatory\s+bowel\b|\bindeterminate\s+colitis\b|\bpouchitis\b|\b(?:failed|failing|failure\s+of)\s+(?:\w+\s+)?pouch\b|\bpouch\s+failure\b|\buc\b(?!\s+(?:in|insert\w*|remov\w*|drain\w*|cath\w*))/],
  [DIV,/\bdiverticul\w*|\bhinchey\b/],
  [CANCER,any(/\w*tumou?rs?\b/,/\bneoplas\w*/,/\b(?:adenomas?|dysplasia|tva)\b/,/(?<!\b(?:diverticular|inflammatory|appendix|appendi\w+|phlegmonous|faecal|fecal|body|bowel)\s)\bmass(?:es)?\b(?!\s+(?:closure|index))/,
    /\b(?:rectal|recto\s?-?sigmoid|colonic|colon|bowel|sigmoid|caecal|cecal|bladder|anal|pelvic|ovarian|obstructing|stenosing|constricting|annular|polypoid|ulcerated|flexure|ascending|descending|transverse)\s+(?:lesion|growth)s?\b/)],
  [BLAD,/\bneuro(?:genic|pathic)\s+bladder\b|\b(?:interstitial|ha?emorrhagic|chronic|radiation)\s+cystitis\b|\burinary\s+incontinence\b|\b(?:contracted|overactive|hypotonic|atonic|painful|small\s+capacity|non\s?-?functioning)\s+bladder\b|\bbladder\s+(?:pouch|dysfunction|pain|outlet)\b|\burethral\s+(?:stricture|stenosis)\b|\bureteric\s+(?:stricture|stenosis|obstruction)\b/],
  [CONG,/\bhirschsprungs?\b|\bimperforate\b|\banorectal\s+malformation\b|\bcongenital\b|\batresia\b|\bmeconium\b|\bspina\s+bifida\b|\bexstrophy\b|\bmalrotation\b|\bgastroschisis\b|\bexomphalos\b|\bomphalocele\b|\bcloaca\w*|\bvacterl\b|\bnecroti[sz]ing\s+enterocolitis\b|\bnec\b/],
  [CANCER,/\bpolyps?\b/,'why'],
  [INJ,/\binjur\w*/,'why'],
  [INJ,/\btrauma(?:tic|tised|tized)?\b|\bpolytrauma\b|\bstab(?:bed|bing)?\b(?!\s+incision)|\bgun\s?-?shot\b|\bgsw\b|\b(?:rta|rtc|mva)\b|\bimpal\w*|\blacerat\w*|\bfractur\w*|\bobstetric\s+tear\b|\b(?:third|fourth|3rd|4th)\s+degree\s+tear\b/],
  [PERI,/\bfournier\w*|\bnecroti[sz]ing\s+fasciitis\b|\bhidradenitis\b|\bpilonidal\b|\b(?:perianal|perirectal|perineal|perineum|ischio\s?-?rectal|ischio\s?-?anal|supralevator|anal|buttocks?|gluteal|groin|scrotal)\b[^,;.]{0,40}\b(?:abscess\w*|sepsis|infect\w*|gangren\w*)\b|\b(?:abscess\w*|sepsis|infect\w*|gangren\w*)\b[^,;.]{0,40}\b(?:perianal|perineal|perineum|perirectal|buttocks?|gluteal|groin|scrotum)\b|\b(?:sacral|sacrum|pressure|decubitus|ischial|trochanteric)\s+(?:\w+\s+)?(?:sores?|ulcers?|wounds?|sepsis|osteomyelitis|injur\w*)\b|\bbed\s?sores?\b/],
  [PERI,/\b(?:perianal|perineal|perineum|buttocks?|gluteal|groin|anal)\b[^,;.]{0,40}\b(?:wounds?|ulcer\w*|collections?|break\s?down|dehiscence|sinus)\b|\bwounds?\b[^,;.]{0,40}\b(?:perianal|perineal|perineum|buttocks?|gluteal|groin)\b|\bburns?\b/,'why'],
  [FUNC,/\b(?:faecal|fecal|bowel|anal|stool|double)\s+incontinen\w*|\bincontinen\w*\s+(?:of|to|for)\s+(?:both\s+)?(?:faeces|feces|stools?|solids?|liquids?)\b|\bsoiling\b|\bneurogenic\s+bowel\b|\bslow\s?-?\s?transit\b|\bobstructed\s+defa?ecation\b|\bmegarectum\b|\bneurological\b|\bmultiple\s+sclerosis\b|\b(?:para|tetra|quadri)pleg\w*|\bcauda\s+equina\b|\b(?:anal\s+)?sphincter\s+(?:dysfunction|failure|incompetence|defect)\b/],
  [VOLV,/\bvolvul\w*/],
  [FIST,/\bfistul\w*|\b(?:rvf|cvf|ecf|vvf)\b/],
  [OTHER,/\bendometrio\w*|\bpolyposis\b|\b(?:fap|lynch)\b/],
  [OTHER,/\bprolaps\w*|\bprocidentia\b|\bsolitary\s+rectal\s+ulcer\b|\banal\s+(?:pain|fissure|stenosis)\b/,'why'],
  // The words of a cancer that came back, or of treatment that is only for cancer.
  [CANCER,t=>/\brecurrence\b|\brecurrent\s+(?:disease|rectal|pelvic)\b/.test(t)&&!/\b(?:hernia|prolaps|symptom|infect|bleed|pain|obstruct|stone)/.test(t)],
  [CANCER,/\bneo\s?-?adj\w*|\bchemo\s?-?\s?rad\w*|\b(?:lc)?crt\b|\bhipec\b|\bcyto\s?-?reducti\w*|\bdebulking\b|\bexenteration\b|\bradical\s+(?:cystectomy|cystoprostatectomy|hysterectomy)\b|\b(?:ta)?tme\b|\bmeso\s?-?rectal\s+excision\b|\belape\b|\bmetastasectomy\b|\bbiopsy\s+proven\b/]];
// A colitis whose kind is not written may be Crohn's or ulcerative colitis: counted, and looked up in the other records.
const VAGUE=/\b(?:pan)?colitis\b|\btoxic\s+megacolon\b|\bclostridium\b|\bpseudomembranous\b|\benterocolitis\b|\bproctitis\b|\bproctocolitis\b/;
/* Emergencies count when no illness is written; the one written first is the main one. */
const EMERGENCY=[
  [ISCH,/\bischa?em\w*(?!\s+(?:heart|stroke|cardi\w*|limb|leg|foot))|(?<!\b(?:myocardial|cerebral|lacunar|pulmonary)\s)\binfarct\w*|\bnecro(?:sis|tic|sed)\b(?!\s+(?:tissues?|skin|fat|oment\w*|wounds?|slough|pancrea\w*))|\bgangren\w*|\bdead\s+bowel\b|\bnon\s?-?viable\b|\bmesenteric\s+(?:thromb\w*|embol\w*|occlusion)\b|\bsm[av]\s+(?:thromb\w*|embol\w*|occlusion)\b/],
  [OBST,/\bobstruct\w*|\b(?:s|l)bo\b|\bio\b|\bstrangulat\w*|\bincarcerat\w*|\bintussuscept\w*|\bogilvies?\b|\bmegacolon\b|\bgallstone\s+ileus\b|\bbezoar\b|\bclosed\s+loop\b/],
  [PERF,/\bperforat(?!or)\w*|\bperf(?:s|ed|d)?\b|\bperitonitis\b|\bpneumoperitoneum\b|\bfree\s+(?:air|gas)\b|\b(?:faecal|fecal|purulent|feculent)\s+(?:contamination|fluid|matter)\b|\bruptured?\s+(?:\w+\s+)?(?:bowel|colon|sigmoid|caecum|viscus|appendix)\b|\b(?:pelvic|abdominal|abdomino\s?-?pelvic|intra\s?-?abdominal|paracolic|pericolic|psoas|iliac|subphrenic|tubo\s?-?ovarian|appendi\w+)\s+(?:abscess\w*|sepsis|collections?|mass)\b|\bappendicitis\b/],
  [OTHER,/\b(?:gi|pr|rectal|colonic|massive|per\s+rectal)\s+(?:bleed\w*|ha?emorrhag\w*)\b|\b[lu]gib\b|\bangiodysplasia\b/],
  [FUNC,/\bconstipat\w*|\bincontinen\w*|\bimpaction\b|\bdysmotility\b/]];
const STUCK=/\badhesion\w*|\badherent\b|\b(?:frozen|hostile)\s+(?:abdomen|pelvis)\b/;
// Weaker words: only as what the stoma was "due to".
const DUE=[[OBST,STUCK],[OBST,/\badhesiolys\w*|\bhernia\w*|\bstrictur\w*|\bstenos\w*|\bkink\w*|\bo?edematous\b|\bileus\b/],[PERF,/\babscess\w*|\bsepsis\b|\bseptic\b|\bcollections?\b/],[LEAK,/\bleak\w*|\bbreak\s?down\b|\bdehisc\w*|\bcomplications?\b|\bretract\w*/],
  [OTHER,/\bbleed\w*|\bha?emorrhag\w*|\bpancreatitis\b|\btubercul\w*|\bamyloid\w*|\bvasculitis\b|\bbehcets?\b|\bmeckels?\b|\bforeign\s+body\b/]];
// Operations that are nearly always for one illness: a suggestion, never counted by itself.
const USUAL=[[CANCER,/\babdomino\s?-?\s?perineal(?:\s+(?:resection|excision))?|\bap\s+resection\b|\bape?r\b|\bape\b|\b(?:ultra\s?-?\s?)?(?:low\s+)?anterior\s+resection\b|\bu?lar\b|\bcysto\s?-?prostatectomy\b|\bcystectomy\b|\bpalliat\w*|\binoperable\b|\b(?:un|ir)resectable\b|\boncolog\w*|\bchemo\w*|\bradiotherapy\b|\bhysterectomy\b|\boophorectomy\b/],
  [IBD,/\b(?:pan\s?-?)?proctocolectomy\b|\b(?:sub\s?-?\s?)?total\s+colectomy\b|\bcompletion\s+(?:proctectomy|colectomy)\b|\bileo\s?-?anal\s+pouch\b/]];
// A cancer elsewhere is not why a bowel was brought out.
const ELSEWHERE=/\b(?:breast|lung|thyroid|skin|prostat\w*|renal|kidney|brain|throat|laryn\w*|basal)\b/;

/* ── THE READING ──────────────────────────────────────────────────────────── */
const STOP='[,;.()]|\\s-\\s|$',BECAUSE='due to|secondary to|because|caused by';
const WHY=/\b(due to|secondary to|because of|caused by|as a result of|owing to|in view of|on account of|for|indications?|reasons?|diagnos[ie]s)\b\s*:?\s*/g;
const CAUSE=/^(?:due|secondary|because|caused|as a|owing)/;
const re=s=>new RegExp(s,'g');
// Written with a question mark or as a suspicion.
const MAYBE=re('(?:\\?+\\s*|\\b(?:suspected|suspicious (?:of|for)|suspicion of|(?<!\\bas )possibl[ey]|query|queried|likely|rule out|to exclude|cannot exclude|could be|might be|may be)\\b\\s*)([a-z][^,;.()?]*?)(?=\\s+(?:'+BECAUSE+'|for|causing|with|and|post|after|following|but|in)\\b|\\s*\\?|\\s*(?:'+STOP+'))');
// What was there before: KNOWN is still there, TREATED was dealt with at an earlier operation.
const KNOWN=re('\\b(?:known (?:case of |to have |with )?|background (?:of )?|in an? (?:patient|lady|gentleman|man|woman) (?:with|known)(?: case of)? )(.*?)(?=\\b(?:'+BECAUSE+'|presenting|presented|now)\\b|'+STOP+')');
const TREATED=re('\\b(?:status post|history of|previous(?:ly)?|prior|past (?:medical|surgical) history|pmh\\w*|psh\\w*|following|after|post)\\b(?!\\s?-?\\s?(?:op|natal|partum))(.*?)(?=\\b(?:'+BECAUSE+'|presenting|presented|now)\\b|'+STOP+')');
const PAST=re('\\b(?:history of|previous(?:ly)?|prior|past (?:medical|surgical) history|pmh\\w*|psh\\w*)\\b(.*?)(?=\\b(?:'+BECAUSE+')\\b|'+STOP+')');

function tidy(text){
  let t=String(text||'').toLowerCase().replace(/[’'`´]/g,'').replace(/æ/g,'ae').replace(/œ/g,'oe').replace(/[–—]/g,' - ').replace(/[\r\n]+/g,'. ').replace(/\s+/g,' ');
  t=t.replace(/\b(?:[a-z]\.){2,}/g,m=>m.replace(/\./g,'')+' ')                       // k.c.o., S.B.O.
    .replace(/\b(?:2|sec)\s*(?:°|º|ry|nd(?:ary)?|\.)\s*to\b/g,'secondary to').replace(/\bsec\s+to\b/g,'secondary to')
    .replace(/\bd\/t\b/g,'due to').replace(/\bk\/?c\/?o?\b/g,'known case of').replace(/\bh\/o\b|\bhx(?: of)?\b/g,'history of').replace(/\bs\/p\b/g,'status post').replace(/\br\/o\b/g,'rule out')
    .replace(/\bca\.\s*(?=[a-z])/g,'ca ').replace(/\bc\.?\s?diff\w*/g,'clostridium').replace(/\bperf\.\s*/g,'perf ');
  t=t.replace(/\blee?c?k(?=s|ed|ing|age|\b)/g,'leak').replace(/[a-z]{5,}/g,spell);
  return t.replace(/\bmuco?us\s+fistul\w*/g,' ').replace(/\bfistul\w*\s+(?:bag|pouch|manager|appliance)s?\b/g,' ').replace(/\b(?:av|arterio\s?-?venous)\s+fistul\w*/g,' ')
    .replace(/\bpost\s?-?\s?(?:radiation|radiotherapy|rt)\s+(?=(?:\w+\s+)?(?:proctitis|enteritis|colitis|proctocolitis|cystitis|damage|necrosis|stricture|stenosis|fistul|enteropathy|chang))/g,'radiation ').replace(/\bradiation\s+(?:injur|chang)\w*/g,'radiation damage')
    .replace(/\b(ischa?emic|necrotic|gangrenous)\s+colitis\b/g,'$1 bowel').replace(/\bspinal\s+(?:cord\s+)?(?:injur\w*|lesion\w*|compression)/g,'neurological').replace(/\bbladder\s+diverticul\w*/g,'bladder pouch').replace(/\bmeckels?\s+diverticul\w*/g,'meckels')
    .replace(/\bof\s+(?:the\s+|an?\s+)?(?:previous|existing|old|earlier|first)\s+(?=(?:\w+\s+){0,2}(?:stoma|ileostomy|colostomy|urostomy|conduit|anastomo))/g,'of the ').replace(/\bleak\s+tests?\b/g,' ').replace(/\b(?:bile|urin\w*|appliance|bag|pouch|csf)\s+leak\w*/g,' ').replace(/\b(?:un|non)\s?-?\s?obstruct\w*/g,' ').replace(/\bnon\s?-?\s?malignan\w*/g,' ')
    // What a stoma is meant to prevent is not why it was needed.
    .replace(/\b(?:to\s+reduce|(?:to\s+)?(?:prevent|avoid|protect|minimi[sz])\w*)\b[^,;.()]*?(?=\b(?:due to|for|secondary to|because)\b|[,;.()]|\s-\s|$)/g,' ').replace(/\b(?:risk|in\s+case)\s+of\s+[^,;.()]*?(?=\b(?:due to|secondary to|because)\b|[,;.()]|\s-\s|$)/g,' ')
    .replace(/\b(?:family\s+history|fhx?)\b[^,;.()]*/g,' ')
    .replace(/\b[a-z]+\s+(?:was\s+|were\s+)?(?:excluded|ruled\s+out|unlikely|not\s+(?:seen|found|identified))\b/g,' ')
    .replace(/\b(?:no|not|nil|without|denies|never|unlikely|negative\s+for|free\s+of|absence\s+of)\s+[^,;.()]*?(?=\b(?:but|due\s+to|for|secondary\s+to|because|caused\s+by)\b|\s-\s|[,;.()]|$)/g,' ')
    // "malignancy?" is "? malignancy"; "likely due to" is a likely cause.
    .replace(/([a-z][a-z \/-]*?)\s*\?+(?=\s*(?:[,;.()]|$|-\s))/g,(m,w)=>{const at=Math.max(0,...[...w.matchAll(/\b(?:due to|secondary to|because of|caused by|for|with|and)\s/g)].map(x=>x.index+x[0].length));return w.slice(0,at)+'? '+w.slice(at);})
    .replace(/(?:\?+|\b(?:likely|possibly|suspected(?: to be)?))\s*(due to|secondary to|caused by)\s+/g,'$1 ? ')
    .replace(/\s+/g,' ').trim();
}
// The illness in these words, or ''. why: they stand after "due to", "for"…
function illness(t,why){
  if(SURGICAL.test(t))return LEAK;
  for(const [label,rule,only] of ILLNESS){
    if(only&&!why)continue;
    if(typeof rule==='function'?rule(t):rule.test(t))return label;
  }
  return '';
}
function first(list,t){
  let best='',at=1e9;
  for(const [label,rule] of list){const m=rule.exec(t);if(m&&m.index<at){at=m.index;best=label;}}
  return best;
}
const emergency=t=>(VAGUE.test(t)?COLITIS:'')||first(EMERGENCY,t);
function phrases(t){
  const out=[];let m;WHY.lastIndex=0;
  while((m=WHY.exec(t))){
    const rest=t.slice(m.index+m[0].length),end=rest.search(/[.;)]/);
    out.push({t:end<0?rest:rest.slice(0,end),cause:CAUSE.test(m[1])});
  }
  return out;
}
const pick=(t,r)=>[...t.matchAll(r)].map(m=>m[1]).join(' , ');
function judge(t){
  // A leak or another trouble of an operation is why a new stoma was needed, even when it is written after "post".
  if(SURGICAL.test(t.replace(PAST,' ')))return {reason:LEAK,sure:true};
  const known=pick(t,KNOWN),rest=t.replace(KNOWN,' , '),treated=pick(rest,TREATED),fore=rest.replace(TREATED,' , ');
  let soft='';
  // The bowel illness a patient still has is what caused today's emergency, fistula or abscess; one treated before is not.
  const had=known&&!ELSEWHERE.test(known)?illness(known,true)||(VAGUE.test(known)?COLITIS:''):'',behind=[CANCER,IBD,DIV].includes(had);
  const found=r=>({reason:behind&&(r===FIST||r===PERI&&had===IBD)?had:r,sure:true});
  for(const p of phrases(fore)){
    const r=illness(p.t,true);if(r)return found(r);
    const e=emergency(p.t);if(e&&(!soft||p.cause))soft=e;else if(!soft)soft=first(DUE,p.t);
  }
  const whole=illness(fore,false);if(whole)return found(whole);
  soft=soft||emergency(fore);
  if(had&&(!soft||behind))return {reason:had,sure:true};
  if(soft)return {reason:soft,sure:false};
  const before=treated&&!ELSEWHERE.test(treated)?illness(treated,true)||emergency(treated):'';
  return {reason:before,sure:!!before};
}
const done=new Map(),NOTHING={reason:'',sure:false,maybe:'',because:''};
/* read("words") → {reason, sure, maybe, because}
     reason   one of LIST, or '' when the words do not say it
     sure     true for an illness, false for an emergency with no illness written
     maybe    what the nurse is asked to confirm: written with a question mark, or
              usual for that operation; because: '?' or the words behind it
   asReason: the words are an indication or a diagnosis, not a whole operation.  */
function read(text,asReason){
  const key=(asReason&&String(text||'').trim()?'due to ':'')+String(text||'').trim();if(!key)return NOTHING;
  const had=done.get(key);if(had)return had;
  const said=[...key.matchAll(/\breason[a-z ]*:\s*([^.;\n]+)/gi)].map(m=>m[1].trim().toLowerCase()).reverse().map(w=>LIST.find(r=>r.toLowerCase()===w)||WAS[Object.keys(WAS).find(r=>r.toLowerCase()===w)]).find(Boolean);
  const t=tidy(key),guess=pick(t,MAYBE),r=said?{reason:said,sure:true}:judge(t.replace(MAYBE,' '));
  const out={reason:r.reason,sure:r.sure,maybe:'',because:''};
  if(!r.sure&&guess){
    const g=illness(guess,true),e=emergency(guess)||first(DUE,guess);
    if(!out.reason&&g&&e)out.reason=e;                 // "likely diverticular perforation": the perforation is there
    const m=g||(out.reason?'':e);
    if(m&&m!==out.reason){out.maybe=m;out.because='?';}
  }
  if(!out.reason&&!out.maybe){for(const [label,rule] of USUAL.concat([[OBST,STUCK]])){const m=rule.exec(t);if(m){out.maybe=label;out.because=m[0];break;}}}
  if(done.size>20000)done.clear();
  done.set(key,out);return out;
}
// The name used today for a reason a nurse chose. '' = the old name said no illness, so the words are read again.
function nameOf(chosen,text){
  const c=String(chosen||'').trim();if(!c||LIST.includes(c))return c;
  if(WAS[c])return WAS[c];
  if(c==='Protecting a bowel anastomosis')return '';
  if(c==='Bowel emergencies'){const r=read(text).reason;return [OBST,VOLV,PERF,ISCH].includes(r)?r:'';}
  return c;
}
root.StomaReasons={LIST,read,nameOf,test:{tidy,spell,judge,KEYS,REAL,slips}};
})(typeof window!=='undefined'?window:globalThis);
