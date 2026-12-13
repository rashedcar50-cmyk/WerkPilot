// Exercise the real form, register, fiscal adapter, retry buttons and receipt renderer.
const fs=require('fs'),path=require('path'),vm=require('vm'),crypto=require('node:crypto');
module.exports=async function(assert,root){
  function device(mode='LIVE'){
    let disk,submit,args,receipt;
    const id=crypto.randomUUID(), calls=[], posts=[], messages=[], warnings=[], log=[];
    const fields={'#saAmt':{value:'30,00'},'#saWay':{value:'bar'},'#saRefx':{value:'ref'},'#saPrev':{}};
    const w={WP:{},crypto:crypto.webcrypto,AbortController,setTimeout,clearTimeout,db:{settings:{}},
      session:{company:{id:'de'},user:{role:'developer'}},isDev:()=>true,esc:String,money:String,t:s=>s,
      toast:s=>messages.push(s),confirm:s=>{ warnings.push(s); return !w.decline; },
      modal:(title,html,cb)=>{ submit=cb; },closeModal(){},$:id=>fields[id],
      save:()=>{ if(w.full) return false; disk=JSON.stringify(w.db); return true; }};
    w.window=w;
    for(const f of ['cash','fiscal','shop-admin']) vm.runInNewContext(fs.readFileSync(path.join(root,'js/'+f+'.js'),'utf8'),w);
    const {Cash:C,Fiscal:F,ShopAccounts:S}=w.WP;
    w.document={getElementById:id=>id==='tseEnvironment'?{}:null};
    w.cashStatus=F.status;
    w.cashBook=()=>w.db.cashBooks.de.registers['id:R'];
    w.db.cashBooks={de:{registers:{'id:R':{...C.newBook('de'),server:true,registerId:'R'}}}};
    fields['#saDay']={value:C.businessDate()};
    w.supabaseClient={auth:{getSession:async()=>({data:{session:{access_token:crypto.randomUUID()}}})},
      functions:{invoke:async(name,{body})=>{
        if(body.action==='health' && w.healthError) return {error:{context:{status:w.healthError}}};
        if(body.action==='health') return {data:mode==='off'?{configured:false}:
          {configured:true,environment:mode,state:'INITIALIZED',stored:'INITIALIZED',clients:[{state:'REGISTERED'}]}};
        calls.push(body.action);
        if(body.action==='begin'){
          if(w.refused) return {data:{code:'RESERVATION_REFUSED'}};
          args=body.args;
          return {data:{state:'started',op:{id}}};
        }
        if(body.action==='finish'){
          receipt={companyId:'de',operationId:id,registerId:'R',type:'deposit',amount:args.p_amount,note:args.p_note,
            seq:7,businessDate:C.businessDate(),tse:{provider:'fiskaly',state:'finished',environment:w.signedAs||mode,
              signature:crypto.randomUUID(),txId:id}};
          if(w.lostFinish) throw Error('timeout');
        }
        return {data:{state:'finished',receipt}};
      }}};
    const response=(status,data)=>({ok:status===200,status,json:async()=>data});
    w.fetch=async(url,opt)=>{
      if(url.includes('/order?')) return response(200,{invoice:{nr:'RE-2'}});
      if(url.includes('/konto?')) return response(200,{zahlungen:log});
      const p=JSON.parse(opt.body);
      posts.push(p);
      if(p.kasse){
        const saved=JSON.parse(disk);
        w.checkpoint=saved.settings.shopCashRequests[args.p_idempotency_key]?.kasse?.vorgang===id &&
          saved.cashBooks.de.registers['id:R'].entries[0]?.operationId===id;
      }
      if(w.switchOn && !p.kasse) return response(409,{error:'cash_receipt'});
      if(w.fail) return response(503,{});
      if(w.other || log.some(x=>x.kasse.vorgang===p.kasse.vorgang)) return response(409,{error:'duplicate'});
      log.push(p);
      if(w.lostShop) throw Error('timeout');
      return response(200,{betrag:p.betrag});
    };
    const pending=()=>Object.values(w.db.settings.shopCashRequests||{})[0];
    const pay=async(way='bar')=>{
      fields['#saWay'].value=way;
      S.payForm({kunde:17,name:'Werkstatt',rechnungen:[{offen:10,invoice:{nr:'RE-1'},name:'#1'},
        {offen:20,id:2,name:'#2'},{offen:5,name:'#3'}]},()=>{});
      await submit();
    };
    const retry=async()=>{
      w.db=JSON.parse(disk);
      const btn={dataset:{shopRetry:pending().key}};
      S.bindRetries({querySelectorAll:()=>[btn]},()=>{});
      await btn.onclick();
    };
    return {w,pay,retry,pending,calls,posts,messages,warnings,log,id,S,F,args:()=>args,receipt:()=>receipt};
  }
  let d=device();
  await d.pay();
  const a=d.args(), p=d.posts[0];
  assert(d.calls.join()==='begin,finish' && a.p_kind==='deposit' && a.p_invoice===null && a.p_amount===30 &&
    a.p_note.includes('Werkstatt · Kundennr. 17') && a.p_idempotency_key.startsWith('teiltool:') &&
    d.w.checkpoint && !d.pending() && p.action==='ws_zahlung' && p.art==='bar' && p.kasse.vorgang===d.id &&
    p.kasse.kasse==='R' && p.kasse.nr===7,'E1: committed LIVE receipt before ws_zahlung');
  assert(d.F.receiptText(d.receipt(),true).includes('Zahlung auf Rechnung(en) RE-1, RE-2 · Teiltool24') &&
    d.calls.length===2,'E4: reprint with invoice numbers, no new signature');
  d=device(); d.w.lostFinish=true; await d.pay();
  assert(!d.posts.length && d.pending() && !d.pending().kasse,'E1: uncertain finish blocks shop');
  await d.retry();
  assert(d.calls.join()==='begin,finish,reconcile' && d.posts.length===1 && !d.pending(),'E1: lost finish response recovered');
  d=device(); d.w.lostShop=true; await d.pay();
  assert(d.S.entryWarning(d.receipt()).includes('Im Shop nachbuchen'),'E2: receipt shows pending action');
  await d.pay();
  await d.retry();
  assert(!d.pending() && d.calls.length===2 && d.posts.length===2 && d.log.length===1 &&
    JSON.stringify(d.posts[0])===JSON.stringify(d.posts[1]) && d.messages.at(-1).includes('Bereits'),
    'E2: lost shop response, confirmed duplicate after restart');
  d=device(); d.w.fail=true; await d.pay();
  d.w.fail=false; d.w.other=true; await d.retry();
  assert(d.pending()?.kasse.vorgang===d.id && !d.posts.some(x=>x.erneut),'E2: unrelated duplicate preserves pending');
  d.w.other=false; await d.retry();
  assert(!d.pending() && d.log.length===1 && d.calls.length===2,'E2: retry 503 without signing again');
  d=device('off'); d.w.decline=true; await d.pay();
  assert(!d.posts.length && d.warnings[0].includes('keiner Kasse'),'E3: decline warning');
  d.w.decline=false; d.w.switchOn=true; await d.pay();
  assert(!d.calls.length && d.posts.length===1 && !d.posts[0].kasse && !d.pending() &&
    d.messages.at(-1).includes('LIVE-Kasse'),'E3: switch demands cash receipt');
  d=device(); d.w.healthError=404; await d.pay();
  assert(d.warnings.length===1 && d.posts.length===1 && !d.posts[0].kasse,'E3: missing function warns before shop-only cash');
  d=device(); d.w.healthError=503; await d.pay();
  assert(!d.warnings.length && !d.posts.length,'E3: service failure is not proof of disabled register');
  d=device(); d.w.refused=true; await d.pay();
  assert(!d.pending() && !d.posts.length && !d.w.cashBook().pending.length,'E1: confirmed refusal clears intent, no shop call');
  d=device(); d.w.fail=true; await d.pay(); d.w.session.company.id='other'; await d.retry();
  assert(d.posts.length===1 && !d.S.entryWarning(d.receipt()) && d.pending(),'E2: retry isolated to selling workshop');
  d=device('TEST'); await d.pay();
  assert(!d.calls.length && !d.posts.length && !d.warnings.length && d.messages.at(-1).includes('TEST'),'E5: TEST blocked');
  await d.pay('ueberweisung');
  assert(!d.calls.length && d.posts.length===1 && !d.posts[0].kasse,'E1: bank transfer bypasses cash');
  d=device(); d.w.signedAs='TEST'; await d.pay();
  assert(d.calls.length===2 && !d.posts.length,'E5: TEST evidence refused despite LIVE health');
  d=device(); d.w.full=true; await d.pay();
  assert(!d.calls.length && !d.posts.length,'E2: durable intent required before cash');
};
