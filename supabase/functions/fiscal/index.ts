// Only this Edge bundle communicates with SIGN DE. No request or provider body logging.
import { createClient } from 'npm:@supabase/supabase-js@2.120.0';
import postgres from 'npm:postgres@3.4.7';
import { service } from './sign.mjs';
import { FiscalError, fail, processData } from './process.mjs';

const env=(key:string)=>Deno.env.get(key);
const handle=service({env,fetcher:fetch});
const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store'};
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers});
let pool:ReturnType<typeof postgres>|undefined;

Deno.serve(async req=>{
  if(req.method==='OPTIONS') return new Response(null,{headers});
  if(req.method!=='POST') return reply({code:'INVALID_ACTION'},405);
  try{
    const authorization=req.headers.get('authorization')||'';
    const jwt=authorization.match(/^Bearer (\S+)$/i)?.[1];
    if(!jwt) return reply({code:'DENIED'},401);
    const sb=createClient(env('SUPABASE_URL')!,env('SUPABASE_ANON_KEY')!,{
      global:{headers:{Authorization:authorization}},auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}
    });
    const {data:{user},error}=await sb.auth.getUser(jwt);
    if(error || !user) return reply({code:'DENIED'},401);
    const b=await req.json();
    const company=b.company;
    // Private SQL entry points cannot be called via the public REST API. Set the
    // transaction-local caller role and verified identity before any application SQL.
    async function invoke(kind:'booking'|'manage',action:string,args:postgres.JSONValue){
      const url=env('SUPABASE_DB_URL');
      if(!url) fail('DATABASE_UNAVAILABLE');
      const sql=pool??=postgres(url!,{prepare:false,ssl:"require",max:2,idle_timeout:10,connect_timeout:5,onnotice:()=>{}});
      try{
        return await sql.begin(async tx=>{
          await tx`set local role authenticated`;
          await tx`select set_config('request.jwt.claims',${JSON.stringify({role:'authenticated',sub:user!.id})},true),
            set_config('request.jwt.claim.sub',${user!.id},true)`;
          const [row]=kind==='manage'
            ?await tx`select wp_edge.manage(${company},${action},${tx.json(args)}) as result`
            :await tx`select wp_edge.booking(${company},${action},${tx.json(args)}) as result`;
          const value=row.result;
          // Roll back an unsupported booking before committing a number or contacting the TSE.
          if(kind==='booking' && action==='begin' && value.op.state==='reserved' &&
            !processData(value.op,value.invoice).enabled) fail('VERSION_UNSUPPORTED');
          return value;
        });
      }catch(e){
        if(e instanceof FiscalError) throw e;
        const message=e instanceof Error?e.message:'';
        if(['DENIED','CLIENT_UNKNOWN','REGISTER_CONFLICT','RESERVED','RETIRE_FIRST','TSS_NOT_INITIALIZED',
          'CONFIG_MISMATCH','UNKNOWN_OPERATION','INVALID_STATE','REASON_REQUIRED'].includes(message)) fail(message);
        if(kind==='booking' && action==='begin' && e instanceof postgres.PostgresError &&
          ['23505','23514','P0001','22003','22P02'].includes(e.code)) fail('RESERVATION_REFUSED');
        fail('DATABASE_UNAVAILABLE');
      }
    }
    const result=await handle(b,{
      allowed:async(area:string)=>{
        const {data,error}=await sb.rpc('wp_staff_can',{p_company:company,p_area:area});
        return !error && data===true;
      },
      config:async()=>{
        const {data,error}=await sb.from('fiscal_config').select('*').eq('company_id',company).neq('state','DISABLED').maybeSingle();
        if(error) fail(['42P01','PGRST205'].includes(error.code)?'MIGRATION_MISSING':'DATABASE_UNAVAILABLE');
        return data;
      },
      clients:async(tss:string)=>{
        const {data,error}=await sb.from('fiscal_clients').select('*').eq('company_id',company).eq('tss_id',tss).neq('state','DEREGISTERED');
        if(error) fail('DATABASE_UNAVAILABLE');
        return data;
      },
      manage:(action:string,p:postgres.JSONValue)=>invoke('manage',action,p),
      book:(action:string,p:postgres.JSONValue)=>invoke('booking',action,p)
    });
    return reply(result);
  }catch(e){
    const code=e instanceof FiscalError?e.message:'FISCAL_UNAVAILABLE';
    return reply({code},code==='DENIED'?403:400);
  }
});
