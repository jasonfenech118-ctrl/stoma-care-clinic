// Browser check of the full spelling engine (Harper + the clinic's corrector) on
// clinical words written with a capital or as a possessive. Synthetic text only.
// Run: node tools/tests/proofread-clinical-spelling.browser.cjs
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const http=require('node:http');
const {spawn}=require('node:child_process');
const path=require('node:path');
const ROOT=path.resolve(__dirname,'../..'),PORT=8794,BASE='http://127.0.0.1:'+PORT;
(async()=>{
  const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',ROOT],{stdio:'ignore'});
  await new Promise((res,rej)=>{const t0=Date.now();(function ping(){http.get(BASE+'/build.json',r=>{r.resume();res();}).on('error',()=>Date.now()-t0>10000?rej(new Error('no server')):setTimeout(ping,150));})();});
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage();
    await page.route('**/__pf.html',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><textarea id="t"></textarea><script src="assets/proofread.js?v=test-'+Date.now()+'"></script>'}));
    await page.goto(BASE+'/__pf.html');
    await page.evaluate(()=>Proofread.startEngine());
    await page.waitForFunction(()=>Proofread.engineState()==='ready',null,{timeout:90000});
    const lint=t=>page.evaluate(t=>Proofread.lint(t).then(l=>l.filter(i=>i.type==='spelling').map(i=>({o:i.original,s:i.suggestions}))),t);
    const auto=t=>page.evaluate(t=>Proofread.autoCorrections(t),t);
    let n=0;const ok=(c,m)=>{assert.ok(c,m);n++;};

    const a=await lint("Harmtann's procedure for Volvsus");
    const h=a.find(i=>i.o==="Harmtann's"),v=a.find(i=>i.o==='Volvsus');
    ok(h&&h.s[0]==="Hartmann's",'possessive eponym suggests Hartmann\'s: '+JSON.stringify(h));
    ok(v&&v.s.includes('Volvulus'),'capitalised mid-sentence clinical typo is flagged with Volvulus: '+JSON.stringify(v));
    const b=await lint("Reversal of hartmans procedure for volvsus");
    ok(b.some(i=>i.o==='hartmans'&&i.s.some(s=>/^Hartmann/.test(s))),'lower-case eponym slip suggests Hartmann');
    ok(b.some(i=>i.o==='volvsus'&&i.s[0]==='volvulus'),'lower-case clinical typo suggests volvulus first');

    const c=await auto("Harmtann's procedure for volvulus. ");
    ok(c.some(x=>x.from==="Harmtann's"&&x.to==="Hartmann's"),'auto-correct fixes the possessive at the start of a sentence: '+JSON.stringify(c));
    const d=await auto("Patient had Crohsn's disease. ");
    ok(!d.some(x=>x.from==="Crohsn's"),'mid-sentence capitalised words are never auto-corrected (may be names)');

    // no false alarms on names, places and correct clinical wording
    const e=await lint("Seen by Mr Ellul and Ms Camilleri in Gozo with Sr Fenech. Hartmann's procedure for sigmoid volvulus; Crohn's disease in remission.");
    ok(!e.length,'no spelling flags on names, places or correct eponyms: '+JSON.stringify(e));
    const f=await lint("Reviewed by Dr Borg at Mater Dei; Coloplast SenSura Mio Convex supplied.");
    ok(!f.length,'no flags on brands and hospital names: '+JSON.stringify(f));
    console.log('Clinical spelling checks passed ('+n+' assertions)');
  }finally{await browser.close();server.kill();}
})().catch(e=>{console.error(e);process.exit(1);});
