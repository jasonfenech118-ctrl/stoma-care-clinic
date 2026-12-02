// ═══════════════════════════════════════════════════════════════════════════
// Clinical Intelligence: turns the pseudonymised analysis dataset
// (public.research_analysis_dataset — verified findings only) into the
// dashboard's sections. Pure: no data access, no network, no AI.
//
// Every section states its denominator; counts of 1–4 subjects are withheld;
// every p-value in a family is reported with its Benjamini–Hochberg q-value;
// methods that the data cannot support return a reason instead of a number.
// Associations are never described as causes, and nothing predicts for an
// individual patient.
// ═══════════════════════════════════════════════════════════════════════════
import * as A from './analytics.mjs';

const EXPOSURE_KINDS=new Set(['treatment_exposure','risk_factor']);
const OUTCOME_KINDS=new Set(['complication','outcome']);
const INTERVENTION_KINDS=new Set(['nursing_intervention','appliance_change']);
const MONTH=30.4375;
export const label=c=>String(c||'').replace(/_/g,' ').replace(/^./,x=>x.toUpperCase());

function subjectsFrom(rows){
  const by=new Map();
  for(const r of rows){
    if(!r||!r.research_code)continue;
    if(!by.has(r.research_code))by.set(r.research_code,{id:r.research_code,ageBand:r.age_band||'Not recorded',sex:r.sex||'Not recorded',followup:Number.isFinite(+r.followup_days)&&r.followup_days!==null?+r.followup_days:null,findings:[]});
    const day=r.day_offset===null||r.day_offset===undefined||r.day_offset===''?null:+r.day_offset;
    const value=r.numeric_value===null||r.numeric_value===undefined||r.numeric_value===''?null:+r.numeric_value;
    by.get(r.research_code).findings.push({kind:r.kind,code:r.code,day:Number.isFinite(day)?day:null,month:r.event_month||null,value:Number.isFinite(value)?value:null,unit:r.unit||null,stoma:!!r.stoma_attributed});
  }
  return [...by.values()];
}
const has=(s,kind,code)=>s.findings.some(f=>f.kind===kind&&f.code===code);
const first=(s,pred)=>{const d=s.findings.filter(f=>pred(f)&&f.day!==null).map(f=>f.day);return d.length?Math.min(...d):null;};
const codesOf=(subjects,kinds)=>{const m=new Map();subjects.forEach(s=>new Set(s.findings.filter(f=>kinds.has(f.kind)).map(f=>f.kind+'|'+f.code)).forEach(k=>m.set(k,(m.get(k)||0)+1)));
  return [...m].map(([k,n])=>{const [kind,code]=k.split('|');return {kind,code,subjects:n};}).sort((a,b)=>b.subjects-a.subjects||a.code.localeCompare(b.code));};
const shown=(n,min)=>n>0&&n<min?null:n;

export function buildIntelligence(rows,{minCell=5,authorised=false,validation=null,progress=[]}={}){
  const subjects=subjectsFrom(Array.isArray(rows)?rows:[]),N=subjects.length,findings=subjects.reduce((a,s)=>a+s.findings.length,0);
  const out={generated:new Date().toISOString(),minCell,denominator:N,findings,families:{}};
  if(N<minCell){out.insufficient='Fewer than '+minCell+' subjects have verified findings, so nothing can be shown without risking identification.';out.predictive=A.predictiveGate({authorised,validation});return out;}

  // ── Descriptive and exploratory ──
  const kinds=[...new Set(subjects.flatMap(s=>s.findings.map(f=>f.kind)))].sort();
  const perSubject=A.describe(subjects.map(s=>s.findings.length)),follow=A.describe(subjects.map(s=>s.followup));
  const dist=key=>{const m=new Map();subjects.forEach(s=>m.set(s[key],(m.get(s[key])||0)+1));return A.suppress([...m].map(([label,count])=>({label,count})).sort((a,b)=>a.label.localeCompare(b.label)),minCell);};
  const undated=subjects.reduce((a,s)=>a+s.findings.filter(f=>f.day===null).length,0);
  out.descriptive={subjects:N,findings,findingsPerSubject:perSubject,followupDays:follow,
    byKind:A.suppress(kinds.map(k=>({label:label(k),count:subjects.filter(s=>s.findings.some(f=>f.kind===k)).length})),minCell),
    ageBands:dist('ageBand'),sex:dist('sex'),
    verification:(progress||[]).map(p=>({kind:p.kind,verification:p.verification,observations:+p.observations,subjects:+p.subjects}))};
  out.missing={undatedFindings:undated,undatedShare:findings?undated/findings:null,noFollowup:subjects.filter(s=>s.followup===null).length,
    ageNotRecorded:subjects.filter(s=>s.ageBand==='Not recorded').length,sexNotRecorded:subjects.filter(s=>s.sex==='Not recorded').length,
    unattributed:subjects.reduce((a,s)=>a+s.findings.filter(f=>OUTCOME_KINDS.has(f.kind)&&!f.stoma).length,0)};

  // ── Incidence and period prevalence of complications and outcomes ──
  const personMonths=subjects.reduce((a,s)=>a+(s.followup>0?s.followup/MONTH:0),0);
  out.incidence=codesOf(subjects,OUTCOME_KINDS).map(c=>{
    const k=c.subjects,prop=A.proportion(k,N);
    const firsts=subjects.filter(s=>s.followup>0).map(s=>first(s,f=>f.kind===c.kind&&f.code===c.code)).filter(d=>d!==null&&d>0).length;
    const rate=A.incidenceRate(firsts,personMonths,100);
    return k<minCell?{kind:c.kind,code:c.code,label:label(c.code),suppressed:true}:
      {kind:c.kind,code:c.code,label:label(c.code),subjects:k,denominator:N,prevalence:prop,newEvents:firsts,personMonths,ratePer100PersonMonths:firsts>=minCell?rate:null};
  });

  // ── Time to first complication (Kaplan–Meier), with log-rank comparisons ──
  const tte=subjects.filter(s=>s.followup!==null).map(s=>{const d=first(s,f=>f.kind==='complication'&&f.day>0);return d!==null?{s,time:d,event:1}:{s,time:Math.max(0,s.followup),event:0};});
  const survEvents=tte.filter(x=>x.event).length;
  if(tte.length<10||survEvents<minCell)out.survival={status:'insufficient',subjects:tte.length,events:survEvents,reason:'Needs at least 10 subjects with follow-up and '+minCell+' complications after day 0.'};
  else{
    const km=A.kaplanMeier(tte),at=t=>{const s=km.steps.filter(x=>x.time<=t).pop();return s?{day:t,survival:s.survival,lower:s.lower,upper:s.upper,atRisk:tte.filter(x=>x.time>=t).length}:{day:t,survival:1,lower:null,upper:null,atRisk:tte.filter(x=>x.time>=t).length};};
    const comparisons=[];
    const groupTest=(name,inA)=>{const a=tte.filter(x=>inA(x.s)),b=tte.filter(x=>!inA(x.s));if(a.length<minCell||b.length<minCell)return;const lr=A.logRank([a,b]);comparisons.push({name,groupA:a.length,groupB:b.length,chi2:lr.chi2,p:lr.p});};
    groupTest('Female vs male',s=>s.sex==='Female');
    codesOf(subjects,EXPOSURE_KINDS).filter(c=>c.subjects>=minCell).slice(0,8).forEach(c=>groupTest(label(c.code)+' recorded vs not',s=>has(s,c.kind,c.code)));
    const q=A.benjaminiHochberg(comparisons.map(c=>c.p));comparisons.forEach((c,i)=>c.q=q[i]);
    out.survival={status:'ok',subjects:tte.length,events:survEvents,censored:tte.length-survEvents,medianDays:km.median,
      milestones:[30,90,180,365,730].filter(t=>tte.some(x=>x.time>=t)).map(at).filter(m=>m.atRisk>=minCell),curve:km.steps.filter(s=>s.atRisk>=minCell).map(s=>({day:s.time,survival:s.survival,lower:s.lower,upper:s.upper,atRisk:s.atRisk})),comparisons};
    out.families.survival=comparisons.length;
  }

  // ── Associations between exposures / risk factors and outcomes ──
  const exposures=codesOf(subjects,EXPOSURE_KINDS).filter(c=>c.subjects>=minCell&&N-c.subjects>=minCell);
  const outcomes=codesOf(subjects,OUTCOME_KINDS).filter(c=>c.subjects>=minCell&&N-c.subjects>=minCell);
  const assoc=[];
  exposures.forEach(e=>outcomes.forEach(o=>{
    let a=0,b=0,c=0,d=0;subjects.forEach(s=>{const x=has(s,e.kind,e.code),y=has(s,o.kind,o.code);if(x&&y)a++;else if(x)b++;else if(y)c++;else d++;});
    const t=A.twoByTwo(a,b,c,d),small=[a,b,c,d].some(v=>v>0&&v<minCell);
    assoc.push({exposure:label(e.code),outcome:label(o.code),n:N,p:t.fisherP,withheld:small,cells:small?null:{a,b,c,d},oddsRatio:small?null:t.oddsRatio,lower:small?null:t.orLower,upper:small?null:t.orUpper,riskRatio:small?null:t.riskRatio});
  }));
  const aq=A.benjaminiHochberg(assoc.map(x=>x.p));assoc.forEach((x,i)=>{x.q=aq[i];if(x.withheld){x.p=null;x.q=null;}});
  out.associations={tests:assoc.length,rows:assoc,note:'Unadjusted, subject-level: recorded at any time vs never. Order in time, confounding and reverse causation are not addressed.'};
  out.families.associations=assoc.length;

  // ── Correlation between laboratory markers (subject means) ──
  const labs=new Map();subjects.forEach(s=>s.findings.filter(f=>f.kind==='laboratory'&&f.value!==null).forEach(f=>{const k=f.code+' ('+(f.unit||'no unit')+')';if(!labs.has(k))labs.set(k,new Map());const m=labs.get(k);if(!m.has(s.id))m.set(s.id,[]);m.get(s.id).push(f.value);}));
  const markers=[...labs.keys()].sort(),corr=[];
  for(let i=0;i<markers.length;i++)for(let j=i+1;j<markers.length;j++){
    const A1=labs.get(markers[i]),B1=labs.get(markers[j]),ids=[...A1.keys()].filter(k=>B1.has(k));if(ids.length<10)continue;
    const mean=v=>v.reduce((x,y)=>x+y,0)/v.length,r=A.spearman(ids.map(k=>mean(A1.get(k))),ids.map(k=>mean(B1.get(k))));
    corr.push({x:markers[i],y:markers[j],n:ids.length,rho:r.rho,p:r.p});
  }
  const cq=A.benjaminiHochberg(corr.map(c=>c.p));corr.forEach((c,i)=>c.q=cq[i]);
  out.correlations={tests:corr.length,rows:corr,markers:markers.map(m=>({marker:m,subjects:labs.get(m).size,values:A.describe([...labs.get(m).values()].flat())})).filter(m=>m.subjects>=minCell)};
  out.families.correlations=corr.length;

  // ── Adjusted association (logistic regression) for each common outcome ──
  const ageNum=b=>{const m=/^(\d+)/.exec(b||'');return m?+m[1]/10:null;};
  out.regression=outcomes.slice(0,4).map(o=>{
    const preds=['Age (per decade)','Male'].concat(exposures.slice(0,2).map(e=>label(e.code)));
    const X=[],y=[];subjects.forEach(s=>{const age=ageNum(s.ageBand);if(age===null||!['Male','Female'].includes(s.sex))return;
      X.push([age,s.sex==='Male'?1:0].concat(exposures.slice(0,2).map(e=>has(s,e.kind,e.code)?1:0)));y.push(has(s,o.kind,o.code)?1:0);});
    const m=A.logisticRegression(X,y,preds);return {outcome:label(o.code),excludedForMissing:N-X.length,...m};
  });

  // ── Clusters of subjects by their pattern of findings (exploratory) ──
  if(N>=2*minCell*2){
    const feats=subjects.map(s=>kinds.map(k=>s.findings.filter(f=>f.kind===k).length));
    let best=null;for(let k=2;k<=4;k++){const r=A.kMeans(A.standardise(feats),k,{seed:1,minClusterSize:minCell});if(r.status==='ok'&&(!best||r.silhouette>best.silhouette))best={...r,k};}
    out.clusters=best?{status:'ok',k:best.k,silhouette:best.silhouette,profiles:Array.from({length:best.k},(_,j)=>{const m=subjects.filter((_,i)=>best.labels[i]===j);
      return {cluster:j+1,subjects:m.length,meanFindings:Object.fromEntries(kinds.map(k=>[label(k),m.reduce((a,s)=>a+s.findings.filter(f=>f.kind===k).length,0)/m.length]))};}),
      note:best.silhouette<0.25?'Weak structure (silhouette under 0.25): the groups may not be meaningful.':'Exploratory grouping; not a clinical classification.'}
      :{status:'insufficient',reason:'No grouping gave clusters of at least '+minCell+' subjects each.'};
  }else out.clusters={status:'insufficient',reason:'Needs at least '+(4*minCell)+' subjects.'};

  // ── Pathways: process map and frequent sequences ──
  const traces=subjects.map(s=>({events:s.findings.filter(f=>f.day!==null&&f.kind!=='laboratory').sort((a,b)=>a.day-b.day).map(f=>({activity:label(f.code),date:new Date(Date.UTC(2000,0,1)+f.day*864e5).toISOString().slice(0,10)}))}));
  const dfg=A.directlyFollows(traces);
  out.pathways={edges:dfg.edges.filter(e=>e.count>=minCell),hiddenEdges:dfg.edges.filter(e=>e.count<minCell).length,sequences:A.frequentSequences(traces,{minSupport:minCell}).slice(0,15)};

  // ── Statistical process control: monthly proportion with a complication ──
  const months=new Map();subjects.forEach(s=>s.findings.forEach(f=>{if(!f.month)return;const m=String(f.month).slice(0,7);if(!months.has(m))months.set(m,{active:new Set(),cases:new Set()});months.get(m).active.add(s.id);if(f.kind==='complication')months.get(m).cases.add(s.id);}));
  const pts=[...months].sort((a,b)=>a[0].localeCompare(b[0])).map(([period,v])=>({period,events:v.cases.size,n:v.active.size})).filter(p=>p.n>=minCell);
  out.spc=pts.length>=6?{status:'ok',...A.pChart(pts),note:'Denominator: subjects with any verified finding that month. Months with fewer than '+minCell+' subjects are left out.'}
    :{status:'insufficient',reason:'Needs at least 6 months with '+minCell+' or more active subjects.'};
  if(out.spc.status==='ok')out.spc.points=out.spc.points.map(p=>({...p,events:shown(p.events,minCell)}));

  // ── Anomalies (data quality): improbable laboratory values ──
  out.anomalies=markers.map(m=>{const vals=[...labs.get(m).values()].flat(),o=A.robustOutliers(vals);return {marker:m,values:vals.length,outliers:o.length};}).filter(x=>x.outliers>0);

  // ── Nursing interventions and appliance changes (descriptive) ──
  out.interventions=codesOf(subjects,INTERVENTION_KINDS).filter(c=>c.subjects>=minCell).map(c=>{
    const withDate=subjects.map(s=>({s,d:first(s,f=>f.kind===c.kind&&f.code===c.code)})).filter(x=>x.d!==null&&x.s.followup!==null&&x.s.followup-x.d>=90);
    const k=withDate.filter(x=>x.s.findings.some(f=>f.kind==='complication'&&f.day!==null&&f.day>x.d&&f.day<=x.d+90)).length;
    return {intervention:label(c.code),kind:c.kind,subjects:c.subjects,followed90:withDate.length,complication90:shown(k,minCell),proportion:withDate.length>=minCell&&!(k>0&&k<minCell)?A.proportion(k,withDate.length):null};
  });

  // ── Quality indicators and service utilisation ──
  const enc=subjects.reduce((a,s)=>a+s.findings.filter(f=>f.code==='encounter_recorded').length,0);
  out.quality={stomaAttributedShare:(()=>{const o=subjects.flatMap(s=>s.findings.filter(f=>OUTCOME_KINDS.has(f.kind)));return o.length?A.proportion(o.filter(f=>f.stoma).length,o.length):null;})(),
    datedShare:findings?A.proportion(findings-undated,findings):null,
    encountersPer100PersonMonths:enc>=minCell&&personMonths>0?A.incidenceRate(enc,personMonths,100):null,personMonths};

  // ── Hypotheses (for confirmation, never conclusions) ──
  out.hypotheses=[...assoc.filter(a=>!a.withheld&&a.q!==null&&a.q<0.2).map(a=>({text:a.exposure+' and '+a.outcome+' are recorded together '+(a.oddsRatio>1?'more':'less')+' often than expected (odds ratio '+a.oddsRatio.toFixed(2)+', q = '+a.q.toFixed(3)+').',basis:'association'})),
    ...corr.filter(c=>c.q<0.2).map(c=>({text:c.x+' and '+c.y+' move '+(c.rho>0?'together':'in opposite directions')+' (Spearman ρ = '+c.rho.toFixed(2)+', q = '+c.q.toFixed(3)+').',basis:'correlation'}))]
    .map(h=>({...h,status:'Hypothesis only — needs a pre-specified, adjusted analysis and clinical review before any conclusion.'}));

  // ── Predictive and prescriptive analytics stay behind the governance gate ──
  const topOutcome=outcomes[0];
  out.predictive=A.predictiveGate({authorised,validation,events:topOutcome?topOutcome.subjects:0,predictors:4});
  out.caveats=[
    'Selection: only patients whose records were extracted and verified for this study are included ('+N+' subjects); this is not a complete or random sample of the service.',
    'Denominators are subjects with verified findings; complications not recorded in the sources, or not yet verified, are missing.',
    'Missing data: '+undated+' of '+findings+' findings have no exact date; '+out.missing.noFollowup+' subjects have no follow-up time; analyses drop these where needed (complete-case).',
    'Confounding: associations are unadjusted unless stated; the regression adjusts only for age, sex and the listed exposures.',
    'Multiple comparisons: '+(out.families.associations||0)+' association, '+(out.families.correlations||0)+' correlation and '+(out.families.survival||0)+' survival tests were run; q-values (Benjamini–Hochberg) are given alongside p-values.',
    'Disclosure: counts from 1 to '+(minCell-1)+' subjects are withheld, and so is the next-smallest count where it would reveal them.'];
  return out;
}
