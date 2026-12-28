// Why a stoma was formed, read from the recorded operation (assets/stoma-reasons.js).
// Every wording here is made up for this test: none is a patient's.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const box={};new Function('window',fs.readFileSync(path.join(__dirname,'../../assets/stoma-reasons.js'),'utf8'))(box);
const {LIST,read,nameOf,test:inner}=box.StomaReasons;
const [CANCER,DIV,IBD,COLITIS,OBST,VOLV,PERF,ISCH,LEAK,FIST,PERI,INJ,FUNC,BLAD,CONG,OTHER]=LIST;
// "reason" · "reason?" only an emergency, or a colitis of no named kind · "reason (other?)" the nurse is asked about the other · "(other?)" nothing is counted, only asked.
const said=(t,as)=>{const r=read(t,as);return (r.reason?r.reason+(r.sure?'':'~'):'')+(r.maybe?`(${r.maybe}?)`:'');};
const check=(name,want)=>test(name,()=>{for(const [words,reason] of want)assert.equal(said(words),reason,words||'(nothing written)');});

check('the illness comes before the emergency it caused',[
  ['Hartmanns procedure due to perforated diverticulitis with faecal peritonitis',DIV],['Loop colostomy due to large bowel obstruction secondary to rectal cancer',CANCER],
  ['Small bowel resection and end ileostomy due to perforation secondary to metastatic ovarian cancer',CANCER],['Hartmanns due to obstruction secondary to diverticular stricture',DIV],
  ['Loop ileostomy due to bowel obstruction, known Crohns',IBD],['Loop colostomy due to obstruction in a patient with known rectal cancer',CANCER],['K/C/O rectal cancer. Loop colostomy due to obstruction',CANCER],
  ['Obstructed sigmoid Ca, perforated caecum. Subtotal colectomy + end ileostomy',CANCER],['Hartmanns due to colovesical fistula secondary to diverticular disease',DIV],['Loop colostomy due to perianal sepsis in a patient with known Crohns',IBD],
  ['Hartmanns due to sigmoid perforation. Histology: adenocarcinoma pT3N0',CANCER],['Hartmanns due to sigmoid perforation. Histology: no malignancy, diverticular disease',DIV]]);
check('an emergency counts when no illness is written',[
  ['Laparotomy due to adhesional small bowel obstruction',OBST+'~'],['Hartmanns due to stercoral perforation',PERF+'~'],['End ileostomy due to ischaemic bowel',ISCH+'~'],['Hartmanns due to pelvic abscess',PERF+'~'],['Laparotomy, dead bowel, end jejunostomy',ISCH+'~'],
  ['End ileostomy due to closed loop SBO, gangrenous ileum',OBST+'~'],['Hartmanns due to incarcerated hernia with necrotic bowel',OBST+'~'],['Colostomy due to pseudo-obstruction',OBST+'~'],['Hartmanns due to sigmoid volvulus',VOLV],
  ['Subtotal colectomy due to acute severe colitis',COLITIS+'~'],['Subtotal colectomy due to C. diff colitis with toxic megacolon',COLITIS+'~'],['Colectomy for ischaemic colitis',ISCH+'~'],['Subtotal colectomy due to massive lower GI bleed',OTHER+'~']]);
check('each of the other reasons',[
  ['Anterior resection with defunctioning loop ileostomy for rectal cancer',CANCER],['Colostomy due to large pelvic mass',CANCER],['Colostomy due to tubulovillous adenoma of rectum',CANCER],['Pelvic exenteration for recurrent disease',CANCER],['Cystectomy and ileal conduit for bladder TCC',CANCER],['Loop colostomy pre chemo-radiotherapy',CANCER],
  ['Subtotal colectomy, UC',IBD],['Ileostomy due to indeterminate colitis',IBD],['Loop colostomy due to colovesical fistula',FIST],['Colostomy d/t RVF post hysterectomy',FIST],
  ['Loop colostomy due to Fourniers gangrene',PERI],['Loop colostomy due to grade 4 sacral sores',PERI],['Loop colostomy due to stab wound to the abdomen',INJ],['Loop colostomy due to third degree tear',INJ],
  ['Sigmoid colostomy due to faecal incontinence',FUNC],['Loop colostomy due to spinal cord injury',FUNC],['Subtotal colectomy due to slow transit constipation',FUNC],['Ileal conduit for neurogenic bladder secondary to spina bifida',BLAD],['Ileal conduit due to interstitial cystitis',BLAD],
  ['Loop colostomy due to imperforate anus',CONG],['Ileostomy due to Hirschsprungs disease',CONG],['Loop ileostomy due to bowel endometriosis',OTHER],['Total colectomy due to FAP',OTHER],['Loop colostomy due to radiation proctitis',OTHER]]);
check('trouble of an operation, or of the stoma before it',[
  ['Re-laparotomy and end ileostomy due to anastomotic leak post right hemicolectomy for caecal cancer',LEAK],['End ileostomy due to leak from the ileostomy closure',LEAK],['End colostomy due to iatrogenic rectal perforation',LEAK],['Hartmanns due to sigmoid perforation following colonoscopy',LEAK],
  ['Loop ileostomy due to postoperative collection',LEAK],['New end colostomy due to retraction of the previous colostomy',LEAK],['Repair of parastomal hernia and formation of a new colostomy',LEAK],['Colostomy due to prolapsed ileostomy',LEAK],
  // Written, but not what happened this time.
  ['Low anterior resection and loop ileostomy for rectal cancer. Leak test negative',CANCER],['Hartmanns due to bowel obstruction. Previous anastomotic leak in 2019',OBST+'~'],['Resection of necrotic bowel and stapled anastomosis, covering loop ileostomy',ISCH+'~']]);
check('"no" and "not" are not counted; what was treated before is background; other organs are not the bowel',[
  ['Loop ileostomy, no evidence of malignancy, due to obstruction',OBST+'~'],['Hartmanns due to sigmoid perforation, malignancy excluded',PERF+'~'],['Loop ileostomy, history of colon cancer, now SBO due to adhesions',OBST+'~'],['K/C/O breast cancer. Hartmanns due to perforated sigmoid',PERF+'~'],
  ['Hartmanns due to obstruction. PMH: ischaemic heart disease, myocardial infarction',OBST+'~'],['Loop ileostomy following low anterior resection for rectal cancer',CANCER],['Hartmanns procedure, mass closure',''],['Loop ileostomy, UC in situ','']]);
check('a question mark, or what is usual for an operation, is only asked, never counted',[
  ['Hartmanns due to sigmoid cancer?',`(${CANCER}?)`],['Hartmanns due to ?diverticulitis',`(${DIV}?)`],['Hartmanns for likely diverticular perforation',`${PERF}~(${DIV}?)`],['End ileostomy due to perforated terminal ileum ?Crohns',`${PERF}~(${IBD}?)`],['Loop colostomy to rule out malignancy',`(${CANCER}?)`],
  ['Abdominoperineal resection',`(${CANCER}?)`],['Low anterior resection with loop ileostomy to protect the anastomosis from leaking',`(${CANCER}?)`],['Panproctocolectomy and end ileostomy',`(${IBD}?)`],['Laparotomy, dense adhesions, loop ileostomy',`(${OBST}?)`]]);
check('nothing is invented when nothing is said',[['',''],['Hartmanns procedure',''],['Formation of loop colostomy',''],['Loop ileostomy performed for diversion',''],['Reversal of Hartmanns with loop ileostomy',''],['Hartmanns performed. Bowel structure normal','']]);
check('spelling slips, short forms and joined words',[
  ['Hartmans due to perforated divertculitis',DIV],['Colostomy due to anastomoticleak',LEAK],['Loop ileostomy due to rectalcancer',CANCER],['Loop colostomy duetocancer of rectum',CANCER],['Ileostomy due to chrohns disease',IBD],['Subtotal colectomy due to ulcerativ collitis',IBD],
  ['End ileostomy due to ischemic bowel',ISCH+'~'],['Colostomy due to faecal incontinance',FUNC],['Hartmanns due to volvolus of sigmoid',VOLV],['Hartmanns due to Ca. sigmoid',CANCER],['Loop colostomy 2° to rectal ca',CANCER],['Colostomy due to LBO sec to rectosigmoid growth',CANCER]]);

test('proper words are never turned into an illness',()=>{
  for(const w of ['colostomy','cystotomy','retention','infection','reaction','performed','cancelled','perineal','anterior','stricture'])assert.equal(inner.spell(w),w);
  for(const w of inner.KEYS)assert.equal(inner.spell(w),w,w);
});
test('an indication or a diagnosis alone; a reason written out; the names used before',()=>{
  assert.equal(said('Perforated diverticulitis',true),DIV);assert.equal(said('Polyps',true),CANCER);assert.equal(said('',true),'');
  assert.equal(said('Loop ileostomy. Reason for stoma formation: Fistula.'),FIST);assert.equal(said('Loop ileostomy. Reason: Cancer'),CANCER);
  for(const r of LIST)assert.equal(nameOf(r,''),r);
  assert.deepEqual(['Cancer','Complicated diverticulitis','Adhesions','Tumour / mass (malignancy not stated)','Faecal incontinence','Protecting a bowel anastomosis',''].map(n=>nameOf(n,'')),[CANCER,DIV,OBST,CANCER,FUNC,'','']);
  assert.equal(nameOf('Bowel emergencies','Hartmanns due to sigmoid volvulus'),VOLV);
});
test('every answer is a name of the list, and a thousand wordings are read in a moment',()=>{
  const start=Date.now();
  for(let i=0;i<1000;i++){const r=read(`Loop ileostomy ${i} due to obstrucion of the sigmoid colon and a perforated diverticulum, post laparotomy ${i*7}`);assert.ok(LIST.includes(r.reason));}
  assert.ok(Date.now()-start<3000,`${Date.now()-start} ms`);
});
