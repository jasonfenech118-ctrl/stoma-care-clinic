// Clinical Intelligence on a synthetic, seeded dataset (no real data).
import test from 'node:test';
import assert from 'node:assert/strict';
import {buildIntelligence} from './intelligence.mjs';
import {rng} from './analytics.mjs';

function cohort(n,seed=3){
  const R=rng(seed),rows=[];
  for(let i=0;i<n;i++){
    const code='S-'+String(10000000+i),sex=R()<0.5?'Female':'Male',band=['50–59','60–69','70–79'][Math.floor(R()*3)],follow=200+Math.floor(R()*500);
    const base={research_code:code,age_band:band,sex,followup_days:follow,stoma_attributed:true,numeric_value:null,unit:null};
    const month=d=>{const t=new Date(Date.UTC(2024,0,1)+d*864e5+i*7*864e5);return t.toISOString().slice(0,7)+'-01';};
    const add=(kind,c,day,extra={})=>rows.push({...base,kind,code:c,day_offset:day,event_month:day===null?null:month(day),...extra});
    add('clinical_event','index_surgery',0);
    const rt=R()<0.4;if(rt)add('treatment_exposure','radiotherapy',-30);
    if(R()<(rt?0.6:0.15))add('complication','parastomal_hernia',30+Math.floor(R()*150));
    if(i<3)add('complication','enterocutaneous_fistula',40);
    const crp=5+R()*50;add('laboratory','crp',2,{numeric_value:crp,unit:'mg/L'});add('laboratory','albumin',2,{numeric_value:45-crp/3+R()*2,unit:'g/L'});
    add('nursing_intervention','encounter_recorded',10);add('nursing_intervention','encounter_recorded',40);
    if(R()<0.5)add('appliance_change','convex_appliance',20);
    if(i===0)add('outcome','reversal',null);
  }
  return rows;
}

test('too few subjects shows nothing but the governance gate',()=>{
  const out=buildIntelligence(cohort(4));assert.ok(out.insufficient);assert.equal(out.incidence,undefined);assert.equal(out.predictive.allowed,false);
});
test('descriptive, incidence and suppression of small cells',()=>{
  const out=buildIntelligence(cohort(80));
  assert.equal(out.denominator,80);assert.equal(out.descriptive.subjects,80);
  const fist=out.incidence.find(x=>x.code==='enterocutaneous_fistula');assert.ok(fist.suppressed,'3 subjects withheld');assert.equal(fist.subjects,undefined);
  const hernia=out.incidence.find(x=>x.code==='parastomal_hernia');assert.ok(hernia.subjects>=5&&hernia.prevalence.lower<hernia.prevalence.p&&hernia.prevalence.p<hernia.prevalence.upper);
  assert.ok(hernia.ratePer100PersonMonths.rate>0);
  assert.equal(out.missing.undatedFindings,1);
  assert.ok(!JSON.stringify(out).includes('S-1000'),'no subject codes in the dashboard');
});
test('associations carry q-values and detect the planted effect; nothing is called a cause',()=>{
  const out=buildIntelligence(cohort(80));
  const a=out.associations.rows.find(r=>r.exposure==='Radiotherapy'&&r.outcome==='Parastomal hernia');
  assert.ok(a&&!a.withheld&&a.oddsRatio>1&&a.q>=a.p&&a.lower>1);
  assert.ok(!out.associations.rows.some(r=>/fistula/i.test(r.outcome)),'rare outcome not tested');
  assert.ok(out.hypotheses.length&&out.hypotheses.every(h=>/Hypothesis only/.test(h.status)));
  assert.ok(!/\bcause[sd]?\b/i.test(JSON.stringify(out.hypotheses)));
});
test('survival with milestones, log-rank comparisons and q-values',()=>{
  const out=buildIntelligence(cohort(80));assert.equal(out.survival.status,'ok');
  assert.ok(out.survival.milestones.every(m=>m.atRisk>=5));
  const c=out.survival.comparisons.find(x=>/Radiotherapy/.test(x.name));assert.ok(c&&c.p<0.05&&c.q>=c.p);
});
test('correlation between markers and the regression events-per-variable guard',()=>{
  const out=buildIntelligence(cohort(80));
  const r=out.correlations.rows.find(x=>/crp/.test(x.x+x.y)&&/albumin/.test(x.x+x.y));assert.ok(r.rho<-0.8);
  const thin=buildIntelligence(cohort(40)).regression[0];assert.equal(thin.status,'insufficient','40 subjects cannot support 3 predictors: '+thin.reason);
  const big=buildIntelligence(cohort(600,9));const m=big.regression.find(x=>x.outcome==='Parastomal hernia');
  assert.equal(m.status,'ok');const rt=m.coefficients.find(c=>c.name==='Radiotherapy');assert.ok(rt.oddsRatio>2);
});
test('pathways, process control, interventions and quality indicators',()=>{
  const out=buildIntelligence(cohort(80));
  assert.ok(out.pathways.edges.every(e=>e.count>=5));assert.ok(out.pathways.sequences.length);
  assert.equal(out.spc.status,'ok');assert.ok(out.spc.points.every(p=>p.n>=5));
  const conv=out.interventions.find(x=>x.intervention==='Convex appliance');assert.ok(conv&&conv.subjects>=5);
  assert.ok(out.quality.encountersPer100PersonMonths.rate>0);
  assert.equal(out.clusters.status==='ok'||out.clusters.status==='insufficient',true);
});
test('predictive and prescriptive analytics stay closed without governance',()=>{
  const out=buildIntelligence(cohort(80));assert.equal(out.predictive.allowed,false);assert.equal(out.predictive.prescriptiveAllowed,false);
  const auth=buildIntelligence(cohort(80),{authorised:true});assert.equal(auth.predictive.allowed,false,'authorisation alone is not enough');
  assert.ok(out.caveats.some(c=>/Multiple comparisons/.test(c))&&out.caveats.some(c=>/Selection/.test(c)));
});
