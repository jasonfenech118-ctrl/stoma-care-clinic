/* ── ANNUAL REPORT: ONE WORD FILE ─────────────────────────────────────────────
   Turns the saved sections (tables and charts) into a real Word document, made
   in the browser: nothing is sent anywhere. Tables stay tables, so they can be
   edited in Word; charts are pictures. */
(()=>{
'use strict';
const x=v=>String(v==null?'':v).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,'');
const bytes=s=>new TextEncoder().encode(s);
// A Word file (and an Excel file, assets/annual-powerbi.js) is a zip of a few small parts: [name, bytes, the same
// bytes made smaller]. Without the third one a part is stored as it is.
const CRC=Array.from({length:256},(_,n)=>{for(let k=0;k<8;k++)n=n&1?0xEDB88320^(n>>>1):n>>>1;return n>>>0;});
const crc=b=>{let c=0xFFFFFFFF;for(const v of b)c=CRC[(c^v)&255]^(c>>>8);return (c^0xFFFFFFFF)>>>0;};
function zip(files,type){
  const out=[],dir=[];let at=0;
  const le=(list)=>{const b=new Uint8Array(list.reduce((n,[,s])=>n+s,0)),d=new DataView(b.buffer);let i=0;list.forEach(([v,s])=>{if(s===2)d.setUint16(i,v,true);else d.setUint32(i,v,true);i+=s;});return b;};
  files.forEach(([name,data,small])=>{
    const n=bytes(name),sum=crc(data),body=small||data,common=[[20,2],[0x800,2],[small?8:0,2],[0,2],[0x5A21,2],[sum,4],[body.length,4],[data.length,4],[n.length,2],[0,2]];
    const head=le([[0x04034b50,4],...common]);
    dir.push(le([[0x02014b50,4],[20,2],...common,[0,2],[0,2],[0,2],[0,4],[at,4]]),n);
    out.push(head,n,body);at+=head.length+n.length+body.length;
  });
  const size=dir.reduce((n,b)=>n+b.length,0);
  return new Blob([...out,...dir,le([[0x06054b50,4],[0,2],[0,2],[files.length,2],[files.length,2],[size,4],[at,4],[0,2]])],{type:'application/vnd.openxmlformats-officedocument.'+(type||'wordprocessingml.document')});
}
const run=(t,o={})=>`<w:r><w:rPr>${o.bold?'<w:b/>':''}${o.color?`<w:color w:val="${o.color}"/>`:''}<w:sz w:val="${(o.size||11)*2}"/></w:rPr><w:t xml:space="preserve">${x(t)}</w:t></w:r>`;
const para=(t,o={})=>`<w:p><w:pPr>${o.style?`<w:pStyle w:val="${o.style}"/>`:''}${o.keep?'<w:keepNext/>':''}<w:spacing w:before="${o.before||0}" w:after="${o.after==null?80:o.after}"/>${o.at?`<w:jc w:val="${o.at}"/>`:''}</w:pPr>${o.style?`<w:r><w:t>${x(t)}</w:t></w:r>`:run(t,o)}</w:p>`;
// The table as it is on the page, with its joined headings.
function table(html,room){
  const t=new DOMParser().parseFromString(html,'text/html').querySelector('table');if(!t)return '';
  const rows=[...t.rows],down={},cols=[...rows[0].cells].reduce((n,c)=>n+c.colSpan,0),first=Math.round(room*(cols>9?.2:.24)),rest=Math.floor((room-first)/(cols-1)),size=cols>16?7:cols>11?8:9.5;
  const width=(i,n)=>{let w=0;for(let k=i;k<i+n;k++)w+=k?rest:first;return w;};
  const whole=rows.length<=24;   // a short table is never cut between two pages
  const cell=(c,i,n,merge,head,strong,last)=>`<w:tc><w:tcPr><w:tcW w:w="${width(i,n)}" w:type="dxa"/>${n>1?`<w:gridSpan w:val="${n}"/>`:''}${merge?`<w:vMerge${merge==='start'?' w:val="restart"':''}/>`:''}${head||strong?`<w:shd w:val="clear" w:color="auto" w:fill="${head?'E8EEF4':'F3F6F9'}"/>`:''}<w:vAlign w:val="${head?'bottom':'center'}"/></w:tcPr>${para(c?c.textContent.trim():'',{size,bold:head||strong||i===0,at:i?'center':'left',after:20,before:20,keep:whole&&!last})}</w:tc>`;
  const body=rows.map((r,ri)=>{
    const last=ri===rows.length-1;
    const head=!!r.closest('thead'),strong=r.classList.contains('annual-total-row');let i=0,out='';
    const above=()=>{while(down[i]>0){down[i]--;out+=cell(null,i,1,'more',head,strong,last);i++;}};
    [...r.cells].forEach(c=>{above();const n=c.colSpan;if(c.rowSpan>1)down[i]=c.rowSpan-1;out+=cell(c,i,n,c.rowSpan>1?'start':'',head,strong,last);i+=n;});above();
    return `<w:tr><w:trPr><w:cantSplit/>${head?'<w:tblHeader/>':''}</w:trPr>${out}</w:tr>`;
  }).join('');
  const line=s=>`<w:${s} w:val="single" w:sz="4" w:space="0" w:color="C9D3DE"/>`;
  return `<w:tbl><w:tblPr><w:tblW w:w="${width(0,cols)}" w:type="dxa"/><w:tblBorders>${['top','left','bottom','right','insideH','insideV'].map(line).join('')}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="50" w:type="dxa"/><w:right w:w="50" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${Array.from({length:cols},(_,i)=>`<w:gridCol w:w="${i?rest:first}"/>`).join('')}</w:tblGrid>${body}</w:tbl>`;
}
function picture(p,n,name,room){
  const w=Math.min(room*635,p.w*9525,4680000*p.w/p.h),h=Math.round(w*p.h/p.w);   // never higher than 13 cm
  return `<w:p><w:pPr><w:spacing w:before="60" w:after="120"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${Math.round(w)}" cy="${h}"/><wp:docPr id="${n}" name="Chart ${n}" descr="${x('Chart: '+name)}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${n}" name="chart${n}.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdP${n}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${Math.round(w)}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
}
/* sections: [{title,when,html,pngs:[{data,w,h}],notes}] */
function build(title,sub,sections){
  // Twelve months, a total and a share fit upright; a longer table needs the wide page.
  const land=sections.some(s=>s.html&&(/<tbody>.*?<\/tr>/s.exec(s.html)||[''])[0].split(/<t[dh]\b/).length-1>16),W=land?16838:11906,H=land?11906:16838,M=1000,room=W-2*M,pics=[];
  const body=sections.map(s=>{
    let o=para(s.title,{style:'Heading1',keep:true})+para(s.when,{size:10,color:'55697F',keep:true,after:120});
    (s.pngs||[]).forEach(p=>{pics.push(p);o+=picture(p,pics.length,s.title,room);});
    if(s.html)o+=table(s.html,room);
    return o+(s.notes||[]).map((t,i)=>para(t,{size:9,color:'55697F',before:i?0:80})).join('')+para('',{after:160});
  }).join('');
  const style=(id,name,size,color,extra)=>`<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr>${extra}</w:pPr><w:rPr><w:b/><w:color w:val="${color}"/><w:sz w:val="${size}"/></w:rPr></w:style>`;
  const X='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',O='http://schemas.openxmlformats.org/',R=O+'officeDocument/2006/relationships';
  return zip([
    ['[Content_Types].xml',bytes(`${X}<Types xmlns="${O}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`)],
    ['_rels/.rels',bytes(`${X}<Relationships xmlns="${O}package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`)],
    ['word/_rels/document.xml.rels',bytes(`${X}<Relationships xmlns="${O}package/2006/relationships"><Relationship Id="rIdS" Type="${R}/styles" Target="styles.xml"/>${pics.map((_,i)=>`<Relationship Id="rIdP${i+1}" Type="${R}/image" Target="media/chart${i+1}.png"/>`).join('')}</Relationships>`)],
    ['word/styles.xml',bytes(`${X}<w:styles xmlns:w="${O}wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:lang w:val="en-GB"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${style('Title','Title',40,'1A2E4A','')}${style('Heading1','heading 1',28,'0D7377','<w:keepNext/><w:outlineLvl w:val="0"/>')}</w:styles>`)],
    ['word/document.xml',bytes(`${X}<w:document xmlns:w="${O}wordprocessingml/2006/main" xmlns:r="${R}" xmlns:wp="${O}drawingml/2006/wordprocessingDrawing"><w:body>${para(title,{style:'Title'})}${para(sub,{color:'55697F',after:240})}${body}<w:sectPr><w:pgSz w:w="${W}" w:h="${H}"${land?' w:orient="landscape"':''}/><w:pgMar w:top="${M}" w:right="${M}" w:bottom="${M}" w:left="${M}" w:header="500" w:footer="500" w:gutter="0"/></w:sectPr></w:body></w:document>`)],
    ...pics.map((p,i)=>[`word/media/chart${i+1}.png`,p.data])
  ]);
}
window.AnnualWord={build,zip,bytes,x};
})();
