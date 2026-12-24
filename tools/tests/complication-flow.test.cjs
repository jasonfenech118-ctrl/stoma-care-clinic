'use strict';
// "Is this a complication?" (assets/complication-flow.js): which words are asked about, what an answer does to the
// patient's list, and what the nurse reads. Made-up records only.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),vm=require('vm');
const read=f=>fs.readFileSync(path.join(__dirname,'..','..',f),'utf8');
const F=require(path.join(__dirname,'../../assets/complication-flow.js'));
const plain=x=>JSON.parse(JSON.stringify(x));
const text=html=>html.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();
const buttons=html=>[...html.matchAll(/<button[^>]*data-cf="([^"]+)"[^>]*>([^<]*)</g)].map(m=>m[1]+': '+m[2]);
const ONE=[{uid:'base',label:'Loop Ileostomy'}],TWO=[{uid:'base',label:'End Ileostomy'},{uid:'x2',label:'Mucus Fistula'}];
const STOMAS=[{uid:'base',slot:'base',number:1},{uid:'x2',slot:'later:x2',number:2}];

test('a complication word is asked about; one the text says is not there is left alone',()=>{
  for(const [t,want] of [
    ['Stoma healthy. Bleeding noted at 3 o’clock.','Bleeding'],['No bleeding.',''],['Nil bleeding',''],['no active bleeding seen',''],['No signs of bleeding or prolapse.',''],
    ['No prolapse, retraction, bleeding.',''],['No prolapse, bleeding noted','Bleeding'],['No prolapse and bleeding on cleaning','Bleeding'],['No pain or bleeding',''],
    ['No odour, bleeding or pain',''],['No pain, bleeding from stoma','Bleeding'],['No leak but bleeding or prolapse seen','Bleeding,Prolapse'],
    ['Not sure if prolapse or parastomal hernia','Prolapse,Parastomal hernia'],['Bleeding: nil',''],['Bleeding - no',''],['Prolapse not seen',''],['Prolapse was not noted',''],
    ['Bleeding has stopped','Bleeding'],['?prolapse','Prolapse'],['No bleeding at rest. Bleeding when cleaned','Bleeding'],
    ['**Bleeding** and __Prolapse__ {red}high output{/red}','Bleeding,Prolapse,High output'],['high\noutput','High output'],['Rebleeding risk',''],
    ['did not have any bleeding',''],['does not have prolapse',''],['Patient denies bleeding, prolapse or high output',''],['without mucocutaneous separation',''],
    ['No concerns. Bleeding noted','Bleeding'],['no longer bleeding',''],['non-bleeding ulcer',''],['Stoma is not healthy, bleeding','Bleeding'],
    ['granuloma + dermatitis','Granuloma,Dermatitis'],['no peristomal skin excoriation',''],['No skin excoriation / dermatitis',''],['Mild excoriation, no bleeding','Excoriation'],
    ['excoriation but no bleeding or prolapse','Excoriation'],['no change in bleeding','Bleeding'],['No further bleeding, prolapse still present','Prolapse'],
    ['Bleeding is nil',''],['No bleeding no prolapse',''],['',''],[null,'']])assert.equal(F.words(t).join(','),want,JSON.stringify(t));
  // The clinic's own words come with their own spelling, each once; a word that is said not to be there still counts as mentioned.
  assert.deepEqual(F.words('Skin redness and BLEEDING, bleeding again',['Skin redness','bleeding']),['Skin redness','bleeding']);
  assert.deepEqual(F.mentioned('No bleeding, some retraction'),['Bleeding','Retraction']);assert.deepEqual(F.words('No bleeding, some retraction'),['Retraction']);
});

test('the words asked about are the words underlined in a visit',()=>{
  const src=read('assets/visit-stoma-review.js'),a=src.indexOf('function terms(){'),b=src.indexOf('\n  }',a);
  const terms=vm.runInNewContext('('+src.slice(a,b+4)+')',{});
  assert.deepEqual(plain(terms()).sort(),[...F.STANDARD].sort());
  assert.ok(src.includes('window.VisitStomaReview={terms,'),'the other pages read the same list');
});

test('a saved text is shown exactly as written, with the asked words underlined and nothing run as a page',()=>{
  const t='**Bleeding** <b>x</b> & no prolapse. Then high\noutput';
  const html=F.marked(t);
  assert.deepEqual([...html.matchAll(/<span class="cf-word">([^<]*)<\/span>/g)].map(m=>m[1]),['Bleeding','high\noutput']);
  assert.equal(html.replace(/<\/?span[^>]*>/g,'').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&'),t);
  assert.ok(!html.includes('<b>'));
});

test('the list is read as the rest of the app reads it, and an older entry without a number keeps the same one',()=>{
  const html=read('index.html'),a=html.indexOf('function parseComplications(pat){'),b=html.indexOf('\n}',a);
  const parse=vm.runInNewContext('('+html.slice(a,b+2)+')',{});
  const rows=[{id:'k1',text:' Bleeding ',stoma:'base',stoma_uid:'base',date:'2026-12-01',status:'open',source:'Encounter',by:'Test Nurse',ref:{kind:'encounter',id:7},
      events:[{id:'e1',date:'2026-12-01',trend:'noted',source:'Encounter',ref:{kind:'encounter',id:7}},{id:'e2'}]},
    {name:'High output',on:'2026-11-02',note:'2 L a day',stoma:2},{text:'High output',date:'2026-11-02',stoma:'2'},{text:'Prolapse',status:'resolved',resolved_date:'2026-12-03'},{text:''},null,'x'];
  const still=l=>plain(l).map(c=>({...c,events:c.events.map(({id,...e})=>e)}));
  for(const v of [rows,JSON.stringify(rows),null,'','not a list',{}])assert.deepEqual(still(F.parse(v)),still(parse({complications:v})),JSON.stringify(v));
  const ids=F.parse(rows).map(c=>c.id);
  assert.deepEqual(ids,F.parse(JSON.stringify(rows)).map(c=>c.id),'the same each time');assert.equal(new Set(ids).size,ids.length,'and each its own');
  const r=F.apply(F.parse(rows),{resolve:[ids[1]]},{date:'2026-12-20'});assert.deepEqual(r.list.map(c=>c.status),['open','resolved','open','resolved'],'so Resolved finds the right one');
});

test('Yes puts it on the profile with where it came from; the same one is never listed twice',()=>{
  const who={date:'2026-12-24',by:'Test Nurse',source:'Encounter',ref:{kind:'encounter',id:'enc1'},stomas:STOMAS};
  const a=F.apply([],{add:[{text:'Bleeding',uid:'x2'}]},who);
  assert.equal(a.changed,true);assert.equal(a.list.length,1);
  const {id,events,...c}=a.list[0];
  assert.deepEqual(c,{text:'Bleeding',stoma:'later:x2',stoma_uid:'x2',date:'2026-12-24',status:'open',resolved_date:'',note:'',source:'Encounter',by:'Test Nurse',ref:{kind:'encounter',id:'enc1'}});
  assert.equal(events.length,1);assert.equal(events[0].trend,'noted');assert.deepEqual(events[0].ref,{kind:'encounter',id:'enc1'});assert.equal(a.event,events[0].id,'the save can be checked by it');
  const again=F.apply(a.list,{add:[{text:'bleeding',uid:'x2'}]},who);
  assert.equal(again.changed,false);assert.equal(again.list.length,1);assert.equal(again.done[0].what,'same');
  assert.equal(F.apply(a.list,{add:[{text:'Bleeding',uid:'base'}]},who).list.length,2,'the other stoma can have it too');
  // The number chosen on the form is kept, so a correction of the same form finds it.
  assert.equal(F.apply([],{add:[{text:'Prolapse',uid:'base',id:'mine'}]},who).list[0].id,'mine');
});

test('one whose stoma was not recorded takes the stoma of the answer; with one stoma there is nothing to say',()=>{
  const old=[{id:'k',text:'Bleeding',stoma:'',stoma_uid:'',date:'2026-12-01',status:'open',events:[{id:'e',date:'2026-12-01',trend:'noted'}]}];
  const r=F.apply(old,{add:[{text:'Bleeding',uid:'x2'}]},{date:'2026-12-24',stomas:STOMAS});
  assert.equal(r.list.length,1);assert.equal(r.list[0].stoma_uid,'x2');assert.equal(r.list[0].stoma,'later:x2');assert.equal(r.done[0].what,'tied');
  const one=F.apply(old,{add:[{text:'Bleeding',uid:'base'}]},{date:'2026-12-24',stomas:STOMAS.slice(0,1)});
  assert.equal(one.changed,false);assert.equal(one.list[0].stoma_uid,'');
  assert.equal(old[0].stoma_uid,'','the list given is never changed itself');
});

test('one that was resolved is opened again, not listed a second time; no date runs backwards',()=>{
  const old=[{id:'k',text:'Prolapse',stoma_uid:'base',date:'2026-11-01',status:'resolved',resolved_date:'2026-12-10',events:[]}];
  const r=F.apply(old,{add:[{text:'Prolapse',uid:'base'}]},{date:'2026-12-05',stomas:STOMAS});
  assert.equal(r.list.length,1);assert.equal(r.list[0].status,'open');assert.equal(r.list[0].resolved_date,'');
  assert.deepEqual(r.list[0].events.map(e=>[e.trend,e.date]),[['reopened','2026-12-10']],'not back before it was resolved');
  assert.equal(F.noted(r.list[0]).date,'2026-12-10','open since then');
  const s=F.apply([{id:'k',text:'Prolapse',date:'2026-12-20',status:'open',events:[]}],{resolve:['k']},{date:'2026-12-18'});
  assert.deepEqual([s.list[0].status,s.list[0].resolved_date],['resolved','2026-12-20'],'not resolved before it was noted');
});

test('Resolved, Not resolved and Remove; what is not on the list any more changes nothing',()=>{
  const l=[{id:'a',text:'Bleeding',date:'2026-12-01',status:'open',events:[]},{id:'b',text:'Prolapse',date:'2026-12-02',status:'open',events:[]}];
  const r=F.apply(l,{resolve:['a']},{date:'2026-12-24',by:'Test Nurse',source:'Patient record'});
  assert.deepEqual(r.list.map(c=>[c.id,c.status,c.resolved_date]),[['a','resolved','2026-12-24'],['b','open',undefined]]);
  assert.equal(F.apply(r.list,{resolve:['a']},{date:'2026-12-25'}).changed,false,'resolved by a colleague meanwhile');
  const back=F.apply(r.list,{reopen:['a']},{date:'2026-12-25'});assert.deepEqual([back.list[0].status,back.list[0].resolved_date],['open','']);
  const gone=F.apply(back.list,{remove:['a']},{});assert.deepEqual(gone.list.map(c=>c.id),['b']);assert.equal(gone.done[0].what,'removed');
  assert.equal(F.apply(gone.list,{remove:['a'],resolve:['a'],reopen:['a']},{}).changed,false);
  assert.equal(F.sentence(r.done.concat(back.done,gone.done)),'Bleeding (resolved); Bleeding (back again); Bleeding (removed)');
});

test('Undo on a ticket puts the entry back as it was, unless a colleague changed it since',()=>{
  const l=[{id:'a',text:'Bleeding',stoma_uid:'base',date:'2026-12-01',status:'open',events:[{id:'e1',date:'2026-12-01',trend:'noted'}]}],who={date:'2026-12-24',stomas:STOMAS.slice(0,1)};
  const r=F.apply(l,{resolve:['a']},who),x=r.done[0];
  assert.deepEqual(F.apply(r.list,{restore:[{id:'a',event:x.event,was:x.was}]},who).list,l);
  const n=F.apply(l,{add:[{text:'Prolapse',uid:'base'}]},who),y=n.done[0];
  assert.deepEqual(F.apply(n.list,{restore:[{id:y.id,event:y.event,was:y.was}]},who).list,l,'a new one goes away again');
  const later=plain(r.list);later[0].events.push({id:'zz',date:'2026-12-24',trend:'reopened'});
  const no=F.apply(later,{restore:[{id:'a',event:x.event,was:x.was}]},who);assert.equal(no.changed,false);assert.deepEqual(no.list,later);
});

test('the visit keeps one line for each complication when it is corrected',()=>{
  const done=[{what:'resolved',text:'Bleeding'}];
  assert.equal(F.sentences('Bleeding (new); Retraction (new)',done),'Retraction (new); Bleeding (resolved)');
  assert.equal(F.sentences('',done),'Bleeding (resolved)');
  assert.equal(F.sentences('Checked, none today',done),'Bleeding (resolved)','a sentence of the current version is not mixed in');
});

test('stomas are named as the nurse knows them: two of the same type are numbered, one that is gone says so',()=>{
  const all=[{uid:'a',slot:'base',number:1,type:'Loop Ileostomy',present:false,ended:'reversed'},{uid:'b',slot:'later:b',number:2,type:'End Colostomy',present:true},{uid:'c',slot:'later:c',number:3,type:'End Colostomy',present:true}];
  const entries=F.parse([{id:'1',text:'Bleeding',stoma_uid:'a',status:'open',date:'2026-12-01'},{id:'2',text:'Prolapse',stoma:'3',status:'open',date:'2026-12-02'},{id:'3',text:'Stenosis',status:'resolved'},{id:'4',text:'High output',status:'open'}]);
  const k=F.known(all,entries);
  assert.deepEqual(k.stomas,[{uid:'b',label:'End Colostomy (1)'},{uid:'c',label:'End Colostomy (2)'}],'to choose from: the ones the patient has');
  assert.equal(k.nameOf('a'),'Loop Ileostomy (reversed)');
  assert.deepEqual(k.open.map(c=>[c.text,c.uid,c.at]),[['Bleeding','a','Loop Ileostomy (reversed)'],['Prolapse','c','End Colostomy (2)'],['High output','','']]);
  assert.deepEqual(F.known([{uid:'a',number:1,type:'End Colostomy',present:false,ended:'reversed'}],[]).stomas.map(s=>s.uid),['a'],'with none left: those on record');
});

test('under a text: one question for each word, with a Yes for each stoma',()=>{
  const one=F.lines({words:['Bleeding'],stomas:ONE,open:[],a:F.blank(),later:'when you save the visit'});
  assert.equal(text(one),'Bleeding — is this a complication? Yes No');assert.deepEqual(buttons(one),['yes: Yes','no: No']);assert.match(one,/data-cf-uid="base"/);
  const two=F.lines({words:['Bleeding'],stomas:TWO,open:[],a:F.blank()});
  assert.deepEqual(buttons(two),['yes: Yes, End Ileostomy','yes: Yes, Mucus Fistula','no: No']);
  const a=F.answer(F.blank(),'yes',{text:'Bleeding',uid:'x2'});
  const said=F.lines({words:['Bleeding'],stomas:TWO,open:[],a,later:'when you save the visit'});
  assert.equal(text(said),'✓ Bleeding Mucus Fistula will show on the patient’s profile when you save the visit Also End Ileostomy Undo');
  assert.equal(text(F.lines({words:['Bleeding'],stomas:ONE,open:[],a:F.answer(F.blank(),'no',{text:'Bleeding'})})),'Not a complication: Bleeding Change');
  assert.equal(F.lines({words:[],stomas:ONE,open:[],a:F.blank()}),'','nothing to say, nothing shown');
  assert.equal(F.lines({words:['Bleeding'],stomas:TWO,open:[],a,only:'ask'}),'','before saving, only what nobody answered');
});

test('one already on the profile is not asked about again: it can be marked resolved, or its stoma given',()=>{
  const open=[{id:'k',text:'Bleeding',uid:'base',date:'2026-12-04',at:'Loop Ileostomy'}];
  const l=F.lines({words:['Bleeding'],stomas:ONE,open,a:F.blank()});
  assert.equal(text(l),'Bleeding is on the patient’s profile since 04 Dec 2026 Resolved');
  assert.equal(F.lines({words:[],mentioned:[],stomas:ONE,open,a:F.blank()}),'','not when the text does not mention it');
  assert.match(text(F.lines({words:[],mentioned:['Bleeding'],stomas:ONE,open,a:F.blank()})),/Resolved$/,'“no bleeding” offers Resolved');
  assert.match(text(F.lines({words:[],stomas:ONE,open,a:F.blank(),everyOpen:true})),/Resolved$/);
  assert.equal(text(F.lines({words:['Bleeding'],stomas:ONE,open,a:{yes:[],no:[],resolved:['k']},later:'when you save the visit'})),'✓ Bleeding resolved when you save the visit Undo');
  const loose=[{id:'k',text:'Bleeding',uid:'',date:'2026-12-04',at:''}];
  const which=F.lines({words:['Bleeding'],stomas:TWO,open:loose,a:F.blank()});
  assert.equal(text(which),'Bleeding is on the patient’s profile since 04 Dec 2026 — which stoma? End Ileostomy Mucus Fistula Resolved');
  assert.ok(!text(F.lines({words:['Bleeding'],stomas:TWO,open:loose,a:{yes:[{text:'Bleeding',uid:'x2'}],no:[],resolved:[]}})).includes('which stoma'),'answered once');
  // On a stoma the patient no longer has: the word is about one they have now, so it is asked.
  const past=[{id:'k',text:'Bleeding',uid:'old',date:'2026-12-04',at:'Loop Ileostomy (reversed)'}];
  assert.match(text(F.lines({words:['Bleeding'],stomas:ONE,open:past,a:F.blank()})),/^Bleeding — is this a complication\?/);
});

test('answers can be taken back one by one, and nothing is saved twice',()=>{
  const a=F.answers();
  F.answer(a,'yes',{text:'Bleeding',uid:'base'});F.answer(a,'yes',{text:'bleeding',uid:'base'});assert.equal(a.yes.length,1);
  F.answer(a,'no',{text:'Prolapse'});F.answer(a,'no',{text:'Prolapse'});assert.deepEqual(a.no,['Prolapse']);
  F.answer(a,'yes',{text:'Prolapse',uid:'base'});assert.deepEqual(a.no,[],'Yes after No');
  F.answer(a,'resolve',{id:'k'});F.answer(a,'resolve',{id:'k'});assert.deepEqual(a.resolved,['k']);assert.equal(F.any(a),true);
  assert.deepEqual(F.change(a),{add:[{text:'Bleeding',uid:'base'},{text:'Prolapse',uid:'base'}],resolve:['k']});
  F.answer(a,'undo-yes',{text:'Bleeding',uid:'base'});F.answer(a,'undo-yes',{text:'Prolapse',uid:'base'});F.answer(a,'undo-resolve',{id:'k'});assert.equal(F.any(a),false);
  F.answer(a,'no',{text:'Bleeding'});assert.equal(F.any(a),false,'a No is not something to save on the profile');F.answer(a,'change',{});assert.deepEqual(a.no,[]);
  const copy=F.answers({yes:[{text:'x',uid:'u'}],no:['y'],resolved:[3]});assert.deepEqual(copy,{yes:[{text:'x',uid:'u'}],no:['y'],resolved:['3']});
});

test('on the profile: what is open first, with where it came from, Resolved and Remove; the resolved ones are folded away',()=>{
  const entries=F.parse([{id:'1',text:'High output',status:'resolved',resolved_date:'2026-12-09',date:'2026-12-01',source:'Encounter'},
    {id:'2',text:'Bleeding <i>',status:'open',date:'2026-12-04',source:'Encounter',by:'test.nurse2@example.test'},{id:'3',text:'Prolapse',status:'open',date:'2026-12-17',source:'Appointment',by:'Test Nurse'},
    {id:'4',text:'Stenosis',status:'open',date:'2026-12-01',source:'CommCare ticket'},{id:'5',text:'Granuloma',status:'open',date:'',source:''}]);
  const html=F.profile({entries,edit:true,stomaOf:c=>c.id==='3'?'End Ileostomy':''}),t=text(html);
  assert.equal(t,'Prolapse End Ileostomy Follow-up visit Since 17 Dec 2026 Test Nurse Resolved Remove Bleeding &lt;i&gt; Encounter Since 04 Dec 2026 Test Nurse Resolved Remove '+
    'Stenosis CommCare Since 01 Dec 2026 Resolved Remove Granuloma Patient record Resolved Remove Resolved (1) High output Encounter Resolved 09 Dec 2026 Not resolved Remove');
  assert.ok(!html.includes('<i>'));assert.ok(!/<details[^>]* open/.test(html));assert.match(F.profile({entries,oldOpen:true}),/<details class="cf-old" open>/);
  assert.equal(buttons(F.profile({entries})).length,0,'only to read');
  assert.equal(text(F.profile({entries:[],edit:true})),'No complications now.');
  assert.match(F.profile({entries,said:'Not saved: x',bad:true}),/role="alert">Not saved: x</);
  assert.equal(F.removeAsk({text:'Bleeding',status:'open'}),'Remove Bleeding from the patient’s profile? If it was there and has healed, press Resolved instead: it then stays in the history.');
  assert.equal(F.removeAsk({text:'Bleeding',status:'resolved'}),'Remove Bleeding from the patient’s profile?');
  assert.deepEqual(['resolve','reopen','remove'].map(k=>F.told(k,{text:'Bleeding'})),['Bleeding is resolved.','Bleeding is back on the list.','Bleeding is removed.']);
});

test('dates are read as 04 Dec 2026, and one with a cut-off year is not shown as a date',()=>{
  assert.equal(F.day('2026-12-04'),'04 Dec 2026');assert.equal(F.day('2026-09-01'),'01 Sep 2026');assert.equal(F.day('0002-12-30'),'');assert.equal(F.day(''),'');assert.equal(F.day('soon'),'');
});

/* A made-up database: one patient, an access record, and a way to refuse. */
function database(p,o={}){
  const log=[],calls=[];
  const SB={from:t=>({
    select:()=>({eq:()=>({maybeSingle:async()=>{calls.push('read '+t);return {data:o.none?null:plain(p),error:o.readError||null};}})}),
    update:v=>({eq:()=>({select:async()=>{calls.push('write '+t);if(o.refuse)return {data:null,error:{message:'refused'}};if(o.nothing)return {data:[],error:null};Object.assign(p,plain(v));return {data:[{id:p.id}],error:null};}})}),
    insert:async r=>{calls.push('log '+t);log.push(r);return {error:null};}})};
  return {SB,log,calls,p};
}
test('outside the main page: the list is read again, changed and written, and the access record says what changed',async()=>{
  const d=database({id:'p1',first_name:'Test',surname:'Person',complications:JSON.stringify([{id:'a',text:'Bleeding',date:'2026-12-01',status:'open'},{id:'b',text:'Prolapse',date:'2026-12-02',status:'open'}])});
  const r=await F.store(d.SB,'p1',{resolve:['a']},{by:'Test Nurse',email:'test.nurse@example.test',date:'2026-12-24',source:'CommCare',stomas:[]});
  assert.equal(r.error,undefined);assert.deepEqual(r.list.map(c=>c.status),['resolved','open']);assert.deepEqual(d.p.complications.map(c=>c.id),['a','b'],'the other one is kept');
  assert.deepEqual(d.calls,['read patients','write patients','log audit_log']);
  assert.equal(d.log[0].summary,'Complications: Bleeding (resolved)');assert.equal(d.log[0].patient_name,'Test Person');assert.equal(d.log[0].actor,'Test Nurse');
  d.calls.length=0;const again=await F.store(d.SB,'p1',{resolve:['a']},{});assert.equal(again.error,undefined);assert.deepEqual(d.calls,['read patients'],'nothing to change, nothing written');
});
test('a save that did not go through says so, and nothing is told as done',async()=>{
  const mk=o=>database({id:'p1',complications:[{id:'a',text:'Bleeding',date:'2026-12-01',status:'open'}]},o);
  assert.equal((await F.store(mk({none:true}).SB,'p1',{resolve:['a']},{})).error.message,'This patient is no longer in the registry.');
  assert.equal((await F.store(mk({refuse:true}).SB,'p1',{resolve:['a']},{})).error.message,'refused');
  const quiet=mk({nothing:true});assert.match((await F.store(quiet.SB,'p1',{resolve:['a']},{})).error.message,/did not store it/);assert.equal(quiet.log.length,0);
  assert.equal((await F.store(mk({readError:{message:'offline'}}).SB,'p1',{resolve:['a']},{})).error.message,'offline');
});

test('the current version asks nothing: the questions belong to the 2027 look',()=>{
  assert.equal(F.asks(),false);
  const html=read('index.html');
  for(const [name,end] of [['function askAboutComplications(o){','\n}'],['const complicationsSection=','\n']]){const a=html.indexOf(name);assert.ok(a>0,name);assert.match(html.slice(a,html.indexOf(end,a)),/ComplicationFlow\?\.asks\(\)|ComplicationFlow\.asks\(\)/,name);}
});
