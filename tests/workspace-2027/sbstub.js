// Synthetic, in-memory stand-in for supabase-js used ONLY by the automated
// browser tests. It holds made-up records (no patient data) and simulates the
// signed-in account, sign-out, an expired session and an account switch:
//   window.__AUTH = {user:{id,email,user_metadata}|null, expired:false, offline:false}
//   window.__authEmit(event, session)  — fire onAuthStateChange listeners
//   window.__SCHEMA = {table:[columns]}  — like the real database, refuse a read
//     that names a column the table does not have (listed in window.__refused)
(function(){
  const DB=window.__DB=window.__DB||{};
  const AUTH=window.__AUTH=window.__AUTH||{user:null};
  const tbl=n=>(DB[n]=DB[n]||[]);
  window.__queries=[];window.__refused=[];
  let uid=1;const newId=()=>'00000000-0000-4000-8000-'+String(uid++).padStart(12,'0');
  function builder(name){
    let op='select',payload=null,filters=[],single=false,maybe=false,lim=null,rng=null,orders=[],returning=false,onConflict=null;
    const known=window.__SCHEMA&&window.__SCHEMA[name];let unknown='';
    const check=k=>{const c=String(k).trim().replace(/^.*:/,'').split('->')[0];if(known&&!unknown&&c&&c!=='*'&&!known.includes(c))unknown=c;};
    const val=(r,k)=>r[k];
    const api={
      select(list){if(op!=='select')returning=true;String(list||'*').split(/,(?![^(]*\))/).filter(c=>!c.includes('(')).forEach(check);return api;},
      insert(p){op='insert';payload=p;return api;},update(p){op='update';payload=p;return api;},
      upsert(p,o){op='upsert';payload=p;onConflict=o&&o.onConflict;return api;},delete(){op='delete';return api;},
      eq(k,v){filters.push(r=>{const a=val(r,k);return (a!==null&&typeof a==="object"?JSON.stringify(a):String(a))===(v!==null&&typeof v==="object"?JSON.stringify(v):String(v));});return api;},
      neq(k,v){filters.push(r=>String(val(r,k))!==String(v));return api;},
      in(k,vs){const s=new Set((vs||[]).map(String));filters.push(r=>s.has(String(val(r,k))));return api;},
      ilike(k,p){const re=new RegExp('^'+String(p).replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/%/g,'.*')+'$','i');filters.push(r=>re.test(String(val(r,k)??'')));return api;},
      like(k,p){return api.ilike(k,p);},
      gte(k,v){filters.push(r=>String(val(r,k)??'')>=String(v));return api;},lte(k,v){filters.push(r=>String(val(r,k)??'')<=String(v));return api;},
      gt(k,v){filters.push(r=>String(val(r,k)??'')>String(v));return api;},lt(k,v){filters.push(r=>String(val(r,k)??'')<String(v));return api;},
      is(k,v){filters.push(r=>(val(r,k)??null)===v);return api;},
      not(k,o,v){if(o==='is')filters.push(r=>(val(r,k)??null)!==v);return api;},
      or(){return api;},contains(){return api;},filter(){return api;},match(o){Object.entries(o).forEach(([k,v])=>api.eq(k,v));return api;},
      order(k,o){check(k);orders.push([k,!(o&&o.ascending===false)]);return api;},
      limit(n){lim=n;return api;},range(a,b){rng=[a,b];return api;},
      single(){single=true;return api;},maybeSingle(){maybe=true;return api;},
      abortSignal(){return api;},
      then(res,rej){return new Promise(r=>setTimeout(r,window.__DELAY||0)).then(run).then(res,rej);}
    };
    ['eq','neq','in','ilike','gte','lte','gt','lt','is','not'].forEach(f=>{const go=api[f];api[f]=(k,...a)=>{check(k);return go(k,...a);};});
    function run(){
      window.__queries.push({table:name,op});
      if(unknown){window.__refused.push(name+'.'+unknown);console.error('refused: column '+name+'.'+unknown+' does not exist');
        return {data:null,error:{code:'42703',message:'column '+name+'.'+unknown+' does not exist'}};}
      if(!AUTH.user)return {data:null,error:{message:'JWT expired',status:401}};
      // A table whose SQL was not run yet (tests only): window.__MISSING = {table: true}.
      if(window.__MISSING&&window.__MISSING[name])return {data:null,error:{code:'PGRST205',message:"Could not find the table 'public."+name+"' in the schema cache"}};
      // Simulated failures (tests only): window.__FAIL = {table: count of failures left}.
      if(window.__FAIL&&window.__FAIL[name]>0){window.__FAIL[name]--;return {data:null,error:{message:'Simulated network failure',status:503}};}
      let rows=tbl(name);
      if(op==='insert'||op==='upsert'){
        const arr=(Array.isArray(payload)?payload:[payload]).map(r=>({id:r.id||newId(),created_at:new Date().toISOString(),...r}));
        arr.forEach(r=>{const i=rows.findIndex(x=>String(x.id)===String(r.id));if(i>=0)rows[i]={...rows[i],...r};else rows.push(r);});
        const out=Array.isArray(payload)?arr:arr[0];
        return {data:returning?(single||maybe?arr[0]:arr):null,error:null};
      }
      let hit=rows.filter(r=>filters.every(f=>f(r)));
      if(op==='update'){hit.forEach(r=>Object.assign(r,payload));return {data:returning?hit:null,error:null};}
      if(op==='delete'){DB[name]=rows.filter(r=>!hit.includes(r));return {data:returning?hit:null,error:null};}
      hit=hit.slice();
      orders.slice().reverse().forEach(([k,asc])=>hit.sort((a,b)=>{const x=String(a[k]??''),y=String(b[k]??'');return asc?x.localeCompare(y):y.localeCompare(x);}));
      if(rng)hit=hit.slice(rng[0],rng[1]+1);if(lim!=null)hit=hit.slice(0,lim);
      hit=hit.map(r=>({...r}));
      if(single)return hit.length?{data:hit[0],error:null}:{data:null,error:{message:'not found',code:'PGRST116'}};
      if(maybe)return {data:hit[0]||null,error:null};
      return {data:hit,error:null,count:hit.length};
    }
    return api;
  }
  const listeners=[];
  window.__authEmit=(ev,s)=>listeners.slice().forEach(cb=>{try{cb(ev,s);}catch(e){}});
  const session=()=>AUTH.user&&!AUTH.expired?{user:AUTH.user,access_token:'test'}:null;
  const channel=()=>{const c={on(){return c;},subscribe(cb){try{cb&&cb('SUBSCRIBED');}catch(e){}return c;},send(){return Promise.resolve();},unsubscribe(){}};return c;};
  window.supabase={createClient(){return {
    from:builder,rpc:async(name,args)=>(window.__RPC&&window.__RPC[name])?window.__RPC[name](args,{tbl,newId}):({data:null,error:null}),channel,removeChannel(){},removeAllChannels(){},
    auth:{
      getSession:async()=>AUTH.locked&&AUTH.locked()?new Promise(()=>{}):({data:{session:session()},error:null}),
      getUser:async()=>{if(AUTH.hang||AUTH.locked&&AUTH.locked())return new Promise(()=>{});   // a request that never answers
        if(AUTH.offline)return {data:{user:null},error:{name:'AuthRetryableFetchError',message:'Failed to fetch',status:0}};
        if(!AUTH.user||AUTH.expired)return {data:{user:null},error:{name:'AuthApiError',message:'JWT expired',status:401}};return {data:{user:AUTH.user},error:null};},
      updateUser:async(ch)=>{if(!AUTH.user)return {data:{user:null},error:{message:'not signed in',status:401}};
        // A new password: kept in window.__PASSWORDS, or refused with the words in window.__PWREFUSE.
        if(ch&&ch.password){if(window.__PWREFUSE)return {data:{user:null},error:{message:window.__PWREFUSE}};(window.__PASSWORDS=window.__PASSWORDS||[]).push(ch);}
        if(window.__FAILMETA>0){window.__FAILMETA--;return {data:{user:null},error:{message:'Simulated network failure',status:503}};}
        if(ch&&ch.data)AUTH.user={...AUTH.user,user_metadata:{...(AUTH.user.user_metadata||{}),...ch.data}};try{sessionStorage.setItem('__testUser',JSON.stringify(AUTH.user));}catch(e){}window.__metaWrites=(window.__metaWrites||0)+1;return {data:{user:AUTH.user},error:null};},
      signOut:async()=>{AUTH.user=null;window.__authEmit('SIGNED_OUT',null);return {error:null};},
      onAuthStateChange(cb){listeners.push(cb);setTimeout(()=>cb('INITIAL_SESSION',session()),0);return {data:{subscription:{unsubscribe(){const i=listeners.indexOf(cb);if(i>=0)listeners.splice(i,1);}}}};},
      signInWithPassword:async()=>({data:{user:AUTH.user},error:null})},
    // In-memory files (window.__FILES['bucket/path'] = Blob); only what the tests need.
    storage:{from(b){const F=window.__FILES=window.__FILES||{};return {
      upload:async(p,blob)=>{F[b+'/'+p]=blob;return {data:{path:p},error:null};},
      download:async p=>F[b+'/'+p]?{data:F[b+'/'+p],error:null}:{data:null,error:{message:'not found'}},
      remove:async ps=>{(ps||[]).forEach(p=>delete F[b+'/'+p]);return {data:null,error:null};},
      getPublicUrl:()=>({data:{publicUrl:''}}),createSignedUrl:async()=>({data:{signedUrl:''}}),createSignedUrls:async ps=>({data:(ps||[]).map(p=>({path:p,signedUrl:''})),error:null})};}},
    functions:{invoke:async()=>({data:null,error:null})}
  };}};
})();
