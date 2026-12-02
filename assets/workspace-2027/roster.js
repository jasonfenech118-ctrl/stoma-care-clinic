/* ───────────────────────────────────────────────────────────────────────────
   Stoma Roster 2027 — staff roster codes (READ-ONLY).

   The rules below are copied from the current Stoma Roster (index.html:
   CODE_MAP, the shift patterns and ANCHOR, defaultCode, findCoreStaffByName,
   isTILNote, parseNoteTimeRange, getCODViceInfo, the Malta holidays and the
   month cell rule in renderRoster) so the preview shows exactly the same code
   in every cell. tests/workspace-2027/run.cjs renders the same month in both
   versions and compares every cell. If a rule changes in the current version,
   change it here too (the test fails until both agree).

   Nothing here writes: the current version's loadStaff() also creates missing
   core staff rows and syncs holidays — the preview never does.
   ─────────────────────────────────────────────────────────────────────────── */
window.WSRoster=(()=>{
  'use strict';
  const CODE_MAP={working:'D',off:'R',sick_leave:'S',maternity_leave:'M',study_leave:'St',overtime:'OT',annual_leave:'L'};
  const PATTERN_DDR=['working','working','off'];
  const PATTERN_DDDOO=['working','working','working','off','off'];
  const PATTERN_DDODO=['working','working','off','working','off'];
  const PATTERN_DDDDO=['working','working','working','working','off'];
  const ANCHOR=new Date(2026,3,26);
  const LEGEND=[['D','Day'],['R','Rest / off'],['S','Sick'],['M','Maternity'],['St','Study'],['OT','Overtime'],['L','Annual leave'],['TOL','TIL off'],['TIL','TIL in'],['COD-in','Change of duty in'],['COD-off','Change of duty off']];
  const LABEL=Object.fromEntries(LEGEND);
  const ROSTER_ORDER=['jacqueline sammut','jason fenech','tracey galea','lorraine stivala','erika psaila'];

  const fmt=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  const dim=(y,m)=>new Date(y,m+1,0).getDate();
  function normStaffName(v){return String(v||'').toLowerCase().replace(/[^a-z0-9\s]/g,' ').replace(/\s+/g,' ').trim();}
  function staffNamesWithinOneEdit(a,b){
    if(a===b)return true;
    if(Math.abs(a.length-b.length)>1)return false;
    let i=0,j=0,edits=0;
    while(i<a.length&&j<b.length){
      if(a[i]===b[j]){i++;j++;continue;}
      if(++edits>1)return false;
      if(a.length>b.length)i++;else if(a.length<b.length)j++;else{i++;j++;}
    }
    return edits+(a.length-i)+(b.length-j)<=1;
  }
  function findCoreStaffByName(name,list){
    const n=normStaffName(name);
    if(!n)return null;
    list=list||[];
    const match=list.find(st=>{
      const s=normStaffName(st.full_name);
      if(!s)return false;
      const nf=n.split(' ')[0],sf=s.split(' ')[0];
      return n===s||n===sf||s===nf||n.startsWith(s+' ')||s.startsWith(n+' ')||nf===sf;
    });
    if(match)return match;
    const parts=n.split(' ');
    if(parts.length<2||parts[0].length<4)return null;
    const near=list.filter(st=>{const s=normStaffName(st.full_name).split(' ');return s.length>=2&&s[s.length-1]===parts[parts.length-1]&&s[0].length>=4&&staffNamesWithinOneEdit(parts[0],s[0]);});
    return near.length===1?near[0]:null;
  }
  const isTILNote=notes=>{const n=String(notes||'');return n.startsWith('TIL-Off')||n.startsWith('TIL-In');};
  function parseNoteTimeRange(notes){const m=String(notes||'').match(/\[\s*([0-9]{1,2}:[0-9]{2})\s*[–\-]\s*([0-9]{1,2}:[0-9]{2})\s*\]/);return m?{start:m[1],end:m[2]}:null;}
  function parseCODPair(notes){const m=String(notes||'').match(/\[\s*(\d{4}-\d{2}-\d{2})\s*↔\s*(\d{4}-\d{2}-\d{2})\s*\]/);return m?{dayOff:m[1],dayWork:m[2]}:null;}
  function getCODViceInfo(notes,currentDate){
    if(!String(notes||'').startsWith('COD-'))return null;
    const pair=parseCODPair(notes);if(!pair)return null;
    if(currentDate===pair.dayOff)return {date:pair.dayWork,label:'COD-off',type:'cod-off'};
    if(currentDate===pair.dayWork)return {date:pair.dayOff,label:'COD-in',type:'cod-in'};
    return null;
  }
  function defaultCode(staff,dateStr){
    const [y,m,d]=dateStr.split('-').map(Number);
    const dt=new Date(y,m-1,d);
    const diff=Math.round((dt-ANCHOR)/86400000);
    const name=staff.full_name;
    if(name==='Jason')return PATTERN_DDR[((diff+2)%3+3)%3];
    if(name==='Jacqueline')return PATTERN_DDR[((diff+1)%3+3)%3];
    if(name==='Lorraine')return PATTERN_DDDOO[((diff+3)%5+5)%5];
    if(normStaffName(name).includes('psaila')||normStaffName(name).includes('erik'))return PATTERN_DDODO[((diff)%5+5)%5];
    if(normStaffName(name).includes('tracey')||normStaffName(name).includes('galea')){
      if(dateStr>='2026-10-08'){const off=Math.round((dt-new Date(2026,9,8))/86400000);return (((off%3)+3)%3)===2?'off':'working';}
      return PATTERN_DDDDO[((diff+4)%5+5)%5];
    }
    return 'working';
  }
  // Vacation leave in hours (same rule as assets/leave-hours.js LeaveHours.read).
  function leaveHours(record){
    const minutes=v=>{const m=String(v||'').match(/^(\d{2}):(\d{2})(?::00)?$/);return m&&+m[1]<24&&+m[2]<60?+m[1]*60+(+m[2]):null;};
    const hours=Number(record&&record.leave_hours),start=minutes(record&&record.leave_start_time);
    if(!(hours>0&&hours<=24&&Number.isInteger(hours*4))||start===null||start+hours*60>1440)return null;
    return {hours,start,end:start+hours*60};
  }
  /* ---------- Malta public holidays ---------- */
  const MALTA_FIXED_HOLIDAYS=[['01-01',"New Year's Day"],['02-10',"Feast of St Paul's Shipwreck"],['03-19','Feast of St Joseph'],['03-31','Freedom Day'],['05-01',"Worker's Day"],['06-07','Sette Giugno'],
    ['06-29','Feast of St Peter and St Paul'],['08-15','Feast of the Assumption'],['09-08','Victory Day'],['09-21','Independence Day'],['12-08','Feast of the Immaculate Conception'],['12-13','Republic Day'],['12-25','Christmas Day']];
  function easterSunday(year){const y=Number(year),a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451);
    const month=Math.floor((h+l-7*m+114)/31),day=((h+l-7*m+114)%31)+1;return new Date(y,month-1,day);}
  function holidaysFor(year,dbRows){
    const out={};MALTA_FIXED_HOLIDAYS.forEach(([md,n])=>{out[year+'-'+md]=n;});
    const gf=easterSunday(year);gf.setDate(gf.getDate()-2);out[fmt(gf)]='Good Friday';
    (dbRows||[]).forEach(r=>{const d=String(r.holiday_date||'').slice(0,10);if(d.startsWith(String(year)))out[d]=r.name||out[d]||'Public holiday';});
    return out;
  }

  /* ---------- one month, exactly as the current version's grid ---------- */
  // data: {staff (active), roster, bank (bank_staff_assignments with bank_staff.full_name), overtime (leave_records overtime with staff.full_name), holidays}
  function month(y,m,data,opts){
    const isAdmin=!!(opts&&opts.isAdmin),staffList=(data.staff||[]).filter(s=>s.is_active!==false);
    const days=dim(y,m),hol=holidaysFor(y,data.holidays);
    const rCache={};(data.roster||[]).forEach(r=>{rCache[`${r.staff_id}_${String(r.roster_date).slice(0,10)}`]=r;});
    const allOT=(data.overtime||[]).filter(r=>r.leave_type==='overtime');
    const tilData=allOT.filter(r=>isTILNote(r.notes)),coreOTData=allOT.filter(r=>!isTILNote(r.notes));
    const coreStaffIds=new Set(staffList.map(s=>String(s.id)));
    const bankCoreOT=[],bd=[],bankCoreTIL=[],bankTilData=[];
    (data.bank||[]).filter(b=>(b.status||'active')!=='cancelled').forEach(b=>{
      const core=findCoreStaffByName(b.bank_staff&&b.bank_staff.full_name,staffList);
      if(isTILNote(b.notes)){if(core)bankCoreTIL.push({...b,core_staff:core});else bankTilData.push({...b,display_name:(b.bank_staff&&b.bank_staff.full_name)||'TIL Staff'});return;}
      if(core)bankCoreOT.push({...b,core_staff:core});else bd.push(b);
    });
    const coreOTByKey={};coreOTData.forEach(r=>{coreOTByKey[`${r.staff_id}_${r.start_date}`]={...r,source:'core_leave'};});
    bankCoreOT.forEach(b=>{coreOTByKey[`${b.core_staff.id}_${b.work_date}`]={...b,source:'core_bank'};});
    const coreTILLeave=tilData.filter(r=>coreStaffIds.has(String(r.staff_id)));
    const otherTILLeave=tilData.filter(r=>!coreStaffIds.has(String(r.staff_id))).map(r=>({...r,work_date:r.start_date,display_name:(r.staff&&r.staff.full_name)||'TIL Staff'}));
    const coreTILByKey={};coreTILLeave.forEach(r=>{coreTILByKey[`${r.staff_id}_${r.start_date}`]={...r,work_date:r.start_date};});
    bankCoreTIL.forEach(b=>{coreTILByKey[`${b.core_staff.id}_${b.work_date}`]={...b};});
    const rrank=n=>{const i=ROSTER_ORDER.indexOf(String(n||'').trim().toLowerCase().replace(/\s+/g,' '));return i<0?ROSTER_ORDER.length:i;};
    const dayList=[];for(let d=1;d<=days;d++){const dt=new Date(y,m,d),ds=fmt(dt);dayList.push({date:ds,day:d,dow:dt.getDay(),holiday:hol[ds]||''});}
    const core=[...staffList].sort((a,b)=>rrank(a.full_name)-rrank(b.full_name)).map(st=>({id:String(st.id),name:st.full_name||'',role:st.role||'',cells:dayList.map(({date:ds})=>{
      const entry=rCache[`${st.id}_${ds}`],vacation=leaveHours(entry),coreOT=coreOTByKey[`${st.id}_${ds}`],coreTIL=coreTILByKey[`${st.id}_${ds}`];
      const isCoreTilOff=!!(coreTIL&&coreTIL.notes&&coreTIL.notes.startsWith('TIL-Off'));
      const code=coreTIL?(isCoreTilOff?'TOL':'TIL'):(coreOT?'OT':vacation?'L':(entry?CODE_MAP[entry.status]||'D':CODE_MAP[defaultCode(st,ds)]||'D'));
      const cod=getCODViceInfo(entry&&entry.notes,ds);
      let times='';
      if(isAdmin&&coreOT){const t=coreOT.source==='core_leave'?parseNoteTimeRange(coreOT.notes):null;const s=(coreOT.shift_start||(t&&t.start)||'07:00').slice(0,5),e=(coreOT.shift_end||(t&&t.end)||'').slice(0,5);if(e)times=s+'–'+e;}
      if(isAdmin&&coreTIL){const t=parseNoteTimeRange(coreTIL.notes);const s=(coreTIL.shift_start||(t&&t.start)||'07:00').slice(0,5),e=(coreTIL.shift_end||(t&&t.end)||'').slice(0,5);if(e)times=s+'–'+e;}
      return {date:ds,code,label:LABEL[code]||code,vacationHours:vacation?vacation.hours:null,cod:cod?{label:cod.label,date:cod.date}:null,times};
    })}));
    // Overtime and TIL staff rows: administrators only (as in the current version).
    const otRows=[],tilRows=[];
    if(isAdmin){
      const byS={};bd.forEach(b=>{const n=(b.bank_staff&&b.bank_staff.full_name)||'OT nurse';(byS[n]=byS[n]||{})[b.work_date]=b;});
      Object.entries(byS).forEach(([name,dates])=>otRows.push({name,role:'OT Nurse',cells:dayList.map(({date})=>dates[date]?{date,code:'OT',label:'Overtime',times:'07:00–'+String(dates[date].shift_end||'').slice(0,5)}:{date,code:'',label:'Not rostered'})}));
      const byT={};[...otherTILLeave,...bankTilData].forEach(t=>{const n=t.display_name||'Unknown';(byT[n]=byT[n]||{})[t.work_date||t.start_date]=t;});
      Object.entries(byT).forEach(([name,dates])=>tilRows.push({name,role:'TIL',cells:dayList.map(({date})=>{const e=dates[date];if(!e)return {date,code:'',label:'Not rostered'};const off=String(e.notes||'').startsWith('TIL-Off');return {date,code:off?'TOL':'TIL',label:off?'TIL off':'TIL in'};})}));
    }
    return {year:y,month:m,days:dayList,core,otRows,tilRows};
  }
  // Who is on duty on a day (core staff with D / OT / TIL in, plus overtime nurses).
  function onDuty(monthData,date){
    const rows=[...monthData.core,...monthData.otRows,...monthData.tilRows];
    return rows.map(r=>({name:r.name,role:r.role,cell:r.cells.find(c=>c.date===date)})).filter(x=>x.cell&&['D','OT','TIL'].includes(x.cell.code));
  }
  return {CODE_MAP,LEGEND,LABEL,defaultCode,findCoreStaffByName,normStaffName,isTILNote,parseNoteTimeRange,getCODViceInfo,holidaysFor,month,onDuty,fmt,dim};
})();
