/* Communication issues and their contacts are separate from inpatient episodes.
   Supabase owns the history, signatures, current issue state and reminders. */
(function (global) {
  'use strict';
  const kinds = {
    community: {label: 'Community correspondence', icon: 'mail', contact: 'Contact person', service: true},
    patient: {label: 'Patient correspondence', icon: 'message', contact: 'Patient / relative / carer', service: false}
  };
  const methods = ['Telephone', 'Email', 'In person', 'Letter', 'Other'];
  const statuses = ['Recorded', 'Awaiting response', 'Follow-up required', 'Completed'];
  const statusLabel = value => value === 'Recorded' ? 'Open' : value === 'Completed' ? 'Closed' : value;
  const fields = ['communication_date', 'communication_time', 'method', 'direction', 'contact_name', 'service', 'subject', 'notes', 'status', 'followup_action', 'followup_date', 'reminder_enabled'];
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const icon = name => typeof global.psmIc === 'function' ? global.psmIc(name) : '';
  const date = value => value && typeof global.fmtShortDate === 'function' ? global.fmtShortDate(value) : value || '';
  const savedTime = value => value ? new Intl.DateTimeFormat('en-GB', {timeZone: 'Europe/Malta', dateStyle: 'short', timeStyle: 'short'}).format(new Date(value)) : '';
  let state = {patientId: null, patient: null, rows: [], error: '', actionError: '', config: null};
  let generation = 0, editor = null;
  const expanded = new Set(), busy = new Set();
  // Which collapsible section groups the nurse has manually collapsed (remembered
  // across re-renders so a group stays shut once closed).
  const sectionCollapsed = new Set();
  // Groups that start closed (e.g. Closed correspondence) remember being opened.
  const sectionOpened = new Set();
  function sectionToggle(key, open) { if (open) {sectionCollapsed.delete(key);sectionOpened.add(key);} else {sectionCollapsed.add(key);sectionOpened.delete(key);} }
  // A section rendered as a collapsible dropdown. It opens by default when it has
  // content (so nothing a nurse added is hidden) and collapses when empty, unless
  // the nurse has chosen otherwise.
  function groupHTML(key, cls, titleHTML, badgeHTML, bodyHTML, hasContent, startClosed) {
    const open = startClosed ? sectionOpened.has(key) : hasContent && !sectionCollapsed.has(key);
    return `<details class="${cls} pc-group"${open ? ' open' : ''} ontoggle="PatientCommunications.sectionToggle('${esc(key)}',this.open)">
      <summary class="psm-sec-head pc-group-head"><h3>${titleHTML}</h3>${badgeHTML}</summary>
      <div class="psm-card">${bodyHTML}</div></details>`;
  }

  function localNow() {
    const parts = new Intl.DateTimeFormat('en-GB', {timeZone: 'Europe/Malta', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'}).formatToParts(new Date());
    const p = Object.fromEntries(parts.map(v => [v.type, v.value]));
    return {communication_date: p.year + '-' + p.month + '-' + p.day, communication_time: p.hour + ':' + p.minute};
  }
  function snapshot(record) {
    return Object.fromEntries(fields.map(f => [f, f === 'reminder_enabled' ? record[f] === true : record[f] || '']));
  }
  function sorted(rows) {
    const key = r => [r.communication_date, r.communication_time, r.created_at, r.id].map(v => v || '').join('');
    return rows.slice().sort((a, b) => key(b).localeCompare(key(a)));
  }
  const roots = () => state.rows.filter(r => !r.parent_id);
  const isActiveReminder = row => !row.parent_id && row.status !== 'Completed' && row.reminder_enabled === true && !!row.followup_date;
  async function load(patientId, config) {
    const request = ++generation;
    if (state.patientId !== String(patientId)) expanded.clear();
    state = {patientId: String(patientId), patient: config.patient, rows: [], error: '', actionError: '', config, choices: new Map()};
    try {
      const result = await config.fetchRows(() => config.db.from('patient_communications').select('*').eq('patient_id', patientId)
        .order('communication_date', {ascending: false}).order('communication_time', {ascending: false, nullsFirst: false}).order('created_at', {ascending: false}));
      if (request !== generation) return;
      if (result.error) throw result.error;
      state.rows = sorted((result.rows || []).filter(r => String(r.patient_id) === String(patientId)));
      try { if (global.EmailCorrespondence && global.EmailCorrespondence.enabled()) global.EmailCorrespondence.loadFor(patientId); } catch (_) {}
      // Correspondence the nurse opened as an episode of its own during an admission.
      try {
        const ch = await config.db.from('communication_episode_choices').select('communication_id,separate_episode').eq('patient_id', patientId);
        if (request === generation) state.choices = new Map((ch.data || []).map(x => [String(x.communication_id), !!x.separate_episode]));
      } catch (_) {}
      // Fresh episode / encounter codes so a just-saved record shows its own.
      try { if (global.EpisodeCodes) await global.EpisodeCodes.load(patientId, {force: true}); } catch (_) {}
    } catch (error) {
      if (request === generation) state.error = error.message || 'Please try again.';
    }
  }
  async function retry() {
    const {patientId, config} = state;
    await load(patientId, config);
    if (state.patientId === patientId) config.onChange();
  }
  function actionsHTML() {
    return Object.entries(kinds).map(([kind, meta]) => `<button type="button" class="psm-btn pc-add" onclick="PatientCommunications.startNew('${kind}')"${state.error ? ' disabled' : ''}>${icon(meta.icon)} ${meta.label}</button>`).join('') + `<button type="button" class="psm-btn pc-add" onclick="PatientCommunications.startNew('community',true)"${state.error?' disabled':''}>Doctors correspondence</button>`
      // Email linking: being tested by the administrators only until Dataverse.
      + (global.EmailCorrespondence && global.EmailCorrespondence.enabled()
        ? `<button type="button" class="psm-btn pc-add ec-open" onclick="EmailCorrespondence.open()">📧 Add an email <span class="ec-tag">Testing</span></button><button type="button" class="psm-btn pc-add" onclick="EmailCorrespondence.patientReport()">📄 All emails report</button>` : '');
  }
  function detailHTML(record) {
    return `<div class="pc-detail">
      ${record.service ? `<div><strong>Community service:</strong> ${esc(record.service)}</div>` : ''}
      <div><strong>Contact:</strong> ${esc(record.contact_name)}</div>
      <div><strong>Subject:</strong> ${esc(record.subject)}</div>
      <div class="pc-notes">${richNotes(record.notes)}</div>
      ${record.followup_action || record.followup_date ? `<div class="pc-followup"><strong>Follow-up:</strong> ${esc(record.followup_action)}${record.followup_date ? ' · ' + esc(date(record.followup_date)) : ''}</div>` : ''}
    </div>`;
  }
  // EP03-12345M-02-DC — this record's place in the patient's episodes.
  function codeOf(record) {
    const c = global.EpisodeCodes && global.EpisodeCodes.cached(state.patientId);
    return c ? c.commCode(record) : '';
  }
  function codeChip(record) {
    const code = codeOf(record);
    return code ? `<span class="clr-code pc-code" title="Episode · ID card · encounter · type">${esc(code)}</span>` : '';
  }
  function recordHTML(record, first) {
    const previous = (Array.isArray(record.versions) ? record.versions : []).filter(v => v.version < record.version);
    return `<details class="pc-record">
      <summary><span class="pc-record-title"><strong>${first ? 'Initial communication' : esc(record.subject)}${codeChip(record)}</strong><span>${esc(date(record.communication_date))}${record.communication_time ? ' · ' + esc(record.communication_time.slice(0, 5)) : ''} · ${esc(record.method)} · ${esc(record.direction)}</span></span><span class="pc-version">V${record.version}</span></summary>
      ${detailHTML(record)}
      ${record.method === 'Email' && global.EmailCorrespondence && global.EmailCorrespondence.enabled() ? global.EmailCorrespondence.recordSlotHTML(record.id) : ''}
      <div class="pc-record-foot"><span class="psm-audit">Recorded by ${esc(record.created_by_name)} · ${esc(savedTime(record.created_at))}${record.version > 1 ? '<br>Updated by ' + esc(record.updated_by_name) + ' · ' + esc(savedTime(record.updated_at)) : ''}</span><button type="button" class="psm-btn" onclick="PatientCommunications.open('${esc(record.kind)}','${esc(record.id)}')">${icon('pencil')} Edit record</button></div>
      ${previous.length ? `<details class="pc-versions"><summary>Previous versions (${previous.length})</summary>${previous.slice().reverse().map(v => `<div class="pc-old-version"><strong>V${v.version} · ${esc(v.author_name)} · ${esc(savedTime(v.saved_at))}</strong><div>${esc(date(v.snapshot.communication_date))} · ${esc(v.snapshot.method)} · ${esc(v.snapshot.direction)} · ${esc(statusLabel(v.snapshot.status))}</div>${detailHTML(v.snapshot)}</div>`).join('')}</details>` : ''}
    </details>`;
  }
  function dueLabel(value) {
    const today = localNow().communication_date;
    return value < today ? 'Overdue' : value === today ? 'Due today' : 'Scheduled';
  }
  function issueHTML(issue) {
    const done = issue.status === 'Completed', contacts = state.rows.filter(r => r.parent_id === issue.id);
    const disabled = busy.has(issue.id) ? ' disabled' : '';
    return `<details class="pc-issue${done ? ' pc-issue-done' : ''}" id="pc-issue-${esc(issue.id)}"${expanded.has(issue.id) ? ' open' : ''} ontoggle="PatientCommunications.toggleIssue('${esc(issue.id)}',this.open)">
      <summary><span class="pc-record-title"><strong>${esc(issue.subject)}${codeChip(issue)}</strong><span>Opened ${esc(date(issue.communication_date))} · ${esc(issue.service || issue.contact_name)} · ${contacts.length + 1} contact${contacts.length ? 's' : ''}</span></span><span class="pc-status${done ? ' done' : ' pending'}">${esc(statusLabel(issue.status))}</span></summary>
      <div class="pc-issue-body">
        ${done ? `<div class="pc-hint">Resolved${issue.resolved_by_name ? ' by ' + esc(issue.resolved_by_name) : ''}${issue.resolved_at ? ' · ' + esc(savedTime(issue.resolved_at)) : ''}</div>` : ''}
        ${isActiveReminder(issue) ? `<div class="pc-followup pc-issue-reminder${dueLabel(issue.followup_date) === 'Overdue' ? ' overdue' : ''}"><strong>Reminder · ${esc(dueLabel(issue.followup_date))} · ${esc(date(issue.followup_date))}</strong><div>${esc(issue.followup_action)}</div></div>` : ''}
        ${global.EmailCorrespondence && global.EmailCorrespondence.enabled() ? `<div class="pc-issue-actions ec-issue-actions"><button type="button" class="psm-btn" onclick="EmailCorrespondence.open(null,'${esc(issue.id)}')">📧 Add email</button><button type="button" class="psm-btn" onclick="EmailCorrespondence.viewIssue('${esc(issue.id)}')">📨 Emails</button><button type="button" class="psm-btn" onclick="EmailCorrespondence.replyToIssue('${esc(issue.id)}')">✉️ Reply by email</button><button type="button" class="psm-btn" onclick="EmailCorrespondence.issueReport('${esc(issue.id)}')">📄 Email report</button></div>` : ''}
        ${(() => {const a = admissionAt(String(issue.communication_date || '').slice(0, 10));if (!a) return '';const sep = isSeparate(issue.id);
          return `<div class="pc-episode-line${sep ? ' is-separate' : ''}">${sep ? '📁 An episode of its own — the patient was admitted then' + (a.code ? ' (' + esc(a.code) + ')' : '') : '🛏 Filed under the admission' + (a.code ? ' ' + esc(a.code) : '') + ' as an encounter of it'}<button type="button" class="psm-btn" onclick="PatientCommunications.setEpisodeMode('${esc(issue.id)}',${!sep})">${sep ? 'File under the admission' : 'Make it an episode of its own'}</button></div>`;})()}
        <div class="pc-issue-actions">${global.PatientImages ? global.PatientImages.slotHTML('correspondence:' + issue.id, [date(issue.communication_date), issue.subject, codeOf(issue)].filter(Boolean).join(' · '), issue.communication_date) : ''}${done ? '' : `<button type="button" class="psm-btn psm-btn-primary" onclick="PatientCommunications.open('${esc(issue.kind)}',null,'${esc(issue.id)}')"${disabled}>${icon('plus')} Add update / contact</button>`}<button type="button" class="psm-btn" onclick="PatientCommunications.open('${esc(issue.kind)}','${esc(issue.id)}')"${disabled}>${icon('pencil')} Edit issue / reminder</button>${typeof global.openCorrespondenceAppliance === 'function' ? `<button type="button" class="psm-btn" onclick="openCorrespondenceAppliance('${esc(issue.id)}','${esc(codeOf(issue) || '')}',this.dataset.subject)" data-subject="${esc(issue.subject)}">🩹 Appliance: keep or change</button>` : ''}<button type="button" class="psm-btn ${done ? '' : 'pc-resolve'}" onclick="PatientCommunications.setResolved('${esc(issue.id)}',${!done})"${disabled}>${done ? '↺ Reopen correspondence' : '✓ Close correspondence'}</button></div>
        ${typeof global.correspondenceApplianceHTML === 'function' ? global.correspondenceApplianceHTML(issue.id) : ''}
        <div class="pc-contact-heading">Communication history</div>${sorted(contacts).map(r => recordHTML(r, false)).join('')}${recordHTML(issue, true)}
      </div></details>`;
  }
  function patientRemindersHTML() {
    const rows = roots().filter(isActiveReminder).sort((a, b) => a.followup_date.localeCompare(b.followup_date));
    const body = rows.length ? rows.map(r => `<button type="button" class="pc-reminder-link${dueLabel(r.followup_date) === 'Overdue' ? ' overdue' : ''}" onclick="PatientCommunications.focus('${esc(r.id)}')"><strong>${esc(r.subject)}</strong><span>${esc(kinds[r.kind].label)} · ${esc(dueLabel(r.followup_date))} · ${esc(date(r.followup_date))}</span><span>${esc(r.followup_action)}</span></button>`).join('') : '<p class="pc-empty">No active communication reminders. Set one when adding or editing an issue.</p>';
    return groupHTML('reminders', 'pc-reminder-section', icon('clock') + ' Communication reminders', `<span class="psm-badge">${rows.length}</span>`, body, rows.length > 0);
  }
  function historyHTML() {
    if(state.error)return '<div class="pc-error" role="alert">Could not load correspondence. <button type="button" onclick="PatientCommunications.retry()">Retry</button></div>';
    const rows=roots().sort((a,b)=>String(b.updated_at||b.created_at||'').localeCompare(String(a.updated_at||a.created_at||'')));
    // Open correspondence on top; closed (resolved) ones fold away underneath.
    const open=rows.filter(r=>r.status!=='Completed'),closed=rows.filter(r=>r.status==='Completed');
    return (state.actionError?'<p role="alert">'+esc(state.actionError)+'</p>':'')+patientRemindersHTML()+
      (rows.length
        ?groupHTML('open','pc-open-section',icon('message')+' Open correspondence',`<span class="psm-badge${open.length?' pc-badge-open':''}">${open.length}</span>`,
            open.length?open.map(issueHTML).join(''):'<p class="pc-empty">No open correspondence.</p>',open.length>0)
         +groupHTML('closed','pc-closed-section','✓ Closed correspondence',`<span class="psm-badge">${closed.length}</span>`,
            closed.length?closed.map(issueHTML).join(''):'<p class="pc-empty">No closed correspondence.</p>',closed.length>0,true)
        :'<p class="pc-empty">No correspondence recorded.</p>');
  }
  function openDoctors(){
    open('community');
    const form=global.document.getElementById('pc-form');if(!form||!editor)return;
    const service=form.elements.namedItem('service');service.value='Doctors correspondence';service.readOnly=true;
    const label=service.closest('label');if(label&&label.firstChild?.nodeType===3)label.firstChild.textContent='Correspondence category';
    const heading=global.document.querySelector('#mb h2');if(heading)heading.textContent='Doctors correspondence';
    editor.baseline=JSON.stringify(formValues());
  }
  /* Before a NEW correspondence: if the patient still has correspondence open,
     list it first — add to one of those, close it, or open a new one anyway. */
  let pendingNew = null;
  const openIssues = () => roots().filter(r => r.status !== 'Completed').sort((a, b) => String(b.updated_at || b.created_at || '').localeCompare(String(a.updated_at || a.created_at || '')));
  function remindOpen(onNew, onAdd, what) {
    const list = openIssues();
    if (!list.length) return false;
    pendingNew = {onNew, onAdd};
    const patient = state.patient || {}, mb = global.document.getElementById('mb');
    const kindLabel = r => r.kind === 'patient' ? 'Patient correspondence' : /doctor/i.test(String(r.service || '')) ? 'Doctors correspondence' : 'Community correspondence';
    mb.className = 'mb mb-wide';
    mb.innerHTML = `<h2>⚠️ Correspondence still open</h2>
      <div class="msub"><strong>${esc([patient.first_name, patient.surname].filter(Boolean).join(' '))}</strong>${patient.id_card ? ' · ' + esc(patient.id_card) : ''} has <strong>${list.length}</strong> correspondence${list.length === 1 ? '' : 's'} still open. Before opening a new one, check whether ${what || 'it'} belongs to one of these.</div>
      <div class="pc-open-list">${list.map(r => {
        const n = state.rows.filter(x => x.parent_id === r.id).length + 1;
        return `<div class="pc-open-item"><div class="pc-open-main"><strong>${esc(r.subject)}</strong>${codeChip(r)}<span>${esc(kindLabel(r))} · opened ${esc(date(r.communication_date))} · ${n} contact${n === 1 ? '' : 's'}${r.reminder_enabled && r.followup_date ? ' · reminder ' + esc(date(r.followup_date)) : ''}</span></div>
          <div class="pc-open-acts"><button type="button" class="psm-btn psm-btn-primary" onclick="PatientCommunications.addToOpen('${esc(r.id)}')">＋ Add to this one</button><button type="button" class="psm-btn" onclick="PatientCommunications.closeOpen('${esc(r.id)}')">✓ Close it</button></div></div>`;
      }).join('')}</div>
      <div class="mact"><button type="button" class="btn-cancel" onclick="PatientCommunications.cancelNew()">Cancel</button><button type="button" class="btn-save" onclick="PatientCommunications.newAnyway()">Open a new correspondence anyway</button></div>`;
    state.config.openModal();
    return true;
  }
  function addToOpen(id) {
    const p = pendingNew, issue = roots().find(r => r.id === id);pendingNew = null;
    if (!p || !issue) return;
    state.config.closeModal();
    setTimeout(() => p.onAdd(issue), 30);
  }
  async function closeOpen(id) {
    const p = pendingNew;
    const done = await setResolved(id, true);
    if (!done || !p) return;
    // Anything else still open is listed again; otherwise straight to the new one.
    if (!remindOpen(p.onNew, p.onAdd)) {pendingNew = null;state.config.closeModal();setTimeout(p.onNew, 30);}
  }
  function newAnyway() {const p = pendingNew;pendingNew = null;state.config.closeModal();if (p) setTimeout(p.onNew, 30);}
  function cancelNew() {pendingNew = null;state.config.closeModal();}
  function startNew(kind, doctors) {
    if (!kinds[kind] || !state.patientId || state.error) return;
    const go = () => doctors ? openDoctors() : open(kind);
    if (!remindOpen(go, issue => open(issue.kind, null, issue.id), 'this new contact')) go();
  }
  /* During an admission a new correspondence either joins the admission (as
     an encounter of it — the usual way) or is opened as an episode of its own. */
  function admissionAt(d) {
    const c = global.EpisodeCodes && global.EpisodeCodes.cached(state.patientId);
    if (!c || !Array.isArray(c.episodes) || !d) return null;
    let hit = null;
    c.episodes.forEach(e => {if (e.kind === 'admission' && e.start <= d && (!e.end || d <= e.end)) hit = e;});
    return hit ? {code: hit.code, start: hit.start, end: hit.end, open: !hit.end} : null;
  }
  const isSeparate = id => !!(state.choices && state.choices.get(String(id)));
  async function saveEpisodeChoice(id, separate) {
    const db = state.config && state.config.db;if (!db) return {error: 'No database'};
    let r = await db.from('communication_episode_choices').delete().eq('communication_id', id);
    if (!r.error && separate) r = await db.from('communication_episode_choices').insert([{communication_id: id, patient_id: state.patientId, separate_episode: true}]);
    if (r.error) return {error: /communication_episode_choices|does not exist|relation|schema cache/i.test(String(r.error.message || r.error)) ? 'Run sql/add-communication-episode-choice.sql once in Supabase first.' : String(r.error.message || r.error)};
    state.choices.set(String(id), !!separate);
    return {ok: true};
  }
  async function setEpisodeMode(id, separate) {
    if (!global.confirm(separate ? 'Open this correspondence as an episode of its own, instead of an encounter of the admission? Its codes change accordingly.' : 'File this correspondence under the admission, as an encounter of it? Its codes change accordingly.')) return;
    const r = await saveEpisodeChoice(id, separate);
    if (r.error) {state.actionError = r.error;state.config.onChange();return;}
    try {if (global.EpisodeCodes) await global.EpisodeCodes.load(state.patientId, {force: true});} catch (_) {}
    state.actionError = '';state.config.onChange();
  }
  function episodeChoiceHTML(d) {
    const a = admissionAt(d);
    if (!a) return '';
    return `<legend>🛏 The patient is admitted on this date${a.code ? ' · ' + esc(a.code) : ''}</legend>
      <label class="pc-check"><input type="radio" name="episode_mode" value="admission" checked> File it under the admission (an encounter of ${esc(a.code || 'the admission')})</label>
      <label class="pc-check"><input type="radio" name="episode_mode" value="separate"> Open it as a new episode of its own</label>`;
  }
  function syncEpisodeChoice() {
    const box = global.document.getElementById('pc-episode-choice'), form = global.document.getElementById('pc-form');
    if (!box || !form) return;
    const keep = form.querySelector('input[name="episode_mode"]:checked')?.value;
    const html = episodeChoiceHTML(form.elements.namedItem('communication_date')?.value || '');
    box.innerHTML = html;box.hidden = !html;
    if (keep) {const r = box.querySelector('input[value="' + keep + '"]');if (r) r.checked = true;}
  }
  function toggleIssue(id, open) { if (open) expanded.add(id); else expanded.delete(id); }
  function focus(id) {
    const el = global.document.getElementById('pc-issue-' + id);
    if (!el) return;
    expanded.add(id);
    const resolved = el.closest('.pc-resolved');
    if (resolved) resolved.open = true;
    el.open = true;
    if (el.scrollIntoView) el.scrollIntoView({block: 'center', behavior: 'smooth'});
  }
  function optionHTML(values, selected, labels) {
    return values.map(v => `<option value="${esc(v)}"${v === selected ? ' selected' : ''}>${esc(labels ? labels(v) : v)}</option>`).join('');
  }
  // ── Formatting for the communication text ───────────────────────────────
  // Same storage as the visit review: **bold**, *italic*, __underline__ and
  // {red}…{/red} markers, so the profile table, Holistic summary and exports
  // read it the same way. The editor shows the formatting, never the markers.
  const NOTE_COLOURS = {red: '#dc2626', orange: '#d97706', green: '#16a34a', blue: '#2563eb', purple: '#7c3aed'};
  function markersHTML(text) {
    const V = global.VisitStomaReview;
    if (V && V.markersToHtml) return V.markersToHtml(text || '');
    return esc(text || '').replace(/\n/g, '<br>');
  }
  function richNotes(text) {return markersHTML(text);}
  function richToolbarHTML() {
    const btn = (cmd, label, title) => `<button type="button" class="pc-fmt" data-pc-cmd="${cmd}" title="${title}" aria-label="${title}" onmousedown="event.preventDefault()" onclick="PatientCommunications.format('${cmd}')">${label}</button>`;
    const swatch = (key, hex, name) => `<button type="button" class="pc-swatch" style="--sw:${hex}" title="${name} text" aria-label="${name} text" onmousedown="event.preventDefault()" onclick="PatientCommunications.colour('${key}')"></button>`;
    return `<div class="pc-rich-toolbar" role="toolbar" aria-label="Text formatting">${btn('bold', '<b>B</b>', 'Bold')}${btn('italic', '<i>I</i>', 'Italic')}${btn('underline', '<u>U</u>', 'Underline')}
      <span class="pc-swatches" aria-label="Font colour"><span class="pc-sw-cap">Colour</span>${swatch('', '#172b4d', 'Normal (black)')}${Object.entries(NOTE_COLOURS).map(([k, h]) => swatch(k, h, k.charAt(0).toUpperCase() + k.slice(1))).join('')}</span></div>`;
  }
  function richEditor() {return global.document.getElementById('pc-notes-rich');}
  function syncNotes() {
    const ed = richEditor(), store = global.document.querySelector('#pc-form textarea[name="notes"]');
    const V = global.VisitStomaReview;
    if (!ed || !store) return;
    store.value = V && V.htmlToMarkers ? V.htmlToMarkers(ed) : (ed.innerText || '');
    toolbarState();
    if (editor && editor.ask) {underline();editor.ask.soon();}
  }
  /* 2027: a complication word in the subject or the text is underlined and asked about under it
     ("Is this a complication?"); the answer goes to the patient's profile when the record is saved.
     An update keeps the subject of its issue, so only its own text is read. */
  function underline() {const V = global.VisitStomaReview, ed = richEditor();if (V && V.underline && ed) V.underline('pc-complication', [ed]);}
  function askComplications(answers) {
    const form = global.document.getElementById('pc-form'), host = global.document.getElementById('pc-cf');
    if (!editor || !form || !host || typeof global.askAboutComplications !== 'function') return;
    const own = !editor.parentId, subject = form.elements.namedItem('subject'), notes = form.elements.namedItem('notes');
    editor.ask = global.askAboutComplications({host, patient: state.patient, later: 'when you save this record', answers,
      text: () => (own ? subject.value + '\n' : '') + notes.value});
    if (!editor.ask) return;
    if (own) subject.addEventListener('input', editor.ask.soon);
    underline();
  }
  function toolbarState() {
    const doc = global.document;
    ['bold', 'italic', 'underline'].forEach(cmd => {
      const b = doc.querySelector('.pc-rich-toolbar [data-pc-cmd="' + cmd + '"]');
      let on = false;try {on = doc.queryCommandState(cmd);} catch (_) {}
      if (b) b.classList.toggle('is-active', !!on);
    });
  }
  function format(cmd) {
    const ed = richEditor();if (!ed) return;
    ed.focus();
    // Tags (<b>, <i>, <u>), not CSS spans: they are what the marker store reads.
    try {global.document.execCommand('styleWithCSS', false, false);} catch (_) {}
    try {global.document.execCommand(cmd);} catch (_) {}
    syncNotes();
  }
  // Pasted text arrives plain, so formatting from an email cannot sneak in
  // unseen; format it here with the buttons.
  function pastePlain(e) {
    const text = e.clipboardData && e.clipboardData.getData('text/plain');
    if (text == null) return;
    e.preventDefault();
    try {global.document.execCommand('insertText', false, text);} catch (_) {}
    syncNotes();
  }
  function colour(key) {
    const ed = richEditor();if (!ed) return;
    ed.focus();
    try {global.document.execCommand('styleWithCSS', false, false);} catch (_) {}
    try {global.document.execCommand('foreColor', false, NOTE_COLOURS[key] || '#172b4d');} catch (_) {}
    syncNotes();
  }
  function formValues() {
    const form = global.document.getElementById('pc-form');
    // Auto-correct and Proofread edit the editor directly: read it every time.
    if (form && richEditor()) {const V = global.VisitStomaReview, store = form.elements.namedItem('notes');if (store && V && V.htmlToMarkers) store.value = V.htmlToMarkers(richEditor());}
    return form ? Object.fromEntries(fields.map(f => [f, f === 'reminder_enabled' ? form.elements.namedItem(f).checked : String(form.elements.namedItem(f)?.value || '').trim()])) : null;
  }
  function guard() {
    if (!editor) return true;
    if (editor.saving) return false;
    const values = formValues();
    const answered = !!editor.ask && global.ComplicationFlow.any(editor.ask.a);
    return !values || JSON.stringify(values) === editor.baseline && !answered || global.confirm('Discard the changes to this communication record?');
  }
  function syncReminder() {
    const form = global.document.getElementById('pc-form');
    if (!form || !editor) return;
    const check = form.elements.namedItem('reminder_enabled'), done = form.elements.namedItem('status').value === 'Completed';
    if (done) check.checked = false;
    check.disabled = done || editor.correction;
    ['followup_action', 'followup_date'].forEach(name => { const el = form.elements.namedItem(name); el.disabled = editor.correction || !check.checked; el.required = check.checked; });
  }
  function open(kind, recordId, parentId, answers) {
    if (!kinds[kind] || !state.patientId || state.error || editor && !guard()) return;
    const record = recordId ? state.rows.find(r => r.id === recordId && r.kind === kind) : null;
    const issue = parentId ? state.rows.find(r => r.id === parentId && r.kind === kind && !r.parent_id) : record && record.parent_id ? state.rows.find(r => r.id === record.parent_id) : record;
    if (recordId && !record || parentId && (!issue || issue.status === 'Completed')) return;
    const meta = kinds[kind], patient = state.patient || {}, correction = !!(record && record.parent_id);
    const values = record ? snapshot(record) : {...Object.fromEntries(fields.map(f => [f, ''])), ...(issue ? snapshot(issue) : {}), ...localNow(), method: 'Telephone', direction: 'Outgoing', status: issue ? issue.status : 'Recorded', contact_name: issue ? issue.contact_name : kind === 'patient' ? [patient.first_name, patient.surname].filter(Boolean).join(' ') : '', notes: '', reminder_enabled: !!(issue && issue.reminder_enabled)};
    editor = {patientId: state.patientId, kind, recordId: record ? record.id : null, parentId: record ? record.parent_id || null : parentId || null, parentVersion: issue ? issue.version : null, correction, requestId: record ? record.id : global.crypto.randomUUID(), version: record ? record.version : 0, config: state.config, saving: false, baseline: ''};
    const mb = global.document.getElementById('mb');
    mb.className = 'mb mb-wide';
    mb.innerHTML = `<h2>${parentId ? 'Add update · ' : record ? 'Edit ' : ''}${meta.label}</h2><div class="msub"><strong>${esc([patient.first_name, patient.surname].filter(Boolean).join(' '))}</strong>${patient.id_card ? ' · ' + esc(patient.id_card) : ''}${record ? ' · V' + record.version : ''}</div>
      ${parentId || correction ? `<p class="pc-issue-context"><strong>Issue:</strong> ${esc(issue.subject)}</p>` : ''}
      <form id="pc-form" class="clr-form pc-form" onsubmit="PatientCommunications.save();return false;">
        <div class="row2"><label>Date<input type="date" name="communication_date" value="${esc(values.communication_date)}" required${!record && !parentId ? ' onchange="PatientCommunications.syncEpisodeChoice()"' : ''}></label><label>Time (Malta)<input type="time" name="communication_time" value="${esc(values.communication_time.slice(0, 5))}"></label></div>
        <div class="row2"><label>Contact method<select name="method">${optionHTML(methods, values.method)}</select></label><input type="hidden" name="direction" value="${esc(values.direction)}"></div>
        <div class="row2"><label>${meta.contact}<input name="contact_name" value="${esc(values.contact_name)}" maxlength="200" required></label>${meta.service ? `<label>Community service / organisation<input name="service" value="${esc(values.service)}" placeholder="e.g. Community nursing, GP, care home" maxlength="200" required></label>` : '<input type="hidden" name="service" value="">'}</div>
        ${!record && !parentId ? `<fieldset class="pc-episode-choice" id="pc-episode-choice"${episodeChoiceHTML(values.communication_date) ? '' : ' hidden'}>${episodeChoiceHTML(values.communication_date)}</fieldset>` : ''}
        <label>Subject<input name="subject" value="${esc(values.subject)}" maxlength="200" required></label>
        <div class="pc-rich-field"><span class="pc-rich-label">Communication / advice / outcome</span>${richToolbarHTML()}
          <div class="pc-rich" id="pc-notes-rich" contenteditable="true" role="textbox" aria-multiline="true" aria-label="Communication / advice / outcome" spellcheck="true" data-placeholder="What was said, advised and agreed…" oninput="PatientCommunications.syncNotes()" onpaste="PatientCommunications.pastePlain(event)" onkeyup="PatientCommunications.toolbarState()" onmouseup="PatientCommunications.toolbarState()">${markersHTML(values.notes)}</div>
          <textarea name="notes" class="pc-notes-store" hidden maxlength="20000" aria-hidden="true" tabindex="-1">${esc(values.notes)}</textarea><div id="pc-cf"></div></div>
        ${typeof global.openCorrespondenceApplianceFor === 'function' ? `<fieldset class="pc-reminder-fields pc-appliance-fields"><legend>🩹 Appliance</legend><div id="pc-appliance-summary" class="pc-hint">No appliance recorded with this communication.</div><button type="button" class="psm-btn" onclick="PatientCommunications.pickAppliance()">🩹 Appliance: keep or change</button> <button type="button" class="psm-btn" id="pc-appliance-clear" style="display:none" onclick="PatientCommunications.clearAppliance()">Undo this choice</button></fieldset>` : ''}
        <label>Issue status<select name="status" onchange="PatientCommunications.syncReminder()"${correction ? ' disabled' : ''}>${optionHTML(statuses, values.status, statusLabel)}</select></label>
        <fieldset class="pc-reminder-fields"><legend>${icon('clock')} Reminder</legend><label class="pc-check"><input type="checkbox" name="reminder_enabled"${values.reminder_enabled ? ' checked' : ''} onchange="PatientCommunications.syncReminder()"> Set a reminder for this issue</label>
        <label>Action / reminder<textarea name="followup_action" rows="2" maxlength="2000" placeholder="What needs following up?">${esc(values.followup_action)}</textarea></label>
        <label>Reminder date<input type="date" name="followup_date" value="${esc(values.followup_date)}"></label>
        <p class="pc-hint">Due and overdue reminders appear in the clinic bell until the issue is resolved. Resolving keeps the history.</p></fieldset>
        ${record ? `<p class="pc-hint">Saving a correction adds a new version and keeps the previous wording.${correction ? ' Change the current status or reminder from Edit issue / reminder.' : ''}</p>` : '<p class="pc-hint">This is a communication issue; saving does not open an inpatient admission.</p>'}
        <div id="pc-form-error" class="pc-error" role="alert" aria-live="polite"></div>
        <div class="mact"><button type="button" class="btn-cancel" onclick="PatientCommunications.cancel()">Cancel</button><button type="submit" class="btn-save" id="pc-save">${record ? 'Save new version' : parentId ? 'Save update' : 'Save record'}</button></div>
      </form>`;
    syncReminder();
    applianceSummary();
    editor.baseline = JSON.stringify(formValues());
    state.config.setGuard(guard);
    state.config.openModal();
    askComplications(answers);
  }
  /* The appliance chosen inside the form: the wizard takes over the window,
     then the form comes back exactly as it was, with the choice shown. It is
     saved with the communication (linked to its issue). */
  function applianceSummary() {
    const box = global.document.getElementById('pc-appliance-summary'), clear = global.document.getElementById('pc-appliance-clear');
    if (!box || !editor) return;
    const rows = editor.appliance || [];
    const issueId = editor.parentId || editor.recordId;
    const already = issueId && typeof global.correspondenceApplianceText === 'function' ? global.correspondenceApplianceText(issueId) : '';
    box.textContent = rows.length ? rows.map(r => (r.short || r.code || r.stoma_type || 'Stoma') + ': ' + [...(r.appliances || []), ...(r.accessories || [])].filter(n => n && n !== 'None').join(', ') + (r.kept ? ' (kept the same)' : ' (changed)')).join('; ') + ' — saved when you save this communication' + (already ? ' (replaces today\'s entry for the same stoma).' : '.') + (already ? ' Already recorded: ' + already + '.' : '')
      : already ? 'Already recorded: ' + already + '. Press the button to correct it.' : 'No appliance recorded with this communication.';
    if (clear) clear.style.display = rows.length ? '' : 'none';
  }
  function restoreForm(stash) {
    open(stash.kind, stash.recordId, stash.recordId ? null : stash.parentId, stash.answers);
    const form = global.document.getElementById('pc-form');if (!form || !editor) return;
    fields.forEach(f => {const el = form.elements.namedItem(f);if (!el) return;if (f === 'reminder_enabled') el.checked = !!stash.values[f];else el.value = stash.values[f] == null ? '' : stash.values[f];});
    {const ed = richEditor();if (ed) ed.innerHTML = markersHTML(stash.values.notes || '');}
    if (stash.episodeMode) {const r = form.querySelector('input[name="episode_mode"][value="' + stash.episodeMode + '"]');if (r) r.checked = true;}
    syncReminder();
    editor.baseline = stash.baseline;editor.requestId = stash.requestId;editor.appliance = stash.appliance || [];
    applianceSummary();
    if (editor.ask) {underline();editor.ask.ask();}
  }
  function pickAppliance() {
    const form = global.document.getElementById('pc-form');if (!editor || editor.saving || !form) return;
    const stash = {kind: editor.kind, recordId: editor.recordId, parentId: editor.parentId, values: formValues(), baseline: editor.baseline, requestId: editor.requestId,
      appliance: editor.appliance || [], answers: editor.ask ? editor.ask.a : null, episodeMode: form.querySelector('input[name="episode_mode"]:checked')?.value || ''};
    const config = editor.config;editor = null;config.setGuard(null);
    global.openCorrespondenceApplianceFor({onDone: rows => {stash.appliance = rows;restoreForm(stash);}, onBack: () => restoreForm(stash)});
  }
  function clearAppliance() {if (editor) {editor.appliance = [];applianceSummary();}}
  function cancel() {
    if (!guard()) return;
    const config = editor && editor.config;
    editor = null;
    if (config) {config.setGuard(null); config.closeModal();}
  }
  function accept(data, patientId, kind) {
    if (!data || !data.id || String(data.patient_id) !== patientId || data.kind !== kind) throw new Error('The saved record could not be confirmed. Please try again.');
    if (state.patientId !== patientId) return;
    const {issue, ...record} = data;
    if (issue && (String(issue.patient_id) !== patientId || issue.kind !== kind || issue.id !== record.parent_id || issue.parent_id)) throw new Error('The saved issue could not be confirmed. Please try again.');
    const incoming = issue ? [record, issue] : [record];
    state.rows = sorted([...incoming, ...state.rows.filter(r => !incoming.some(v => v.id === r.id))]);
    state.actionError = '';
    expanded.add(record.parent_id || record.id);
  }
  function afterSaved(config) {
    config.onChange();
    const panel=global.document.getElementById('pd-communications');if(panel)panel.innerHTML=actionsHTML()+historyHTML();
    if (config.onSaved) Promise.resolve(config.onSaved()).catch(() => {});
  }
  async function save() {
    const current = editor, form = global.document.getElementById('pc-form');
    if (!current || current.saving || !form || !form.reportValidity()) return;
    const payload = formValues();
    const errorHost = global.document.getElementById('pc-form-error');
    if (!payload.contact_name || !payload.subject || !payload.notes || current.kind === 'community' && !payload.service) {
      errorHost.textContent = 'Please complete the contact, subject, notes and community service where shown.';return;
    }
    if (payload.followup_date && payload.followup_date < payload.communication_date && !current.correction) {
      errorHost.textContent = 'The reminder / follow-up date cannot be before the communication date.';return;
    }
    if (payload.reminder_enabled && (!payload.followup_date || !payload.followup_action)) {
      errorHost.textContent = 'Enter a reminder action and date, or untick Set a reminder.';return;
    }
    payload.parent_id = current.parentId || '';
    if (current.parentId && !current.recordId) payload.parent_version = current.parentVersion;
    current.saving = true;
    errorHost.textContent = '';
    const buttons = [...form.querySelectorAll('button')];buttons.forEach(b => b.disabled = true);
    global.document.getElementById('pc-save').textContent = 'Saving…';
    try {
      const separate = !current.recordId && !current.parentId && form.querySelector('input[name="episode_mode"]:checked')?.value === 'separate';
      const {data, error} = await current.config.db.rpc('save_patient_communication', {p_patient_id: current.patientId, p_record_id: current.requestId, p_expected_version: current.version, p_kind: current.kind, p_payload: payload});
      if (error) throw error;
      accept(data, current.patientId, current.kind);
      if (separate && data && data.id) {
        const r = await saveEpisodeChoice(data.id, true);
        if (r.error) state.actionError = 'Saved, but it could not be made an episode of its own: ' + r.error;
      }
      try {if (global.EpisodeCodes) await global.EpisodeCodes.load(current.patientId, {force: true});} catch (_) {}
      let applianceSaved = false;
      if (current.appliance && current.appliance.length && data && data.id && typeof global.saveCorrespondenceApplianceRows === 'function') {
        const issueId = data.parent_id || data.id, issueRow = state.rows.find(r => r.id === issueId) || data;
        const r = await global.saveCorrespondenceApplianceRows({patientId: current.patientId, communicationId: issueId, code: codeOf(issueRow) || '', subject: issueRow.subject || ''}, current.appliance);
        if (r && r.error) state.actionError = 'Saved, but the appliance could not be saved: ' + (r.error.message || r.error);else applianceSaved = true;
      }
      if (current.ask && data && data.id) await global.keepComplicationAnswers('The communication', current.patientId, global.ComplicationFlow.change(current.ask.a),
        {date: payload.communication_date, source: 'Communication', ref: {kind: 'communication', id: data.id}});
      if (state.patientId === current.patientId) afterSaved(current.config);
      current.config.setGuard(null);editor = null;current.config.closeModal();
      if (applianceSaved && typeof global.refreshAfterCorrespondenceAppliance === 'function') global.refreshAfterCorrespondenceAppliance(current.patientId);
    } catch (error) {
      if (error.code === '40001' && state.patientId === current.patientId) {
        await load(current.patientId, current.config);
        if (state.patientId === current.patientId) current.config.onChange();
      }
      if (editor === current) {
        errorHost.textContent = error.message || 'The record could not be saved. Your wording is still here.';
        buttons.forEach(b => b.disabled = false);
        global.document.getElementById('pc-save').textContent = current.recordId ? 'Save new version' : current.parentId ? 'Save update' : 'Save record';
      }
    } finally {current.saving = false;}
  }
  async function setResolved(id, done) {
    const issue = roots().find(r => r.id === id);
    if (!issue || busy.has(id) || editor || !global.confirm(done ? 'Close this correspondence and clear its reminder? Everything in it is kept and it can be reopened.' : 'Reopen this correspondence? Set a new reminder if follow-up is needed.')) return false;
    const {patientId, config} = state;
    busy.add(id);state.actionError = '';config.onChange();
    try {
      const payload = {...snapshot(issue), status: done ? 'Completed' : 'Recorded', reminder_enabled: false, parent_id: ''};
      const {data, error} = await config.db.rpc('save_patient_communication', {p_patient_id: patientId, p_record_id: id, p_expected_version: issue.version, p_kind: issue.kind, p_payload: payload});
      if (error) throw error;
      accept(data, patientId, issue.kind);
      if (state.patientId === patientId) afterSaved(config);
      return true;
    } catch (error) {
      if (error.code === '40001' && state.patientId === patientId) await load(patientId, config);
      if (state.patientId === patientId) state.actionError = error.message || 'The correspondence status could not be saved. Please try again.';
      return false;
    } finally {busy.delete(id);if (state.patientId === patientId) config.onChange();}
  }
  async function loadReminders(config) {
    try {
      const result = await config.fetchRows(() => config.db.from('patient_communications')
        .select('id,patient_id,kind,subject,followup_action,followup_date,status,reminder_enabled,parent_id,patient:patients(first_name,surname,id_card)')
        .is('parent_id', null).eq('reminder_enabled', true).neq('status', 'Completed').lte('followup_date', config.today).order('followup_date', {ascending: true}));
      if (result.error) throw result.error;
      return {items: (result.rows || []).filter(r => kinds[r.kind] && isActiveReminder(r) && r.followup_date <= config.today), error: null};
    } catch (error) {return {items: [], error};}
  }
  function remindersHTML(result, kind) {
    if (result.error) return '<div class="rem-empty pc-error" role="alert">Communication reminders could not be checked. Reopen the bell to retry.</div>';
    const rows = (result.items || []).filter(r => !kind || r.kind === kind);
    return rows.length ? rows.map(r => `<div class="rem-row clinical-reminder-row pc-bell-reminder"><div class="clinical-reminder-copy"><div class="clinical-reminder-heading">${esc([r.patient?.first_name, r.patient?.surname].filter(Boolean).join(' ') || 'Patient')} · ${esc(r.patient?.id_card)}</div><div class="clinical-reminder-meta">${esc(kinds[r.kind].label)} · ${esc(r.followup_date < (result.today || localNow().communication_date) ? 'Overdue' : 'Due today')} · ${esc(date(r.followup_date))}</div><strong>${esc(r.subject)}</strong><div class="pc-notes">${esc(r.followup_action)}</div></div><div class="clinical-reminder-actions"><button type="button" class="ncb-btn" onclick="openCommunicationReminder('${esc(r.patient_id)}','${esc(r.id)}')">Open issue</button></div></div>`).join('') : '<div class="rem-empty">No due communication reminders.</div>';
  }
  global.PatientCommunications = {historyRows:()=>state.rows.map(r=>({...r})),admissionAt,saveEpisodeChoice,setEpisodeMode,syncEpisodeChoice,startNew,remindOpen,addToOpen,closeOpen,newAnyway,cancelNew,load, retry, actionsHTML, historyHTML, openDoctors, open, cancel, save, syncReminder, setResolved, pickAppliance, clearAppliance, focus, format, colour, syncNotes, toolbarState, pastePlain, toggleIssue, sectionToggle, loadReminders, remindersHTML};
})(window);
