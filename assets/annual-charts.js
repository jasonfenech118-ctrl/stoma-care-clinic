/* ── ANNUAL REPORT: THE CHARTS ────────────────────────────────────────────────
   Draws one table of the Annual Report as a picture (SVG), from the very same
   numbers. No data is read here. A mark carries data-ar, so a click on it opens
   the patients behind it, and data-tip, the words shown beside the pointer. */
(()=>{
'use strict';
const esc=v=>String(v==null?'':v).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const INK='#17263d',SOFT='#55697f',GRID='#e3e8ef',FACE='#ffffff';
// A fixed order, checked for colour-blind readers; the number is always written too.
const COLORS=['#257de0','#f47230','#00b894','#f2a600','#ee7fac','#008a17','#6a4ce2','#ec4647'];
const REST='#8a97a8';
const f=n=>Math.round(n*10)/10;
const text=(x,y,t,o={})=>`<text x="${f(x)}" y="${f(y)}" font-size="${o.size||12}" fill="${o.fill||INK}" text-anchor="${o.at||'start'}"${o.bold?' font-weight="700"':''}>${esc(t)}</text>`;
const wide=(t,size=12)=>String(t).length*size*.56;
const mark=(m,shape)=>m.value?`<g ${m.key?`data-ar="${esc(m.key)}" tabindex="0" role="button" `:''}data-tip="${esc(m.tip)}" aria-label="${esc(m.tip)}">${shape}</g>`:'';
function ticks(max){
  if(max<=0)return [0,1];
  const raw=max/4,p=10**Math.floor(Math.log10(raw)),step=Math.max(1,[1,2,5,10].find(s=>s*p>=raw)*p),out=[];
  for(let v=0;;v+=step){out.push(v);if(v>=max)break;}
  return out;
}
function legend(series,x,y,W){
  let s='',cx=x,cy=y;
  series.forEach(it=>{const w=wide(it.label)+34;if(cx+w>W&&cx>x){cx=x;cy+=20;}
    s+=`<rect x="${f(cx)}" y="${cy-9}" width="11" height="11" rx="3" fill="${it.color}"/>`+text(cx+17,cy,it.label,{fill:SOFT});cx+=w;});
  return {s,h:cy-y+20};
}
// Months or years along the bottom: stacked columns, or one line for each.
function overTime(part,times,W,y0,lines){
  const L=36,R=8,H=210,n=times.length,band=(W-L-R)/n,series=part.series;
  let s='',y=y0;
  if(part.title){s+=text(0,y+12,part.title,{bold:true,size:13});y+=24;}
  if(series.length>1){const g=legend(series,0,y+10,W);s+=g.s;y+=g.h+6;}
  y+=14;
  const totals=times.map((t,i)=>series.reduce((a,b)=>a+b.values[i],0));
  const tk=ticks(Math.max(0,...(lines?series.flatMap(a=>a.values):totals))),top=tk[tk.length-1],Y=v=>y+H-v/top*H,X=i=>L+band*(i+.5);
  tk.forEach(v=>{s+=`<line x1="${L}" x2="${W-R}" y1="${f(Y(v))}" y2="${f(Y(v))}" stroke="${GRID}"/>`+text(L-7,Y(v)+4,v,{at:'end',fill:SOFT,size:11});});
  if(lines)series.forEach(a=>{
    s+=`<polyline fill="none" stroke="${a.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" points="${a.values.map((v,i)=>f(X(i))+','+f(Y(v))).join(' ')}"/>`;
    a.values.forEach((v,i)=>{s+=mark({value:v,key:a.keys[i],tip:`${times[i].words}: ${v} ${a.label}`},
      `<circle cx="${f(X(i))}" cy="${f(Y(v))}" r="11" fill="transparent"/><circle cx="${f(X(i))}" cy="${f(Y(v))}" r="4.5" fill="${a.color}" stroke="${FACE}" stroke-width="2"/>`);});
  });
  else{
    const w=Math.min(24,band*.64);
    times.forEach((t,i)=>{
      let up=0;const live=series.filter(a=>a.values[i]>0),last=live[live.length-1];
      live.forEach(a=>{
        const v=a.values[i],b=Y(up),tp=Y(up+v),x=X(i)-w/2,h=Math.max(1.5,b-tp-(up?2:0)),yy=b-(up?2:0)-h,r=a===last?Math.min(4,h,w/2):0;up+=v;
        s+=mark({value:v,key:a.keys[i],tip:`${t.words}: ${v} ${a.label}`},`<path fill="${a.color}" d="M${f(x)},${f(yy+h)}V${f(yy+r)}Q${f(x)},${f(yy)} ${f(x+r)},${f(yy)}H${f(x+w-r)}Q${f(x+w)},${f(yy)} ${f(x+w)},${f(yy+r)}V${f(yy+h)}Z"/>`);
      });
      if(totals[i]&&band>=wide(totals[i],11)+3)s+=text(X(i),Y(totals[i])-6,totals[i],{at:'middle',size:11.5,bold:true});
    });
  }
  const every=Math.max(1,Math.ceil((wide(times[0].short,11)+6)/band));
  times.forEach((t,i)=>{if(i%every===0)s+=text(X(i),y+H+17,t.short,{at:'middle',fill:SOFT,size:11});});
  let end=y+H+24;
  const years=[...new Set(times.map(t=>t.year).filter(Boolean))];
  if(years.length>1){years.forEach(yr=>{const at=times.map((t,i)=>t.year===yr?i:-1).filter(i=>i>=0);s+=text((X(at[0])+X(at[at.length-1]))/2,end+10,yr,{at:'middle',bold:true,size:11.5});});end+=18;}
  return {s,y:end};
}
// Sex, age or reason: one line for each, its name above its bar so that long names fit.
function bars(items,W,y0){
  const max=Math.max(1,...items.map(i=>i.value)),room=W-92;let s='',y=y0;
  items.forEach(it=>{
    const w=it.value/max*room,r=Math.min(4,w/2);
    s+=text(0,y+12,it.label)+mark(it,`<path fill="${COLORS[0]}" d="M0,${y+18}H${f(w-r)}Q${f(w)},${y+18} ${f(w)},${y+18+r}V${y+34-r}Q${f(w)},${y+34} ${f(w-r)},${y+34}H0Z"/>`)
      +(it.value?'':`<rect x="0" y="${y+18}" width="1.5" height="16" fill="${GRID}"/>`)
      +text(w+8,y+31,`${it.value}  (${it.share})`,{bold:true});
    y+=46;
  });
  return {s,y};
}
function pie(items,W,y0){
  const all=items.reduce((a,b)=>a+b.value,0),live=items.filter(i=>i.value),r=96,side=W>=520,cx=side?r+4:W/2,cy=y0+r+4;let s='',a=-Math.PI/2;
  const P=(q,rr=r)=>`${f(cx+rr*Math.cos(q))},${f(cy+rr*Math.sin(q))}`;
  live.forEach(it=>{const turn=it.value/all*Math.PI*2,b=a+turn;
    s+=mark(it,live.length===1?`<circle cx="${cx}" cy="${cy}" r="${r}" fill="${it.color}"/>`:`<path fill="${it.color}" stroke="${FACE}" stroke-width="2" d="M${f(cx)},${f(cy)}L${P(a)}A${r},${r} 0 ${turn>Math.PI?1:0} 1 ${P(b)}Z"/>`);a=b;});
  const lx=side?2*r+36:0;let ly=side?Math.max(y0+14,cy-live.length*13+10):cy+r+26;
  live.forEach(it=>{s+=`<rect x="${lx}" y="${f(ly-10)}" width="12" height="12" rx="3" fill="${it.color}"/>`;
    const all=`${it.label}: ${it.value} (${it.share})`,fits=wide(all,12.5)+lx+19<=W;
    s+=text(lx+19,ly,fits?all:it.label+':',{size:12.5});if(!fits){ly+=17;s+=text(lx+19,ly,`${it.value} (${it.share})`,{size:12.5});}
    ly+=26;});
  return {s,y:Math.max(cy+r+10,ly-6)};
}
/* spec {title,when,times,parts} for months/years, or {title,when,items} for sex, age and reason. */
function draw(spec,kind,W,named){
  let s='',y=4;
  if(named){s+=text(0,18,spec.title,{size:17,bold:true})+text(0,38,spec.when,{fill:SOFT,size:12.5});y=56;}
  const empty=spec.parts?!spec.parts.some(p=>p.series.some(a=>a.values.some(Boolean))):!spec.items.some(i=>i.value);
  if(empty){s+=text(0,y+18,'Nothing to draw for this period.',{fill:SOFT,size:13});y+=34;}
  else if(spec.parts)spec.parts.forEach(p=>{const o=overTime(p,spec.times,W,y,kind==='lines');s+=o.s;y=o.y+18;});
  else{const o=kind==='pie'?pie(spec.items,W,y):bars(spec.items,W,y);s+=o.s;y=o.y;}
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${Math.ceil(y)}" width="${W}" height="${Math.ceil(y)}" font-family="Arial, Helvetica, sans-serif" role="group" aria-label="${esc('Chart: '+spec.title)}">${s}</svg>`;
}
// The same chart as a picture for Word or PowerPoint, on white and at twice the size.
function picture(svg){
  return new Promise((ok,no)=>{
    const [,w,h]=/viewBox="0 0 (\S+) (\S+)"/.exec(svg).map(Number),img=new Image();
    img.onload=()=>{const c=document.createElement('canvas'),m=24;c.width=(w+2*m)*2;c.height=(h+2*m)*2;const g=c.getContext('2d');
      g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.scale(2,2);g.drawImage(img,m,m,w,h);c.toBlob(b=>b?ok(b):no(Error('the picture could not be made.')),'image/png');};
    img.onerror=()=>no(Error('the picture could not be made.'));
    img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
  });
}
window.AnnualCharts={draw,picture,COLORS,REST};
})();
