/* Private Stoma Library. R2 public access must remain disabled.
No patient database access, token logging, or service-role key. */
const ORIGIN='https://jasonfenech118-ctrl.github.io';
const AUTH='https://gkixdimdmechujeqzfkl.supabase.co/auth/v1/user';
const OWNER='dd084e24-e851-4243-883d-f6404299585c';
const KEY='clinical-atlas.reader.json';
function reply(status,message,origin){return new Response(message,{status,headers:{
  'Content-Type':'text/plain; charset=utf-8','Cache-Control':'private, no-store',
  'X-Content-Type-Options':'nosniff','Vary':'Origin',
  ...(origin===ORIGIN?{'Access-Control-Allow-Origin':ORIGIN}:{})
}});}
export default {
  async fetch(request,env){
    const origin=request.headers.get('Origin');
    if(origin!==ORIGIN)return reply(403,'Forbidden',origin);
    if(new URL(request.url).pathname!=='/atlas')return reply(404,'Not found',origin);
    if(request.method==='OPTIONS'){
      if(request.headers.get('Access-Control-Request-Method')!=='GET')return reply(405,'Method not allowed',origin);
      return new Response(null,{status:204,headers:{'Access-Control-Allow-Origin':ORIGIN,
        'Access-Control-Allow-Methods':'GET, OPTIONS','Access-Control-Allow-Headers':'Authorization',
        'Cache-Control':'no-store','Vary':'Origin, Access-Control-Request-Method, Access-Control-Request-Headers'}});
    }
    if(request.method!=='GET')return reply(405,'Method not allowed',origin);
    const auth=request.headers.get('Authorization')||'';
    if(!/^Bearer [A-Za-z0-9._-]{20,8192}$/.test(auth))return reply(401,'Sign in to Stoma Roster',origin);
    if(!env.SUPABASE_PUBLIC_KEY||!env.ATLAS)return reply(503,'Library not configured',origin);
    let account;
    try{
      const response=await fetch(AUTH,{headers:{apikey:env.SUPABASE_PUBLIC_KEY,Authorization:auth},
        cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
      if(!response.ok)return reply(response.status===401||response.status===403?401:503,'Unable to verify sign-in',origin);
      account=await response.json();
    }catch(_){return reply(503,'Unable to verify sign-in',origin);}
    if(!account||account.id!==OWNER||account.is_anonymous===true)return reply(403,'Book access restricted',origin);
    try{
      const obj=await env.ATLAS.get(KEY);
      if(!obj)return reply(404,'Book has not been uploaded',origin);
      return new Response(obj.body,{headers:{'Content-Type':'application/json; charset=utf-8',
        'Content-Length':String(obj.size),'Cache-Control':'private, no-store',
        'X-Content-Type-Options':'nosniff','Access-Control-Allow-Origin':ORIGIN,'Vary':'Origin'}});
    }catch(_){return reply(503,'Library unavailable',origin);}
  }
};
