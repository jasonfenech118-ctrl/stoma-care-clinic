import test from 'node:test';
import assert from 'node:assert/strict';
import {extractHistory} from './extract-history.mjs';
import {extractClinical} from './extract-clinical.mjs';
import {validateCandidates} from './validate-candidates.mjs';
const studyId='00000000-0000-4000-8000-000000000001',subjectId='00000000-0000-4000-8000-000000000002',patientId='00000000-0000-4000-8000-000000000003',id='00000000-0000-4000-8000-000000000004';
const scope={studyId,subjectId,patientId,asOf:'2026-01-31'};
const lab={id,patient_id:patientId,updated_at:'2026-01-12T10:00:00Z',entry_date:'2026-01-12',date_precision:'day',category:'lab',title:'CRP',result:'25',lab_unit:'mg/L'};
const extract=records=>extractHistory({...scope,records});
const validate=candidates=>validateCandidates({...scope,candidates});
test('identical records deduplicate',()=>assert.equal(extract([lab,lab]).candidates.length,1));
test('other patient excluded',()=>assert.equal(extract([{...lab,patient_id:subjectId}]).candidates.length,0));
test('conflicting source values excluded',()=>{const r=extract([lab,{...lab,result:'50'}]);assert.equal(r.candidates.length,0);assert.equal(r.conflicts,1)});
test('invalid and future dates excluded',()=>assert.equal(extract([{...lab,entry_date:'2026-02-30'},{...lab,entry_date:'2026-02-01'}]).candidates.length,0));
test('invalid numerical result and missing unit excluded',()=>assert.equal(extract([{...lab,result:'<5'},{...lab,lab_unit:''}]).candidates.length,0));
test('valid laboratory candidate remains unverified',()=>{const r=validate(extract([lab]).candidates);assert.equal(r.review.length,1);assert.equal(r.review[0].candidate.verification,'unverified')});
test('planned radiotherapy is only a mention',()=>{const r=validate(extract([{...lab,category:'consult',title:'Radiotherapy planned',result:''}]).candidates);assert.equal(r.review[0].candidate.code,'radiotherapy_mention');assert.ok(r.review[0].warnings.includes('confirm_actual_occurrence_and_negation'))});
test('negated complication requires review',()=>{const r=extractClinical({...scope,clinicalRecords:[{id,patient_id:patientId,record_date:'2026-01-12',updated_at:lab.updated_at,title:'No evidence of anastomotic leak'}]});const v=validate(r.candidates);assert.equal(v.review[0].candidate.code,'anastomotic_leak_mention');assert.ok(v.review[0].warnings.includes('confirm_actual_occurrence_and_negation'))});
test('a permit line written by the app is not counted as a nursing encounter',()=>{
 const e=(n,report)=>({id:id.slice(0,-1)+n,patient_id:patientId,encounter_date:'2026-01-12',updated_at:lab.updated_at,nursing_report:report});
 const count=rows=>extractClinical({...scope,encounters:rows}).candidates.filter(c=>c.code==='encounter_recorded').length;
 assert.equal(count([e(5,'Schedule 5 permit — Signed on 12/01/2026.')]),0);
 assert.equal(count([e(5,'Schedule 5 permit — Signed on 12/01/2026.'),e(6,'Stoma reviewed.')]),1);
 assert.equal(count([e(6,'Schedule 5 permit — Signed on 12/01/2026.\nStoma reviewed.')]),1);
});
test('validation rejects foreign scope and invalid evidence',()=>{const c=extract([lab]).candidates[0];assert.equal(validate([{...c,subject_id:patientId},{...c,evidence:null}]).rejected.length,2)});
test('validation flags unknown stoma',()=>{const c=extract([lab]).candidates[0];assert.ok(validate([{...c,stoma_uid:'DEMO'}]).review[0].warnings.includes('unknown_stoma_identifier'))});

import {prepareReview} from './pipeline.mjs';
test('unified pipeline combines sources without confirming mentions',()=>{
 const r=prepareReview({...scope,patient:{id:patientId},history:[lab,lab,{...lab,patient_id:subjectId}],clinicalRecords:[{id,patient_id:patientId,record_date:'2026-01-12',updated_at:lab.updated_at,title:'No evidence of anastomotic leak'}]});
 assert.equal(r.review.length,2);
 assert.equal(r.diagnostics.historySkipped,1);
 assert.ok(r.review.every(x=>x.candidate.verification==='unverified'));
 assert.ok(r.review.some(x=>x.candidate.code==='anastomotic_leak_mention'));
});
test('unified pipeline rejects mismatched patient and invalid collections',()=>{
 assert.throws(()=>prepareReview({...scope,patient:{id:subjectId}}),/scope mismatch/);
 assert.throws(()=>prepareReview({...scope,patient:{id:patientId},history:null}),/Invalid source collection/);
});
