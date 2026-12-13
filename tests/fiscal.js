// All identities, credentials and evidence are ephemeral. No provider, database or network access.
const fs=require('fs'),path=require('path'),vm=require('vm'),{randomUUID:uuid}=require('node:crypto');
module.exports=async function(assert,root){
  const read=name=>fs.readFileSync(path.join(root,name),'utf8');
  const {service,credentials}=await import('../supabase/functions/fiscal/sign.mjs');
  const {processData}=await import('../supabase/functions/fiscal/process.mjs');
  const session={company:{id:'a'},user:{role:'manager'},page:'dashboard'};
  const w={session,WP:{},crypto:require('node:crypto').webcrypto,save:()=>true};
  w.window=w;
  for(const name of ['vendor/qrcode-1.4.4','cash','fiscal']) vm.runInNewContext(read('js/'+name+'.js'),w);
  const F=w.WP.Fiscal, C=w.WP.Cash;
  const rejected=async(fn,code)=>{try{await fn();return false;}catch(e){return !code||e.message===code || e.code===code;}};
  const secrets=new Map(), identities=new Map(), tokens=new Map(), tss=new Map(), requests=[];
  for(const [company,environment] of [['a','TEST'],['b','LIVE']]){
    const suffix=Buffer.from(company).toString('hex').toUpperCase(),id=uuid(),secret=uuid();
    secrets.set('FISKALY_API_KEY_'+suffix,id);
    secrets.set('FISKALY_API_SECRET_'+suffix,secret);
    identities.set(id,{company,environment,secret});
  }
  const env=k=>secrets.get(k);
  let now=0,stop='',authCount=0;
  const interrupt=point=>{ if(stop===point){ stop=''; throw Error('lost response'); } };
  const response=(data,status=200)=>Response.json(data,{status});
  // In-memory SIGN DE v2 HTTP peer. Mutations preceding interrupt() outlive the lost response.
  async function fetcher(url,opts){
    const u=new URL(url), parts=u.pathname.split('/').slice(3);
    const [,id,group,sub]=parts, body=JSON.parse(opts.body||'{}'), method=opts.method;
    requests.push({method,path:u.pathname,revision:u.searchParams.get('tx_revision')});
    if(parts[0]==='auth'){
      const principal=identities.get(body.api_key);
      if(!principal || principal.secret!==body.api_secret) return response({},403);
      const token=uuid(); tokens.set(token,principal); authCount++;
      return response({access_token:token,access_token_claims:{env:principal.environment},access_token_expires_in:20});
    }
    const principal=tokens.get(opts.headers.authorization.slice(7));
    if(!principal) return response({},401);
    if(!tss.has(id) && method==='PUT' && !group){
      tss.set(id,{owner:principal.company,clients:new Map(),txs:new Map(),t:{_env:principal.environment,
        _id:id,state:'CREATED',serial_number:uuid(),admin_puk:uuid()}});
      interrupt('create');
    }
    const item=tss.get(id);
    if(!item) return response({},404);
    if(item.owner!==principal.company) return response({},403);
    const {clients,txs,t}=item;
    if(!group){
      if(method==='PATCH'){
        if(body.state==='UNINITIALIZED') delete t.admin_puk;
        else if(!item.admin) return response({},403);
        t.state=body.state;
        interrupt(t.state);
      }
      return response(t);
    }
    if(group==='admin'){
      if(method==='PATCH'){
        if(!body.admin_puk || !body.new_admin_pin) return response({},403);
        item.pin=body.new_admin_pin;
      }else if(sub==='auth'){
        if(body.admin_pin!==item.pin) return response({},403);
        item.admin=true;
      }else item.admin=false;
      return response({});
    }
    if(group==='client'){
      if(!item.admin) return response({},403);
      if(method==='PUT'){
        clients.set(sub,{_id:sub,_env:t._env,tss_id:id,serial_number:body.serial_number,state:'REGISTERED'});
        interrupt('client');
      }
      if(method==='PATCH') clients.get(sub).state=body.state;
      return clients.has(sub)?response(clients.get(sub)):response({},404);
    }
    if(group!=='tx') return response({},400);
    if(method==='GET') return txs.has(sub)?response(txs.get(sub)):response({},404);
    const rev=Number(u.searchParams.get('tx_revision'));
    if(rev===1){
      if(body.schema || body.state!=='ACTIVE' || txs.has(sub)) return response({},409);
      const client=clients.get(body.client_id);
      txs.set(sub,{_id:sub,_env:t._env,tss_id:id,tss_serial_number:t.serial_number,client_id:client._id,
        client_serial_number:client.serial_number,state:'ACTIVE',time_start:1800000000,number:txs.size+1,latest_revision:1});
    }else{
      const tx=txs.get(sub);
      if(!tx || rev!==2 || tx.state!=='ACTIVE' || (body.state==='FINISHED' && !body.schema.standard_v1.receipt)) return response({},409);
      Object.assign(tx,{state:body.state,latest_revision:2,time_end:1800000001,log:{timestamp_format:'unixTime'},
        signature:{counter:tx.number,value:uuid(),algorithm:'ecdsa-plain-SHA256',public_key:uuid()},schema:body.schema});
    }
    interrupt(body.state);
    return response(txs.get(sub));
  }
  const handle=service({env,fetcher,now:()=>now});
  function workshop(company){
    const store={cfg:null,clients:[],ops:[],finishCount:0,admin:true,cash:true};
    const db={
      allowed:async area=>area==='admin'?store.admin:store.cash,
      config:async()=>store.cfg,clients:async()=>store.clients.filter(c=>c.state!=='DEREGISTERED'),
      async manage(action,p){
        if(action==='allocate') return store.cfg??={tss_id:uuid(),environment:p.environment,state:'PENDING'};
        if(action==='sync') return Object.assign(store.cfg,{state:p.state,tss_serial:p.serial});
        if(action==='disable'){ store.cfg.state='DISABLING';return; }
        let c=store.clients.find(c=>c.register_id===p.register && c.state!=='DEREGISTERED');
        if(action==='allocate_client' && !c){
          c={register_id:p.register,client_id:uuid(),client_serial:p.serial,state:'PENDING',test_id:uuid(),tss_id:p.tss};
          store.clients.push(c);
        }
        if(action==='registered') c.state='REGISTERED';
        if(action==='test') c.test_receipt=p.receipt;
        if(action==='retire') c.state='RETIRING';
        if(action==='retired') c.state='DEREGISTERED';
        return c;
      },
      async book(action,p){
        let op=store.ops.find(o=>p.id?o.id===p.id:o.key===p.args?.p_idempotency_key);
        if(action==='begin' && !op){
          op={id:uuid(),seq:store.ops.length+1,company_id:company,register_id:p.args.p_register,
            key:p.args.p_idempotency_key,amount:p.args.p_amount,kind:p.args.p_kind,state:'reserved',business_date:'2027-01-15'};
          store.ops.push(op);
        }
        if(!op) throw Error('UNKNOWN_OPERATION');
        if(action==='outage'){op.outage_at=new Date().toISOString();op.outage_reason=p.reason;}
        if(action==='cancel_intent') op.cancellation_reason=p.reason;
        if(action==='abort'){ op.state='aborted';return; }
        if(action==='finish'){
          interrupt('db');
          store.finishCount++;
          op.state='finished';
          op.receipt={operationId:op.id,seq:op.seq,companyId:company,registerId:op.register_id,amount:op.amount,tse:p.tse};
          return op.receipt;
        }
        return {op:{...op},client:store.clients.find(c=>c.register_id===op.register_id)};
      }
    };
    const call=(action,args={})=>handle({company,action,environment:store.cfg?.environment,tss:store.cfg?.tss_id,...args},db);
    return {store,call,db};
  }
  const a=workshop('a'),b=workshop('b'),z=workshop('unconfigured');
  assert(!(await z.call('health')).configured && !credentials(env,'other'),'D1: unconfigured company cannot borrow another pair');
  a.store.cash=false;
  assert(await rejected(()=>a.call('health'),'DENIED') && !authCount,'D1: staff check precedes provider');
  a.store.cash=true;
  const health=await a.call('health');
  await a.call('health');
  assert(health.environment==='TEST' && health.state==='MISSING' && authCount===1,'D1: key environment and token cache');
  now=21000; await a.call('health');
  assert(authCount===2,'D1: token expiry');
  a.store.admin=false;
  assert(await rejected(()=>a.call('create'),'DENIED'),'D3: no staff provisioning');
  a.store.admin=true;
  const pin=uuid();
  for(const [ws,environment] of [[a,'TEST'],[b,'LIVE']]){
    const {call,store}=ws;
    const setup={environment,confirm:true};
    if(ws===a){
      stop='create';
      assert(await rejected(()=>call('create',setup),'PROVIDER_UNREACHABLE'),'D3: lost TSS creation response');
    }
    const created=await call('create',setup);
    assert(created.puk && !JSON.stringify(await call('health')).includes(created.puk),'D3: PUK recovery during CREATED only');
    await call('deploy',{confirm:true});
    await call('pin',{pin,puk:created.puk});
    if(ws===a){
      stop='INITIALIZED';
      await rejected(()=>call('initialize',{pin}));
    }
    await call('initialize',{pin});
    const reg={register:'main',serial:uuid(),location:'Desk',name:'Register',pin};
    if(ws===a){stop='client'; await rejected(()=>call('register',reg));}
    await call('register',reg);
    const c=store.clients[0], args={register:'main',client:c.client_id};
    assert(store.cfg.state==='INITIALIZED' && c.state==='REGISTERED' && store.clients.length===1 &&
      !JSON.stringify(store).includes(pin),'D3: resumable initialization and client '+environment);
    if(ws===a){
      const test=await call('test',args);
      assert(test.receipt.tse.environment==='TEST' && (await call('test',args)).receipt.tse.txId===test.receipt.tse.txId,
        'D3: one TEST training transaction, repeat shows stored result');
    }else assert(await rejected(()=>call('test',args),'TEST_ONLY'),'D3: LIVE forbids training action');
  }
  assert(tss.size===2 && await rejected(()=>a.call('begin',{tss:b.store.cfg.tss_id}),'ENVIRONMENT_MISMATCH'),
    'D1: two workshops with separate TSS, no switching IDs');
  const start=()=>({args:{p_register:'main',p_kind:'deposit',p_amount:12,p_idempotency_key:uuid()}});
  assert(await rejected(()=>a.call('begin',{args:{...start().args,p_note:'Forderungseingang Teiltool · x',p_idempotency_key:'teiltool:'+uuid()}}),'SHOP_CASH_REFUSED'),'E5: no TEST shop reservation');
  assert(await rejected(()=>a.call('begin',{args:{...start().args,p_kind:'sale',p_invoice:7}}),'TEST_INVOICE_REFUSED'),
    'G1: a TEST signature never settles a real invoice');
  secrets.set('FISCAL_REQUIRE_LIVE','1');
  const liveOnly=await rejected(()=>a.call('begin',start()),'LIVE_REQUIRED') && await rejected(()=>a.call('health',{}),'LIVE_REQUIRED');
  secrets.delete('FISCAL_REQUIRE_LIVE');
  assert(liveOnly,'G2: with FISCAL_REQUIRE_LIVE=1 a TEST key pair is refused for every action');
  const shop=processData({kind:'deposit',idempotency_key:'teiltool:'+uuid(),amount:12});
  assert(shop.gv==='' && shop.processData==='Beleg^0.00_0.00_0.00_0.00_12.00^12.00:Bar','E4: shop settlement without new VAT');
  const first=start();
  stop='ACTIVE';
  assert(await rejected(()=>a.call('begin',first),'PROVIDER_UNREACHABLE') && a.store.ops[0].state==='reserved','D7: timeout after ACTIVE');
  const retry=await a.call('begin',first), ref={id:retry.op.id};
  assert(a.store.ops.length===1 && (await a.call('status',ref)).state==='started','D7: recover ACTIVE with same operation');
  stop='FINISHED';
  assert(await rejected(()=>a.call('finish',ref),'PROVIDER_UNREACHABLE') && !a.store.finishCount,'D7: timeout after FINISHED');
  const recorded=tss.get(a.store.cfg.tss_id).txs.get(ref.id).schema.standard_v1.receipt.amounts_per_payment_type[0];
  const saved=recorded.amount;
  recorded.amount='0.01';
  assert(await rejected(()=>a.call('reconcile',ref),'TX_MISMATCH') && !a.store.finishCount,
    'D1: conflicting provider amount never reaches the ledger');
  recorded.amount=saved;
  const done=await a.call('reconcile',ref);
  assert((await a.call('finish',ref)).receipt.operationId===done.receipt.operationId && a.store.finishCount===1,
    'D7: GET reconciles and duplicate finish is read-only');
  const second=await a.call('begin',start());
  stop='db';
  await rejected(()=>a.call('finish',{id:second.op.id}));
  assert((await a.call('status',{id:second.op.id})).state==='finished' && a.store.finishCount===2,'D7: database interruption after signing');
  const cancel=await a.call('begin',start());
  stop='CANCELLED';
  await rejected(()=>a.call('abort',{id:cancel.op.id,reason:'void'}));
  assert((await a.call('status',{id:cancel.op.id})).state==='aborted' && a.store.finishCount===2,'D7: reconcile accepted cancellation');
  const live=await b.call('begin',start());
  const noNetwork=requests.length;
  await b.call('outage',{id:live.op.id,reason:'offline'});
  assert(requests.length===noNetwork,'D5: outage can be documented without reaching the provider');
  const receipt=(await b.call('finish',{id:live.op.id})).receipt;
  const printed=F.receiptText(receipt,true), evidence=receipt.tse;
  assert(F.receiptText(done.receipt).includes('*** TEST') && printed.includes('LIVE') && !printed.includes('*** TEST') &&
    ['TSE ausgefallen','Nachträglich abgeschlossen',evidence.serial,evidence.registerSerial,evidence.publicKey,
      evidence.signature,evidence.algorithm,evidence.timeFormat,evidence.start,evidence.finish].every(s=>printed.includes(s)),
    'D5: stored TEST/LIVE receipt, outage and completed evidence');
  const pre={style:{}},svg={},n=requests.length;
  w.open=()=>({document:{createElement:name=>name==='pre'?pre:svg,body:{appendChild(){}}},print(){}});
  svg.firstChild={style:{}};
  evidence.qrCodeData=uuid();
  F.print(receipt,true);
  assert(svg.innerHTML.includes('<svg') && requests.length===n,'D5: offline QR from stored data, no resign');
  const doc={date:'2027-01-15',total:226,metadata:{payment:'cash',lines:[{price:100,tax:19},{price:100,tax:7}]}};
  const sale={kind:'sale',amount:226,business_date:doc.date};
  assert(processData(sale,doc).processData==='Beleg^119.00_107.00_0.00_0.00_0.00^226.00:Bar' &&
    processData({...sale,business_date:'2027-01-16'},doc).processData==='Beleg^0.00_0.00_0.00_0.00_226.00^226.00:Bar',
    'D6: fixed VAT order and later settlement without second VAT');
  assert(processData({kind:'withdrawal',amount:-3}).processData.endsWith('_-3.00^-3.00:Bar') &&
    !processData({...sale,dsfinvk_version:'3.0'},doc).enabled,'D6: withdrawal, 3.0 disabled');
  w.document={getElementById:()=>null,createElement:()=>({style:{}}),body:{prepend(){}}};
  w.supabaseClient={functions:{invoke:async(name,{body})=>{
    if(name!=='fiscal') throw Error('unexpected function');
    try{ return {data:await handle(body,a.db)}; }
    catch(e){ return {error:{context:{json:async()=>({code:e.message})}}}; }
  }}};
  w.session.company.id='unconfigured';
  await F.observe(true);
  assert(!w.WP.CashTse && !F.status().enabled,'D4: no adapter with missing credentials');
  w.session.company.id='a';
  await F.observe(true);
  const adapter=w.WP.CashTse,book={...C.newBook('a'),server:true,registerId:'main'};
  assert(adapter?.name==='fiskaly' && F.status().label.includes('TEST'),'D4: health activates a workshop-bound adapter and visible TEST label');
  stop='ACTIVE';
  assert(await rejected(()=>C.record(book,{type:'deposit',amount:3,note:'test'},adapter)) && book.pending.length===1,
    'D7: browser retains its key on uncertain begin');
  const recovered=await C.resolve(book,book.pending[0],adapter,'reconcile');
  assert(!book.pending.length && recovered.tse.environment==='TEST' && book.entries.length===1,
    'D7: browser to Edge to provider and back without a direct cash RPC');
  const count=requests.length;
  w.session.company.id='b';
  assert(await rejected(()=>adapter.status({id:uuid()})) && requests.length===count,'D4: stale workshop adapter cannot call Edge');
  w.session.company.id='a';
  const unavailable={...a.db,config:async()=>null};
  assert(await rejected(()=>handle({action:'begin',company:'a'},unavailable),'TSS_NOT_INITIALIZED'),'D1: missing TSS');
  assert(await rejected(()=>a.call('test',{register:'unknown',client:uuid()}),'CLIENT_UNKNOWN'),'D1: unknown client');
  const deposit=processData({kind:'deposit',amount:4});
  assert(deposit.gv==='Einzahlung' && deposit.schema.standard_v1.receipt.amounts_per_vat_rate.map(v=>v.vat_rate).join()==='NORMAL,REDUCED_1,SPECIAL_RATE_1,SPECIAL_RATE_2,NULL',
    'D6: cash deposit is not taxable turnover');
  const provisional=F.receiptText({amount:1,outage:{reason:'offline',at:'2027-01-01'}});
  assert(provisional.includes('TSE ausgefallen') && !provisional.includes('Signatur:'),'D5: no invented signature on provisional outage print');
  const c=a.store.clients[0];
  const retire={register:'main',client:c.client_id,reason:'replacement',confirm:true,pin};
  assert(await rejected(()=>a.call('retire',{...retire,confirm:false}),'CONFIRM_REQUIRED'),'D3: retirement confirmation');
  await a.call('retire',retire);
  await a.call('disable',{reason:'end',confirm:true,pin});
  assert(c.state==='DEREGISTERED' && a.store.cfg.state==='DISABLED','D3: retire client and disable TSS');
  const sql=read('supabase/migrations/0016_fiskaly.sql'),edge=read('supabase/functions/fiscal/index.ts');
  assert(sql.includes("wp_staff_can(p_company,'admin')") && sql.includes("wp_staff_can(p_company,'cash')") &&
    sql.includes('revoke execute on function public.wp_cash_begin') && !/api_secret|admin_pin|admin_puk/i.test(sql) &&
    edge.includes('auth.getUser(jwt)') && edge.includes('set local role authenticated') && !/service_role|console\./i.test(edge),
    'D2: verified caller role, restricted SQL, no credentials in tables or logs');
};
