/* ───────────────────────────────────────────────────────────────────────────
   Which version of the Stoma Roster a user prefers: the current one (default
   for everyone) or the private Stoma Roster 2027 preview.

   Only Jason's account — checked by its Supabase user id, verified with the
   server, never by the name shown — can use the 2027 preview. Every other
   nurse always gets the current version; nothing here changes their screen.

   The preference (and the 2027 dashboard layout) is kept per account:
   - on this device, in localStorage under the user id;
   - on the account itself (Supabase user_metadata.sr2027), so it follows the
     user to another computer. Supabase merges metadata keys, so the nurse's
     full_name and anything else already there is left untouched.
   No clinical data is stored here.
   ─────────────────────────────────────────────────────────────────────────── */
window.RosterVersion=(()=>{
  'use strict';
  // Kill switch: set to false (and publish) to turn the preview off for
  // everyone at once — the switch button disappears, nobody is redirected and
  // the 2027 page sends anyone back to the current version. Nothing else changes.
  const ENABLED=true;
  const JASON_ID='dd084e24-e851-4243-883d-f6404299585c';
  const PAGE_2027='prototypes/workspace-2027.html';
  const key=uid=>'sr2027-pref:'+uid;
  const isAllowed=user=>ENABLED&&!!user&&user.id===JASON_ID;
  function clean(v){
    if(!v||typeof v!=='object'||Array.isArray(v))return {};
    const out={};
    if(v.version==='2027'||v.version==='current')out.version=v.version;
    if(v.layout&&typeof v.layout==='object')out.layout=v.layout;
    // 2027 V2 layout designer (layout only; validated again by the designer).
    if(v.design&&typeof v.design==='object'&&!Array.isArray(v.design)){try{if(JSON.stringify(v.design).length<40000)out.design=v.design;}catch(e){}}
    if(Number.isFinite(v.at))out.at=v.at;
    return out;
  }
  function read(uid){
    if(!uid)return {};
    try{return clean(JSON.parse(localStorage.getItem(key(uid))||'null'));}catch(e){return {};}
  }
  function write(uid,patch){
    if(!uid)return {};
    const next=clean({...read(uid),...patch,at:Date.now()});
    try{localStorage.setItem(key(uid),JSON.stringify(next));}catch(e){}
    return next;
  }
  // The account's copy wins when it is newer (set on another computer).
  function fromAccount(user){
    if(!user)return {};
    const local=read(user.id),acc=clean(user.user_metadata&&user.user_metadata.sr2027);
    if(acc.at&&(!local.at||acc.at>local.at)){
      try{localStorage.setItem(key(user.id),JSON.stringify(acc));}catch(e){}
      return acc;
    }
    return local;
  }
  let timer=null,settle=null;
  // Copy this device's preference to the account (best effort, debounced; a
  // call replaced by a newer one settles as done — the newer one carries it).
  function toAccount(SB,uid,delay){
    clearTimeout(timer);
    if(settle){settle(true);settle=null;}
    return new Promise(resolve=>{
      settle=resolve;
      timer=setTimeout(async()=>{
        settle=null;
        try{const r=await SB.auth.updateUser({data:{sr2027:read(uid)}});resolve(!r||!r.error);}catch(e){resolve(false);}
      },delay==null?600:delay);
    });
  }
  // Testing mode: the account may use the preview AND chose it with the Profile
  // button. Features still being tested appear only then, in both versions;
  // "Return to the current version" turns it off. Everyone else never sees them.
  const testing=user=>isAllowed(user)&&fromAccount(user).version==='2027';
  return {ENABLED,JASON_ID,PAGE_2027,isAllowed,testing,read,write,fromAccount,toAccount};
})();
