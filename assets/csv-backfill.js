/* Fill missing details from an older register export (Patients.csv).
   On the Update Register page. The CSV is read in this browser only — it is
   never uploaded or kept. Each row is matched to a patient by the ID card
   number, and ONLY fields that are empty in the app are filled: sex, date of
   surgery, locality, stoma type (from StomaTypeSummary), the assigned nurse
   (follow-up owner) and, for a patient with no appliance recorded anywhere,
   the appliance and accessories (kept as one "From the old register" appliance
   record, dated the file's last outcome date or the surgery date). Nothing the
   app already holds is overwritten; a preview shows every change before it is
   saved, and the whole run is in the audit trail. */
(function(root){
  'use strict';
  const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const NURSES=['Jason','Jacqueline','Lorraine','Tracey'];
  let plan=null;
  // The app's Supabase client (a top-level const of index.html, not on window).
  const appDb=()=>root.SB||(typeof SB!=='undefined'?SB:null);

  // ── CSV ─────────────────────────────────────────────────────────────────
  function parseCSV(text){
    const rows=[];let row=[],cell='',q=false;
    text=String(text||'').replace(/^﻿/,'');
    for(let i=0;i<text.length;i++){
      const ch=text[i];
      if(q){if(ch==='"'){if(text[i+1]==='"'){cell+='"';i++;}else q=false;}else cell+=ch;continue;}
      if(ch==='"'){q=true;continue;}
      if(ch===','){row.push(cell);cell='';continue;}
      if(ch==='\n'||ch==='\r'){if(ch==='\r'&&text[i+1]==='\n')i++;row.push(cell);rows.push(row);row=[];cell='';continue;}
      cell+=ch;
    }
    if(cell!==''||row.length){row.push(cell);rows.push(row);}
    const head=(rows.shift()||[]).map(h=>h.trim());
    return rows.filter(r=>r.some(x=>String(x).trim())).map(r=>Object.fromEntries(head.map((h,i)=>[h,String(r[i]==null?'':r[i]).trim()])));
  }
  const list=v=>{v=String(v||'').trim();if(!v)return [];if(v.startsWith('[')){try{const a=JSON.parse(v);return (Array.isArray(a)?a:[a]).map(x=>String(x).trim()).filter(Boolean);}catch(e){}}return v.split(/\s*[;,]\s*/).filter(Boolean);};
  const iso=v=>{const m=/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(v||'').trim());return m?m[3]+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0'):'';};
  const idKey=v=>{let s=String(v||'').toUpperCase().replace(/\s+/g,'');try{if(root.normaliseIdCard)s=root.normaliseIdCard(s)||s;}catch(e){}return s.replace(/^0+(?=\d)/,'');};
  const empty=v=>v==null||String(v).trim()===''||String(v).trim()==='[]';
  function sexOf(v){const s=String(v||'').toLowerCase().replace(/[^a-z]/g,'');return s.startsWith('f')?'Female':s.startsWith('m')?'Male':'';}
  // "End - Colostomy" / "End _ Ileostomy" → the app's option; anything without one is left out.
  function typeOf(v){
    const opts=typeof STOMA_TYPE_OPTIONS!=='undefined'?STOMA_TYPE_OPTIONS:[];
    const key=s=>root.stomaTypeKey?root.stomaTypeKey(s):String(s||'').toLowerCase().replace(/\s*[-_]\s*/g,' ').trim();
    for(const t of list(v)){const k=key(t);const hit=opts.find(o=>key(o)===k);if(hit&&hit!=='Other')return hit;}
    return '';
  }
  function nurseOf(v){const s=String(v||'').toLowerCase();return NURSES.find(n=>s.includes(n.toLowerCase()))||(s==='common'?'Common':'');}

  // ── The window ──────────────────────────────────────────────────────────
  function open(){
    const mb=root.document.getElementById('mb');if(!mb)return;
    plan=null;mb.className='mb mb-wide';
    mb.innerHTML='<h2>📥 Fill missing details from an older export</h2>'
      +'<p class="report-note" style="margin:6px 0 10px;line-height:1.55;">Choose the register export (<b>Patients.csv</b>). It is read on this computer only — never uploaded. Patients are matched by ID card number, and <b>only empty fields are filled</b>: sex, date of surgery, locality, stoma type, assigned nurse, and the appliance and accessories of a patient with none recorded. You see every change before anything is saved.</p>'
      +'<input type="file" id="cb-file" accept=".csv,text/csv" onchange="CsvBackfill.read(this)">'
      +'<div id="cb-out" style="margin-top:12px;"></div>'
      +'<div class="mact"><button class="btn-cancel" onclick="closeModal()">Close</button><button class="btn-save" id="cb-go" disabled onclick="CsvBackfill.save(this)">Fill in</button></div>';
    if(root.openMo)root.openMo();
  }
  const out=h=>{const el=root.document.getElementById('cb-out');if(el)el.innerHTML=h;};
  async function read(input){
    const f=input&&input.files&&input.files[0];if(!f)return;
    out('<p class="report-note">Reading the file and the register…</p>');
    try{
      const rows=parseCSV(await f.text());
      if(!rows.length||!('HospitalNumber' in rows[0]))throw new Error('This does not look like the register export (no HospitalNumber column).');
      const fetchAll=root.fetchAllRows,db=appDb();
      const P=await fetchAll(()=>db.from('patients').select('id,id_card,first_name,surname,sex,surgery_date,locality,stoma_type,followup_owner').order('id'));
      if(P.error)throw P.error;
      const A=await fetchAll(()=>db.from('appointments').select('patient_id,appliances,accessories,stoma_appliances').order('id'));
      const R=await fetchAll(()=>db.from('clinical_records').select('patient_id,kind,appliances,title').in('kind',['episode','appliance']).order('id'));
      const hasAppl=new Set();
      (A.rows||[]).forEach(a=>{if(list(a.appliances).length||list(a.accessories).length||(Array.isArray(a.stoma_appliances)?a.stoma_appliances.length:list(a.stoma_appliances).length))hasAppl.add(String(a.patient_id));});
      (R.rows||[]).forEach(r=>{if(r.kind==='appliance'||!empty(r.appliances))hasAppl.add(String(r.patient_id));});
      const byId=new Map();(P.rows||[]).forEach(p=>{const k=idKey(p.id_card);if(k)byId.set(k,p);});
      const changes=[],unmatched=[],count={sex:0,surgery_date:0,locality:0,stoma_type:0,followup_owner:0,common:0,appliance:0};
      const seen=new Set();
      rows.forEach(r=>{
        const p=byId.get(idKey(r.HospitalNumber));if(!p){unmatched.push(r.HospitalNumber);return;}
        if(seen.has(p.id))return;seen.add(p.id);
        const patch={},notes=[];
        const sx=sexOf(r.Sex);if(sx&&empty(p.sex)){patch.sex=sx;count.sex++;notes.push('sex '+sx);}
        const sd=iso(r.SurgeryDate);if(sd&&empty(p.surgery_date)){patch.surgery_date=sd;count.surgery_date++;notes.push('surgery '+r.SurgeryDate);}
        if(r.Locality&&empty(p.locality)){patch.locality=r.Locality;count.locality++;notes.push('locality '+r.Locality);}
        const ty=typeOf(r.StomaTypeSummary);if(ty&&empty(p.stoma_type)){patch.stoma_type=ty;count.stoma_type++;notes.push('stoma '+ty);}
        const nu=nurseOf(r.AssignedNurse);let common=null;
        if(nu&&empty(p.followup_owner)){patch.followup_owner=nu;count.followup_owner++;notes.push('nurse '+nu);}
        else if(nu&&nu!=='Common'&&String(p.followup_owner||'').trim().toLowerCase()==='common'){common=nu;count.common++;}
        let appl=null;
        const ap=list(r['Appliance Used']),ac=list(r.Accessories);
        if((ap.length||ac.length)&&!hasAppl.has(String(p.id))){appl={ap,ac,date:iso(r.LastOutcomeDate)||sd||p.surgery_date||null};count.appliance++;notes.push('appliance '+[...ap,...ac].join(', '));}
        if(Object.keys(patch).length||appl||common)changes.push({p,patch,appl,common,notes});
      });
      plan={changes,unmatched,count};
      const n=changes.filter(c=>Object.keys(c.patch).length||c.appl).length;
      out('<div class="report-note" style="line-height:1.7;"><b>'+rows.length+'</b> rows in the file · <b>'+(rows.length-unmatched.length)+'</b> matched · '+(unmatched.length?'<b>'+unmatched.length+'</b> not in the register (left alone)':'all matched')+'</div>'
        +'<table style="width:100%;border-collapse:collapse;margin:8px 0;font-size:14px;"><tbody>'
        +[['Sex',count.sex],['Date of surgery',count.surgery_date],['Locality',count.locality],['Stoma type',count.stoma_type],['Assigned nurse (empty)',count.followup_owner],['Appliance & accessories (none recorded)',count.appliance]]
          .map(([k,v])=>'<tr><td style="padding:3px 8px 3px 0;">'+esc(k)+'</td><td style="font-weight:800;">'+v+' to fill</td></tr>').join('')+'</tbody></table>'
        +(count.common?'<label style="display:flex;gap:8px;align-items:center;margin:6px 0;"><input type="checkbox" id="cb-common"> Also give '+count.common+' patient'+(count.common===1?'':'s')+' now on <b>Common</b> the nurse named in the file</label>':'')
        +'<details style="margin:8px 0;"><summary>See the '+n+' patient'+(n===1?'':'s')+' to be filled</summary><div style="max-height:240px;overflow:auto;font-size:13px;line-height:1.5;margin-top:6px;">'
        +changes.filter(c=>c.notes.length).map(c=>'<div><b>'+esc(c.p.id_card)+'</b> '+esc([c.p.first_name,c.p.surname].filter(Boolean).join(' '))+': '+esc(c.notes.join(' · '))+'</div>').join('')+'</div></details>');
      const go=root.document.getElementById('cb-go');if(go){go.disabled=!(n||count.common);go.textContent='Fill in '+n+' patient'+(n===1?'':'s');}
    }catch(e){out('<div class="registry-lookup-note error">Could not read it: '+esc(e&&e.message||e)+'</div>');}
  }
  async function save(btn){
    if(!plan)return;
    const withCommon=!!(root.document.getElementById('cb-common')||{}).checked;
    if(btn){btn.disabled=true;btn.textContent='Saving…';}
    const db=appDb();let ok=0,fail=0,done=0;const todo=plan.changes;
    for(const c of todo){
      const patch={...c.patch};if(withCommon&&c.common)patch.followup_owner=c.common;
      try{
        if(Object.keys(patch).length){const r=root.updatePatientTolerant?await root.updatePatientTolerant(c.p.id,patch):await db.from('patients').update(patch).eq('id',c.p.id);if(r.error)throw r.error;}
        if(c.appl){const r=await db.from('clinical_records').insert({patient_id:c.p.id,kind:'appliance',title:c.appl.ap.join(', '),detail:c.appl.ac.join(', '),
          status:'From the old register',record_date:c.appl.date,is_current:true});if(r.error)throw r.error;}
        if(Object.keys(patch).length||c.appl)ok++;
      }catch(e){fail++;console.error('CsvBackfill',c.p.id_card,e);}
      if(++done%25===0)out('<p class="report-note">Saving… '+done+' of '+todo.length+'</p>');
    }
    try{root.logAudit&&root.logAudit({action:'update',entity:'patient',summary:'Filled missing details from an older register export for '+ok+' patients'});}catch(e){}
    out('<div class="registry-lookup-note found">Filled in <b>'+ok+'</b> patient'+(ok===1?'':'s')+'.'+(fail?' <b>'+fail+'</b> could not be saved (see the browser console).':'')+(withCommon?' Only empty fields were filled, and “Common” was replaced by the nurse in the file where you asked.':' Only empty fields were filled; nothing already recorded was changed.')+'</div>');
    if(btn){btn.textContent='Done';}
    plan=null;
  }
  root.CsvBackfill={open,read,save,_parse:parseCSV,_type:typeOf};
})(window);
