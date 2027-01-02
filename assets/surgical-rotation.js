/* One current directory only. Workbook bytes stay in memory and are never uploaded. */
window.SurgicalRotation=(()=>{
  let db,reader,current=null,pending=null,busy=false,loaded=false,refreshing=false;
  const $=id=>document.getElementById(id);
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const clean=v=>String(v??'').replace(/\s+/g,' ').trim();
  const excludedSpecialties=/\b(?:gozo|orthop(?:ae|e)dic(?:s)?|hdu|itu|intervention(?:al|s)?\s+radiology|ent|maxillo[\s-]?facial|neuro[\s-]?surg(?:ery|ical)|plastics?|burns?|urolog(?:y|ical|ic)|cardio[\s-]?thoracic|vascular)\b/i;
  const includedSections=data=>(data?.sections||[]).filter(s=>!excludedSpecialties.test(clean(s.name)));
  function parse(rows,merges=[]){
    const header=rows.findIndex(row=>row.some(v=>/^consultants?$/i.test(clean(v)))&&row.some(v=>/^FYs?$/i.test(clean(v))));
    if(header<0)throw Error('Expected the rotation columns: Consultants, Resident Specialist, HSTs, BSTs and FYs.');
    const columns=rows[header].slice(0,5).map(clean);
    if(columns.length!==5||!/^consultants?$/i.test(columns[0])||!/^resident specialist/i.test(columns[1])||!/^HSTs?$/i.test(columns[2])||!/^BSTs?$/i.test(columns[3])||!/^FYs?$/i.test(columns[4]))throw Error('The five rotation columns have changed. Keep the original column order.');
    let sections=[];let section;
    for(let r=header+1;r<rows.length;r++){
      const row=Array.from({length:5},(_,c)=>clean(rows[r]?.[c]));
      if(!row.some(Boolean))continue;
      if(/secretary|coordinator/i.test(row[0])||/^HDU\s*\/\s*ITU/i.test(row[0])){
        section={name:row[0].replace(/\s*(secretary.*|coordinator.*)$/i,'').trim()||row[0],contact:row.slice(1).filter(Boolean).join(' · '),rows:[]};
        sections.push(section);continue;
      }
      // Excel vertical merges explicitly indicate doctors shared by several teams.
      for(let c=0;c<5;c++)if(!row[c]){
        const m=merges.find(m=>m.s.c===c&&m.e.c===c&&m.s.r<r&&m.e.r>=r&&m.s.r>header);
        if(m)row[c]=clean(rows[m.s.r]?.[c]);
      }
      if(!section){section={name:'Surgery',contact:'',rows:[]};sections.push(section);}
      section.rows.push(row);
    }
    sections=includedSections({sections});
    const count=sections.reduce((n,s)=>n+s.rows.length,0);
    if(!count||!sections.some(s=>s.rows.some(row=>row.some(v=>/\d{4,}/.test(v)))))throw Error('No rotation teams with contact numbers were found.');
    if(count>1000)throw Error('This sheet has too many rotation rows.');
    return {title:rows.slice(0,header).flat().map(clean).filter(Boolean).join(' · ')||'Surgical Rotation',columns,sections};
  }

  function contacts(value){
    const text=clean(value),matches=[...text.matchAll(/(?:\+356\s*)?\b(?:\d{8}|\d{4})\b/g)];
    if(!matches.length)return text?[{name:text,number:'',note:''}]:[];
    const people=[];let start=0;
    for(const m of matches){
      let name=text.slice(start,m.index).trim();
      if(people.length){
        const note=name.match(/^(\([^)]*\)|\))\s*/);
        if(note){people[people.length-1].note=clean(people[people.length-1].note+' '+note[1]);name=name.slice(note[0].length);}
      }
      people.push({name:clean(name),number:m[0],note:''});start=m.index+m[0].length;
    }
    people[people.length-1].note=clean(people[people.length-1].note+' '+text.slice(start));
    return people;
  }
  // Keep the directory's title; never infer Mr/Miss from a name. Shorten given
  // names for the printed ward sheet while retaining compound surname prefixes.
  function handoverName(value){
    let name=clean(value).replace(/^[,;/&·\s]+/,'');
    const title=name.match(/^(mr|mrs|ms|miss|dr|prof|profs|professor)(?:\.\s*|\s+)/i);
    const titles={mr:'Mr.',mrs:'Mrs.',ms:'Ms.',miss:'Miss',dr:'Dr.',prof:'Prof.',profs:'Prof.',professor:'Prof.'};
    if(title)name=name.slice(title[0].length);
    const parts=name.split(/\s+/).filter(Boolean);
    if(parts.length<2)return clean((title?titles[title[1].toLowerCase()]+' ':'')+name);
    let surname=parts.length-1;
    while(surname>1&&/^(?:de|del|della|di|da|das|do|dos|du|la|le|van|von|der|den|ter)$/i.test(parts[surname-1]))surname--;
    const initial=Array.from(parts[0])[0].toLocaleUpperCase();
    return (title?titles[title[1].toLowerCase()]+' ':'')+initial+'. '+parts.slice(surname).join(' ');
  }
  // Resolve a firm's printed contacts from one freshly read rotation. Initials
  // may expand to full first names, but surnames must agree and the person must
  // be unique. Never fall back to a similar surname or a previously loaded list.
  function handoverContacts(data,firm){
    const tokens=value=>clean(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'')
      .replace(/\([^)]*\)/g,' ').replace(/\b(?:mr|mrs|ms|miss|dr|prof|profs|professor)\b\.?/gi,' ')
      .replace(/[^a-z\s]/gi,' ').toLowerCase().trim().split(/\s+/).filter(Boolean);
    const wanted=tokens(firm);
    if(wanted.length<2)return {status:'unmatched'};
    const same=(a,b)=>{
      if(a.join(' ')===b.join(' '))return true;
      if(a.length<2||b.length<2)return false;
      const short=a.length<=b.length?a:b,long=a.length<=b.length?b:a;
      const initial=(x,y)=>x===y||(x.length===1&&y.startsWith(x))||(y.length===1&&x.startsWith(y));
      return initial(short[0],long[0])&&short.slice(1).every((v,i)=>v===long[long.length-short.length+1+i]);
    };
    const candidates=includedSections(data).flatMap(section=>section.rows.flatMap(row=>
      contacts(row[0]).map(person=>({row,name:tokens(person.name),number:person.number}))));
    const exact=candidates.filter(c=>c.name.join(' ')===wanted.join(' '));
    const matches=exact.length?exact:candidates.filter(c=>same(wanted,c.name));
    const names=new Set(matches.map(c=>c.name.join(' ')));
    if(names.size!==1)return {status:names.size?'ambiguous':'unmatched'};
    const numbers=column=>[...new Set(matches.flatMap(c=>column===0?[c.number]:contacts(c.row[column]).map(p=>p.number)).filter(Boolean))];
    const people=column=>{
      const unique=new Map();
      matches.forEach(c=>contacts(c.row[column]).forEach(p=>{
        const person={name:handoverName(p.name),number:p.number};
        unique.set(clean(p.name).toLowerCase()+'\u0000'+p.number,person);
      }));
      return [...unique.values()];
    };
    return {status:'matched',consultant:numbers(0),rs:numbers(1),hst:numbers(2),bst:numbers(3),
      rsPeople:people(1),hstPeople:people(2),bstPeople:people(3)};
  }
  async function handoverDirectory(database){
    let timer;
    try{
      const {data,error}=await Promise.race([
        database.from('surgical_rotation_current').select('data,updated_at').eq('id',1).maybeSingle(),
        new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Rotation lookup timed out')),6000);})
      ]);
      return !error&&Array.isArray(data?.data?.sections)?data:null;
    }catch(e){return null;}
    finally{clearTimeout(timer);}
  }
  const contactIcons={
    name:'<svg class="sr-contact-icon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="7" r="4"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/></svg>',
    pager:'<svg class="sr-contact-icon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="3"/><rect x="7" y="8" width="10" height="5" rx="1"/><path d="M7 16h3m4 0h3"/></svg>'
  };
  function contactHTML(value){
    const people=contacts(value);
    return people.length?'<div class="sr-contacts">'+people.map(p=>'<div class="sr-person">'+
      (p.name?'<span class="sr-person-name">'+contactIcons.name+'<span>'+esc(p.name)+'</span></span>':'')+
      (p.number?'<span class="sr-person-number" aria-label="Pager number '+esc(p.number)+'">'+contactIcons.pager+'<span>'+esc(p.number)+'</span></span>':'')+
      (p.note?'<span class="sr-person-note">'+esc(p.note)+'</span>':'')+'</div>').join('')+'</div>':'<span class="sr-empty">—</span>';
  }
  function matchingRows(section,query,consultant){
    const q=clean(query).toLowerCase(),c=clean(consultant).toLowerCase();
    const all=clean(section.name+' '+section.contact).toLowerCase().includes(q);
    return section.rows.filter(r=>(!c||clean(r[0]).toLowerCase().includes(c))&&(all||r.join(' ').toLowerCase().includes(q)));
  }
  function consultantOptions(){
    const options=$('sr-consultant');if(!options)return;
    const selected=options.value;
    const names=[...new Set(includedSections(current?.data).flatMap(s=>s.rows.flatMap(r=>contacts(r[0]).map(p=>p.name))).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
    options.innerHTML='<option value="">All consultants</option>'+names.map(n=>'<option value="'+esc(n)+'">'+esc(n)+'</option>').join('');
    options.value=names.includes(selected)?selected:'';
  }
  function message(text,error=false){$('sr-status').textContent=text;$('sr-status').style.color=error?'#b91c1c':'#475569';}
  function draw(){
    const data=current?.data,q=clean($('sr-search').value).toLowerCase(),consultant=clean($('sr-consultant').value);
    $('sr-meta').textContent=current?'Updated '+new Date(current.updated_at).toLocaleString('en-GB',{timeZone:'Europe/Malta'})+(current.updated_by?' · '+current.updated_by:''):'';
    if(!data){$('sr-list').innerHTML='<p>No surgical rotation has been uploaded yet.</p>';return;}
    let shown=0;
    $('sr-list').innerHTML='<h3>'+esc(data.title)+'</h3>'+includedSections(data).map(s=>{
      const rows=matchingRows(s,q,consultant);
      if(!rows.length)return '';shown+=rows.length;
      return '<section class="sr-section"><h3>'+esc(s.name)+'</h3>'+(s.contact?'<div class="sr-secretary"><b>Secretary / coordinator:</b> '+contactHTML(s.contact)+'</div>':'')+'<div class="sr-scroll"><table><thead><tr>'+data.columns.map(c=>'<th>'+esc(c)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map((c,i)=>'<td data-label="'+esc(data.columns[i])+'">'+contactHTML(c)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div></section>';
    }).join('')+(!shown?'<p>No matching teams. Try another consultant or clear the search.</p>':'');
    $('sr-result-count').textContent=shown+' matching team row'+(shown===1?'':'s');
  }
  async function refresh(silent=false){
    if(busy||refreshing||pending)return;refreshing=true;if(!silent)message('Loading current rotation…');
    try{const {data,error}=await db.from('surgical_rotation_current').select('data,updated_at,updated_by,revision').eq('id',1).maybeSingle();if(error)throw error;current=data;loaded=true;consultantOptions();draw();message('');}
    catch(e){message('Could not load the current rotation. '+e.message+' Showing the last loaded list; reconnect to update.',true);}
    finally{refreshing=false;}
  }
  async function receive(file){
    if(!file||busy)return;
    pending=null;$('sr-preview').hidden=true;
    if(!/\.xlsx$/i.test(file.name)){message('Choose an Excel .xlsx file.',true);return;}
    if(file.size>5*1024*1024){message('Choose a file smaller than 5 MB.',true);return;}
    busy=true;message('Checking the Excel file…');
    try{
      const XLSX=await reader(),book=XLSX.read(await file.arrayBuffer(),{type:'array',cellFormula:false,cellHTML:false});
      const candidates=[];
      for(const name of book.SheetNames){const sheet=book.Sheets[name];const rows=XLSX.utils.sheet_to_json(sheet,{header:1,defval:'',raw:false,blankrows:true});if(rows.some(r=>r.some(v=>/^consultants?$/i.test(clean(v)))))candidates.push({rows,merges:sheet['!merges']||[]});}
      if(candidates.length!==1)throw Error('Use a workbook containing exactly one surgical rotation sheet.');
      pending=parse(candidates[0].rows,candidates[0].merges);
      const n=pending.sections.reduce((n,s)=>n+s.rows.length,0);
      $('sr-preview-text').textContent=pending.title+' — '+n+' team rows across '+pending.sections.length+' specialties. Replacing will remove all previous doctors, assignments and numbers.';
      $('sr-preview').hidden=false;message('Check the new rotation below, then select Replace current rotation.');
      $('sr-preview-data').innerHTML=pending.sections.map(s=>'<h4>'+esc(s.name)+'</h4><div class="sr-scroll"><table><thead><tr>'+pending.columns.map(c=>'<th>'+esc(c)+'</th>').join('')+'</tr></thead><tbody>'+s.rows.map(r=>'<tr>'+r.map((c,i)=>'<td data-label="'+esc(pending.columns[i])+'">'+contactHTML(c)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>').join('');
    }catch(e){pending=null;message('File not imported. '+e.message,true);}
    finally{busy=false;$('sr-file').value='';}
  }
  async function replace(){
    if(!pending||busy||!loaded)return;busy=true;$('sr-replace').disabled=true;message('Replacing the current rotation…');
    try{
      const who=await getDischargeSigner();
      const {data,error}=await db.rpc('replace_surgical_rotation',{rotation:pending,expected_revision:current?.revision||0,actor_name:who});
      if(error)throw error;
      current=data;pending=null;$('sr-preview').hidden=true;$('sr-preview-data').innerHTML='';$('sr-search').value='';$('sr-consultant').value='';consultantOptions();draw();message('Rotation replaced. Previous doctors and numbers have been removed.');
    }catch(e){message('Not replaced. '+e.message,true);}
    finally{busy=false;$('sr-replace').disabled=false;}
  }
  function cancel(){if(busy)return;pending=null;$('sr-preview').hidden=true;$('sr-preview-data').innerHTML='';message('');}

  const installIcon='<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4V3H5v18h9v-1M9 17h1M18 8v8M14 12h8"/></svg>';
  function updateInstallButton(){
    const button=$('sr-phone');if(!button)return;
    const owner=window.ClinicPhone?.host('surgical-rotation');
    button.innerHTML=installIcon+'<span>Add to phone</span>';
    button.hidden=!!owner&&(owner.installed||owner.standalone());button.disabled=!!owner&&owner.installing;
  }
  function phoneShortcut(){return window.ClinicPhone?.install('surgical-rotation');}
  window.addEventListener('clinic-install-state',updateInstallButton);
  function autoRefresh(){if(db&&document.visibilityState!=='hidden'&&document.getElementById('page-surgical-rotation')?.classList.contains('active'))refresh(true);}
  window.addEventListener('focus',autoRefresh);
  window.addEventListener('online',autoRefresh);
  document.addEventListener('visibilitychange',autoRefresh);
  setInterval(autoRefresh,30*60*1000);   // every 30 minutes
  function open(context){
    db=context.db;reader=context.readExcel;
    if(!$('sr-file')){
      $('page-surgical-rotation').innerHTML='<div class="sr-shell"><div class="sr-heading"><h2>Surgical Rotation</h2><button id="sr-phone" class="btn-add" type="button">＋ Phone shortcut</button><button id="sr-phone-signout" class="btn-add" type="button" onclick="doLogout()">Sign out</button></div><p>Current doctors, team assignments and contact numbers.</p><div class="sr-tools"><label>Search by consultant<select id="sr-consultant" aria-label="Search by consultant"><option value="">All consultants</option></select></label><label>Search the team<input id="sr-search" type="search" placeholder="Doctor, specialty or number…"></label><button id="sr-clear" class="btn-add">Clear search</button><button id="sr-refresh" class="btn-add ws-refresh">Refresh</button><p id="sr-result-count" role="status" aria-live="polite"></p></div><div id="sr-drop" class="sr-drop"><b>New rotation:</b><span>drop the Excel file here, or</span><input id="sr-file" class="sr-file" type="file" accept=".xlsx" aria-label="Upload surgical rotation"><label class="btn-add" for="sr-file">Choose Excel file</label><small>It replaces the whole rotation. The app keeps neither the file nor the one before.</small></div><p id="sr-status" role="status" aria-live="polite"></p><div id="sr-preview" class="sr-section" hidden><h3>Review replacement</h3><p id="sr-preview-text"></p><div id="sr-preview-data"></div><button id="sr-replace" class="btn-add">Replace current rotation</button> <button id="sr-cancel" class="btn-add">Cancel</button></div><div class="sr-when"><p id="sr-meta"></p><p class="sr-live-note">Updates by itself every 30 minutes while this page is open.</p></div><div id="sr-list"></div></div>';
      updateInstallButton();$('sr-phone').onclick=phoneShortcut;$('sr-file').onchange=e=>receive(e.target.files[0]);$('sr-replace').onclick=replace;$('sr-cancel').onclick=cancel;$('sr-refresh').onclick=refresh;$('sr-search').oninput=draw;$('sr-consultant').onchange=draw;$('sr-clear').onclick=()=>{$('sr-search').value='';$('sr-consultant').value='';draw();};
      const drop=$('sr-drop');for(const type of ['dragenter','dragover'])drop.addEventListener(type,e=>{e.preventDefault();drop.classList.add('sr-over');});
      drop.addEventListener('dragleave',()=>drop.classList.remove('sr-over'));drop.addEventListener('drop',e=>{e.preventDefault();drop.classList.remove('sr-over');if(e.dataTransfer.files.length!==1){message('Drop one Excel file at a time.',true);return;}receive(e.dataTransfer.files[0]);});
    }
    updateInstallButton();
    refresh();
  }
  return {open,parse,contacts,matchingRows,handoverContacts,handoverDirectory};
})();
