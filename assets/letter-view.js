/* Reading a saved discharge letter (patient_discharge_letters.letter_html): unpack it, see
   whether it is finished, and lay it out to be read. Used by the discharge steps of Stoma
   Roster 2027 and by Stoma Care Connect. It only reads: nothing is written from here. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;else root.LetterView=api;
})(typeof self!=='undefined'?self:this,function(){
  'use strict';
  /* Saved letters are gzip-compressed ("GZ:" and base64); older ones are plain HTML. A letter
     that cannot be unpacked is an error, never a page of code. */
  async function unpack(stored){
    const s=String(stored||'');
    if(s.slice(0,3)!=='GZ:')return s;
    const bytes=Uint8Array.from(atob(s.slice(3)),ch=>ch.charCodeAt(0));
    return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  }
  /* The letter shows what was never filled in between [square brackets]; name each one
     ("Teaching session: [confirm at discharge]" → Teaching session). None = finished. */
  function blanksIn(html){
    let text='';
    try{
      const d=new DOMParser().parseFromString(String(html||''),'text/html');
      d.querySelectorAll('style,script,title').forEach(x=>x.remove());
      text=d.body?d.body.textContent:'';
    }catch(e){text=String(html||'').replace(/<(style|script|title)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->|<[^>]*>/gi,' ');}
    const out=[];
    for(const m of text.matchAll(/(?:([A-Z][A-Za-z ,\/&]{2,40}):\s*)?\[([^\[\]]{2,160})\]/g)){
      const w=(m[1]||m[2]).replace(/\s+/g,' ').trim();
      if(w&&!out.some(x=>x.toLowerCase()===w.toLowerCase()))out.push(w);
    }
    return out;
  }
  /* The letter as an A4 page, laid out as it prints (the same rules as dischargeLetterPrintable
     in index.html). On a phone it is drawn smaller, without the wide margins. */
  const A4='@page{size:A4;margin:0}html,body{margin:0;padding:0;background:#fff}'
    +'.WordSection1{box-sizing:border-box;width:210mm;max-width:100%;min-height:296mm;margin:0 auto;padding:16mm 20mm 10mm;display:flex;flex-direction:column}'
    +'.WordSection1>#f1{margin-top:auto;padding-top:14px}.WordSection1>#f1 .footer{margin-top:0}'
    +'@media print{.WordSection1{width:auto}}';
  const PHONE='@media screen and (max-width:600px){html{zoom:.72}.WordSection1{padding:16px 18px!important}}';
  function page(html){
    const css='<style>'+A4+PHONE+'</style>',s=String(html||'');
    return /<\/head>/i.test(s)?s.replace(/<\/head>/i,css+'</head>'):css+s;
  }
  return {unpack,blanksIn,page};
});
