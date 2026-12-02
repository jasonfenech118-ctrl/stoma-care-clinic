import {extractHistory} from './extract-history.mjs';
import {extractClinical} from './extract-clinical.mjs';
import {validateCandidates} from './validate-candidates.mjs';
// Trusted caller must establish study membership and patient-subject mapping.
// No persistence, network access, automatic verification or clinical decisions.
export function prepareReview({studyId,subjectId,patientId,asOf,patient,history=[],clinicalRecords=[],encounters=[],appointments=[],knownStomaUids=[]}){
 const scope={studyId,subjectId,patientId,asOf};
 if(!patient||patient.id!==patientId)throw Error('Patient scope mismatch');
 if(![history,clinicalRecords,encounters,appointments,knownStomaUids].every(Array.isArray))throw Error('Invalid source collection');
 const h=extractHistory({...scope,records:history});
 const c=extractClinical({...scope,patient,clinicalRecords,encounters,appointments});
 const v=validateCandidates({...scope,knownStomaUids,candidates:[...h.candidates,...c.candidates]});
 return {review:v.review,rejected:v.rejected,diagnostics:{historySkipped:h.skipped,sourceConflicts:h.conflicts+c.conflicts,reviewCount:v.review.length,rejectedCount:v.rejected.length}};
}
