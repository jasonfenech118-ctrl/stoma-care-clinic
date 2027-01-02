/* ───────────────────────────────────────────────────────────────────────────
   Which version of the Stoma Roster a user prefers: the current one (default
   for everyone) or the private Stoma Roster 2027 preview.

   Until the launch (LAUNCH_AT) only Jason's account — checked by its Supabase
   user id, verified with the server, never by the name shown — and Jacqueline
   Sammut's (her verified sign-in email) can use the 2027 preview; every other nurse gets the current version. From the launch,
   2027 opens for everyone. Features still being tested stay Jason's only.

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
  // The old version (2026) is closed: from the launch, an address of its own (?stay=1, an old bookmark) opens 2027
  // too. Its pages stay in index.html because 2027 shows them inside. Emergency: false (and publish) lets it open again.
  const OLD_CLOSED=true;
  const JASON_ID='dd084e24-e851-4243-883d-f6404299585c';
  const PAGE_2027='prototypes/workspace-2027.html';
  // Launch for every nurse: 1 January 2027 at 00:01 Malta time (CET, UTC+1),
  // i.e. 31 December 2026 23:01 UTC. Before then only Jason can use 2027.
  // From then on 2027 is the official version: signing in always opens it,
  // for everyone, and "Return to the current version" is no longer offered.
  // Uses this device's clock. To postpone, change the date and publish.
  const LAUNCH_AT=Date.UTC(2026,11,31,23,1,0);
  const launched=now=>ENABLED&&(now==null?Date.now():now)>=LAUNCH_AT;
  const oldClosed=()=>OLD_CLOSED&&launched();
  const key=uid=>'sr2027-pref:'+uid;
  // Jason's own account (server-verified id): the preview before launch, the
  // layout designer and the features still being tested.
  const isOwner=user=>ENABLED&&!!user&&user.id===JASON_ID;
  // The 2027 preview before launch, as asked by Jason: his account and Jacqueline
  // Sammut's. She is recognised by her sign-in email exactly as the server returns
  // it (auth.getUser), never by the name shown. Preview only — the testing,
  // research, designer and Connect features stay Jason's (isOwner).
  // Recognised by her account id (below; her sign-in email is jacklyn.sammut@gov.mt),
  // a jacqueline.sammut / jacquelinesammut …@gov.mt email, or the
  // clinic_admin flag set on her account in Supabase (sql/add-clinic-admin-flag.sql)
  // — app_metadata, which only the database owner can change.
  // Her account (Supabase auth.users, checked by Jason on 21 Dec 2026): id and sign-in email.
  const JACKIE_ID='4f68b25f-a34d-4b29-9fbf-558a017ba36f';
  const isJackieEmail=e=>{e=String(e||'').trim().toLowerCase();return e==='jacklyn.sammut@gov.mt'||/^jacqueline\.?sammut[^@]*@gov\.mt$/.test(e);};
  // clinic_2027: a staff member added by Jason on the Staff access page starts in 2027 at once (app_metadata too).
  const starts2027=user=>!!(user.app_metadata&&user.app_metadata.clinic_2027===true);
  const isPreviewer=user=>ENABLED&&!!user&&(isOwner(user)||user.id===JACKIE_ID||isJackieEmail(user.email)||!!(user.app_metadata&&user.app_metadata.clinic_admin===true)||starts2027(user));
  // May use 2027 at all: the preview accounts, or anyone once it has launched.
  const isAllowed=user=>!!user&&(isPreviewer(user)||launched());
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
  // Should signing in open 2027? Before launch: only Jason, when he chose it.
  // From the launch 2027 is the official version: always, for everyone, and
  // the "Return to the current version" button is removed.
  function prefers2027(user){
    if(!isAllowed(user))return false;
    if(launched())return true;
    const chosen=fromAccount(user).version;
    return chosen?chosen==='2027':starts2027(user);
  }
  const testing=user=>isOwner(user)&&prefers2027(user);
  return {ENABLED,JASON_ID,PAGE_2027,LAUNCH_AT,launched,oldClosed,isOwner,isPreviewer,isAllowed,prefers2027,testing,read,write,fromAccount,toAccount};
})();
