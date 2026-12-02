// Synthetic test records for the Stoma Roster 2027 browser tests.
// Every name begins with "Test" and every ID card ends in "T": nothing here is
// or resembles a real patient. Dates are relative to "today" so the tests do
// not age.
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
      followup_due_month:i%4===0?d(-40).slice(0,7):null,complications:i%6===0?JSON.stringify([{text:i%12===0?'Parastomal hernia':'Skin irritation',date:d(-20*i),status:i%12===0?'open':'resolved',resolved_date:i%12===0?null:d(-10)}]):null};
    if(i<=4){p.is_inpatient=true;p.inpatient_ward='W'+(i%2+1);p.inpatient_bed=String(i);p.inpatient_since=d(-i);
      p.schedule_five_permit=i===1?'signed':'';p.discharge_letter=i===2?'done':'';}
    if(i===5)p.extra_stomas=JSON.stringify([{uid:'x5',type:'Mucus Fistula',location:'Midline',formed_date:d(-140),discharge_date:d(-130)}]);
    patients.push(p);
  }
  // A duplicate ID card (spacing and a leading zero differ).
  patients.push({id:'p61',first_name:'Test',surname:'Duplicate',id_card:' 09000007t',sex:'Male',date_of_birth:'1950-01-01',stoma_type:'End Colostomy',surgery_date:d(-400),consultant:'Mr Test A',followup_status:'active',created_at:d(-400)+'T10:00:00Z'});
  const staff=[{id:'s1',full_name:'Test Nurse One'},{id:'s2',full_name:'Test Nurse Two'}];
  const appointments=[];let a=0;
  const st=['attended','did_not_attend','cancelled','attended','attended'];
  for(let i=1;i<=40;i++)appointments.push({id:'a'+(++a),patient_id:'p'+(1+i%60),appt_date:d(-i*7),appt_slot:'09:00',staff_id:'s'+(1+i%2),status:st[i%st.length]});
  appointments.push({id:'a'+(++a),patient_id:'p8',appt_date:todayIso,appt_slot:'09:00',staff_id:'s1',status:'booked'});
  appointments.push({id:'a'+(++a),patient_id:'p9',appt_date:todayIso,appt_slot:'09:30',staff_id:'s2',status:'booked'});
  // A double booking: same day, slot and nurse.
  appointments.push({id:'a'+(++a),patient_id:'p11',appt_date:d(3),appt_slot:'10:00',staff_id:'s1',status:'booked'});
  appointments.push({id:'a'+(++a),patient_id:'p13',appt_date:d(3),appt_slot:'10:00',staff_id:'s1',status:'booked'});
  appointments.push({id:'a'+(++a),patient_id:'p12',appt_date:d(5),appt_slot:'11:00',staff_id:'s2',status:'booked'});
  const clinical_records=[
    {id:'r1',patient_id:'p1',kind:'episode',record_date:d(-1),is_current:true,ward:'W2',stoma_appliances:JSON.stringify([{appliances:['Test Bag 57mm'],accessories:['Test Paste'],flange_due:d(-1)}])},
    {id:'r2',patient_id:'p2',kind:'episode',record_date:d(-2),is_current:true,ward:'W1',stoma_appliances:JSON.stringify([{appliances:['Test Bag 45mm'],accessories:[],flange_due:d(4)}])},
    {id:'r3',patient_id:'p1',kind:'encounter',record_date:d(-1),title:'Ward review',detail:'Stoma pink and healthy'},
    {id:'r4',patient_id:'p5',kind:'episode',record_date:d(-140),discharge_date:d(-130),stoma_appliances:JSON.stringify([{appliances:'Test Bag 57mm; Test Belt',accessories:''}])}];
  const patient_history_entries=[
    {id:'h1',patient_id:'p5',category:'consult',entry_date:d(-140),title:'Lap anterior resection',result:'§ Indications\nTest indication\n§ Procedure\nDefunctioning loop ileostomy fashioned in RIF.'},
    {id:'h2',patient_id:'p5',category:'lab',entry_date:d(-139),title:'CRP',result:'12'},
    {id:'h3',patient_id:'p6',category:'lab',entry_date:d(-20),title:'Hb',result:'120'},
    {id:'h4',patient_id:'p5',category:'case',entry_date:d(-141),title:'Test admission',result:'§ Dates\nAdmitted · Discharged'}];
  const siting_sessions=[{id:'ss1',first_name:'Test',surname:'Siting',session_date:d(2),status:'booked',siting_for:'Ileostomy'}];
  return {patients,staff,appointments,clinical_records,patient_history_entries,siting_sessions,
    patient_discharge_letters:[{id:'l1',patient_id:'p5',created_at:d(-129)+'T10:00:00Z',created_by_name:'Test Nurse One'}],
    patient_communications:[{id:'c1',patient_id:'p5',communication_date:d(-100),subject:'Test letter to GP',status:'Completed'}],
    audit_log:[],localities:[],firms:[],complication_types:[],leave_records:[],roster:[],public_holidays:[]};
};
