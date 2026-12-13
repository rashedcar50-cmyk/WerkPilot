// Package C. Exercise the package builder with workshop-scoped, count-limited PostgREST pages.
const fs=require('fs'),path=require('path'),vm=require('vm'),crypto=require('crypto');
module.exports=async function(assert,root){
  const w={TextEncoder,Uint8Array,WP:{},crypto:crypto.webcrypto};
  w.window=w;
  for(const name of ['payments','invoice-print','tax-book','tax-export']){
    vm.runInNewContext(fs.readFileSync(path.join(root,'js/'+name+'.js'),'utf8'),w);
  }
  const T=w.WP.TaxBook, period=T.period('2026-04'), day='2026-04-01', at='2026-03-31T22:15:00Z';
  const hash=v=>crypto.createHash('sha256').update(v).digest('hex');
  const xml='<invoice>archived</invoice>', original='original bytes';
  const entry=(id,seq,register_id)=>({register_id,seq,operation_id:id,at,business_date:day,type:'sale',amount:119,
    invoice_number:'RE-1',receipt:{transactions:[{signature:'fixture'}]}});
  const operation=(id,seq,register_id,state='finished')=>({id,seq,register_id,state,amount:119,kind:'sale',
    created_at:at,business_date:day,register_version:'2026-01-01T00:00:00Z',dsfinvk_version:id==='sale'?'3.0':null});
  const tx=operation_id=>({operation_id,position:1,state:'finished',serial:'unit',tx_number:1,counter:1,
    signature:'fixture',started_at:at,finished_at:at,provider:'test',process_type:'sale'});
  const data={
    workshop_profiles:[{profile:{workshopName:"Server Workshop",taxLegalForm:"kapital"}}],
    invoices:[{id:1,invoice_number:'RE-1',issue_date:day,subtotal:100,tax_amount:19,total_amount:119,
      metadata:{payment:'bank',lines:[{name:'Service',qty:1,price:100,tax:19}],payments:[{amount:10}]}},
      {id:2,invoice_number:'RE-2',issue_date:'2026-03-31',subtotal:100,tax_amount:19,total_amount:119,
        metadata:{payment:'bank'}}],
    invoice_payments:[{id:1,invoice_id:2,operation_id:'sale',amount:119,method:'cash',payment_date:day},
      {id:2,invoice_id:1,amount:119,method:'bank',payment_date:day}],
    cash_operations:[{...operation('sale',1,'A'),invoice_id:2},{...operation('abort',2,'A','aborted'),abort_reason:'cancelled'},
      operation('reserved',3,'A','reserved'),{...operation('out',1,'B'),kind:'withdrawal',amount:-119}],
    cash_entries:[entry('sale',1,'A'),{...entry('out',1,'B'),type:'withdrawal',amount:-119,invoice_number:''}],
    cash_closings:[{register_id:'B',number:1,business_date:day,at,from_seq:1,to_seq:1,counted:0,difference:1}],
    cash_registers:['A','B'].map(register_id=>({register_id,serial:'old-'+register_id,location:'site',
      valid_from:'2026-01-01T00:00:00Z',valid_to:'2026-05-01T00:00:00Z'}))
      .concat({register_id:'A',serial:'new',valid_from:'2026-05-01T00:00:00Z'}),
    fiscal_transactions:[tx('sale'),tx('out'),tx('different-workshop')],
    issued_invoice_xml:[{invoice_number:'RE-1',xml,sha256:hash(xml),created_at:at}],
    purchases:[{id:1,purchase_date:day,invoice_number:'P',total_amount:100,original_invoice:{
      ref:'storage:w/einkauf/in.xml',type:'application/xml',sha256:hash(original)}}],
    expenses:[{id:1,expense_date:day,total_amount:1,metadata:{receipt_url:'storage:w/ausgaben/a.pdf'}}]
  };
  for(const [table,rows] of Object.entries(data)) if(table!=='fiscal_transactions'){
    rows.forEach(r=>r.company_id='w');
    rows.push({company_id:'other',id:9000,invoice_number:'OTHER'});
  }
  let unstable=false,errorTable='',errorCode='',approval=true,seen=[],localCalls=0,choice='Auszahlung',blob=original;
  const calls=[];
  const sb={from(table){
    let rows=data[table], order=[];
    return {
      select(cols,opts){ if(opts.count!=='exact') throw Error('missing count'); return this; },
      eq(k,v){ rows=rows.filter(r=>r[k]===v); return this; },
      in(k,ids){ rows=rows.filter(r=>ids.includes(r[k])); return this; },
      order(k){ order.push(k); return this; },
      async range(start,end){
        calls.push([table,start,order]);
        if(table===errorTable) return {error:{code:errorCode}};
        const cap=table==='expenses'?1000:1;
        return {count:rows.length+(unstable && table==='expenses' && start?1:0),data:rows.slice(start,Math.min(end+1,start+cap))};
      }
    };
  }};
  const ctx={sb,cid:'w',guard:()=>{},period,workshop:{taxLegalForm:'kapital'},totals:w.computeInvoiceTotals,hash,
    category:()=>choice,approve:messages=>{seen=messages;return approval;},receipt:async()=>blob==null?null:new Blob([blob]),
    local:()=>{localCalls++;return {workshop:{},period,createdAt:day,allInvoices:[],documents:{purchases:[],expenses:[]},
      summary:T.summary([],[],[],[]),checks:[],sales:[],purchases:[],expenses:[],cash:[],elster:T.elster(T.summary([],[],[],[]))};}};
  const run=()=>w.WP.TaxExport.prepare(ctx);
  const file=(pkg,name)=>pkg.files.find(x=>x.name.endsWith(name))?.data;
  const manifest=pkg=>file(pkg,'MANIFEST/problems.txt');
  const rejected=async fn=>{try{await fn();return false;}catch{return true;}};
  for(let n=2;n<=1001;n++) data.expenses.push({company_id:'w',id:n,expense_date:day,total_amount:1});
  const pkg=await run();
  assert(pkg.d.workshop.name==='Server Workshop' && pkg.report.problems.length===0 && seen.length===0 && !localCalls,'C1: server package without local row lookup');
  assert(pkg.d.sales.length===1 && pkg.d.sales[0].paid && pkg.d.expenses.length===1001 &&
    calls.some(([table,start])=>table==='expenses' && start===1000) && calls.every(c=>c[2].length),
    'C1: real ledger wins over stale metadata, deterministic pages including row 1001');
  assert(JSON.parse(file(pkg,'fiscal_transactions.json')).length===2 &&
    !pkg.files.some(f=>String(f.data).includes('OTHER')),'C1: fiscal FK and workshop isolation');
  assert(file(pkg,'RE-1.xml')===xml && Buffer.from(file(pkg,hash(original)+'.xml')).toString()===original &&
    pkg.files.some(f=>f.name.startsWith('Ausgaben/Belege/')),'C2: exact incoming original, scan and archived XML bytes');
  assert(manifest(pkg).includes('A / 2 · cancelled') && manifest(pkg).includes('A / 3') &&
    !manifest(pkg).includes('Nummernlücke'),'C2: reserved and aborted numbers explain gaps');
  assert(file(pkg,'cashregister.csv').includes('old-A') && file(pkg,'cashregister.csv').includes('old-B') &&
    !file(pkg,'cashregister.csv').includes(';new;'),'C1: register version at booking, not latest');
  for(const [timestamp,date,time] of [[at,day,'00:15'],['2026-03-29T00:59:00Z','2026-03-29','01:59'],
    ['2026-03-29T01:00:00Z','2026-03-29','03:00'],['2026-10-25T00:15:00Z','2026-10-25','02:15'],
    ['2026-10-25T01:15:00Z','2026-10-25','02:15'],['2026-12-31T23:00:00Z','2027-01-01','00:00']]){
    const row=T.cashRows({entries:[{at:timestamp}]},T.period(date.slice(0,7)))[0];
    assert(row?.date===date && row.time===time,'C3: Berlin '+timestamp);
  }
  assert(T.cashRows({entries:[{at,business_date:'2026-03-31'}]},period).length===0,'C3: server business day wins');
  const index=file(pkg,'index.xml'), transactions=file(pkg,'transactions.csv');
  assert('transactions lines transactions_vat lines_vat datapayment references transactions_tse cashregister location cashpointclosing'
    .split(' ').every(n=>index.includes('>'+n+'.csv<') && file(pkg,n+'.csv')) && index.includes('Kein zertifizierter'),
    'C4: ten indexed CSVs and explicit non-certification');
  assert(['Forderungsaufloesung','Forderungsentstehung','Auszahlung','3.0','2.4'].every(v=>transactions.includes(v)) &&
    file(pkg,'cashpointclosing.csv').includes('DifferenzSollIst') && file(pkg,'transactions_vat.csv').includes('19,00'),
    'C4: earlier invoice, credit, explicit withdrawal, difference and version per operation');
  const originalOp=data.cash_operations[3], originalEntry=data.cash_entries[1];
  data.cash_operations[3]={...originalOp,kind:'deposit',amount:119,idempotency_key:'teiltool:'+crypto.randomUUID()};
  data.cash_entries[1]={...originalEntry,type:'deposit',amount:119};
  const shop=await run();
  assert(manifest(shop).includes('Teiltool24 · Steuerberatung') && manifest(shop).includes('GV_TYP offen: B / 1') &&
    !file(shop,'transactions.csv').includes('Einzahlung'),'E4: Teiltool classification explicitly open');
  data.cash_operations[3]=originalOp; data.cash_entries[1]=originalEntry;
  const bytes=T.zip(pkg.files);
  assert(bytes[0]===80 && bytes[1]===75 && Buffer.from(bytes).includes('MANIFEST/problems.txt'),'C2: ZIP contains the manifest');
  data.issued_invoice_xml.push({company_id:'w',invoice_number:'RE-2',created_at:at,xml,sha256:hash(xml)});
  assert(file(await run(),'RE-2.xml')===xml,'C2: include XML issued in April for a March invoice');
  data.issued_invoice_xml.pop();
  data.issued_invoice_xml[0].sha256='invalid';
  assert(manifest(await run()).includes('XML fehlt oder SHA-256 falsch'),'C2: do not regenerate or silently accept modified XML');
  data.issued_invoice_xml[0].sha256=hash(xml);
  const originalCount=data.expenses.length;
  unstable=true;
  assert(await rejected(run) && data.expenses.length===originalCount && !localCalls,'C1: changed page count aborts instead of returning a truncated archive');
  unstable=false;
  data.fiscal_transactions.push({...tx('sale'),position:2,counter:2,signature:'second'});
  data.cash_entries[0].receipt.transactions.push({signature:'second'});
  const multi=await run();
  assert(file(multi,'transactions_tse.csv').includes('second') && !multi.report.problems.length,'C2: multiple fiscal transactions per operation');
  data.fiscal_transactions.pop();
  assert(manifest(await run()).includes('TSE-Nachweis'),'C2: a partly missing TSE set is incomplete');
  data.cash_entries[0].receipt.transactions.pop();
  // Load page glue too. It must not depend on a locally available invoice for the server extract.
  const browser={...w,WP:{Payments:w.WP.Payments,Backup:{sha256:hash}},document:{},supabaseClient:sb,
    session:{company:{id:'w'}},roleCan:()=>true,companyRows:()=>[],receiptFile:ctx.receipt,prompt:()=>choice,
    confirm:()=>false};
  browser.window=browser;
  for(const name of ['tax-book','tax-export']) vm.runInNewContext(fs.readFileSync(path.join(root,'js/'+name+'.js'),'utf8'),browser);
  const built=await browser.WP.TaxBook.buildPackage('2026-04');
  assert(built.files.includes('MANIFEST/problems.txt') && built.bytes[0]===80,'C1: app builds a server ZIP with an empty local invoice list');
  browser.roleCan=()=>false;
  assert(await rejected(()=>browser.WP.TaxBook.buildPackage('2026-04')),'C1: app enforces taxbook permissions');
  choice='';
  const unknown=await run();
  assert(!file(unknown,'transactions.csv').includes('Privatentnahme') && manifest(unknown).includes('Kategorie fehlt'),
    'C4: UG withdrawal needs explicit category');
  choice='Geldtransit';
  assert(file(await run(),'transactions.csv').includes('Geldtransit'),'C4: explicit Geldtransit');
  approval=false; blob=null;
  data.issued_invoice_xml.shift();
  data.cash_operations.splice(1,1);
  data.fiscal_transactions.shift();
  assert(await run()===null && ['Original fehlt','Keine E-Rechnung','Nummernlücke','TSE-Nachweis'].every(v=>seen.some(s=>s.includes(v))),
    'C2: explicit cancellation blocks incomplete export, shows all failures');
  approval=true; blob='changed';
  const partial=await run();
  assert(['SHA-256 falsch','Keine E-Rechnung','Nummernlücke','TSE-Nachweis','ausdrücklich bestätigt'].every(v=>manifest(partial).includes(v))
    && !partial.files.some(f=>f.name.endsWith('.xml') && !f.name.endsWith('index.xml')),'C2: confirmed manifest names failures and never regenerates files');
  errorTable='cash_entries';errorCode='PGRST205';
  assert(await rejected(run) && !localCalls,'C1: no partial installation downgrade');
  errorTable='invoice_payments';errorCode='42501';
  assert(await rejected(run) && !localCalls,'C1: no permission downgrade');
  errorCode='PGRST205';approval=false;
  assert(await run()===null && seen[0].includes('Nur Daten dieses Geräts'),'C1: pre-0015 visible warning before export');
  approval=true;
  const legacy=await run();
  assert(manifest(legacy).includes('Nur Daten dieses Geräts') && !file(legacy,'transactions.csv'),'C1: device-only ZIP is labeled');
};
