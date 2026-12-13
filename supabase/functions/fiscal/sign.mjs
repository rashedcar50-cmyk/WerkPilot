import {FiscalError,fail,processData} from './process.mjs';
const base='https://kassensichv-middleware.fiskaly.com/api/v2';
const adminActions=['create','deploy','pin','initialize','register','test','retire','disable'];
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const iso=t=>new Date(Number(t)*1000).toISOString();
const reason=b=>typeof b.reason==='string' && b.reason.trim() || fail('REASON_REQUIRED');
export function credentials(env,company){
  const tag=Array.from(new TextEncoder().encode(company),x=>x.toString(16).padStart(2,'0')).join('').toUpperCase();
  const pair=s=>[env('FISKALY_API_KEY'+s),env('FISKALY_API_SECRET'+s)];
  const override=pair('_'+tag);
  const keys=override.some(Boolean)?override:company===(env('FISKALY_COMPANY_ID')||'de')?pair(''):[];
  return keys.length===2 && keys.every(Boolean)?keys:null;
}
export function service({env,fetcher=fetch,now=Date.now}){
  const cache=new Map();
  async function request(path,method,body,token,timeout=5000,optional=false){
    try{
      const response=await fetcher(base+path,{method,signal:AbortSignal.timeout(timeout),redirect:'error',
        headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},
        body:body===undefined?undefined:JSON.stringify(body)});
      if(response.status===404 && optional) return null;
      if(response.status===404) fail(path.includes('/client/')?'CLIENT_UNKNOWN':path.includes('/tx/')?'TX_UNKNOWN':'TSS_NOT_INITIALIZED');
      // 429 and 5xx are transient. Retrying the identical request is safe; nothing is aborted on them.
      if(response.status===202 || response.status===429 || response.status>=500 || response.status===408) fail('PROVIDER_UNREACHABLE');
      if(!response.ok) fail(path.includes('/admin')?'ADMIN_REJECTED':'PROVIDER_REJECTED');
      return response.status===204?{}:await response.json();
    }catch(e){
      if(e instanceof FiscalError) throw e;
      fail('PROVIDER_UNREACHABLE');
    }
  }
  async function connect(company,keys,admin){
    let session=admin?null:cache.get(company);
    if(!session || session.expiry<=now()+5000){
      const auth=await request('/auth','POST',{api_key:keys[0],api_secret:keys[1]});
      session={token:auth.access_token,environment:auth.access_token_claims?.env,
        expiry:auth.access_token_expires_at*1000 || now()+1000*(auth.access_token_expires_in||0)};
      if(!session.token || !['TEST','LIVE'].includes(session.environment)) fail('ENVIRONMENT_UNKNOWN');
      if(!admin) cache.set(company,session);
    }
    return {environment:session.environment,call:(path,method='GET',body,ms,optional)=>
      request(path,method,body,session.token,ms,optional)};
  }
  return async function handle(b,db){
    const {company,action}=b;
    if(!company || typeof company!=='string' || !await db.allowed('cash')) fail('DENIED');
    const admin=adminActions.includes(action);
    if(admin && !await db.allowed('admin')) fail('DENIED');
    // During an outage neither auth nor a provider health call can be assumed to work.
    if(action==='outage'){
      if(!uuid.test(b.id)) fail('UNKNOWN_OPERATION');
      const cfg=await db.config();
      if(!cfg) fail('NOT_CONFIGURED');
      const {op}=await db.book('outage',{tss:cfg.tss_id,environment:cfg.environment,id:b.id,reason:reason(b)});
      if(op.state!=='reserved') fail('ALREADY_RESOLVED');
      return {state:'reserved',op,environment:cfg.environment};
    }
    const keys=credentials(env,company);
    if(!keys){
      if(action==='health') return {configured:false,code:'NOT_CONFIGURED'};
      fail('NOT_CONFIGURED');
    }
    const {environment,call}=await connect(company,keys,admin);
    // The production project sets FISCAL_REQUIRE_LIVE=1: a TEST key pair can then neither book nor set up anything.
    if(environment==='TEST' && env('FISCAL_REQUIRE_LIVE')==='1') fail('LIVE_REQUIRED');
    let cfg=await db.config();
    if(action==='create'){
      if(b.environment!==environment || !b.confirm) fail('CONFIRM_REQUIRED');
      cfg=await db.manage('allocate',{environment});
    }
    if(!cfg){
      if(action==='health') return {configured:true,environment,state:'MISSING',clients:[]};
      fail('TSS_NOT_INITIALIZED');
    }
    if(cfg.environment!==environment || !uuid.test(cfg.tss_id)) fail('ENVIRONMENT_MISMATCH');
    if(action!=='health' && action!=='create' && (b.tss!==cfg.tss_id || b.environment!==environment)) fail('ENVIRONMENT_MISMATCH');
    const tss=cfg.tss_id, path='/tss/'+tss;
    const api=(suffix='',method='GET',body,ms,optional)=>call(path+suffix,method,body,ms,optional);
    const manage=(a,p={})=>db.manage(a,{...p,tss,environment});
    const book=(a,p={})=>db.book(a,{...p,tss,environment});
    function verifyTss(t){
      if(!t || t._env!==environment || t._id!==tss || !t.serial_number ||
        (cfg.tss_serial && cfg.tss_serial!==t.serial_number)) fail('TSS_MISMATCH');
      return t;
    }
    const sync=t=>manage('sync',{state:verifyTss(t).state,serial:t.serial_number});
    async function authenticated(fn){
      if(typeof b.pin!=='string' || b.pin.length<6) fail('PIN_REQUIRED');
      await api('/admin/auth','POST',{admin_pin:b.pin});
      try{ return await fn(); }
      finally{ await api('/admin/logout','POST',{}).catch(()=>{}); }
    }
    if(action==='health'){
      const remote=cfg.state==='PENDING'?null:verifyTss(await api());
      const clients=await db.clients(tss);
      return {configured:true,environment,tss,state:remote?.state||cfg.state,stored:cfg.state,
        clients:clients.map(c=>({id:c.client_id,register:c.register_id,serial:c.client_serial,
          name:c.name,location:c.location,state:c.state,tested:!!c.test_receipt}))};
    }
    if(action==='create'){
      const t=verifyTss(await api('','GET',undefined,5000,true)||await api('','PUT',{}));
      await sync(t);
      // Sole exception to the public response allowlist: one-time display before deployment.
      if(t.state==='CREATED' && !t.admin_puk) fail('PUK_UNAVAILABLE');
      return {state:t.state,...(t.state==='CREATED'?{puk:t.admin_puk}:{})};
    }
    if(action==='deploy'){
      if(!b.confirm) fail('CONFIRM_REQUIRED');
      let t=verifyTss(await api());
      if(t.state==='CREATED') t=await api('','PATCH',{state:'UNINITIALIZED'},45000);
      await sync(t);
      return {state:t.state};
    }
    if(action==='pin'){
      if(typeof b.pin!=='string' || b.pin.length<6 || !b.puk) fail('PIN_REQUIRED');
      await api('/admin','PATCH',{admin_puk:b.puk,new_admin_pin:b.pin});
      return {pinSet:true};
    }
    if(action==='initialize' || action==='disable'){
      const disable=action==='disable';
      if(disable && !b.confirm) fail('CONFIRM_REQUIRED');
      if(disable) await manage('disable',{reason:reason(b)});
      const target=disable?'DISABLED':'INITIALIZED';
      let t=verifyTss(await api());
      if(t.state!==target){
        if(!disable && t.state!=='UNINITIALIZED') fail('TSS_NOT_INITIALIZED');
        t=await authenticated(()=>api('','PATCH',{state:target},30000));
      }
      if(t.state!==target) fail('TSS_NOT_INITIALIZED');
      await sync(t);
      return {state:t.state};
    }
    if(cfg.state!=='INITIALIZED') fail('TSS_NOT_INITIALIZED');
    if(action==='register' || action==='retire' || action==='test'){
      const register=b.register;
      if(typeof register!=='string' || !register.trim()) fail('CLIENT_UNKNOWN');
      let client;
      if(action==='register'){
        if(!/^[A-Za-z0-9 '()+,./:=?-]{1,70}$/.test(b.serial||'') || b.serial.trim()!==b.serial ||
          !b.name?.trim() || !b.location?.trim()) fail('REGISTER_INVALID');
        client=await manage('allocate_client',{register,serial:b.serial,name:b.name,location:b.location});
      }else client=(await db.clients(tss)).find(c=>c.register_id===register && c.client_id===b.client);
      if(!client || !uuid.test(client.client_id)) fail('CLIENT_UNKNOWN');
      const id=client.client_id, suffix='/client/'+id;
      if(action==='test'){
        if(environment!=='TEST' || client.state!=='REGISTERED') fail('TEST_ONLY');
        if(client.test_receipt) return {receipt:client.test_receipt};
        const op={id:client.test_id,amount:0,kind:'training'};
        const evidence=await runTx(op,client,null,'test');
        const receipt={registerId:register,registerSerial:client.client_serial,amount:0,type:'Training',tse:evidence};
        await manage('test',{register,client:id,receipt});
        return {receipt};
      }
      const retire=action==='retire';
      if(retire && !b.confirm) fail('CONFIRM_REQUIRED');
      if(retire) await manage('retire',{register,client:id,reason:reason(b)});
      const expected=retire?'DEREGISTERED':'REGISTERED';
      const remote=await authenticated(async()=>{
        const current=await api(suffix,'GET',undefined,5000,true);
        if(current?.state===expected) return current;
        if(retire) return api(suffix,'PATCH',{state:expected});
        return api(suffix,'PUT',{serial_number:client.client_serial});
      });
      if(remote._id!==id || remote._env!==environment || remote.tss_id!==tss ||
        remote.serial_number!==client.client_serial || remote.state!==expected) fail('CLIENT_UNKNOWN');
      await manage(retire?'retired':'registered',{register,client:id});
      return {state:expected};
    }

    async function runTx(op,client,invoice,mode){
      const id=client.client_id;
      if(!uuid.test(op.id) || !uuid.test(id) || client.tss_id!==tss) fail('CLIENT_UNKNOWN');
      const endpoint='/tx/'+op.id;
      const put=(revision,state,schema)=>api(endpoint+'?tx_revision='+revision,'PUT',
        {state,client_id:id,...(schema?{schema}:{})});
      function verify(tx){
        if(tx._id!==op.id || tx.tss_id!==tss || tx._env!==environment || tx.client_id!==id ||
          tx.tss_serial_number!==cfg.tss_serial || tx.client_serial_number!==client.client_serial) fail('TX_MISMATCH');
        return tx;
      }
      const cancel=!!op.cancellation_reason;
      const process=cancel?null:processData(op,invoice);
      if(!cancel && !process.enabled) fail('VERSION_UNSUPPORTED');
      let tx=await api(endpoint,'GET',undefined,5000,true);
      if(!tx){
        // A 404 is not proof of failure. Only an explicit retry can replay the
        // identical ACTIVE request. Never abort a number merely because GET failed.
        if(!['begin','test','reconcile','abort'].includes(mode)) fail('TX_UNKNOWN');
        tx=await put(1,'ACTIVE');
      }
      verify(tx);
      if(tx.state==='ACTIVE'){
        if(!cancel && (mode==='begin' || mode==='status')) return {state:'started'};
        if(Number(tx.latest_revision)!==1) fail('REVISION_CONFLICT');
        tx=verify(await put(2,cancel?'CANCELLED':'FINISHED',process?.schema));
      }
      if(tx.state==='CANCELLED'){
        if(!cancel) fail('CANCEL_REASON_REQUIRED');
        await book('abort',{id:op.id});
        return {state:'aborted'};
      }
      if(tx.state!=='FINISHED') fail('TX_UNKNOWN');
      const evidence=mapEvidence(tx,op,process||processData(op,invoice),invoice);
      if(mode==='test') return evidence;
      const receipt=await book('finish',{id:op.id,tse:evidence});
      return {state:'finished',receipt};
    }

    if(!['begin','status','reconcile','finish','abort'].includes(action)) fail('INVALID_ACTION');
    if(action==='begin' && String(b.args?.p_idempotency_key).startsWith('teiltool:') &&
      (environment!=='LIVE' || company!=='de' || b.args.p_kind!=='deposit' || b.args.p_invoice!=null ||
        !b.args.p_note?.startsWith('Forderungseingang Teiltool · '))) fail('SHOP_CASH_REFUSED');
    // A TEST signature is not tax evidence. A TEST booking must never settle a real invoice. Only a separate test
    // project sets FISCAL_ALLOW_TEST_INVOICES=1 so that its synthetic invoices can be settled.
    if(action==='begin' && environment==='TEST' && b.args?.p_invoice!=null && env('FISCAL_ALLOW_TEST_INVOICES')!=='1') fail('TEST_INVOICE_REFUSED');
    if(action!=='begin' && !uuid.test(b.id)) fail('UNKNOWN_OPERATION');
    const {op,client,invoice}=action==='begin'?await book('begin',{args:b.args}):
      await book(action==='abort'?'cancel_intent':'read',
        {id:b.id,...(action==='abort'?{reason:reason(b)}:{})});
    if(op.company_id!==company || client.tss_id!==tss) fail('DENIED');
    if(op.state==='finished') return {state:'finished',receipt:op.receipt};
    if(op.state==='aborted') return {state:'aborted'};
    return {...await runTx(op,client,invoice,action),op};
  };
}

function mapEvidence(tx,op,process,invoice){
  const sig=tx.signature, timeFormat=tx.log?.timestamp_format;
  if(![sig?.counter,sig?.value,sig?.public_key,sig?.algorithm,timeFormat,tx.number,tx.time_start,tx.time_end].every(Boolean))
    fail('INCOMPLETE_SIGNATURE');
  const signed=tx.schema?.standard_v1?.receipt;
  if(signed){
    const expected=process.schema.standard_v1.receipt;
    const amounts=(list,field)=>list.filter(v=>Number(v.amount)!==0)
      .map(v=>[v[field],Number(v.amount)]).sort();
    if(signed.receipt_type!==expected.receipt_type) fail('TX_MISMATCH');
    for(const [list,field] of [['amounts_per_vat_rate','vat_rate'],['amounts_per_payment_type','payment_type']]){
      if(JSON.stringify(amounts(signed[list]||[],field))!==JSON.stringify(amounts(expected[list],field))) fail('TX_MISMATCH');
    }
  }
  const qr=tx.qr_code_data;
  const fields=qr?.split(';');
  const processType=fields?.[2]||process.processType;
  const payload=fields?.[3]||process.processData;
  const md=invoice?.metadata, seller=md?.snapshot?.company||invoice?.seller;
  const document=seller?{seller:seller.name||seller.brand,address:seller.address,invoiceDate:invoice.date,
    total:invoice.total,net:invoice.net,vat:invoice.vat,discount:md?.discount,
    items:md?.lines?.map(l=>({name:l.name||l.desc,qty:l.qty,price:l.price,tax:l.tax??md.taxPercent}))}:undefined;
  return {provider:'fiskaly',document,state:'finished',environment:tx._env,processType,processData:payload,gv:process.gv,
    txId:tx._id,txNumber:tx.number,timeStart:tx.time_start,timeEnd:tx.time_end,start:iso(tx.time_start),finish:iso(tx.time_end),
    serial:tx.tss_serial_number,registerSerial:tx.client_serial_number,signature:sig.value,algorithm:sig.algorithm,
    publicKey:sig.public_key,counter:sig.counter,timeFormat,qrCodeData:qr,
    ...(op.outage_at?{outage:{at:op.outage_at,reason:op.outage_reason,completed:true}}:{})};
}
