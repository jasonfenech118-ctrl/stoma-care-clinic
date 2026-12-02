// ═══════════════════════════════════════════════════════════════════════════
// Stoma Roster — Clinical Intelligence analytics library.
// Pure functions: no data access, no network. Every result states its
// denominator and uncertainty, and methods refuse to report when the data
// cannot support them (too few subjects or events, separation, small cells).
// Nothing here makes a prediction about an individual patient.
// ═══════════════════════════════════════════════════════════════════════════

/* ───────── distributions ───────── */
export function normCdf(z){const t=1/(1+0.2316419*Math.abs(z)),d=0.3989422804014327*Math.exp(-z*z/2);
  const p=d*t*(0.319381530+t*(-0.356563782+t*(1.781477937+t*(-1.821255978+t*1.330274429))));return z>0?1-p:p;}
export function normInv(p){ // Acklam
  if(p<=0||p>=1)throw new RangeError('p must be in (0,1)');
  const a=[-39.69683028665376,220.9460984245205,-275.9285104469687,138.357751867269,-30.66479806614716,2.506628277459239],
    b=[-54.47609879822406,161.5858368580409,-155.6989798598866,66.80131188771972,-13.28068155288572],
    c=[-0.007784894002430293,-0.3223964580411365,-2.400758277161838,-2.549732539343734,4.374664141464968,2.938163982698783],
    d=[0.007784695709041462,0.3224671290700398,2.445134137142996,3.754408661907416];
  const pl=0.02425;let q,r;
  if(p<pl){q=Math.sqrt(-2*Math.log(p));return (((((c[0]*q+c[1])*q+c[2])*q+c[3])*q+c[4])*q+c[5])/((((d[0]*q+d[1])*q+d[2])*q+d[3])*q+1);}
  if(p>1-pl){q=Math.sqrt(-2*Math.log(1-p));return -(((((c[0]*q+c[1])*q+c[2])*q+c[3])*q+c[4])*q+c[5])/((((d[0]*q+d[1])*q+d[2])*q+d[3])*q+1);}
  q=p-0.5;r=q*q;return (((((a[0]*r+a[1])*r+a[2])*r+a[3])*r+a[4])*r+a[5])*q/(((((b[0]*r+b[1])*r+b[2])*r+b[3])*r+b[4])*r+1);
}
export function lnGamma(x){const g=7,c=[0.99999999999980993,676.5203681218851,-1259.1392167224028,771.32342877765313,-176.61502916214059,12.507343278686905,-0.13857109526572012,9.9843695780195716e-6,1.5056327351493116e-7];
  if(x<0.5)return Math.log(Math.PI/Math.sin(Math.PI*x))-lnGamma(1-x);
  x-=1;let a=c[0];const t=x+g+0.5;for(let i=1;i<g+2;i++)a+=c[i]/(x+i);return 0.5*Math.log(2*Math.PI)+(x+0.5)*Math.log(t)-t+Math.log(a);}
// Regularised lower incomplete gamma P(a,x).
export function gammaP(a,x){
  if(x<=0)return 0;
  if(x<a+1){let sum=1/a,del=sum;for(let n=1;n<500;n++){del*=x/(a+n);sum+=del;if(Math.abs(del)<Math.abs(sum)*1e-14)break;}return sum*Math.exp(-x+a*Math.log(x)-lnGamma(a));}
  let b=x+1-a,c=1/1e-300,d=1/b,h=d;
  for(let i=1;i<500;i++){const an=-i*(i-a);b+=2;d=an*d+b;if(Math.abs(d)<1e-300)d=1e-300;c=b+an/c;if(Math.abs(c)<1e-300)c=1e-300;d=1/d;const del=d*c;h*=del;if(Math.abs(del-1)<1e-14)break;}
  return 1-Math.exp(-x+a*Math.log(x)-lnGamma(a))*h;
}
export const chiSqCdf=(x,df)=>gammaP(df/2,x/2);
// Regularised incomplete beta I_x(a,b).
export function betaI(x,a,b){
  if(x<=0)return 0;if(x>=1)return 1;
  const bt=Math.exp(lnGamma(a+b)-lnGamma(a)-lnGamma(b)+a*Math.log(x)+b*Math.log(1-x));
  const cf=(x,a,b)=>{let qab=a+b,qap=a+1,qam=a-1,c=1,d=1-qab*x/qap;if(Math.abs(d)<1e-300)d=1e-300;d=1/d;let h=d;
    for(let m=1;m<300;m++){const m2=2*m;let aa=m*(b-m)*x/((qam+m2)*(a+m2));d=1+aa*d;if(Math.abs(d)<1e-300)d=1e-300;c=1+aa/c;if(Math.abs(c)<1e-300)c=1e-300;d=1/d;h*=d*c;
      aa=-(a+m)*(qab+m)*x/((a+m2)*(qap+m2));d=1+aa*d;if(Math.abs(d)<1e-300)d=1e-300;c=1+aa/c;if(Math.abs(c)<1e-300)c=1e-300;d=1/d;const del=d*c;h*=del;if(Math.abs(del-1)<1e-14)break;}return h;};
  return x<(a+1)/(a+b+2)?bt*cf(x,a,b)/a:1-bt*cf(1-x,b,a)/b;
}
export const tCdf=(t,df)=>{const x=df/(df+t*t),p=0.5*betaI(x,df/2,0.5);return t>0?1-p:p;};
const twoSidedT=(t,df)=>2*(1-tCdf(Math.abs(t),df));

/* ───────── descriptive ───────── */
export function describe(values){
  const v=values.filter(x=>typeof x==='number'&&Number.isFinite(x)).sort((a,b)=>a-b),n=v.length,missing=values.length-n;
  if(!n)return {n,missing,mean:null,sd:null,median:null,q1:null,q3:null,min:null,max:null};
  const q=p=>{const i=(n-1)*p,lo=Math.floor(i),hi=Math.ceil(i);return v[lo]+(v[hi]-v[lo])*(i-lo);};
  const mean=v.reduce((a,b)=>a+b,0)/n,sd=n>1?Math.sqrt(v.reduce((a,b)=>a+(b-mean)**2,0)/(n-1)):null;
  return {n,missing,mean,sd,median:q(0.5),q1:q(0.25),q3:q(0.75),min:v[0],max:v[n-1]};
}
// Proportion with the Wilson score interval.
export function proportion(k,n,level=0.95){
  if(!(n>0))return {k,n,p:null,lower:null,upper:null};
  const z=normInv(1-(1-level)/2),p=k/n,den=1+z*z/n,centre=(p+z*z/(2*n))/den,half=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n))/den;
  return {k,n,p,lower:Math.max(0,centre-half),upper:Math.min(1,centre+half)};
}
// Incidence rate per `per` person-time units, Byar's approximation to the exact Poisson interval.
export function incidenceRate(events,personTime,per=100,level=0.95){
  if(!(personTime>0))return {events,personTime,rate:null,lower:null,upper:null};
  const z=normInv(1-(1-level)/2),k=events;
  const lo=k===0?0:k*Math.pow(1-1/(9*k)-z/(3*Math.sqrt(k)),3),hi=(k+1)*Math.pow(1-1/(9*(k+1))+z/(3*Math.sqrt(k+1)),3);
  return {events,personTime,per,rate:k/personTime*per,lower:lo/personTime*per,upper:hi/personTime*per};
}
// Point prevalence: people with an active condition on `date` / people at risk on `date`.
export function prevalence(people,date,level=0.95){
  const atRisk=people.filter(p=>p.from<=date&&(!p.to||p.to>=date));
  const cases=atRisk.filter(p=>(p.conditions||[]).some(c=>c.from<=date&&(!c.to||c.to>=date)));
  return Object.assign({date},proportion(cases.length,atRisk.length,level));
}

/* ───────── time to event ───────── */
export function kaplanMeier(data,level=0.95){
  const d=data.filter(x=>Number.isFinite(x.time)&&x.time>=0).slice().sort((a,b)=>a.time-b.time);
  const z=normInv(1-(1-level)/2),times=[...new Set(d.filter(x=>x.event).map(x=>x.time))];
  let s=1,gw=0;const steps=[];
  for(const t of times){
    const atRisk=d.filter(x=>x.time>=t).length,ev=d.filter(x=>x.time===t&&x.event).length;
    s*=1-ev/atRisk;if(atRisk>ev)gw+=ev/(atRisk*(atRisk-ev));
    // log(-log) interval
    let lower=null,upper=null;if(s>0&&s<1){const se=Math.sqrt(gw)/Math.abs(Math.log(s));lower=Math.pow(s,Math.exp(z*se));upper=Math.pow(s,Math.exp(-z*se));}
    steps.push({time:t,atRisk,events:ev,survival:s,lower,upper});
  }
  const med=steps.find(x=>x.survival<=0.5);
  return {n:d.length,events:d.filter(x=>x.event).length,censored:d.filter(x=>!x.event).length,steps,median:med?med.time:null};
}
export function logRank(groups){
  const all=groups.flatMap((g,gi)=>g.filter(x=>Number.isFinite(x.time)).map(x=>({...x,g:gi})));
  const times=[...new Set(all.filter(x=>x.event).map(x=>x.time))].sort((a,b)=>a-b),k=groups.length;
  const O=new Array(k).fill(0),E=new Array(k).fill(0),V=Array.from({length:k},()=>new Array(k).fill(0));
  for(const t of times){
    const n=groups.map((_,i)=>all.filter(x=>x.g===i&&x.time>=t).length),dd=groups.map((_,i)=>all.filter(x=>x.g===i&&x.time===t&&x.event).length);
    const N=n.reduce((a,b)=>a+b,0),D=dd.reduce((a,b)=>a+b,0);if(N<2)continue;
    for(let i=0;i<k;i++){O[i]+=dd[i];E[i]+=D*n[i]/N;for(let j=0;j<k;j++)V[i][j]+=D*(N-D)/(N-1)*(n[i]/N)*((i===j?1:0)-n[j]/N);}
  }
  // k=2: (O1-E1)^2/V11; general: quadratic form on the first k-1 groups.
  let chi;if(k===2)chi=(O[0]-E[0])**2/V[0][0];else{const m=k-1,u=O.slice(0,m).map((o,i)=>o-E[i]),Vi=invert(V.slice(0,m).map(r=>r.slice(0,m)));chi=u.reduce((a,ui,i)=>a+ui*Vi[i].reduce((b,v,j)=>b+v*u[j],0),0);}
  const df=k-1;return {chi2:chi,df,p:1-chiSqCdf(chi,df),observed:O,expected:E};
}

/* ───────── association ───────── */
function ranks(a){const idx=a.map((v,i)=>[v,i]).sort((x,y)=>x[0]-y[0]),r=new Array(a.length);
  for(let i=0;i<idx.length;){let j=i;while(j+1<idx.length&&idx[j+1][0]===idx[i][0])j++;const avg=(i+j)/2+1;for(let k=i;k<=j;k++)r[idx[k][1]]=avg;i=j+1;}return r;}
export function pearson(x,y,level=0.95){
  const pairs=x.map((v,i)=>[v,y[i]]).filter(([a,b])=>Number.isFinite(a)&&Number.isFinite(b)),n=pairs.length;
  if(n<3)return {n,r:null,p:null,lower:null,upper:null};
  const mx=pairs.reduce((a,p)=>a+p[0],0)/n,my=pairs.reduce((a,p)=>a+p[1],0)/n;
  let sxy=0,sxx=0,syy=0;pairs.forEach(([a,b])=>{sxy+=(a-mx)*(b-my);sxx+=(a-mx)**2;syy+=(b-my)**2;});
  const r=sxy/Math.sqrt(sxx*syy);if(!Number.isFinite(r))return {n,r:null,p:null,lower:null,upper:null};
  const t=r*Math.sqrt((n-2)/Math.max(1e-15,1-r*r)),p=Math.abs(r)>=1?0:twoSidedT(t,n-2);
  let lower=null,upper=null;if(n>3&&Math.abs(r)<1){const z=Math.atanh(r),se=1/Math.sqrt(n-3),q=normInv(1-(1-level)/2);lower=Math.tanh(z-q*se);upper=Math.tanh(z+q*se);}
  return {n,r,p,lower,upper};
}
export function spearman(x,y){
  const pairs=x.map((v,i)=>[v,y[i]]).filter(([a,b])=>Number.isFinite(a)&&Number.isFinite(b));
  const r=pearson(ranks(pairs.map(p=>p[0])),ranks(pairs.map(p=>p[1])));return {n:r.n,rho:r.r,p:r.p};
}
// 2×2 table [[a,b],[c,d]] (exposed: a events, b none; unexposed: c events, d none).
export function twoByTwo(a,b,c,d,level=0.95){
  const z=normInv(1-(1-level)/2),hal=[a,b,c,d].some(v=>v===0)?0.5:0;
  const A=a+hal,B=b+hal,C=c+hal,D=d+hal,lnOR=Math.log(A*D/(B*C)),se=Math.sqrt(1/A+1/B+1/C+1/D);
  const rr=(a/(a+b))/(c/(c+d));
  return {n:a+b+c+d,oddsRatio:Math.exp(lnOR),orLower:Math.exp(lnOR-z*se),orUpper:Math.exp(lnOR+z*se),haldane:!!hal,
    riskRatio:Number.isFinite(rr)?rr:null,fisherP:fisherExact(a,b,c,d)};
}
export function fisherExact(a,b,c,d){
  const r1=a+b,r2=c+d,c1=a+c,n=r1+r2,lf=k=>lnGamma(k+1);
  const pr=x=>Math.exp(lf(r1)+lf(r2)+lf(c1)+lf(n-c1)-lf(n)-lf(x)-lf(r1-x)-lf(c1-x)-lf(r2-c1+x));
  const p0=pr(a);let p=0;for(let x=Math.max(0,c1-r2);x<=Math.min(r1,c1);x++){const px=pr(x);if(px<=p0*(1+1e-7))p+=px;}
  return Math.min(1,p);
}
// Multiple comparisons.
export function benjaminiHochberg(ps){
  const m=ps.length,order=ps.map((p,i)=>[p,i]).sort((x,y)=>x[0]-y[0]),q=new Array(m);let min=1;
  for(let k=m-1;k>=0;k--){min=Math.min(min,order[k][0]*m/(k+1));q[order[k][1]]=min;}return q;
}
export const bonferroni=ps=>ps.map(p=>Math.min(1,p*ps.length));

/* ───────── regression ───────── */
function invert(M){const n=M.length,A=M.map((r,i)=>[...r,...Array.from({length:n},(_,j)=>i===j?1:0)]);
  for(let i=0;i<n;i++){let piv=i;for(let r=i+1;r<n;r++)if(Math.abs(A[r][i])>Math.abs(A[piv][i]))piv=r;[A[i],A[piv]]=[A[piv],A[i]];
    const v=A[i][i];if(Math.abs(v)<1e-12)throw new Error('singular');for(let j=0;j<2*n;j++)A[i][j]/=v;
    for(let r=0;r<n;r++)if(r!==i){const f=A[r][i];for(let j=0;j<2*n;j++)A[r][j]-=f*A[i][j];}}
  return A.map(r=>r.slice(n));}
// Logistic regression by Newton–Raphson. Refuses with fewer than `minEpv`
// events per predictor, or when the model separates the outcome.
export function logisticRegression(X,y,names,{minEpv=10,maxIter=50,level=0.95}={}){
  const rows=X.map((r,i)=>[r,y[i]]).filter(([r,o])=>r.every(Number.isFinite)&&(o===0||o===1)),n=rows.length,p=(X[0]||[]).length;
  const events=rows.filter(r=>r[1]===1).length,minClass=Math.min(events,n-events);
  if(!p||minClass/p<minEpv)return {status:'insufficient',n,events,predictors:p,reason:'Needs at least '+minEpv+' events (and non-events) per predictor; has '+minClass+' for '+p+'.'};
  let beta=new Array(p+1).fill(0),conv=false;
  for(let it=0;it<maxIter;it++){
    const H=Array.from({length:p+1},()=>new Array(p+1).fill(0)),g=new Array(p+1).fill(0);
    rows.forEach(([r,o])=>{const x=[1,...r],eta=x.reduce((a,v,i)=>a+v*beta[i],0),mu=1/(1+Math.exp(-eta)),w=mu*(1-mu);
      for(let i=0;i<=p;i++){g[i]+=(o-mu)*x[i];for(let j=0;j<=p;j++)H[i][j]+=w*x[i]*x[j];}});
    let Hi;try{Hi=invert(H);}catch(e){return {status:'not_estimable',n,events,reason:'The predictors are collinear or separate the outcome.'};}
    const step=Hi.map(r=>r.reduce((a,v,j)=>a+v*g[j],0));beta=beta.map((b,i)=>b+step[i]);
    if(beta.some(b=>Math.abs(b)>15))return {status:'separation',n,events,reason:'Coefficients diverge (complete or quasi-complete separation).'};
    if(Math.max(...step.map(Math.abs))<1e-8){conv=true;var cov=Hi;break;}
  }
  if(!conv)return {status:'not_converged',n,events,reason:'Did not converge.'};
  const z=normInv(1-(1-level)/2);
  return {status:'ok',n,events,coefficients:beta.map((b,i)=>{const se=Math.sqrt(cov[i][i]),zz=b/se;return {name:i===0?'(intercept)':names[i-1],beta:b,se,z:zz,p:2*(1-normCdf(Math.abs(zz))),oddsRatio:Math.exp(b),lower:Math.exp(b-z*se),upper:Math.exp(b+z*se)};})};
}

/* ───────── clustering ───────── */
export function rng(seed){let s=seed>>>0||1;return ()=>{s^=s<<13;s>>>=0;s^=s>>17;s^=s<<5;s>>>=0;return s/4294967296;};}
export function standardise(rows){const p=rows[0].length,m=[],sd=[];for(let j=0;j<p;j++){const c=rows.map(r=>r[j]),d=describe(c);m[j]=d.mean;sd[j]=d.sd||1;}return rows.map(r=>r.map((v,j)=>(v-m[j])/sd[j]));}
const dist=(a,b)=>Math.sqrt(a.reduce((s,v,i)=>s+(v-b[i])**2,0));
export function kMeans(rows,k,{seed=1,maxIter=100,minClusterSize=5}={}){
  const n=rows.length;if(n<k*minClusterSize)return {status:'insufficient',reason:'Needs at least '+(k*minClusterSize)+' subjects for '+k+' clusters; has '+n+'.'};
  const R=rng(seed),cent=[rows[Math.floor(R()*n)]];
  while(cent.length<k){const d2=rows.map(r=>Math.min(...cent.map(c=>dist(r,c)))**2),tot=d2.reduce((a,b)=>a+b,0);let t=R()*tot,i=0;while(t>d2[i]&&i<n-1){t-=d2[i];i++;}cent.push(rows[i]);}
  let lab=new Array(n).fill(-1);
  for(let it=0;it<maxIter;it++){const next=rows.map(r=>{let b=0,bd=Infinity;cent.forEach((c,j)=>{const d=dist(r,c);if(d<bd){bd=d;b=j;}});return b;});
    if(next.every((v,i)=>v===lab[i]))break;lab=next;
    for(let j=0;j<k;j++){const m=rows.filter((_,i)=>lab[i]===j);if(m.length)cent[j]=m[0].map((_,c)=>m.reduce((a,r)=>a+r[c],0)/m.length);}}
  const sizes=Array.from({length:k},(_,j)=>lab.filter(x=>x===j).length);
  const sil=rows.map((r,i)=>{const own=rows.filter((_,q)=>lab[q]===lab[i]&&q!==i);if(!own.length)return 0;const a=own.reduce((s,x)=>s+dist(r,x),0)/own.length;
    let b=Infinity;for(let j=0;j<k;j++)if(j!==lab[i]){const o=rows.filter((_,q)=>lab[q]===j);if(o.length)b=Math.min(b,o.reduce((s,x)=>s+dist(r,x),0)/o.length);}return (b-a)/Math.max(a,b);});
  return {status:sizes.some(s=>s<minClusterSize)?'small_clusters':'ok',labels:lab,centroids:cent,sizes,silhouette:sil.reduce((a,b)=>a+b,0)/n};
}

/* ───────── pathways and sequences ───────── */
// Directly-follows graph: how often activity A is directly followed by B, and the median days between.
export function directlyFollows(traces){
  const edges=new Map(),starts=new Map(),ends=new Map();
  traces.forEach(t=>{const ev=t.events.slice().sort((a,b)=>String(a.date).localeCompare(String(b.date)));if(!ev.length)return;
    starts.set(ev[0].activity,(starts.get(ev[0].activity)||0)+1);ends.set(ev[ev.length-1].activity,(ends.get(ev[ev.length-1].activity)||0)+1);
    for(let i=0;i+1<ev.length;i++){const k=ev[i].activity+' → '+ev[i+1].activity;if(!edges.has(k))edges.set(k,{from:ev[i].activity,to:ev[i+1].activity,count:0,days:[]});
      const e=edges.get(k);e.count++;const dd=(Date.parse(ev[i+1].date)-Date.parse(ev[i].date))/864e5;if(Number.isFinite(dd))e.days.push(dd);}});
  return {edges:[...edges.values()].map(e=>({from:e.from,to:e.to,count:e.count,medianDays:describe(e.days).median})).sort((a,b)=>b.count-a.count),
    starts:Object.fromEntries(starts),ends:Object.fromEntries(ends)};
}
// Ordered patterns (gaps allowed) of length 2–3 shared by at least minSupport subjects.
export function frequentSequences(traces,{minSupport=5,maxLength=3}={}){
  const support=new Map();
  traces.forEach(t=>{const acts=t.events.slice().sort((a,b)=>String(a.date).localeCompare(String(b.date))).map(e=>e.activity),seen=new Set();
    const rec=(start,prefix)=>{if(prefix.length>=2)seen.add(prefix.join(' → '));if(prefix.length>=maxLength)return;for(let i=start;i<acts.length;i++)rec(i+1,prefix.concat(acts[i]));};
    rec(0,[]);seen.forEach(s=>support.set(s,(support.get(s)||0)+1));});
  return [...support].filter(([,n])=>n>=minSupport).map(([pattern,subjects])=>({pattern,subjects,share:subjects/traces.length})).sort((a,b)=>b.subjects-a.subjects||a.pattern.localeCompare(b.pattern));
}

/* ───────── statistical process control and anomalies ───────── */
// p-chart: proportion per period with 3-sigma limits for each period's n, and
// the out-of-control rules (beyond 3σ; 8 in a row on one side; 6 rising/falling).
export function pChart(points){
  const P=points.filter(p=>p.n>0),k=P.reduce((a,p)=>a+p.events,0),n=P.reduce((a,p)=>a+p.n,0),pbar=n?k/n:0;
  const out=P.map(p=>{const s=Math.sqrt(pbar*(1-pbar)/p.n),v=p.events/p.n;return {...p,p:v,centre:pbar,ucl:Math.min(1,pbar+3*s),lcl:Math.max(0,pbar-3*s),signals:[]};});
  out.forEach(p=>{if(p.p>p.ucl)p.signals.push('above upper limit');if(p.p<p.lcl)p.signals.push('below lower limit');});
  for(let i=7;i<out.length;i++){const w=out.slice(i-7,i+1);if(w.every(x=>x.p>pbar)||w.every(x=>x.p<pbar))out[i].signals.push('8 in a row on one side');}
  for(let i=5;i<out.length;i++){const w=out.slice(i-5,i+1);let up=true,dn=true;for(let j=1;j<w.length;j++){if(!(w[j].p>w[j-1].p))up=false;if(!(w[j].p<w[j-1].p))dn=false;}if(up||dn)out[i].signals.push('6 '+(up?'rising':'falling')+' in a row');}
  return {centre:pbar,events:k,n,points:out};
}
// Robust outliers: modified z-score (median / MAD) above `threshold`.
export function robustOutliers(values,threshold=3.5){
  const v=values.filter(Number.isFinite),med=describe(v).median,mad=describe(v.map(x=>Math.abs(x-med))).median;
  if(!mad)return [];return values.map((x,i)=>({i,value:x,z:0.6745*(x-med)/mad})).filter(o=>Number.isFinite(o.value)&&Math.abs(o.z)>threshold);
}

/* ───────── data quality and disclosure ───────── */
export function missingness(rows,fields){
  return fields.map(f=>{const m=rows.filter(r=>r[f]==null||r[f]===''||(typeof r[f]==='number'&&!Number.isFinite(r[f]))).length;return {field:f,missing:m,n:rows.length,share:rows.length?m/rows.length:null};});
}
// Counts under the threshold are withheld; so are counts that would reveal them by subtraction from a shown total.
export function suppress(cells,threshold=5){
  const out=cells.map(c=>({...c,shown:c.count>=threshold||c.count===0?c.count:null,suppressed:c.count>0&&c.count<threshold}));
  if(out.filter(c=>c.suppressed).length===1){const next=out.filter(c=>!c.suppressed&&c.count>0).sort((a,b)=>a.count-b.count)[0];if(next){next.shown=null;next.suppressed=true;next.secondary=true;}}
  return out;
}

/* ───────── governance gate for predictive and prescriptive analytics ───────── */
export function predictiveGate({authorised=false,validation=null,events=0,predictors=1}={}){
  const reasons=[];
  if(!authorised)reasons.push('Not authorised by clinical governance for this study.');
  if(!validation)reasons.push('No external or temporal validation recorded (discrimination and calibration).');
  else{if(!(validation.auc>=0.7))reasons.push('Validated discrimination (AUC) below 0.70.');if(!(validation.calibrationSlope>=0.8&&validation.calibrationSlope<=1.2))reasons.push('Calibration slope outside 0.8–1.2.');}
  if(events/Math.max(1,predictors)<10)reasons.push('Fewer than 10 events per predictor.');
  return {allowed:reasons.length===0,reasons,prescriptiveAllowed:false,prescriptiveReason:'Prescriptive recommendations are not produced: they need a validated predictive model plus a prospective evaluation and clinical sign-off.'};
}
