/* Google Drive browser-only connection for the private clinical atlas.
   No access/refresh tokens in storage. Only the exact atlas file is fetched.
   Google Drive enforces actual file permission independently of the app UI. */
window.StomaDriveReader=(()=>{
  'use strict';
  const scope='https://www.googleapis.com/auth/drive.file';
  const bookId='1b8GzoC21pKmE7aXpGJDoH7vfnKW9O_KV';
  const configKey='stoma-library-google-public-config-v1';
  let token='',expires=0,epoch=0,loading=null,activePicker=null,activeFetch=null,pendingAuth=null,pendingPick=null;
  function valid(c){return !!(c&&/^[0-9]+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(c.clientId||'')&&/^AIza[A-Za-z0-9_-]{20,}$/.test(c.apiKey||'')&&/^\d{6,20}$/.test(c.projectNumber||''));}
  function config(){const deployed=window.StomaDriveConfig;if(valid(deployed))return deployed;try{const c=JSON.parse(localStorage.getItem(configKey)||'null');if(valid(c))return c;}catch(_){}return null;}
  function saveConfig(c){if(!valid(c))throw Error('Enter the web OAuth client ID, browser API key and numeric project number.');wipe();localStorage.setItem(configKey,JSON.stringify({clientId:c.clientId,apiKey:c.apiKey,projectNumber:c.projectNumber}));}
  function clearConfig(){wipe();localStorage.removeItem(configKey);}
  function wipe(){epoch++;token='';expires=0;if(activeFetch)activeFetch.abort();activeFetch=null;if(activePicker){try{activePicker.setVisible(false);}catch(_){}activePicker=null;}if(pendingAuth){pendingAuth(Error('Google connection closed.'));pendingAuth=null;}if(pendingPick){pendingPick(Error('Google connection closed.'));pendingPick=null;}}
  function script(src,ready){if(ready())return Promise.resolve();return new Promise((resolve,reject)=>{
    const s=document.createElement('script');s.src=src;s.async=true;s.referrerPolicy='strict-origin-when-cross-origin';
    const timer=setTimeout(()=>{s.remove();reject(Error('Google services did not load. Check network access.'));},20000);
    s.onload=()=>{clearTimeout(timer);ready()?resolve():reject(Error('Google service unavailable.'));};
    s.onerror=()=>{clearTimeout(timer);s.remove();reject(Error('Google services blocked or offline.'));};document.head.append(s);
  });}
  function prepare(){if(loading)return loading;loading=Promise.all([
    script('https://accounts.google.com/gsi/client',()=>!!window.google?.accounts?.oauth2),
    script('https://apis.google.com/js/api.js',()=>!!window.gapi?.load).then(()=>new Promise((resolve,reject)=>gapi.load('picker',{callback:resolve,onerror:()=>reject(Error('Google Picker failed to load.')),timeout:15000,ontimeout:()=>reject(Error('Google Picker timed out.'))})))
  ]).catch(e=>{loading=null;throw e;});return loading;}
  function hasToken(){return !!token&&Date.now()<expires-15000;}
  function authorize(c,force=false){
    if(!valid(c))return Promise.reject(Error('Google Drive setup is incomplete.'));
    if(!force&&hasToken())return Promise.resolve(token);
    if(pendingAuth)return Promise.reject(Error('Google authorization is already open.'));
    const my=epoch;return new Promise((resolve,reject)=>{
      const fail=e=>{if(pendingAuth===fail)pendingAuth=null;reject(e);};pendingAuth=fail;
      try{const client=google.accounts.oauth2.initTokenClient({client_id:c.clientId,scope,include_granted_scopes:false,
        callback:r=>{if(pendingAuth===fail)pendingAuth=null;if(my!==epoch)return reject(Error('Google connection closed.'));if(r.error||!r.access_token)return reject(Error('Google authorization was not granted.'));if(!google.accounts.oauth2.hasGrantedAllScopes(r,scope))return reject(Error('File access permission was not granted.'));token=r.access_token;expires=Date.now()+Number(r.expires_in||3600)*1000;resolve(token);},
        error_callback:()=>fail(Error('Google sign-in popup was closed or blocked. Allow popups and try again.'))});
        client.requestAccessToken({prompt:''});
      }catch(e){fail(e);}
    });
  }
  async function fetchBook(access){
    if(!access||access!==token||!hasToken())throw Error('Reconnect to Google Drive.');
    const my=epoch,controller=new AbortController();activeFetch=controller;
    const timeout=setTimeout(()=>controller.abort(),120000);
    try{
      const response=await fetch('https://www.googleapis.com/drive/v3/files/'+bookId+'?alt=media',{headers:{Authorization:'Bearer '+access},cache:'no-store',credentials:'omit',signal:controller.signal});
      if(my!==epoch)throw Error('Google connection closed.');
      if(response.status===401){token='';expires=0;throw Error('Google authorization expired. Reconnect to Drive.');}
      if(response.status===403||response.status===404){const e=Error('Select the atlas file in Google Drive to grant file access.');e.needsPicker=true;throw e;}
      if(!response.ok)throw Error('Google Drive could not load the book (HTTP '+response.status+').');
      const len=Number(response.headers.get('content-length')||0);if(len>80000000)throw Error('Book file is too large.');
      const blob=await response.blob();if(my!==epoch)throw Error('Google connection closed.');if(blob.size>80000000)throw Error('Book file is too large.');
      return blob;
    }finally{clearTimeout(timeout);if(activeFetch===controller)activeFetch=null;}
  }
  function pickBook(c,access){
    if(!hasToken()||access!==token)return Promise.reject(Error('Reconnect to Google Drive.'));
    if(pendingPick)return Promise.reject(Error('Google Picker is already open.'));
    const my=epoch;return new Promise((resolve,reject)=>{
      const fail=e=>{if(pendingPick===fail)pendingPick=null;reject(e);};pendingPick=fail;
      try{
        const view=new google.picker.DocsView(google.picker.ViewId.DOCS).setMode(google.picker.DocsViewMode.LIST).setQuery('Stoma_Library_Clinical_Atlas_Enhanced.reader.json');
        activePicker=new google.picker.PickerBuilder().addView(view).setAppId(c.projectNumber).setDeveloperKey(c.apiKey).setOAuthToken(access).setOrigin(location.origin).setTitle('Select the enhanced Stoma Library atlas').setCallback(data=>{
          if(my!==epoch)return fail(Error('Google connection closed.'));
          const action=data[google.picker.Response.ACTION];
          if(action===google.picker.Action.CANCEL){activePicker=null;return fail(Error('File selection cancelled.'));}
          if(action!==google.picker.Action.PICKED)return;
          activePicker=null;pendingPick=null;
          const selected=data[google.picker.Response.DOCUMENTS]?.[0]?.[google.picker.Document.ID];
          if(selected!==bookId)return reject(Error('Select the original enhanced Stoma Library reader file, not another document.'));
          resolve(selected);
        }).build();activePicker.setVisible(true);
      }catch(e){fail(e);}
    });
  }
  function disconnect(){const old=token;wipe();if(old&&window.google?.accounts?.oauth2)google.accounts.oauth2.revoke(old,()=>{});}
  return {config,valid,saveConfig,clearConfig,prepare,authorize,fetchBook,pickBook,hasToken,wipe,disconnect};
})();
