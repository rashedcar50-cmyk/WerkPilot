// Package B. An in-memory protocol peer, not a PostgreSQL or certified TSE test.
const fs=require('fs'), vm=require('vm'), path=require('path');
module.exports=async function(assert,root){
  const read=f=>fs.readFileSync(path.join(root,f),'utf8');
  const sql=read('supabase/migrations/0015_server_cash_payments.sql');
  for(const name of ['cash_registers','cash_operations','fiscal_transactions','invoice_payments']){
    assert(sql.includes('alter table public.'+name+' enable row level security') &&
      !new RegExp('grant (insert|update|delete).*public[.]'+name,'i').test(sql),'B1: read only '+name);
  }
  for(const name of ['wp_cash_begin','wp_cash_finish','wp_cash_abort','wp_cash_close','wp_post_payment']){
    const body=sql.split('create function public.'+name+'(')[1]?.split('end $$;')[0]||'';
    assert(body.includes('security definer set search_path=pg_catalog') && body.includes('public.wp_staff_can('),'B2: restricted '+name);
  }
  assert(sql.includes('unique(company_id,register_id,seq)') && sql.includes('unique(company_id,idempotency_key)') &&
    sql.includes('primary key(operation_id,position)') && sql.includes('unique(serial,counter)') &&
    (sql.match(/pg_advisory_xact_lock/g)||[]).length===2,'B1/B2: register locks and fiscal uniqueness');
  const finish=sql.split('create function public.wp_cash_finish')[1].split('end $$;')[0];
  assert(['insert into public.fiscal_transactions','insert into public.invoice_payments','insert into public.cash_entries',
    "set state='finished'","'processType','provider','serial','signature','start','finish'","tx->>'counter'","tx->>'txNumber'"]
    .every(x=>finish.includes(x)),'B2: finish validates and writes all parts together');
  assert(sql.includes("day_key:=(stamp at time zone 'Europe/Berlin')::date") && sql.includes('p_counted-expected') &&
    sql.includes("raise exception 'Reserved operation'") && sql.includes("raise exception 'Business date closed'"),'B3: server business date, count and barriers');
  assert(sql.includes('revoke insert on public.cash_entries, public.cash_closings from public,anon,authenticated') &&
    sql.includes('drop policy cash_entries_insert') && sql.includes('drop policy cash_closings_insert'),'B4: no direct inserts');
  assert(sql.includes('before insert or update on public.invoices') && sql.includes('jsonb_agg(movement order by id)') &&
    sql.includes('new.paid_amount:=paid') && sql.includes("'payments',movements") && !/update public.invoice_payments|delete from public.invoice_payments/i.test(sql),
    'B5: old client arrays cannot replace the ledger projection');

  const ops=[], closed=new Set(), payments=[], signed=new Map(), warnings=[];
  let glitch='', starts=0, finishes=0;
  const deny=()=>({error:{code:'P0001'}});
  const day='2026-03-29';
  const sb={async rpc(name,p){
    if(name==='wp_post_payment'){
      if(!payments.some(m=>m.id===p.p_key)) payments.push({id:p.p_key,amount:p.p_amount,method:p.p_method,date:p.p_date,note:p.p_note});
      if(glitch==='payment'){ glitch=''; throw Error('timeout'); }
      return {data:payments.slice()};
    }
    const group=ops.filter(o=>o.register_id===p.p_register);
    if(name==='wp_cash_begin'){
      const old=ops.find(o=>o.idempotency_key===p.p_idempotency_key);
      if(old) return {data:{...old}};
      if(closed.has(p.p_register) && !p.p_reverses) return deny();
      const op={id:'op'+ops.length,company_id:p.p_company,seq:group.length+1,register_id:p.p_register,kind:p.p_kind,
        idempotency_key:p.p_idempotency_key,amount:p.p_amount,invoice_id:p.p_invoice,state:'reserved',business_date:day};
      ops.push(op);
      return {data:{...op,fresh:true}};
    }
    if(name==='wp_cash_close'){
      if(group.some(o=>o.state==='reserved')) return deny();
      closed.add(p.p_register);
      return {data:{number:1,counted:p.p_counted,difference:p.p_counted-group.filter(o=>o.state==='finished').length}};
    }
    const op=ops.find(o=>o.id===p.p_operation);
    if(name==='wp_cash_abort'){
      if(op.state!=='reserved' || !p.p_reason) return deny();
      op.state='aborted';
      return {data:op};
    }
    if(name!=='wp_cash_finish') throw Error(name);
    if(glitch==='before'){ glitch=''; throw Error('timeout'); }
    if(op.state==='reserved'){
      finishes++;
      op.state='finished';
      op.receipt={operationId:op.id,seq:op.seq,companyId:'w',registerId:op.register_id,amount:op.amount,
        registerSerial:'register-serial',transactions:p.p_tse,invoiceId:op.invoice_id};
      if(op.invoice_id){
        op.receipt.payment={id:'cash:'+op.id,method:'cash',amount:op.amount,date:day};
        payments.push(op.receipt.payment);
      }
    }
    if(glitch==='after'){ glitch=''; throw Error('timeout'); }
    return {data:op.receipt};
  }};
  const provider={name:'fixture',async begin(){ starts++; if(glitch==='start'){ glitch=''; throw Error('connection'); } },
    async finish(o){
      const tx={state:'finished',provider:this.name,serial:'unit',processType:'sale',start:'2026-03-29T00:00:00Z',
        finish:'2026-03-29T00:00:01Z',signature:'fixture',txNumber:starts,counter:starts*2};
      const response={transactions:[tx,{...tx,counter:tx.counter+1}]};
      signed.set(o.id,response);
      if(glitch==='status'){ glitch=''; throw Error('lost provider response'); }
      return response;
    },async status(o){ return signed.get(o.id)||{state:'not_started'}; },async abort(){return {state:'aborted'};}};
  function device(reg){
    const inv={id:'i',cloudId:7,companyId:'w',total:50,number:'RE-1',payments:[]};
    const s={WP:{CashTse:provider},supabaseClient:sb,save:()=>true,toast:x=>warnings.push(x),canEdit:()=>true,
      roleCan:()=>true,session:{company:{id:'w'},user:{name:'manager'}},db:{invoices:[inv],settings:{}},
      crypto:require('crypto').webcrypto};
    s.window=s;
    vm.runInNewContext(read('js/payments.js')+';\n'+read('js/cash.js'),s);
    const C=s.WP.Cash, book={...C.newBook('w'),registerId:reg,server:true};
    s.cashBook=()=>book;
    s.cashStatus=()=>C.status({cashMode:'tse'},provider);
    return {C,book,inv,P:s.WP.Payments,s};
  }
  const rejected=async f=>{try{await f();return false;}catch{ return true; }};
  const a=device('A'), b=device('A'), c=device('B'), {C,P}=a;
  const sale=(d,key)=>d.C.record(d.book,{type:'sale',amount:1,idempotencyKey:key},provider);
  const [r1,r2,r3]=await Promise.all([sale(a,'one'),sale(b,'two'),sale(c,'three')]);
  assert(r1.seq===1 && r2.seq===2 && r3.seq===1 && r3.registerId==='B','B7: concurrent devices, separate registers');
  assert((await sale(b,'one')).operationId===r1.operationId && starts===3 && finishes===3,'B7: key replay across devices does not sign twice');
  const printed=JSON.parse(C.receiptText(r1));
  assert(printed.registerSerial && printed.transactions.length===2 && starts===3,'B6: reprint both fiscal transactions without TSE');
  for(const stop of ['before','after','status']){
    glitch=stop;
    const prev=starts;
    assert(await rejected(()=>sale(a,stop)) && a.book.pending.length===1,'B7: unresolved '+stop);
    const restored=JSON.parse(JSON.stringify(a.book));
    const receipt=await b.C.resolve(restored,restored.pending[0],provider,'reconcile');
    assert(starts===prev+1 && !restored.pending.length && (await sale(a,stop)).operationId===receipt.operationId &&
      starts===prev+1,'B7: recover without second signature '+stop);
  }
  glitch='start';
  await rejected(()=>sale(a,'abandon'));
  assert(await rejected(()=>C.closeRegister(a.book,day,5)) && await rejected(()=>C.closeRegister(a.book,day,null)),
    'B7: reserved and missing count block close');
  const unused=a.book.pending[0].op.seq;
  await C.resolve(a.book,a.book.pending[0],provider,'abort','documented failure');
  assert((await sale(a,'next')).seq===unused+1,'B7: abort consumes number');
  const report=await C.closeRegister(a.book,day,7);
  assert(report.difference===1 && await rejected(()=>sale(b,'closed')),'B7: counted difference and closed day');
  for(const [instant,date] of [['2026-03-28T23:01Z',day],['2026-03-29T22:01Z','2026-03-30'],
    ['2026-10-25T00:30Z','2026-10-25'],['2026-10-25T01:30Z','2026-10-25'],['2026-10-25T22:59Z','2026-10-25']])
    assert(C.businessDate(new Date(instant))===date,'B7: Berlin '+instant);
  const x={id:'x',amount:2}, y={amount:3,id:'x'};
  const merged=P.combine([x],[y]);
  assert(merged.length===2 && merged.every(p=>p.conflict) && P.combine(merged,[x,y]).length===2 &&
    P.combine([x],[{amount:2,id:'x'}]).length===1,'B5: distinct same-ID payments survive and remain flagged');
  const pay=method=>c.P.record(c.inv,{method,amount:3,date:c.P.today()});
  glitch='payment';
  await rejected(()=>pay('card'));
  await pay('card'); await pay('bank');
  assert(payments.length===2 && c.inv.openAmount===44 && c.book.entries.length===1,'B6: card retry and bank, no cash entry');
  await pay('cash');
  assert(payments.length===3 && c.inv.openAmount===41 && c.book.entries.length===2 && c.inv.paymentLedger,'B6: one cash movement from receipt');
  glitch='after';
  assert(await rejected(()=>pay('cash')) && c.book.pending.length===1,'B6: lost invoice payment response remains pending');
  const rootBook={...C.newBook('w'),registers:{'id:B':c.book}};
  const tables={cash_registers:[{register_id:'B'}],cash_entries:[],cash_closings:[],cash_operations:ops.filter(o=>o.register_id==='B')};
  const reader={...sb,from:table=>({select(){return this;},eq(){return this;},order(){return this;},range:async()=>({data:tables[table]})})};
  await c.C.refresh(reader,rootBook);
  await c.C.refresh(reader,rootBook);
  assert(!c.book.pending.length && c.inv.openAmount===38 && c.book.entries.length===3,'B6: refresh recovers payment from stored receipt exactly once');
  const oldDevice=device('old'), legacyBook=C.newBook('w');
  oldDevice.s.supabaseClient={...reader,from:()=>({select(){return this;},eq(){return this;},order(){return this;},range:async()=>({error:{code:'PGRST205'}})})};
  const lastWarning=warnings.length;
  await oldDevice.C.record(legacyBook,{type:'sale',amount:2,at:new Date().toISOString()},{name:'fixture',sign:async()=>r1.transactions[0]});
  assert(legacyBook.legacy && legacyBook.entries.length===1 && warnings.length>lastWarning,'B6: absent register table warns and signs via old adapter');
  const signDevice=device('sign');
  const signedLegacy=await signDevice.C.record(signDevice.book,{type:'sale',amount:1},
    {name:'fixture',sign:async()=>({...r1.transactions[0],start:1760000000,finish:1760000001})});
  assert(signedLegacy.transactions[0].start.endsWith('Z'),'B6: legacy sign on server reservation retains provider times');
  const old=C.newBook('w');
  old.entries.push({seq:1});
  await C.pushCloud({from:()=>({insert:()=>({error:{code:'42501'}})})},old);
  assert(old.updateRequired && warnings.some(x=>x.includes('aktualisieren')),'B4: refused old insert asks for update');
  const pre=device('C');
  pre.s.supabaseClient={rpc:async()=>({error:{code:'PGRST202'}})};
  await pre.P.record(pre.inv,{amount:2,method:'bank',date:pre.P.today()});
  assert(pre.inv.openAmount===48 && warnings.some(x=>x.includes('Altbetrieb')),'B6: missing RPC warns before legacy mode');
  assert(!C.status({cashMode:'tse'},null).enabled && !C.missing({code:'42501'}) && !C.missing({code:'NETWORK'}),
    'B6: locked without provider, no downgrade on permission or network errors');
};
