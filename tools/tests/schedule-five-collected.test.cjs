// Schedule 5 permit gains a "Collected from pharmacy" step (with its own date)
// before the black "archived" state, and every meaningful step is auto-logged to
// the patient's encounters so it shows in the profile history.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../../index.html'),'utf8');
const fn=name=>{let i=html.indexOf('async function '+name+'(');if(i<0)i=html.indexOf('function '+name+'(');assert.ok(i>=0,name);return html.slice(i,html.indexOf('\n}',i)+2);};
const docsConst=(()=>{const i=html.indexOf('const HANDOVER_DOCS=');return html.slice(i,html.indexOf('\n};',i)+3);})();
const labelsConst=html.match(/const SCHEDULE_FIVE_LOG_LABELS=\{[^}]*\};/)[0];

function ctx(extra={}){
  return vm.createContext({console,Date,Object,Array,String,JSON,TODAY:'2026-11-01',fmtShortDate:d=>d,...extra});
}

test('the Schedule 5 button cycles Left in ward → Signed → Collected → black, then back',()=>{
  const c=ctx();
  vm.runInContext(docsConst+'\n'+fn('handoverDocState')+fn('handoverDocNext'),c);
  const order=['','in_ward','signed','collected','archived'];
  let v='';
  for(const expect of order){assert.equal(v,expect);v=c.handoverDocNext('schedule_five_permit',v);}
  assert.equal(v,'');   // wraps back to Not done
});

test('each step stamps its own date once; "Not done" clears all three, archived keeps them',()=>{
  const c=ctx();vm.runInContext(fn('docDateUpdates'),c);
  const upd=(v,cur)=>JSON.parse(JSON.stringify(c.docDateUpdates('schedule_five_permit',v,cur)));   // normalise across realms
  assert.deepEqual(upd('in_ward'),{schedule_five_left_date:'2026-11-01'});
  assert.deepEqual(upd('signed'),{schedule_five_signed_date:'2026-11-01'});
  assert.deepEqual(upd('collected'),{schedule_five_collected_date:'2026-11-01'});
  // A date already recorded is left alone — cycling the button never resets it.
  assert.deepEqual(upd('in_ward',{schedule_five_left_date:'2026-10-01'}),{});
  assert.deepEqual(upd('signed',{schedule_five_signed_date:'2026-10-02'}),{});
  // The black "archived" state keeps every date; only "Not done" clears the lot.
  assert.deepEqual(upd('archived',{schedule_five_left_date:'2026-10-01',schedule_five_collected_date:'2026-10-03'}),{});
  assert.deepEqual(upd(''),{schedule_five_left_date:null,schedule_five_signed_date:null,schedule_five_collected_date:null});
});

test('discharge gate: only Collected or the black archived state passes',()=>{
  const c=ctx();vm.runInContext(fn('scheduleFiveCollected'),c);
  const ok=v=>c.scheduleFiveCollected({schedule_five_permit:v});
  assert.equal(ok(''),false);          // Not done — blocked
  assert.equal(ok('in_ward'),false);   // Left in ward — blocked
  assert.equal(ok('signed'),false);    // Signed — blocked
  assert.equal(ok('collected'),true);  // Collected — allowed
  assert.equal(ok('archived'),true);   // black box of a previous admission — allowed
  // A recorded collected date alone also passes; a missing record never does.
  assert.equal(c.scheduleFiveCollected({schedule_five_collected_date:'2026-10-03'}),true);
  assert.equal(c.scheduleFiveCollected(null),false);
});

function logCtx(opts={}){
  const inserts=[];
  const c=ctx({
    isEncounterUser:()=>opts.encounterUser!==false,
    getCurrentUserForAudit:async()=>({name:'Nurse X'}),
    SB:{from(table){
      if(table==='clinical_records')return {select(){return this;},eq(){return this;},order(){return Promise.resolve({data:opts.episodes||[]});}};
      if(table==='encounters')return {select(){return this;},eq(k,v){(opts.asked=opts.asked||{})[k]=v;return this;},then(a,b){return (opts.readThrows?Promise.reject(new Error('offline')):Promise.resolve({data:opts.today||[],error:null})).then(a,b);},insert(row){inserts.push(row);return opts.insertThrows?Promise.reject(new Error('rls')):Promise.resolve({error:null});}};
      return {};
    }}
  });
  vm.runInContext(labelsConst+'\n'+fn('isPermitEntry')+'\n'+fn('logScheduleFiveEncounter'),c);
  return {c,inserts};
}

test('a Collected step logs an encounter note attached to the open admission',async()=>{
  const {c,inserts}=logCtx({episodes:[{id:'ep1',episode_ref:'EP-1',is_current:true,discharge_date:null,created_at:'2026-10-01'}]});
  await c.logScheduleFiveEncounter('p1','collected');
  assert.equal(inserts.length,1);
  assert.equal(inserts[0].patient_id,'p1');
  assert.equal(inserts[0].episode_id,'ep1');
  assert.equal(inserts[0].episode_ref,'EP-1');
  assert.match(inserts[0].nursing_report,/Schedule 5 permit — Collected from pharmacy/);
  assert.equal(inserts[0].created_by_name,'Nurse X');
});

// The database publishes a corrected review only while no LATER entry is inside
// its admission — so a step ticked after today's review is kept beside the
// admission (its reference only) and never blocks the correction.
const OPEN=[{id:'ep1',episode_ref:'EP-1',is_current:true,discharge_date:null,created_at:'2026-10-01'}];
test('a step ticked after today’s review is kept beside the admission, by its reference only',async()=>{
  const opts={episodes:OPEN,today:[{id:'r1',nursing_report:'Stoma reviewed on the ward.'}]},{c,inserts}=logCtx(opts);
  await c.logScheduleFiveEncounter('p1','signed');
  assert.equal(inserts.length,1);assert.equal(inserts[0].episode_id,null);assert.equal(inserts[0].episode_ref,'EP-1');
  assert.match(inserts[0].nursing_report,/Schedule 5 permit — Signed/);
  assert.deepEqual({...opts.asked},{episode_id:'ep1',encounter_date:'2026-11-01'},'only today’s entries of this admission are looked at');
});

test('earlier permit steps today are not a review: the next one stays inside the admission; so does one when the check cannot be read',async()=>{
  const steps=logCtx({episodes:OPEN,today:[{id:'s1',nursing_report:'Schedule 5 permit — Left in ward on 2026-11-01.'}]});
  await steps.c.logScheduleFiveEncounter('p1','signed');assert.equal(steps.inserts[0].episode_id,'ep1');
  const offline=logCtx({episodes:OPEN,readThrows:true});
  await offline.c.logScheduleFiveEncounter('p1','collected');assert.equal(offline.inserts.length,1);assert.equal(offline.inserts[0].episode_id,'ep1');
});

test('only the app’s one-line entry counts as a permit entry, and a step kept beside its admission reads under it again',()=>{
  const c=ctx();vm.runInContext(fn('isPermitEntry')+'\n'+fn('linkPermitSteps'),c);
  for(const t of ['Schedule 5 permit — Signed on 22/12/2026.','  schedule V permit — Left in ward on 1/1/2027. '])assert.equal(c.isPermitEntry(t),true,t);
  for(const t of ['','Stoma reviewed. Schedule 5 permit signed.','Schedule 5 permit — Signed on 22/12/2026.\nStoma pink, output formed.','Schedule 5 permits discussed with the ward',null])assert.equal(c.isPermitEntry(t),false,String(t));
  const eps=[{id:'ep0',episode_ref:'EP-0'},{id:'ep1',episode_ref:'EP-1'}];
  const rows=c.linkPermitSteps([{id:'a',episode_id:null,episode_ref:'EP-1',nursing_report:'Schedule 5 permit — Signed on 1.'},{id:'b',episode_id:null,episode_ref:null,nursing_report:'Schedule 5 permit — Signed on 1.'},
    {id:'c',episode_id:null,episode_ref:'EP-1',nursing_report:'A written note'},{id:'d',episode_id:'ep0',episode_ref:'EP-1',nursing_report:'Schedule 5 permit — Signed on 1.'}],eps);
  assert.deepEqual([...rows].map(r=>r.episode_id),['ep1',null,null,'ep0'],'only an unlinked permit step is given its admission');
});

test('the Handover tick and the appliance links read reviews, not permit lines',()=>{
  const handover=fn('loadHandover');
  assert.match(handover,/select\('patient_id,nursing_report'\)\.eq\('encounter_date',TODAY\)/);
  assert.match(handover,/!isPermitEntry\(e\.nursing_report\)\)hvEncounteredToday\.add/);
  for(const name of ['applianceEventOpenHTML','applianceEventWhere'])assert.match(fn(name),/filter\(x=>!isPermitEntry\(x\.nursing_report\)&&/);
  assert.match(fn('renderPatientRecord'),/linkPermitSteps\(clrState\.encounters,/);
  assert.match(fn('openCareEpisode'),/\.is\('episode_id',null\)\.eq\('episode_ref',ep\.episode_ref\)/);
});

test('with no open admission the note is a standalone encounter (no episode)',async()=>{
  const {c,inserts}=logCtx({episodes:[{id:'old',is_current:false,discharge_date:'2026-09-01'}]});
  await c.logScheduleFiveEncounter('p1','signed');
  assert.equal(inserts.length,1);
  assert.equal(inserts[0].episode_id,null);
  assert.match(inserts[0].nursing_report,/Signed/);
});

test('blank and archived steps are not logged',async()=>{
  const {c,inserts}=logCtx();
  await c.logScheduleFiveEncounter('p1','');
  await c.logScheduleFiveEncounter('p1','archived');
  assert.equal(inserts.length,0);
});

test('a non-encounter user logs nothing, and an insert failure never throws',async()=>{
  const off=logCtx({encounterUser:false});
  await off.c.logScheduleFiveEncounter('p1','collected');
  assert.equal(off.inserts.length,0);
  const boom=logCtx({insertThrows:true});
  await boom.c.logScheduleFiveEncounter('p1','collected');   // must not throw
  assert.equal(boom.inserts.length,1);
});
