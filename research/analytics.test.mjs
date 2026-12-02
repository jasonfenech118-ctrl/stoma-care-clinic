// Analytics library tests against published / hand-calculated values.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as A from './analytics.mjs';
const near=(a,b,tol=1e-3,msg)=>assert.ok(Math.abs(a-b)<=tol,(msg||'')+' got '+a+' want '+b);

test('normal, t and chi-square distributions',()=>{
  near(A.normCdf(1.96),0.975,1e-4);near(A.normInv(0.975),1.959964,1e-5);near(A.normInv(0.025),-1.959964,1e-5);
  near(A.tCdf(2.228,10),0.975,5e-4);near(A.chiSqCdf(3.841,1),0.95,5e-4);near(A.chiSqCdf(5.991,2),0.95,5e-4);
});
test('descriptive statistics count missing values',()=>{
  const d=A.describe([1,2,3,4,null,NaN,100]);assert.equal(d.n,5);assert.equal(d.missing,2);near(d.median,3);near(d.q1,2);near(d.q3,4);
});
test('Wilson interval for 5/10',()=>{const p=A.proportion(5,10);near(p.lower,0.2366,1e-4);near(p.upper,0.7634,1e-4);
  assert.equal(A.proportion(0,0).p,null);const z=A.proportion(0,20);assert.equal(z.lower,0);assert.ok(z.upper>0.1&&z.upper<0.2);});
test('incidence rate with a Poisson interval (10 events / 1000 person-months)',()=>{const r=A.incidenceRate(10,1000,100);near(r.rate,1);near(r.lower,0.4795,0.01);near(r.upper,1.839,0.01);
  assert.equal(A.incidenceRate(0,500).lower,0);});
test('point prevalence uses people at risk on the date',()=>{
  const people=[{from:'2025-01-01',conditions:[{from:'2025-02-01',to:'2025-03-01'}]},{from:'2025-01-01'},{from:'2025-06-01',conditions:[{from:'2025-06-02'}]},{from:'2024-01-01',to:'2024-12-31'}];
  const p=A.prevalence(people,'2025-02-15');assert.equal(p.n,2);assert.equal(p.k,1);
});
// Gehan (1965) 6-MP and placebo remission times.
const mp=[[6,1],[6,1],[6,1],[6,0],[7,1],[9,0],[10,1],[10,0],[11,0],[13,1],[16,1],[17,0],[19,0],[20,0],[22,1],[23,1],[25,0],[32,0],[32,0],[34,0],[35,0]].map(([time,event])=>({time,event}));
const placebo=[1,1,2,2,3,4,4,5,5,8,8,8,8,11,11,12,12,15,17,22,23].map(time=>({time,event:1}));
test('Kaplan–Meier reproduces the 6-MP survival estimates',()=>{
  const km=A.kaplanMeier(mp),at=t=>km.steps.find(s=>s.time===t).survival;
  near(at(6),0.857,1e-3);near(at(7),0.807,1e-3);near(at(10),0.753,1e-3);near(at(13),0.690,1e-3);near(at(16),0.627,1e-3);near(at(22),0.538,1e-3);near(at(23),0.448,1e-3);
  assert.equal(km.median,23);assert.equal(km.censored,12);
  const s=km.steps.find(x=>x.time===13);assert.ok(s.lower<0.69&&s.upper>0.69,'interval around the estimate');
});
test('log-rank test 6-MP vs placebo (chi-square 16.79)',()=>{const lr=A.logRank([mp,placebo]);near(lr.chi2,16.79,0.05);assert.ok(lr.p<0.0001);});
test('Fisher exact and odds ratio',()=>{
  near(A.fisherExact(3,1,1,3),0.4857,1e-4);near(A.fisherExact(8,2,1,5),0.0350,5e-4);
  const t=A.twoByTwo(20,80,10,90);near(t.oddsRatio,2.25,1e-3);near(t.orLower,0.994,0.005);near(t.orUpper,5.09,0.02);near(t.riskRatio,2);
  assert.ok(A.twoByTwo(0,10,5,5).haldane,'zero cell corrected');
});
test('Pearson and Spearman correlation',()=>{
  const x=[1,2,3,4,5,6,7,8,9,10],y=[2.1,3.9,6.2,7.8,10.1,12.2,13.8,16.1,18.2,19.9];
  const r=A.pearson(x,y);assert.ok(r.r>0.99&&r.p<1e-6);
  const s=A.spearman([1,2,3,4,5],[5,6,7,8,7]);near(s.rho,0.821,1e-3);
  assert.equal(A.pearson([1,2],[3,4]).r,null,'too few pairs');
});
test('multiple comparisons',()=>{assert.deepEqual(A.benjaminiHochberg([0.01,0.04,0.03,0.005]).map(v=>+v.toFixed(3)),[0.02,0.04,0.04,0.02]);
  assert.deepEqual(A.bonferroni([0.01,0.2,0.5]),[0.03,0.6000000000000001,1]);});
test('logistic regression recovers a known effect and refuses thin data',()=>{
  const R=A.rng(42),X=[],y=[];
  for(let i=0;i<2000;i++){const a=R()<0.5?1:0,b=R()*2-1,eta=-1+1.2*a+0.8*b;X.push([a,b]);y.push(R()<1/(1+Math.exp(-eta))?1:0);}
  const m=A.logisticRegression(X,y,['exposure','score']);assert.equal(m.status,'ok');
  near(m.coefficients[1].beta,1.2,0.25,'exposure');near(m.coefficients[2].beta,0.8,0.25,'score');assert.ok(m.coefficients[1].lower<m.coefficients[1].oddsRatio&&m.coefficients[1].oddsRatio<m.coefficients[1].upper);
  assert.equal(A.logisticRegression(X.slice(0,40),y.slice(0,40),['exposure','score']).status,'insufficient');
  const sep=A.logisticRegression([[0],[0],[0],[0],[0],[0],[0],[0],[0],[0],[1],[1],[1],[1],[1],[1],[1],[1],[1],[1]],[0,0,0,0,0,0,0,0,0,0,1,1,1,1,1,1,1,1,1,1],['x'],{minEpv:5});
  assert.ok(['separation','not_estimable'].includes(sep.status),'perfect separation refused: '+sep.status);
});
test('k-means finds two separated groups and refuses too few subjects',()=>{
  const R=A.rng(7),rows=[];for(let i=0;i<30;i++)rows.push([R(),R()]);for(let i=0;i<30;i++)rows.push([10+R(),10+R()]);
  const k=A.kMeans(A.standardise(rows),2);assert.equal(k.status,'ok');assert.deepEqual(k.sizes.slice().sort(),[30,30]);assert.ok(k.silhouette>0.8);
  assert.equal(A.kMeans(rows.slice(0,6),2).status,'insufficient');
});
test('process and sequence mining with minimum support',()=>{
  const traces=[];for(let i=0;i<6;i++)traces.push({events:[{activity:'formation',date:'2025-01-0'+(1+i%3)},{activity:'skin problem',date:'2025-02-01'},{activity:'appliance change',date:'2025-02-10'}]});
  traces.push({events:[{activity:'formation',date:'2025-01-01'},{activity:'reversal',date:'2025-06-01'}]});
  const g=A.directlyFollows(traces);assert.equal(g.edges[0].count,6);assert.equal(g.starts.formation,7);
  const f=A.frequentSequences(traces,{minSupport:5});assert.ok(f.some(x=>x.pattern==='formation → skin problem → appliance change'&&x.subjects===6));assert.ok(!f.some(x=>/reversal/.test(x.pattern)),'rare pattern withheld');
});
test('p-chart flags a special-cause month and runs',()=>{
  const pts=[];for(let i=0;i<12;i++)pts.push({period:'m'+i,events:5,n:100});pts.push({period:'spike',events:25,n:100});
  const c=A.pChart(pts);assert.ok(c.points.find(p=>p.period==='spike').signals.includes('above upper limit'));
  const run=A.pChart([1,2,3,4,5,6,7].map((e,i)=>({period:'r'+i,events:e,n:50})));assert.ok(run.points.some(p=>p.signals.some(s=>/rising/.test(s))));
});
test('robust outliers',()=>{const o=A.robustOutliers([10,11,10,12,11,10,95]);assert.equal(o.length,1);assert.equal(o[0].value,95);});
test('missing data and small-cell suppression (including the complementary cell)',()=>{
  const m=A.missingness([{a:1,b:''},{a:null,b:2}],['a','b']);assert.deepEqual(m.map(x=>x.missing),[1,1]);
  const s=A.suppress([{label:'A',count:3},{label:'B',count:12},{label:'C',count:40}]);
  assert.equal(s[0].shown,null);assert.equal(s[1].shown,null,'second-smallest withheld so A cannot be derived');assert.equal(s[2].shown,40);
});
test('predictive gate stays closed without authorisation and validation',()=>{
  const g=A.predictiveGate({events:200,predictors:5});assert.equal(g.allowed,false);assert.equal(g.prescriptiveAllowed,false);assert.ok(g.reasons.length>=2);
  assert.equal(A.predictiveGate({authorised:true,validation:{auc:0.78,calibrationSlope:0.95},events:200,predictors:5}).allowed,true);
});
