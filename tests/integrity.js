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
  { // function not installed yet: old behaviour, marked as local
    const srv=makeSrv(), o=issued('i1','RE-DE-'+Y+'-0001','c1',119); srvInvoice(srv,o); srv.unavailable=true;
    const A=device(srv,[JSON.parse(JSON.stringify(o))]), r=await A.stornoInvoice('i1');
    assert(r.doc && r.doc.numberSource==='local' && r.doc.number==='ST-DE-'+Y+'-0001', 'integrity: without the server function the old local numbering still works and the document says numberSource=local');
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
    assert(off.numberSource==='local' && /^RE-DE-/.test(nl), 'integrity: offline the local counter is used and the invoice is marked numberSource=local so the database check can catch a clash');
  }
  return {C, load, makeServer};
};
