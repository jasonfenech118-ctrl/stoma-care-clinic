// Reading saved discharge letters (assets/letter-view.js) and the one letter that counts for
// a patient in Stoma Care Connect: the newest finished one. Made-up letters and patients.
// Run: node --test tools/tests/letter-view.test.cjs
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {gzipSync}=require('node:zlib');
const ROOT=path.join(__dirname,'../..');
const V=require(path.join(ROOT,'assets/letter-view.js')),L=require(path.join(ROOT,'assets/connect/connect-live.js'));
const packed=html=>'GZ:'+gzipSync(html).toString('base64');
const LETTER=body=>'<html><head><title>[not text]</title><style>a[href]{color:red}</style></head><body><div class="WordSection1">'+body+'</div></body></html>';
const DONE=n=>LETTER('<p>Dear Community Nurses,</p><p>Synthetic letter '+n+' — Għajnsielem.</p>');
const HALF=LETTER('<p>The stoma is [stoma colour] in colour.</p><p>Teaching session: [confirm at discharge]</p>');

test('a packed letter opens as it was written; an old plain one is left alone; a damaged one is an error, never a page of code',async()=>{
  assert.equal(await V.unpack(packed(DONE(1))),DONE(1),'accents and all');
  assert.equal(await V.unpack(DONE(2)),DONE(2));assert.equal(await V.unpack(null),'');
  await assert.rejects(V.unpack('GZ:'+Buffer.from('not a letter').toString('base64')));
  await assert.rejects(V.unpack('GZ:%%%'));
});

test('what is still to be filled in is named once; styles and titles do not count',()=>{
  assert.deepEqual(V.blanksIn(HALF),['stoma colour','Teaching session']);
  assert.deepEqual(V.blanksIn(DONE(1)),[]);assert.deepEqual(V.blanksIn(''),[]);
  assert.deepEqual(V.blanksIn(LETTER('<p>[stoma colour]</p><p>[Stoma colour]</p>')),['stoma colour']);
});

test('a letter is laid out as it prints, by the same rules as the printed letter',()=>{
  const index=fs.readFileSync(path.join(ROOT,'index.html'),'utf8'),a=index.indexOf('\nfunction dischargeLetterPrintable('),b=index.indexOf('\n}',a);
  const printed=Function(index.slice(a,b+2)+';return dischargeLetterPrintable("");')(),rules=printed.replace(/^<style id="dl-a4">|<\/style>$/g,'');
  assert.match(rules,/@page\{size:A4/);
  const page=V.page(DONE(1));
  assert.ok(page.includes(rules),'the A4 rules of the printed letter');
  assert.ok(page.indexOf('<style>@page')<page.indexOf('</head>')&&page.includes('Synthetic letter 1'));
  assert.ok(V.page('no head').startsWith('<style>'));
});

function live(letters,fail){
  const seen=[];
  const from=()=>{const f=[];let cols='',lim=1e9,desc=false;
    const q={select:c=>(cols=c,q),eq:(k,v)=>(f.push(r=>r[k]===v),q),in:(k,vs)=>(f.push(r=>vs.includes(r[k])),q),order:(k,o)=>(desc=!o.ascending,q),limit:n=>(lim=n,q),
      then:(ok,no)=>Promise.resolve().then(()=>{
        seen.push(cols);if(fail&&fail(cols))return {data:null,error:{message:'network down'}};
        let hit=letters.filter(r=>f.every(x=>x(r)));if(desc)hit=hit.slice().sort((a,b)=>b.created_at.localeCompare(a.created_at));
        return {data:hit.slice(0,lim).map(r=>Object.fromEntries(cols.split(',').map(k=>[k,r[k]]))),error:null};}).then(ok,no)};
    return q;};
  return {seen,api:L.create({from})};
}
const row=(id,day,html,by='Test Nurse')=>({id,patient_id:'p1',created_at:'2026-12-'+day+'T10:00:00Z',letter_date:day+'th December 2026',created_by_name:by,letter_html:packed(html)});

test('an updated letter takes the place of the one before, whatever order the rows come in',async()=>{
  const {api,seen}=live([row('b','20',DONE('second'),'Other Nurse'),row('a','10',DONE('first')),{...row('x','21',DONE('other patient')),patient_id:'p2'}]);
  const r=await api.latestLetter('p1');
  assert.equal(r.letter.id,'b');assert.match(r.letter.html,/Synthetic letter second/);assert.deepEqual([r.letter.date,r.letter.byName],['20th December 2026','Other Nurse']);
  assert.equal(r.newer,null);assert.equal(r.earlier,1);
  assert.deepEqual(seen,['id,created_at,created_by_name,letter_date','letter_html'],'only the letter shown is read, not the earlier one');
});

test('a newer letter still being written does not hide the finished one; the team is told what it lacks',async()=>{
  const {api}=live([row('a','10',DONE('first')),row('b','20',DONE('second')),row('c','21',HALF)]);
  const r=await api.latestLetter('p1');
  assert.equal(r.letter.id,'b');assert.equal(r.earlier,1);
  assert.deepEqual(r.newer,{at:Date.parse('2026-12-21T10:00:00Z'),date:'21th December 2026',byName:'Test Nurse',blanks:['stoma colour','Teaching session']});
  // Finished: it takes over.
  const done=await live([row('a','10',DONE('first')),row('b','20',DONE('second')),row('c','21',DONE('third'))]).api.latestLetter('p1');
  assert.deepEqual([done.letter.id,done.newer,done.earlier],['c',null,2]);
});

test('no finished letter: the newest is given with what is missing. No letter: nothing. A failed read says so',async()=>{
  const half=await live([row('a','10',HALF),row('b','20',HALF)]).api.latestLetter('p1');
  assert.deepEqual([half.letter.id,half.letter.blanks,half.newer,half.earlier],['b',['stoma colour','Teaching session'],null,1]);
  assert.equal(await live([]).api.latestLetter('p1'),null);
  await assert.rejects(live([row('a','10',DONE(1))],()=>true).api.latestLetter('p1'),/Could not read the discharge letter/);
  await assert.rejects(live([row('a','10',DONE(1))],c=>c==='letter_html').api.latestLetter('p1'),/Could not read the discharge letter/);
});

test('the letter is never part of what Connect keeps about a patient',()=>{
  assert.ok(!L.FILE_KEYS.includes('dischargeLetter'));
  assert.deepEqual(L.basePatient({id:'p1'},'2026-12-20').dischargeLetter,{approved:true,file:true},'only that there is one');
  assert.equal(L.basePatient({id:'p1'}).dischargeLetter,null);
});
