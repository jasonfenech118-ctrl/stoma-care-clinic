/* Unfiled emails — the tray for emails that are not yet in a patient record.
   TESTING: administrators only, like the rest of email linking (see
   assets/email-correspondence.js and docs/dataverse/email-correspondence.md).

   Drop one or more email files downloaded from Outlook (.eml) here, without
   opening a patient first. Each original file is kept in the private
   "patient-emails" store and listed in public.unfiled_emails
   (sql/add-email-linking.sql). The app then works out which patient it is about:
     1. the clinic reference (SC-……) anywhere in the email, even in the quoted
        history under a reply whose subject was changed;
     2. a patient / relative address remembered from an earlier email;
     3. an ID card that belongs to one patient, with their surname in the email.
   When one patient is certain it is marked "Matched" — one tap files it. When it
   is not, it waits here with suggestions and a patient search. Filing opens the
   patient record and the email, where it is saved as encounters of a
   correspondence episode, with the original file kept for printing.
   Everything runs in the browser (no AI, no outside service). */
(function(global){
  'use strict';
  const E=()=>global.EmailCorrespondence;
  const enabled=()=>!!(E()&&E().enabled&&E().enabled());
  const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const db=()=>(typeof SB!=='undefined'&&SB)||global.SB;
  const SETUP='The Unfiled emails tray needs a one-time set-up. Run <strong>sql/add-email-linking.sql</strong> in Supabase (after sql/add-patient-emails.sql), then press ↻ Refresh. Until then, dropped emails can still be filed now but are not kept in the tray.';
  const st={items:[],patients:null,senders:new Map(),ready:true,busy:false,q:''};
  let seq=0;

  /* ---------- the top-bar button ---------- */
  function showButton(){
    const b=document.getElementById('email-inbox-btn');if(!b)return;
    b.style.display=enabled()?'':'none';
    const n=st.items.filter(x=>x.status==='unfiled').length,badge=document.getElementById('email-inbox-badge');
    if(badge){badge.textContent=String(n);badge.style.display=n?'':'none';}
  }
  setInterval(showButton,2500);

  /* ---------- reading ---------- */
  function binOf(buf){const u=new Uint8Array(buf);let bin='';for(let i=0;i<u.length;i+=32768)bin+=String.fromCharCode.apply(null,u.subarray(i,i+32768));return bin;}
  async function loadPatients(force){
    if(st.patients&&!force)return st.patients;
    const out=[];
    for(let from=0;from<50000;from+=1000){
      const r=await db().from('patients').select('id,first_name,surname,id_card').range(from,from+999);
      if(r.error)throw r.error;
      out.push(...(r.data||[]));if(!r.data||r.data.length<1000)break;
    }
    st.patients=out;return out;
  }
  async function loadSenders(emails){
    const list=[...new Set(emails.map(e=>String(e||'').toLowerCase()).filter(Boolean))];
    if(!list.length)return;
    try{
      const r=await db().from('patient_email_senders').select('email,patient_id').in('email',list);
      if(r.error)return;
      list.forEach(e=>st.senders.delete(e));
      (r.data||[]).forEach(x=>{const s=st.senders.get(x.email)||new Set();s.add(String(x.patient_id));st.senders.set(x.email,s);});
    }catch(e){}
  }
  const fromOf=msgs=>msgs.map(m=>m.from&&m.from.email).filter(Boolean);
  function summary(msgs){
    const top=msgs[0]||{};
    return {from_text:top.from?(top.from.name?top.from.name+' <'+top.from.email+'>':top.from.email||''):'',to_text:(top.to||[]).map(p=>p.email).join('; '),
      cc_text:(top.cc||[]).map(p=>p.email).join('; '),subject:String(top.subject||'').slice(0,500),
      sent_at:top.when?new Date(top.when.date+'T'+(top.when.time||'00:00')+':00').toISOString():null,
      preview:String(top.body||'').replace(/\s+/g,' ').trim().slice(0,600),message_id:String(top.messageId||E()._keyOf(top)||'').slice(0,400)};
  }
  function match(item){
    item.match=E().matchEmail(item.msgs,st.patients||[],st.senders);
  }

  /* ---------- the tray ---------- */
  async function open(){
    if(!enabled()){alert('Email linking is being tested by the administrators only.');return;}
    const my=++seq;
    paint('<div class="msub">Loading the tray…</div>');
    if(typeof global.openMo==='function')global.openMo();
    try{await loadPatients(true);}catch(e){paint('<div class="ec-warn">The patient list could not be read: '+esc(e.message||e)+'</div>');return;}
    let rows=[];
    try{
      const r=await db().from('unfiled_emails').select('*').eq('status','unfiled').order('created_at',{ascending:true}).limit(60);
      if(r.error)throw r.error;rows=r.data||[];st.ready=true;
    }catch(e){st.ready=!/unfiled_emails|does not exist|relation|schema cache/i.test(String(e&&e.message||e));if(st.ready)return paint('<div class="ec-warn">Could not read the tray: '+esc(e.message||e)+'</div>');}
    // Keep emails dropped in this session that could not be stored in the tray.
    const local=st.items.filter(x=>!x.id&&x.status==='unfiled');
    const items=[];
    for(const row of rows){
      const it={id:row.id,row,status:'unfiled',name:row.file_name,path:row.eml_path,msgs:null,blob:null};
      try{const d=await db().storage.from('patient-emails').download(row.eml_path);if(d.error)throw d.error;it.blob=d.data;it.msgs=E()._parseEml(binOf(await d.data.arrayBuffer()));}
      catch(e){it.error='The email file could not be read: '+(e.message||e);it.msgs=[];}
      items.push(it);
    }
    if(my!==seq)return;
    st.items=items.concat(local);
    await loadSenders(st.items.flatMap(x=>fromOf(x.msgs||[])));
    st.items.forEach(match);
    render();
  }
  function paint(inner){
    const m=document.getElementById('mb');if(!m)return;
    m.className='mb mb-wide ec-modal ei-modal';
    m.innerHTML='<h2>📥 Unfiled emails <span class="ec-tag">Testing</span></h2>'+inner;
  }
  function render(note){
    const list=st.items.filter(x=>x.status==='unfiled');
    const ready=list.filter(x=>x.match&&x.match.auto),wait=list.filter(x=>!(x.match&&x.match.auto));
    paint((note?'<div class="ec-ok">'+note+'</div>':'')
      +(st.ready?'':'<div class="ec-warn">'+SETUP+'</div>')
      +'<div class="msub">Drop emails here without opening a patient first. The app finds the patient from the clinic reference (SC-……), a remembered patient / relative address, or the ID card with the surname. Anything it is not sure about waits here for you to choose.</div>'
      +'<label class="ec-drop" id="ei-drop" ondragover="event.preventDefault();this.classList.add(\'is-over\')" ondragleave="this.classList.remove(\'is-over\')" ondrop="EmailInbox.drop(event)">'
        +'<input type="file" accept=".eml,message/rfc822" multiple hidden onchange="EmailInbox.files(this.files)">'
        +'<strong>📨 Drop email files here</strong><span>or tap to choose them — in Outlook: open the email › ⋯ › Download / Save as (.eml). Several at once is fine.</span></label>'
      +'<div id="ei-msg"></div>'
      +(ready.length?'<h3 class="ei-h">✓ Matched — ready to file ('+ready.length+')</h3>'+ready.map(itemHTML).join(''):'')
      +(wait.length?'<h3 class="ei-h">Needs a patient ('+wait.length+')</h3>'+wait.map(itemHTML).join(''):'')
      +(!list.length?'<p class="ei-empty">No unfiled emails.</p>':'')
      +'<div class="mact"><button class="btn-cancel" onclick="closeModal()">Close</button></div>');
    showButton();
  }
  const pname=p=>[p.first_name,p.surname].filter(Boolean).join(' ')+(p.id_card?' · '+String(p.id_card).toUpperCase():'');
  function itemHTML(it){
    const k=st.items.indexOf(it),s=it.row||summary(it.msgs||[]),m=it.match||{candidates:[]};
    const when=s.sent_at?new Date(s.sent_at).toLocaleString('en-GB',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}):'';
    const cands=(m.candidates||[]).map(c=>'<button type="button" class="ei-file'+(m.auto&&m.patient&&String(m.patient.id)===String(c.patient.id)?' is-main':'')+'" onclick="EmailInbox.file('+k+',\''+esc(c.patient.id)+'\')">File to <strong>'+esc(pname(c.patient))+'</strong> <small>'+esc(c.why.join(' + '))+'</small> ›</button>').join('');
    return '<article class="ei-item'+(m.auto?' is-matched':'')+'">'
      +'<div class="ei-top"><span class="ei-from">'+esc(s.from_text||'Unknown sender')+'</span><span class="ei-when">'+esc(when)+'</span></div>'
      +'<div class="ei-subj">'+esc(s.subject||'(no subject)')+'</div>'
      +'<div class="ei-prev">'+esc(String(s.preview||'').slice(0,240))+'</div>'
      +(it.error?'<div class="ec-warn">'+esc(it.error)+'</div>':'')
      +(m.auto?'<div class="ei-why">✓ '+esc(pname(m.patient))+' — found by '+esc(m.how)+'</div>':m.how?'<div class="ec-warn">⚠️ '+esc(m.how)+' — choose the right one.</div>':'')
      +'<div class="ei-acts">'+cands
        +'<span class="ei-search"><input type="search" placeholder="Other patient: name or ID card" oninput="EmailInbox.search('+k+',this.value)" aria-label="Find the patient"><span id="ei-res-'+k+'" class="ei-res"></span></span>'
        +'<button type="button" class="ch-ic" onclick="EmailInbox.print('+k+')" title="Print this email">🖨</button>'
        +'<button type="button" class="ch-ic" onclick="EmailInbox.discard('+k+')" title="Not a patient email — remove it from the tray">🗑</button></div>'
      +'</article>';
  }
  function search(k,q){
    const box=document.getElementById('ei-res-'+k);if(!box)return;
    q=String(q||'').trim().toLowerCase();if(q.length<2){box.innerHTML='';return;}
    const nid=typeof global.normaliseIdCard==='function'?global.normaliseIdCard(q):q.toUpperCase();
    const hits=(st.patients||[]).filter(p=>{const n=(String(p.first_name||'')+' '+String(p.surname||'')).toLowerCase();
      return n.includes(q)||String(p.surname||'').toLowerCase().startsWith(q)||(nid&&String(typeof global.normaliseIdCard==='function'?global.normaliseIdCard(p.id_card):p.id_card||'').toUpperCase()===String(nid).toUpperCase());}).slice(0,6);
    box.innerHTML=hits.length?hits.map(p=>'<button type="button" class="ei-file" onclick="EmailInbox.file('+k+',\''+esc(p.id)+'\')">File to <strong>'+esc(pname(p))+'</strong> ›</button>').join(''):'<small>No patient found.</small>';
  }
  function say(t,ok){const el=document.getElementById('ei-msg');if(el)el.innerHTML=t?'<div class="'+(ok?'ec-ok':'ec-warn')+'" style="margin:8px 0;">'+t+'</div>':'';}

  /* ---------- dropping emails ---------- */
  function drop(ev){ev.preventDefault();const z=document.getElementById('ei-drop');if(z)z.classList.remove('is-over');files(ev.dataTransfer&&ev.dataTransfer.files);}
  async function files(list){
    list=[...(list||[])];if(!list.length||st.busy)return;
    const bad=list.filter(f=>!/\.eml$/i.test(f.name)&&f.type!=='message/rfc822');
    const good=list.filter(f=>!bad.includes(f));
    if(!good.length){say(bad.some(f=>/\.msg$/i.test(f.name))?'Those are Outlook .msg files. Please use Download / Save as <strong>.eml</strong>.':'Please choose email files (.eml).');return;}
    st.busy=true;say('Reading '+good.length+' email'+(good.length===1?'':'s')+'…',true);
    let added=0,already=0;const problems=[];
    try{await loadPatients();}catch(e){}
    for(const f of good){
      let msgs;try{msgs=E()._parseEml(binOf(await f.arrayBuffer()));}catch(e){problems.push(f.name+': could not be read');continue;}
      if(!msgs.length){problems.push(f.name+': nothing could be read');continue;}
      const s=summary(msgs);
      if(st.items.some(x=>x.status==='unfiled'&&(x.row||summary(x.msgs||[])).message_id===s.message_id)){already++;continue;}
      const it={id:'',row:null,status:'unfiled',name:f.name,path:'',msgs,blob:f};
      if(st.ready){
        try{
          // Already in the tray, or already filed, from another computer?
          const ex=await db().from('unfiled_emails').select('*').eq('message_id',s.message_id).maybeSingle();
          if(ex.error)throw ex.error;
          if(ex.data&&ex.data.status==='filed'){problems.push(esc(f.name)+': already filed'+(ex.data.filed_by_name?' by '+esc(ex.data.filed_by_name):''));continue;}
          if(ex.data){it.id=ex.data.id;it.row=ex.data;it.path=ex.data.eml_path;}
          else{
            it.path=await E().uploadEml(f,'unfiled');
            const ins=await db().from('unfiled_emails').insert([Object.assign({eml_path:it.path,file_name:String(f.name||'').slice(0,300),created_by_name:await whoAmI()},s)]).select('*').single();
            if(ins.error)throw ins.error;
            it.id=ins.data.id;it.row=ins.data;
          }
        }catch(e){
          if(/unfiled_emails|patient-emails|does not exist|relation|schema cache|bucket/i.test(String(e&&e.message||e)))st.ready=false;
          else problems.push(esc(f.name)+': '+esc(e.message||e));
        }
      }
      st.items.push(it);added++;
    }
    await loadSenders(st.items.flatMap(x=>fromOf(x.msgs||[])));
    st.items.forEach(match);
    st.busy=false;
    render((added?'✓ '+added+' email'+(added===1?'':'s')+' added to the tray.':'')+(already?' '+already+' already in the tray.':'')+(problems.length?'<br>'+problems.join('<br>'):''));
  }
  async function whoAmI(){try{const u=await global.getCurrentUserForAudit();return String(u&&(u.name||u.email)||'');}catch(e){return '';}}

  /* ---------- filing ---------- */
  async function file(k,pid){
    const it=st.items[k];if(!it||!it.msgs||!it.msgs.length)return;
    const p=(st.patients||[]).find(x=>String(x.id)===String(pid));if(!p)return;
    if(typeof global.closeModal==='function')global.closeModal();
    if(typeof global.openPatientRecord==='function'){
      try{global.openPatientRecord(pid);}catch(e){}
      // Wait for the record so the email files under the right patient.
      const t0=Date.now();
      while(Date.now()-t0<15000){
        const cur=typeof clrState!=='undefined'&&clrState&&clrState.patient;
        if(cur&&String(cur.id)===String(pid)&&!(typeof patientRecordLoading!=='undefined'&&patientRecordLoading))break;
        await new Promise(r=>setTimeout(r,120));
      }
    }
    const cur=(typeof clrState!=='undefined'&&clrState&&clrState.patient&&String(clrState.patient.id)===String(pid))?clrState.patient:null;
    if(!cur){alert('The patient record did not open. Please try again.');return;}
    st.current=it;
    await E().openWith(cur,it.msgs,{eml:{blob:it.blob,name:it.name,path:it.path,unfiledId:it.id}});
  }
  // Called once the email is saved in the patient record.
  function filed(id){const it=(id&&st.items.find(x=>x.id&&String(x.id)===String(id)))||st.current;if(it)it.status='filed';st.current=null;showButton();}
  async function discard(k){
    const it=st.items[k];if(!it)return;
    if(!confirm('Remove this email from the tray? Do this only if it is not about a patient. The original file is deleted.'))return;
    if(it.id){
      const r=await db().from('unfiled_emails').update({status:'discarded'}).eq('id',it.id);
      if(r.error){say('Could not remove it: '+esc(r.error.message||r.error));return;}
      if(it.path)try{await db().storage.from('patient-emails').remove([it.path]);}catch(e){}
    }
    it.status='discarded';render();
  }
  function print(k){
    const it=st.items[k];if(!it||!it.msgs)return;
    const s=it.row||summary(it.msgs);
    const w=global.open('','_blank');if(!w){alert('Please allow pop-ups to print.');return;}
    const body=it.msgs.slice().reverse().map(m=>'<section style="border-top:2px solid #0d7377;padding:8px 0 12px"><b>From:</b> '+esc(m.from?(m.from.name||'')+' <'+(m.from.email||'')+'>':'—')
      +'<br><b>To:</b> '+esc((m.to||[]).map(p=>p.email).join('; '))+((m.cc||[]).length?'<br><b>CC:</b> '+esc(m.cc.map(p=>p.email).join('; ')):'')
      +'<br><b>Subject:</b> '+esc(m.subject||'')+'<div style="white-space:pre-wrap;margin-top:8px">'+esc(m.body||'')+'</div></section>').join('');
    w.document.write('<html><head><title>'+esc(s.subject||'Email')+'</title><style>body{font-family:Arial,sans-serif;font-size:12.5px;margin:18px}@page{size:A4;margin:14mm}</style></head><body><h1 style="font-size:16px">Unfiled email</h1>'+body+'</body></html>');
    w.document.close();setTimeout(()=>{w.focus();w.print();},350);
  }

  global.EmailInbox={open,drop,files,file,filed,discard,print,search,showButton,_state:st};
})(window);
