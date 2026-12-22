// Synthetic test records for the Stoma Roster 2027 browser tests.
// Every name begins with "Test" and every ID card ends in "T": nothing here is
// or resembles a real patient. Dates are relative to "today" so the tests do
// not age. Only columns the real tables have may be used (schema.js).
module.exports=function fixtures(todayIso){
  const T=new Date(todayIso+'T12:00:00Z');
  const d=n=>new Date(T.getTime()+n*864e5).toISOString().slice(0,10);
  const y=T.getUTCFullYear();
  const types=['End Colostomy','Loop Ileostomy','End Ileostomy','Urostomy','Colostomy','Loop Colostomy'];
  const cons=['Mr Test A','Ms Test B','Mr Test C',''];
  const locs=['Testville','Sampletown','Mockford','Demo Bay',''];
  const patients=[];
  for(let i=1;i<=60;i++){
    const formed=d(-30*i);
    const p={id:'p'+i,first_name:'Test',surname:'Person'+String(i).padStart(2,'0'),id_card:String(9000000+i)+'T',sex:i%2?'Male':'Female',
      date_of_birth:i%17===0?null:(1940+i%50)+'-0'+(1+i%9)+'-1'+(i%9),locality:locs[i%locs.length],consultant:cons[i%cons.length],
      stoma_type:i%13===0?'':types[i%types.length],stoma_location:i%2?'LIF':'RIF',surgery_date:i%19===0?null:formed,
      procedure_performed:'Test operation '+i,followup_status:i%10===0?'reversed':i%15===0?'deceased':'active',
      deceased_date:i%15===0?d(-5):null,reversal_date:i%10===0?d(-30*i+90):null,created_at:d(-30*i)+'T10:00:00Z',
      // Review month as the database stores it: a month number plus a year.
      ...(due=>due?{followup_due_month:+due.slice(5,7),followup_year:+due.slice(0,4)}:{followup_due_month:null,followup_year:null})(i%4===0?d(-40):i%7===0?todayIso:i%9===0?d(60):''),
      followup_owner:['Jason','Lorraine','Tracey','Common','Jacqueline'][i%5],complications:i%6===0?JSON.stringify([{text:i%12===0?'Parastomal hernia':'Skin irritation',date:d(-20*i),status:i%12===0?'open':'resolved',resolved_date:i%12===0?null:d(-10)}]):null};
    if(i<=4){p.is_inpatient=true;p.inpatient_ward='W'+(i%2+1);p.inpatient_bed=String(i);p.inpatient_since=d(-i);
      p.schedule_five_permit=i===1?'signed':'';p.discharge_letter=i===2?'done':'';
      p.flange_due=i===1?d(-1):i===2?d(4):null;}   // the flange chip on the Handover
    if(i===5)p.extra_stomas=JSON.stringify([{uid:'x5',type:'Mucus Fistula',location:'Midline',formed_date:d(-140),discharge_date:d(-130)}]);
    // Refashioned: the first stoma is no longer there, its number stays with the new one.
    if(i===23)p.extra_refashionings=JSON.stringify([{uid:'rf23',target_uid:'base',type:'End Ileostomy',formed_date:d(-300)}]);
    patients.push(p);
  }
  // A duplicate ID card (spacing and a leading zero differ).
  patients.push({id:'p61',first_name:'Test',surname:'Duplicate',id_card:' 09000007t',sex:'Male',date_of_birth:'1950-01-01',stoma_type:'End Colostomy',surgery_date:d(-400),consultant:'Mr Test A',followup_status:'active',created_at:d(-400)+'T10:00:00Z'});
  const staff=[{id:'s1',full_name:'Test Nurse One',role:'Staff Nurse',is_active:true},{id:'s2',full_name:'Test Nurse Two',role:'Staff Nurse',is_active:true},
    // first names only, to exercise the current roster's shift patterns
    {id:'s3',full_name:'Jason',role:'Nurse Manager',is_active:true},{id:'s4',full_name:'Lorraine',role:'Staff Nurse',is_active:true},
    {id:'s5',full_name:'Test Erikson',role:'Senior Staff Nurse',is_active:true},{id:'s6',full_name:'Test Tracey',role:'Senior Staff Nurse',is_active:true},
    {id:'s7',full_name:'Test Former',role:'Staff Nurse',is_active:false},{id:'s8',full_name:'Test Helper',role:'Bank',is_active:true}];
  const appointments=[];let a=0;
  const st=['attended','did_not_attend','cancelled','attended','attended'];
  for(let i=1;i<=40;i++)appointments.push({id:'a'+(++a),patient_id:'p'+(1+i%60),appt_date:d(-i*7),appt_slot:'09:00',assigned_to:'s'+(1+i%2),status:st[i%st.length],
    ...(i===2?{cancellation_source:'patient',cancellation_reason:'transport',cancellation_note:'Test note'}:{})});
  appointments.push({id:'a'+(++a),patient_id:'p8',appt_date:todayIso,appt_slot:'09:00',assigned_to:'s1',status:'booked'});
  appointments.push({id:'a'+(++a),patient_id:'p9',appt_date:todayIso,appt_slot:'09:30',assigned_to:'s2',status:'booked'});
  // A double booking: same day, slot and nurse.
  appointments.push({id:'a'+(++a),patient_id:'p11',appt_date:d(3),appt_slot:'10:00',assigned_to:'s1',status:'booked'});
  appointments.push({id:'a'+(++a),patient_id:'p13',appt_date:d(3),appt_slot:'10:00',assigned_to:'s1',status:'booked'});
  appointments.push({id:'a'+(++a),patient_id:'p12',appt_date:d(5),appt_slot:'11:00',assigned_to:'s2',status:'booked'});
  // An admission: "Ward …, Bed …" in its detail, and one appliance entry per stoma per change.
  const worn=(items,extras,on,more)=>JSON.stringify([{stoma_uid:'base',stoma_type:'Test stoma',appliances:items,accessories:extras,changed_on:on,...more}]);
  const clinical_records=[
    {id:'r1',patient_id:'p1',kind:'episode',title:'Inpatient visit',detail:'Ward W2, Bed 1',status:'Admitted',record_date:d(-1),is_current:true,
      appliances:worn(['Stomahesive Flange 57mm','Closed Bag 57mm'],['Test Paste'],d(-1),{flange_due:d(-1),ward:'W2',bed:'1'})},
    {id:'r2',patient_id:'p2',kind:'episode',title:'Inpatient visit',detail:'Ward W1, Bed 2',status:'Admitted',record_date:d(-2),is_current:true,
      appliances:worn(['Stomahesive Flange 45mm','Drainable Bag 45mm'],[],d(-2),{flange_due:d(4),ward:'W1',bed:'2'})},
    {id:'r4',patient_id:'p5',kind:'episode',title:'Inpatient visit',detail:'Ward W3, Bed 7',status:'Discharged',record_date:d(-140),discharge_date:d(-130),is_current:false,
      appliances:worn(['Test Bag 57mm'],['Test Belt'],d(-138),{ward:'W3',bed:'7'})}];
  // Reviews, and the one-line note the app writes when a Schedule 5 step is ticked.
  const encounters=[
    {id:'e1',patient_id:'p1',episode_id:'r1',encounter_date:d(-1),nursing_report:'**Stoma:** Pink and healthy',created_by_name:'Test Nurse One',created_at:d(-1)+'T09:00:00Z',assessment:{versions:[{version:1},{version:2}]}},
    {id:'e2',patient_id:'p1',episode_id:'r1',encounter_date:d(-1),nursing_report:'Schedule 5 permit — Signed',created_by_name:'Test Nurse One',created_at:d(-1)+'T10:00:00Z',assessment:null},
    {id:'e3',patient_id:'p5',episode_id:'r4',encounter_date:d(-138),nursing_report:'Test review of the new stoma',created_by_name:'Test Nurse Two',created_at:d(-138)+'T09:00:00Z',assessment:{versions:[{version:1}]}}];
  const patient_history_entries=[
    {id:'h1',patient_id:'p5',category:'consult',entry_date:d(-140),title:'Lap anterior resection',result:'§ Indications\nTest indication\n§ Procedure\nDefunctioning loop ileostomy fashioned in RIF.'},
    {id:'h2',patient_id:'p5',category:'lab',entry_date:d(-139),title:'CRP',result:'12'},
    {id:'h3',patient_id:'p6',category:'lab',entry_date:d(-20),title:'Hb',result:'120'},
    {id:'h4',patient_id:'p5',category:'case',entry_date:d(-141),title:'Test admission',result:'§ Dates\nAdmitted · Discharged'}];
  const siting_sessions=[{id:'ss1',first_name:'Test',surname:'Siting',session_date:d(2),status:'booked',siting_for:'Ileostomy'}];
  return {patients,staff,appointments,clinical_records,encounters,patient_history_entries,siting_sessions,
    patient_discharge_letters:[{id:'l1',patient_id:'p5',created_at:d(-129)+'T10:00:00Z',created_by_name:'Test Nurse One'}],
    patient_communications:[{id:'c1',patient_id:'p5',communication_date:d(-100),subject:'Test letter to GP',status:'Completed'}],
    audit_log:[],localities:[],firms:[],complication_types:[],public_holidays:[],
    ...rosterData(todayIso)};
};
// One month of synthetic roster data (this month): sickness, annual leave in hours,
// change of duty, overtime and TIL from leave records and from bank assignments.
function rosterData(todayIso){
  const ym=todayIso.slice(0,7),day=n=>ym+'-'+String(n).padStart(2,'0');
  return {
    roster:[{id:'ro1',staff_id:'s1',roster_date:day(3),status:'sick_leave'},
      {id:'ro2',staff_id:'s1',roster_date:day(5),status:'annual_leave',leave_hours:4,leave_start_time:'08:00'},
      {id:'ro3',staff_id:'s2',roster_date:day(10),status:'off'},
      {id:'ro4',staff_id:'s2',roster_date:day(11),status:'study_leave'},
      {id:'ro5',staff_id:'s1',roster_date:day(18),status:'off',notes:'COD-off ['+day(18)+' ↔ '+day(19)+']'},
      {id:'ro6',staff_id:'s1',roster_date:day(19),status:'working',notes:'COD-in ['+day(18)+' ↔ '+day(19)+']'},
      {id:'ro7',staff_id:'s4',roster_date:day(20),status:'maternity_leave'}],
    leave_records:[{id:'lr1',staff_id:'s2',leave_type:'overtime',start_date:day(12),notes:'Clinic cover [07:00–15:00]',staff:{full_name:'Test Nurse Two'}},
      {id:'lr2',staff_id:'s3',leave_type:'overtime',start_date:day(14),notes:'TIL-Off [07:00–11:00]',staff:{full_name:'Jason'}},
      {id:'lr3',staff_id:'s8',leave_type:'overtime',start_date:day(21),notes:'TIL-In [09:00–13:00]',staff:{full_name:'Test Helper'}},
      {id:'lr4',staff_id:'s2',leave_type:'annual',start_date:day(22),notes:'not overtime'}],
    bank_staff_assignments:[{id:'b1',bank_staff_id:'bs1',work_date:day(15),shift_end:'15:00',status:'active',notes:'',bank_staff:{full_name:'Test Bank Nurse'}},
      {id:'b2',bank_staff_id:'bs2',work_date:day(16),shift_end:'13:00',status:'active',notes:'TIL-In',bank_staff:{full_name:'Test Nurse One'}},
      {id:'b3',bank_staff_id:'bs1',work_date:day(17),shift_end:'15:00',status:'cancelled',notes:'',bank_staff:{full_name:'Test Bank Nurse'}}],
    bank_staff:[{id:'bs1',full_name:'Test Bank Nurse'},{id:'bs2',full_name:'Test Nurse One'}],
    daily_attendance:[{id:'da1',attendance_date:todayIso,person_key:'core:s1',staff_id:'s1',staff_name:'Test Nurse One',attendance_status:'present'},
      {id:'da2',attendance_date:todayIso,person_key:'core:s2',staff_id:'s2',staff_name:'Test Nurse Two',attendance_status:'sick'}],
    surgical_rotation_current:[{id:1,updated_at:todayIso+'T08:00:00Z',data:{title:'Test rotation',columns:['Consultants','Resident Specialist','HSTs','BSTs','FYs'],
      sections:[{name:'Firm Test A',contact:'Secretary 0000',rows:[['Mr Test A','Dr Test R','Dr Test H','Dr Test B','Dr Test F 0001']]},{name:'Firm Test B',contact:'',rows:[['Ms Test B','','Dr Test K','','Dr Test G 0002']]}]}}],
    clinic_orders:[]
  };
};
