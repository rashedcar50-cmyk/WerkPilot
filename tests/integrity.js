// Data-integrity tests (cash amounts, cash sync, numbering, backup). Called from run.js with its assert().
const fs=require('fs'), vm=require('vm'), path=require('path');
const makeServer=require('./fakesupabase.js');
module.exports=async function(assert, root){
  function load(file){ const sb={}; sb.window=sb; vm.createContext(sb); vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'), sb); return sb; }
  const C=load('js/cash.js').WP.Cash;

  /* ---- 1. amounts typed at the cash count ---- */
  const P=C.parseAmount;
  assert(P('12.50').value===12.5 && P('12,50').value===12.5 && P('12.5').cents===1250, 'integrity: 12.50 stays 12.50 (the dot is a decimal point, not deleted)');
  assert(P('1.234,56').cents===123456 && P('1,234.56').cents===123456 && P('1 234,56').cents===123456 && P('1.234.567').cents===123456700, 'integrity: thousands separators are read in both conventions');
  assert(P('١٢٫٥٠').cents===1250 && P('١٬٢٣٤٫٥٦').cents===123456 && P('١٢٣').cents===12300, 'integrity: Arabic-Indic digits and separators are read');
  assert(!P('').ok && !P('   ').ok && !P(null).ok && !P(undefined).ok && P('').code==='EMPTY', 'integrity: an empty field is refused, never 0');
  assert(P('0').ok && P('0').cents===0 && P('0,00').ok, 'integrity: a written zero is accepted');
  assert(!P('abc').ok && !P('-5').ok && !P('1,2,3').ok && !P('5.').ok && !P('12.34,567').ok, 'integrity: letters, negatives and malformed numbers are refused');
  assert(P('1.250').code==='AMBIGUOUS' && P('1,250').code==='AMBIGUOUS' && P('12.505').code==='AMBIGUOUS', 'integrity: 1.250 is ambiguous and refused instead of guessed');
  assert(P('12,555').code==='AMBIGUOUS' && P('1,2345').code==='DECIMALS', 'integrity: three or more decimals are never rounded silently');
  let cents=0; for(let i=0;i<1000;i++) cents+=P('0,10').cents; assert(cents===10000 && C.parseAmount(0.125).code==='DECIMALS' && C.parseAmount(0.1+0.2).cents===30, 'integrity: amounts are counted in whole cents (1000 x 0.10 = 100.00 exactly)');
  function bookWith(entries){
    const b=C.newBook('w1'); entries.forEach((e,i)=>b.entries.push({seq:i+1,companyId:'w1',type:e[0],amount:e[1],at:'2026-12-01T0'+(i+1)+':00:00.000Z',invoiceId:'',invoiceNumber:'',note:'n',user:'',reverses:0,tse:{serial:'S',counter:String(i),signature:'sig'+i,start:'a',finish:'b',txNumber:String(i+1)}})); return b; }
  const bk=bookWith([['opening',100],['sale',59.5]]);
  let thrown=''; try{ C.buildClosing(JSON.parse(JSON.stringify(bk)), {counted:'', at:'2026-12-02T10:00:00.000Z'}); }catch(e){ thrown=e.code; }
  assert(thrown==='COUNT', 'integrity: a closing with an empty count is refused');
  thrown=''; try{ C.buildClosing(JSON.parse(JSON.stringify(bk)), {counted:'1.595', at:'2026-12-02T10:00:00.000Z'}); }catch(e){ thrown=e.code; }
  assert(thrown==='COUNT', 'integrity: a closing with an ambiguous count is refused');
  const z=C.buildClosing(bookWith([['opening',100],['sale',59.5]]), {counted:'159,50', at:'2026-12-02T10:00:00.000Z'});
  assert(z.counted===159.5 && z.difference===0, 'integrity: a count of 159,50 closes with difference 0,00');
  const z0=C.buildClosing(bookWith([['opening',100],['sale',59.5]]), {counted:'0', at:'2026-12-02T10:00:00.000Z'});
  assert(z0.counted===0 && z0.difference===-159.5, 'integrity: a written 0 is a valid count and shows the difference');

  /* ---- 2. cash sync between devices ---- */
  function row(n,e){ return {company_id:'w1', seq:e.seq, type:e.type, amount:e.amount, at:e.at, invoice_id:'', invoice_number:e.invoiceNumber||'', note:e.note, user_name:'', reverses:0, tse:e.tse}; }
  const pk={cash_entries:['company_id','seq'], cash_closings:['company_id','number']};
  { // a repeated send of the same movement is a success; the marker moves
    const s=makeServer(pk), sb=s.client(), b=bookWith([['opening',100],['sale',20]]); b.sync={entries:0,closings:0};
    s.loseNextAnswer=1;
    assert(await C.pushCloud(sb,b)===false && b.sync.entries===0, 'integrity: when the answer is lost the marker does not move');
    assert(s.tables.cash_entries.length===1, 'integrity: ... although the server saved the movement');
    assert(await C.pushCloud(sb,b)===true && b.sync.entries===2 && s.tables.cash_entries.length===2 && !b.conflict, 'integrity: the retry sees the same movement already stored and counts it as sent (no duplicate, no conflict)');
  }
  { // two devices, same number, different movement => conflict; nothing overwritten, marker stays
    const s=makeServer(pk), sb=s.client(), a=bookWith([['opening',100],['sale',20]]), d=bookWith([['opening',100],['withdrawal',-7]]);
    a.sync={entries:0,closings:0}; d.sync={entries:0,closings:0};
    assert(await C.pushCloud(sb,a)===true, 'integrity: device A sends its movements');
    assert(await C.pushCloud(sb,d)===false && d.conflict && d.conflict.seq===2 && d.sync.entries===1, 'integrity: device B with a different movement under number 2 is a conflict; the marker stays at 1');
    assert(s.tables.cash_entries[1].type==='sale' && d.entries[1].type==='withdrawal' && d.entries[1].seq===2, 'integrity: nothing is overwritten on the server and nothing is renumbered locally');
    let blocked=''; try{ C.buildEntry(d,{type:'sale',amount:5,at:'2026-12-03T10:00:00.000Z'}); }catch(e){ blocked=e.code; }
    assert(blocked==='CONFLICT', 'integrity: no new movement can be booked while a conflict is open');
    assert(await C.pullCloud(sb,d)===false && d.conflict, 'integrity: pulling does not hide the conflict either');
  }
  { // pull takes over entries of another device and proves its own ones identical
    const s=makeServer(pk), sb=s.client(), a=bookWith([['opening',100],['sale',20],['deposit',5]]); a.sync={entries:0,closings:0};
    await C.pushCloud(sb,a);
    const d=bookWith([['opening',100]]); d.sync={entries:0,closings:0};
    assert(await C.pullCloud(sb,d)===true && d.entries.length===3 && d.sync.entries===3 && C.balance(d)===125 && C.verify(d).length===0, 'integrity: the second device takes over the missing movements, the book verifies');
    const b2=bookWith([['opening',100],['sale',20]]); b2.sync={entries:0,closings:0};
    assert(await C.pullCloud(sb,b2)===true && b2.entries.length===3 && !b2.conflict, 'integrity: a row the device already holds and that is identical raises no conflict');
  }
  { // closings: same logic
    const s=makeServer(pk), sb=s.client(), a=bookWith([['opening',100],['sale',20]]); a.sync={entries:0,closings:0};
    C.buildClosing(a,{counted:'120',at:'2026-12-02T10:00:00.000Z'}); a.closings[0]=Object.assign({},a.closings[0]);
    assert(await C.pushCloud(sb,a)===true && a.sync.closings===1 && s.tables.cash_closings.length===1, 'integrity: a daily closing is sent once');
    const d=bookWith([['opening',100],['sale',20]]); d.sync={entries:0,closings:0};
    const dc=C.buildClosing(d,{counted:'110',at:'2026-12-02T11:00:00.000Z'});
    assert(await C.pushCloud(sb,d)===false && d.conflict && d.conflict.closing===1 && d.sync.closings===0, 'integrity: a different closing under the same number is a conflict, not a success');
    const e=bookWith([['opening',100],['sale',20]]); e.sync={entries:0,closings:0};
    assert(await C.pullCloud(sb,e)===true && e.closings.length===1 && e.closings[0].counted===120, 'integrity: another device takes over the closing');
  }
  { // offline: nothing moves, nothing is lost
    const s=makeServer(pk), sb=s.client(), a=bookWith([['opening',100]]); a.sync={entries:0,closings:0}; s.offline=true;
    assert(await C.pushCloud(sb,a)===false && a.sync.entries===0 && a.entries.length===1, 'integrity: offline the push fails quietly and the marker stays');
    s.offline=false; assert(await C.pushCloud(sb,a)===true && a.sync.entries===1, 'integrity: after reconnecting the movement is sent');
  }
  { // two pushes at once: one run after the other, no double insert
    const s=makeServer(pk), sb=s.client(), a=bookWith([['opening',100],['sale',20]]); a.sync={entries:0,closings:0};
    const r=await Promise.all([C.pushCloud(sb,a), C.pushCloud(sb,a), C.pullCloud(sb,a)]);
    assert(r.every(Boolean) && s.tables.cash_entries.length===2 && s.log.filter(x=>x[3]==='dup').length===0, 'integrity: parallel push and pull run one after the other (no second insert attempt)');
  }
  { // signed (TSE) movements are never changed by sync
    const s=makeServer(pk), sb=s.client(), a=bookWith([['opening',100],['sale',20]]); a.sync={entries:0,closings:0};
    const before=JSON.stringify(a.entries); await C.pushCloud(sb,a); await C.pullCloud(sb,a);
    assert(JSON.stringify(a.entries)===before && s.tables.cash_entries[1].tse.signature==='sig1', 'integrity: sync keeps the TSE data of every movement unchanged');
  }

  /* ---- 3. numbers and cancellations from the server ---- */
  const lookSrc=fs.readFileSync(path.join(root,'js/lookup.js'),'utf8');
  const reserveSrc=lookSrc.slice(lookSrc.indexOf('async function reserveInvoiceNumber('), lookSrc.indexOf('function nextAuftragNumber('));
  const numberingSrc=fs.readFileSync(path.join(root,'js/numbering.js'),'utf8'), lifeSrc=fs.readFileSync(path.join(root,'js/invoice-lifecycle.js'),'utf8');
  function makeSrv(){ return require('./fakesupabase.js').withNumbering(makeServer({invoices:['id'], cash_entries:['company_id','seq'], cash_closings:['company_id','number']})); }
  function device(srv, invoices){
    const w={invoiceSeq:0, stornoSeq:0}, ctx={console, Math, Date, Promise, Number, String, Object, JSON, Error, RegExp, Array, setTimeout};
    ctx.window=ctx; ctx.WP={Engine:{touch(x){ x.updatedAt='t'; }}}; vm.createContext(ctx);
    ctx.supabaseClient=srv.client();
    vm.runInContext(`var session={company:{id:'de'}}; var db={invoices:${JSON.stringify(invoices||[])},journal:[],customers:[]}; var W_=${JSON.stringify(w)}; var n=0, audits=[], pushed=[];
      function workshop(){return W_;} function save(){} function id(p){return p+'_'+(++n)+'_'+Math.random().toString(36).slice(2,6);} function todayISO(){return '2026-12-05';} function t(k){return k;}
      function audit(a,d){audits.push(a);} function archiveBeleg(){} function upsertInvoiceCloud(x){pushed.push(x.number);} function invoicePrefix(){return 'DE';}`, ctx);
    vm.runInContext(numberingSrc, ctx); vm.runInContext(lifeSrc, ctx); vm.runInContext(reserveSrc.replace('async function reserveInvoiceNumber','window.reserveInvoiceNumber=async function')+'\nfunction nextInvoiceNumber(){ W_.invoiceSeq=Number(W_.invoiceSeq||0)+1; return "RE-DE-"+new Date().getFullYear()+"-"+String(W_.invoiceSeq).padStart(4,"0"); }', ctx);
    return ctx;
  }
  function issued(idn, number, cloudId, total){ return {id:idn, cloudId, companyId:'de', number, type:'Rechnung', date:'2026-12-01T10:00:00.000Z', lines:[{name:'A',qty:1,price:total/1.19,tax:19}], tax:19, net:total/1.19, total, parts:0, labor:0, discount:0, paid:false, payment:'open'}; }
  function srvInvoice(srv, inv){ srv.invoices.push({id:inv.cloudId, company_id:'de', invoice_number:inv.number, metadata:{}}); }
  const Y=new Date().getFullYear();
  { // same invoice from two devices at the same moment
    const srv=makeSrv(), o=issued('i1','RE-DE-'+Y+'-0001','c1',119); srvInvoice(srv,o);
    const A=device(srv,[JSON.parse(JSON.stringify(o))]), B=device(srv,[JSON.parse(JSON.stringify(o))]);
    const [ra,rb]=await Promise.all([A.stornoInvoice('i1'), B.stornoInvoice('i1')]);
    const okc=[ra,rb].filter(r=>r.doc).length, al=[ra,rb].filter(r=>r.error==='ALREADY').length;
    assert(okc===1 && al===1 && srv.invoices.filter(x=>/^ST-/.test(x.invoice_number||'')).length===1, 'integrity: cancelling the same invoice from two devices creates exactly one cancellation document; the other device is told it was already cancelled');
    const winner=[ra,rb].find(r=>r.doc).doc, loserCtx=ra.doc?B:A;
    assert(winner.numberSource==='server' && winner.number==='ST-DE-'+Y+'-0001' && srv.counters['de|ST|'+Y]===1, 'integrity: only one cancellation number was used on the server');
    assert(JSON.parse(vm.runInContext('JSON.stringify(db.invoices.length)',loserCtx))===1, 'integrity: the losing device shows no cancellation it does not have (no local document, no mark)');
  }
  { // two different invoices at the same time: two different numbers, no gap
    const srv=makeSrv(), o1=issued('i1','RE-DE-'+Y+'-0001','c1',119), o2=issued('i2','RE-DE-'+Y+'-0002','c2',238); srvInvoice(srv,o1); srvInvoice(srv,o2);
    const A=device(srv,[o1,o2].map(x=>JSON.parse(JSON.stringify(x)))), B=device(srv,[o1,o2].map(x=>JSON.parse(JSON.stringify(x))));
    const [ra,rb]=await Promise.all([A.stornoInvoice('i1'), B.stornoInvoice('i2')]);
    const nums=[ra.doc.number, rb.doc.number].sort();
    assert(nums[0]==='ST-DE-'+Y+'-0001' && nums[1]==='ST-DE-'+Y+'-0002', 'integrity: two different invoices cancelled at the same time get two different consecutive numbers');
  }
  { // answer lost after the server saved it: the retry gets the same document, never a second one
    const srv=makeSrv(), o=issued('i1','RE-DE-'+Y+'-0001','c1',119); srvInvoice(srv,o);
    const A=device(srv,[JSON.parse(JSON.stringify(o))]);
    srv.loseNextAnswer=1;
    const r1=await A.stornoInvoice('i1');
    assert(r1.error==='OFFLINE' && JSON.parse(vm.runInContext('JSON.stringify(db.invoices.length)',A))===1 && !JSON.parse(vm.runInContext('JSON.stringify(db.invoices[0].status||"")',A)), 'integrity: with a lost answer the app does not show the cancellation as done');
    const r2=await A.stornoInvoice('i1');
    assert(r2.doc && r2.doc.number==='ST-DE-'+Y+'-0001' && srv.invoices.filter(x=>/^ST-/.test(x.invoice_number||'')).length===1 && srv.counters['de|ST|'+Y]===1, 'integrity: the retry repeats the same request: same number, no second document, no skipped number');
    assert(JSON.parse(vm.runInContext('JSON.stringify(db.invoices.length)',A))===2 && JSON.parse(vm.runInContext('JSON.stringify(db.invoices[0].status)',A))==='storno', 'integrity: only now the original is marked and the document is on this device');
    const r3=await A.stornoInvoice('i1'); assert(r3.error==='NOT_POSSIBLE', 'integrity: a third attempt does nothing');
  }
  { // offline: nothing is changed
    const srv=makeSrv(), o=issued('i1','RE-DE-'+Y+'-0001','c1',119); srvInvoice(srv,o); srv.offline=true;
    const A=device(srv,[JSON.parse(JSON.stringify(o))]), r=await A.stornoInvoice('i1');
    assert(r.error==='OFFLINE' && JSON.parse(vm.runInContext('JSON.stringify(db.invoices.length+"|"+db.journal.length)',A))==='1|0', 'integrity: offline the cancellation is refused and nothing changes (no document, no journal entry)');
  }
  { // missing RPC with a configured client
    const srv=makeSrv(), o=issued('i1','RE-DE-'+Y+'-0001','c1',119); srvInvoice(srv,o); srv.unavailable=true;
    const A=device(srv,[JSON.parse(JSON.stringify(o))]), r=await A.stornoInvoice('i1');
    assert(r.error==='OFFLINE' && A.W_.stornoSeq===0 && A.db.invoices.length===1,'integrity: no local ST fallback on a cloud workshop');
    A.supabaseClient=null;
    const local=await A.stornoInvoice('i1');
    assert(local.doc?.numberSource==='local' && local.doc.number==='ST-DE-'+Y+'-0001','integrity: standalone mode retains local cancellation');
  }
  { // not a member: refused, nothing changes
    const srv=makeSrv(), o=issued('i1','RE-DE-'+Y+'-0001','c1',119); srvInvoice(srv,o); srv.members=false;
    const A=device(srv,[JSON.parse(JSON.stringify(o))]), r=await A.stornoInvoice('i1');
    assert(r.error==='DENIED' && JSON.parse(vm.runInContext('JSON.stringify(db.invoices.length)',A))===1, 'integrity: a user without membership cannot cancel');
  }
  { // two quick taps on the same device
    const srv=makeSrv(), o=issued('i1','RE-DE-'+Y+'-0001','c1',119); srvInvoice(srv,o);
    const A=device(srv,[JSON.parse(JSON.stringify(o))]);
    const [r1,r2]=await Promise.all([A.stornoInvoice('i1'), A.stornoInvoice('i1')]);
    assert([r1,r2].filter(r=>r.doc).length===1 && [r1,r2].some(r=>r.error==='BUSY') && srv.counters['de|ST|'+Y]===1, 'integrity: a double tap runs only one cancellation');
  }
  { // regular invoices: numbers from the server counter
    const srv=makeSrv(), A=device(srv,[]), B=device(srv,[]);
    const oa={}, ob={};
    const [na,nb]=await Promise.all([A.reserveInvoiceNumber(oa), B.reserveInvoiceNumber(ob)]);
    assert(na!==nb && [na,nb].sort().join()==='RE-DE-'+Y+'-0001,RE-DE-'+Y+'-0002' && oa.numberSource==='server', 'integrity: two devices never get the same invoice number');
    assert(await A.reserveInvoiceNumber(oa)===na && srv.counters['de|RE|'+Y]===2, 'integrity: asking again for the same document returns the same number (no gap)');
    const fresh={}; srv.loseNextAnswer=0;
    const n3=await A.reserveInvoiceNumber(fresh); assert(n3==='RE-DE-'+Y+'-0003', 'integrity: the next document continues without a gap');
    const st=device(srv,[{id:'x',companyId:'de',number:'RE-DE-'+Y+'-0007'}]);
    assert(await st.reserveInvoiceNumber({})==='RE-DE-'+Y+'-0008', 'integrity: a number this device already knows (issued earlier) is never reused: the counter jumps ahead');
    srv.offline=true; const off={}; const nl=await A.reserveInvoiceNumber(off);
    assert(nl==='' && !off.numberSource && off.numberError==='OFFLINE', 'integrity: offline no number is given (the invoice stays a draft); two devices can no longer issue the same local number (review 12.12.2026, P0-05)');
  }

  /* ---- 4. backup and restore, in a separate environment ---- */
  const webcrypto=require('crypto').webcrypto;
  const bsb={TextEncoder, TextDecoder, Uint8Array, crypto:webcrypto, console, JSON, Math, Date, Object, Array, Promise, Number, String, RegExp, Error}; bsb.window=bsb; vm.createContext(bsb);
  vm.runInContext(fs.readFileSync(path.join(root,'js/backup.js'),'utf8'), bsb);
  const BK=bsb.WP.Backup;
  function fakeStorage(){
    const buckets={};
    return {buckets, from(b){ buckets[b]=buckets[b]||{};
      return {
        async upload(p, bytes, o){ if(buckets[b][p] && !(o&&o.upsert)) return {error:{message:'The resource already exists'}}; buckets[b][p]={bytes:Buffer.from(bytes), type:o&&o.contentType}; return {error:null}; },
        async download(p){ const f=buckets[b][p]; if(!f) return {error:{message:'not found'}, data:null}; return {error:null, data:{type:f.type, async arrayBuffer(){ return f.bytes.buffer.slice(f.bytes.byteOffset, f.bytes.byteOffset+f.bytes.length); }}}; }
      }; } };
  }
  const bigPhoto='data:image/jpeg;base64,'+'A1b2'.repeat(9000), repairPhoto='data:image/jpeg;base64,'+'Zz9y'.repeat(8000);
  function workshopDb(){
    const inv=(n,idn,total,extra)=>Object.assign({id:idn, cloudId:'ci-'+idn, companyId:'ws_1', number:n, type:'Rechnung', date:'2026-12-01T10:00:00.000Z', total, net:r(total/1.19), vehicleId:'v1', customerId:'c1', updatedAt:'2026-12-01T10:00:00.000Z', lines:[{name:'A',qty:1,price:r(total/1.19),tax:19}]}, extra||{});
    function r(x){ return Math.round(x*100)/100; }
    return {settings:{}, companies:[{id:'ws_1',name:'Test',profile:{x:1}},{id:'de',name:'Other'}],
      customers:[{id:'c1',cloudId:'cc1',companyId:'ws_1',name:'Kunde A',updatedAt:'2026-12-01T09:00:00.000Z'},{id:'cx',companyId:'de',name:'Fremd'}],
      vehicles:[{id:'v1',cloudId:'cv1',companyId:'ws_1',customerId:'c1',plate:'B-AB 1',photo:bigPhoto,updatedAt:'2026-12-01T09:00:00.000Z'}],
      repairs:[{id:'r1',cloudId:'cr1',companyId:'ws_1',vehicleId:'v1',photos:[{url:repairPhoto},{url:'small'}],updatedAt:'2026-12-01T09:00:00.000Z'}],
      invoices:[inv('RE-WS-2026-0001','i1',119), inv('ST-WS-2026-0001','i2',-119,{type:'Stornorechnung',stornoOf:'i1'}), inv('RE-WS-2026-0002','i3',238), inv('RE-WS-2026-0003','i4',50,{lifecycle:'draft'})],
      archive:[{id:'a1',companyId:'ws_1',invoiceId:'i1',locked:true,html:'<p>x</p>'}],
      expenses:[{id:'e1',cloudId:'ce1',companyId:'ws_1',amount:20,receipt:'storage:ws_1/ausgaben/1-a.jpg'}],
      purchases:[{id:'p1',companyId:'ws_1',receipt:'storage:ws_1/einkauf/2-b.pdf'}],
      cashBooks:{ws_1:{companyId:'ws_1',entries:[{seq:1,type:'opening',amount:100,tse:{}},{seq:2,type:'sale',amount:19.9,tse:{}}],closings:[],sync:{entries:2,closings:0}}},
      audit:[{companyId:'ws_1'}]};
  }
  {
    const src=workshopDb(), st=fakeStorage();
    st.from('workshop-receipts'); const rc=st.buckets['workshop-receipts'];
    rc['ws_1/ausgaben/1-a.jpg']={bytes:Buffer.from('JPEGDATA-1'),type:'image/jpeg'}; rc['ws_1/einkauf/2-b.pdf']={bytes:Buffer.from('%PDF-2'),type:'application/pdf'};
    const sb={storage:st};
    const built=BK.build(src,'ws_1', '2026-12-05T10:00:00.000Z');
    assert(built.pack.vehicles[0].photo==='' && built.pack.repairs[0].photos[0].url==='' && built.pack.repairs[0].photos[1].url==='small' && built.blobs.length===2 && built.pack.manifest.omitted.length===2, 'integrity: big pictures are taken out of the snapshot and listed in the manifest, not silently dropped');
    assert(JSON.stringify(built.pack.manifest.files.map(f=>f.ref))===JSON.stringify(['storage:ws_1/ausgaben/1-a.jpg','storage:ws_1/einkauf/2-b.pdf']) && built.pack.manifest.complete===false, 'integrity: receipts are listed; before the files are copied the snapshot is NOT complete');
    assert(JSON.parse(JSON.stringify(built.pack.customers.map(c=>c.companyId)))[0]==='ws_1' && built.pack.customers.length===1 && !built.pack.audit && !built.pack.companies, 'integrity: only this workshop\'s rows are in the snapshot (no other workshop, no audit log)');
    const ok=await BK.backupFiles(sb,'ws_1',built); await BK.seal(built.pack);
    assert(ok===true && built.pack.manifest.complete===true && built.pack.manifest.files.every(f=>f.sha256) && built.pack.manifest.omitted.every(o=>o.sha256) && Object.keys(st.buckets['workshop-backup-files']).length===4, 'integrity: pictures and receipts are copied into the backup bucket with fingerprints; only then the snapshot is complete');
    const m=built.pack.manifest.sums;
    assert(m.issuedInvoices===3 && m.invoiceTotal===238 && m.cashBalance===119.9, 'integrity: the manifest records the issued invoices (drafts excluded), their total and the cash balance');
    assert((await BK.verify(JSON.parse(JSON.stringify(built.pack)))).ok===true, 'integrity: a correct snapshot verifies');
    const t1=JSON.parse(JSON.stringify(built.pack)); t1.invoices[0].total=1; assert((await BK.verify(t1)).ok===false, 'integrity: a changed amount is detected and the snapshot refused');
    const t2=JSON.parse(JSON.stringify(built.pack)); t2.customers.pop(); assert((await BK.verify(t2)).ok===false, 'integrity: a missing record is detected');
    const t3=JSON.parse(JSON.stringify(built.pack)); t3.customers[0].name='X'; assert((await BK.verify(t3)).ok===false, 'integrity: a changed text is detected by the fingerprint');
    assert((await BK.verify({customers:[]})).legacy===true, 'integrity: an old snapshot without manifest is recognised as legacy');
    // -- full restore into a separate, empty environment, receipts lost
    const wire=JSON.parse(JSON.stringify(built.pack));
    delete rc['ws_1/ausgaben/1-a.jpg']; rc['ws_1/einkauf/2-b.pdf'].bytes=Buffer.from('DAMAGED');
    const fr=await BK.restoreFiles(sb, wire);
    assert(fr.ok && Buffer.from(rc['ws_1/ausgaben/1-a.jpg'].bytes).toString()==='JPEGDATA-1' && Buffer.from(rc['ws_1/einkauf/2-b.pdf'].bytes).toString()==='%PDF-2', 'integrity: lost and damaged receipts are put back from the backup bucket, byte for byte');
    assert(wire.vehicles[0].photo===bigPhoto && wire.repairs[0].photos[0].url===repairPhoto, 'integrity: the big pictures come back into their records, identical');
    const fresh={settings:{}, companies:[{id:'ws_1',name:'Test'}], customers:[], vehicles:[], repairs:[], invoices:[], archive:[], expenses:[], purchases:[], cashBooks:{}};
    BK.apply(fresh,'ws_1',wire,'2026-12-05T12:00:00.000Z');
    const same=(k)=>JSON.stringify(fresh[k].map(x=>{ const c=Object.assign({},x); delete c.updatedAt; return c; }))===JSON.stringify(src[k].filter(x=>x.companyId==='ws_1').map(x=>{ const c=Object.assign({},x); delete c.updatedAt; return c; }));
    assert(['customers','vehicles','repairs','invoices','archive','expenses','purchases'].every(same), 'integrity: after a full restore every record of every list equals the original (ignoring the new update stamp)');
    assert(JSON.stringify(fresh.cashBooks.ws_1)===JSON.stringify(src.cashBooks.ws_1) && BK.sums(Object.assign({}, fresh, {cashBook:fresh.cashBooks.ws_1, invoices:fresh.invoices})).invoiceTotal===238, 'integrity: cash book, invoice count and amounts are identical after the restore');
    assert(fresh.invoices.every(i=>fresh.vehicles.some(v=>v.id===i.vehicleId) && fresh.customers.some(c=>c.id===i.customerId)) && fresh.vehicles.every(v=>fresh.customers.some(c=>c.id===v.customerId)), 'integrity: relations (invoice to vehicle and customer, vehicle to customer) are intact');
    assert(fresh.invoices.some(i=>i.number==='ST-WS-2026-0001') && fresh.invoices.some(i=>i.lifecycle==='draft'), 'integrity: cancellation documents and drafts are restored too');
    // -- restore on a device that has newer work, then the sync runs
    const dev=workshopDb(); dev.customers.push({id:'c2',cloudId:'cc2',companyId:'ws_1',name:'Neu nach Sicherung',updatedAt:'2026-12-04T10:00:00.000Z'});
    dev.invoices.push({id:'i9',cloudId:'ci-i9',companyId:'ws_1',number:'RE-WS-2026-0009',total:500,updatedAt:'2026-12-04T11:00:00.000Z'});
    dev.customers[0].name='Kunde A (geändert nach Sicherung)'; dev.customers[0].updatedAt='2026-12-04T09:00:00.000Z';
    dev.invoices[0].total=119; dev.cashBooks.ws_1.entries.push({seq:3,type:'sale',amount:5,tse:{}});
    const res=BK.apply(dev,'ws_1',wire,'2026-12-05T12:00:00.000Z');
    assert(dev.invoices.some(i=>i.number==='RE-WS-2026-0009') && res.kept.invoices===1 && dev.cashBooks.ws_1.entries.length===3, 'integrity: a restore never removes an issued invoice or a cash movement that is newer than the snapshot');
    assert(!dev.customers.some(c=>c.id==='c2') && res.removed.customers.join()==='cc2', 'integrity: a customer created after the snapshot is removed locally and remembered');
    // the sync afterwards: the cloud still holds the newer rows
    const merge=new Function('db','session','window','WP', fs.readFileSync(path.join(root,'js/core.js'),'utf8').match(/function mergeByCompany[\s\S]*?\nfunction cloudCompanyFilter/)[0].replace(/\nfunction cloudCompanyFilter$/,'')+'\nreturn mergeByCompany;')(dev,{company:{id:'ws_1'}},{WP:bsb.WP},bsb.WP);
    const cloudRows=[{id:'c_cloud_cc1',cloudId:'cc1',companyId:'ws_1',name:'Kunde A (geändert nach Sicherung)',updatedAt:'2026-12-04T09:00:00.000Z'},{id:'c_cloud_cc2',cloudId:'cc2',companyId:'ws_1',name:'Neu nach Sicherung',updatedAt:'2026-12-04T10:00:00.000Z'}];
    const won=merge('customers', cloudRows);
    assert(dev.customers.find(c=>c.cloudId==='cc1').name==='Kunde A' && won.some(w=>w.cloudId==='cc1'), 'integrity: after the restore the sync does not bring the newer cloud version back; the restored record wins and is sent to the cloud');
    assert(!dev.customers.some(c=>c.cloudId==='cc2'), 'integrity: the sync does not bring back a record the restore removed');
    const changed=[{id:'c_cloud_cc2',cloudId:'cc2',companyId:'ws_1',name:'Neu nach Sicherung',updatedAt:'2026-12-06T10:00:00.000Z'}]; merge('customers', changed);
    assert(dev.customers.some(c=>c.cloudId==='cc2'), 'integrity: a record changed after the restore is accepted again');
  }

  /* ---- 5. two virtual cash registers, two sessions, two workshops (test data only, TSE simulated) ---- */
  function tseSim(){ let n=0; return {name:'SIMULATION', async sign(e){ n++; return {serial:'SIM-SERIAL', counter:String(n), signature:'SIG'+e.seq+'-'+e.type+'-'+e.amount, start:e.at, finish:e.at, txNumber:String(n)}; }}; }
  const at=(h,m)=>'2026-12-05T'+String(h).padStart(2,'0')+':'+String(m||0).padStart(2,'0')+':00.000Z';
  {
    const srv=makeServer(pk), sb=srv.client(), prov=tseSim();
    const A=C.newBook('wsA'), B=C.newBook('wsB'); A.sync={entries:0,closings:0}; B.sync={entries:0,closings:0};
    await C.record(A,{type:'opening',amount:100,at:at(8),note:'Anfang'},prov);
    await C.record(B,{type:'opening',amount:50,at:at(8),note:'Anfang'},prov);
    await C.record(A,{type:'sale',amount:119,at:at(9),invoiceId:'i1',invoiceNumber:'RE-A-1'},prov);
    await C.record(A,{type:'deposit',amount:30,at:at(10),note:'Einlage'},prov);
    await C.record(A,{type:'withdrawal',amount:20,at:at(11),note:'Porto'},prov);
    await C.record(B,{type:'sale',amount:10,at:at(9),invoiceId:'j1',invoiceNumber:'RE-B-1'},prov);
    await C.record(A,C.counterEntryData(A,2,at(12),'u'),prov);                                   // refund of the sale
    assert(A.entries.map(e=>e.seq).join()==='1,2,3,4,5' && B.entries.map(e=>e.seq).join()==='1,2' && C.balance(A)===110 && C.balance(B)===60, 'integrity: two registers keep their own numbers and balances (A 110,00 / B 60,00)');
    let dup=''; try{ C.buildEntry(A,{type:'sale',amount:119,at:at(13),invoiceId:'i1',invoiceNumber:'RE-A-1'}); dup='none'; }catch(e){ dup=e.code; }
    try{ C.buildEntry(B,{type:'sale',amount:10,at:at(13),invoiceId:'j1',invoiceNumber:'RE-B-1'}); dup+='/none'; }catch(e){ dup+='/'+e.code; }
    assert(dup==='none/DUPLICATE', 'integrity: the same cash payment cannot be booked twice for one invoice (a repeated request is refused); after a refund it can be booked again');
    const z=C.buildClosing(A,{counted:'110,00',at:at(18),user:'u'});
    assert(z.expected===110 && z.difference===0 && z.sums.sale===119 && z.sums.refund===-119 && z.sums.deposit===30 && z.sums.withdrawal===-20 && B.closings.length===0 && C.verify(A).length===0 && C.verify(B).length===0, 'integrity: sale, deposit, withdrawal, refund, count and closing add up; the other register has no closing');
    // network goes away in the middle of the sync, comes back
    srv.offline=true; assert(await C.pushCloud(sb,A)===false && A.sync.entries===0, 'integrity: no network: nothing is marked as sent');
    srv.offline=false; srv.loseNextAnswer=1; await C.pushCloud(sb,A); assert(A.sync.entries===0 || A.sync.entries<5, 'integrity: a lost answer in the middle does not advance the marker past what is proven');
    assert(await C.pushCloud(sb,A)===true && await C.pushCloud(sb,B)===true && A.sync.entries===5 && A.sync.closings===1 && B.sync.entries===2, 'integrity: after reconnecting both registers are sent completely, each once');
    assert(srv.tables.cash_entries.filter(r=>r.company_id==='wsA').length===5 && srv.tables.cash_entries.filter(r=>r.company_id==='wsB').length===2 && srv.tables.cash_closings.length===1, 'integrity: the server holds 5 + 2 movements and 1 closing, no duplicates');
    // second session of register A (another device), reopened app (JSON round trip)
    const A2=C.newBook('wsA'); A2.sync={entries:0,closings:0};
    assert(await C.pullCloud(sb,A2)===true && A2.entries.length===5 && A2.closings.length===1 && C.balance(A2)===110 && C.verify(A2).length===0 && !A2.entries.some(e=>e.companyId==='wsB'), 'integrity: a second device of register A takes over exactly A\'s movements and closing and nothing of B');
    const reopened=JSON.parse(JSON.stringify(A2)); await C.record(reopened,{type:'sale',amount:5,at:at(19),invoiceId:'i2',invoiceNumber:'RE-A-2'},prov);
    assert(reopened.entries.length===6 && reopened.entries[5].seq===6 && C.verify(reopened).length===0, 'integrity: after reopening the app (book read back from storage) numbering continues without a gap');
    // both sessions book at the same moment: one wins the number, the other is a conflict, nothing is lost or renumbered
    await C.record(A,{type:'sale',amount:7,at:at(20),invoiceId:'i3',invoiceNumber:'RE-A-3'},prov);
    await C.record(A2,{type:'sale',amount:8,at:at(20),invoiceId:'i4',invoiceNumber:'RE-A-4'},prov);
    const p1=await C.pushCloud(sb,A), p2=await C.pushCloud(sb,A2);
    assert(p1===true && p2===false && A2.conflict && A2.entries[5].amount===8 && srv.tables.cash_entries.filter(r=>r.company_id==='wsA'&&r.seq===6).length===1, 'integrity: two sessions booking at once: the first is stored, the second is flagged as a conflict and keeps its movement un-renumbered');
    // workshops are isolated: B never sees A
    const B2=C.newBook('wsB'); B2.sync={entries:0,closings:0}; await C.pullCloud(sb,B2);
    assert(B2.entries.length===2 && B2.entries.every(e=>e.companyId==='wsB') && C.balance(B2)===60, 'integrity: workshop B only ever receives its own movements');
  }
  { // the whole cycle: customer, vehicle, order, draft, issue, cancel and correct, cash payment, sync, backup, restore
    const srv=makeSrv(), sb=srv.client(), prov=tseSim();
    const orig=issued('i1','','c1',119); orig.cloudId=null;
    const D=device(srv,[]);
    vm.runInContext(`db.customers=[{id:'c1',cloudId:'cc1',companyId:'de',name:'Kunde'}]; db.vehicles=[{id:'v1',cloudId:'cv1',companyId:'de',customerId:'c1',plate:'B-X 1'}]; db.repairs=[{id:'r1',companyId:'de',vehicleId:'v1',status:'delivered'}];`, D);
    const draft={id:'d1', companyId:'de', vehicleId:'v1', customerId:'c1', repairId:'r1', lifecycle:'draft', total:119, net:100, tax:19, lines:[{name:'Teil',qty:1,price:100,tax:19}], date:'2026-12-05T08:00:00.000Z'};
    const n1=await D.reserveInvoiceNumber(draft); draft.number=n1; delete draft.lifecycle; draft.cloudId='cloud-i1'; draft.updatedAt='2026-12-05T09:00:00.000Z';
    srv.invoices.push({id:'cloud-i1',company_id:'de',invoice_number:n1,metadata:{}}); vm.runInContext('db.invoices.push('+JSON.stringify(draft)+')',D);
    const cashBook=C.newBook('de'); await C.record(cashBook,{type:'opening',amount:10,at:at(8),note:'A'},prov); await C.record(cashBook,{type:'sale',amount:119,at:at(9),invoiceId:'d1',invoiceNumber:n1},prov);
    const st=await D.stornoInvoice('d1');
    const n2=await D.reserveInvoiceNumber({}); 
    assert(st.doc && st.doc.number==='ST-DE-'+Y+'-0001' && n1==='RE-DE-'+Y+'-0001' && n2==='RE-DE-'+Y+'-0002', 'integrity: full cycle: draft number, issue, cancellation with its own number, correction invoice with the next number');
    cashBook.sync={entries:0,closings:0}; await C.record(cashBook,C.counterEntryData(cashBook,2,at(10),'u'),prov);
    assert(await C.pushCloud(sb,cashBook)===true && C.balance(cashBook)===10, 'integrity: full cycle: the cash refund of the cancelled invoice is booked and synchronised');
    const dbState=JSON.parse(vm.runInContext('JSON.stringify(db)',D)); dbState.settings={}; dbState.companies=[{id:'de'}]; dbState.cashBooks={de:cashBook};
    const built=BK.build(dbState,'de','2026-12-05T20:00:00.000Z'); await BK.seal(built.pack);
    const fresh={settings:{}, companies:[{id:'de'}], customers:[], vehicles:[], repairs:[], invoices:[], journal:[], cashBooks:{}};
    assert((await BK.verify(JSON.parse(JSON.stringify(built.pack)))).ok, 'integrity: full cycle: the snapshot verifies'); BK.apply(fresh,'de',JSON.parse(JSON.stringify(built.pack)),'2026-12-06T08:00:00.000Z');
    assert(fresh.invoices.length===2 && fresh.invoices.map(i=>i.total).reduce((a,b)=>a+b,0)===0 && fresh.invoices.find(i=>i.stornoOf==='d1') && fresh.cashBooks.de.entries.length===3 && fresh.customers.length===1 && fresh.repairs.length===1, 'integrity: full cycle: after restore invoice and cancellation sum to zero, cash book has 3 movements, customer/vehicle/order are back');
  }
  return {C, load, makeServer};
};
