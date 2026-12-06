// A visit with more than one stoma: each stoma's clinical notes on their own
// line, headed by the stoma type. Synthetic notes only.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../../index.html'),'utf8');
const start=html.indexOf('function apptReviewInlineText(');
const src=html.slice(start,html.indexOf('\n}',start)+2);
const ctx=rows=>{const c=vm.createContext({window:{VisitStomaReview:{rowsOf:()=>rows}},String});c.VisitStomaReview=c.window.VisitStomaReview;vm.runInContext(src,c);return c;};
test('two stomas: one headed line each',()=>{
  const c=ctx([{name:'Transverse Colostomy',type:'transverse colostomy',notes:'Test note A.'},{name:'Mucus Fistula',type:'mucus fistula',notes:'Test note B.'}]);
  assert.equal(c.apptReviewInlineText({}),'Transverse Colostomy:- Test note A.\nMucus Fistula:- Test note B.');
  assert.equal(c.apptReviewInlineText({},true),'**Transverse Colostomy:-** Test note A.\n**Mucus Fistula:-** Test note B.');
});
test('one stoma: notes as before, no heading',()=>{
  const c=ctx([{name:'End Colostomy',notes:'Test note.'}]);
  assert.equal(c.apptReviewInlineText({},true),'Test note.');
});
test('older rows without a saved name use the type; two of a kind are numbered',()=>{
  const c=ctx([{type:'loop ileostomy',notes:'A'},{type:'mucus fistula',notes:''},{type:'mucus fistula',notes:'B'}]);
  assert.equal(c.apptReviewInlineText({}),'Loop Ileostomy:- A\nMucus Fistula (2):- B');
});
