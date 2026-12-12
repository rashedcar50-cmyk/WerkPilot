// Regression tests for the findings of the independent review of 12.12.2026 (commit 04880fd).
// Each block names the finding it guards. Called from run.js with its assert().
const fs=require('fs'), vm=require('vm'), path=require('path');
module.exports=async function(assert, root){
  const read=f=>fs.readFileSync(path.join(root,f),'utf8');
  function core(){
    const sb={ console, window:{addEventListener:()=>{}}, localStorage:{getItem:()=>null,setItem:()=>{},removeItem:()=>{}}, document:{createElement:()=>({}), querySelectorAll:()=>[]} };
    vm.createContext(sb); vm.runInContext(read('js/core.js'), sb); return sb;
  }
  const fn=(src,name)=>{ const m=src.match(new RegExp('function '+name+'\\([^)]*\\)\\{[\\s\\S]*?\\n\\}')); return m?m[0]:''; };

  /* ---- P0-01: a login without a confirmed membership opens nothing ---- */
  {
    const sb=core();
    vm.runInContext(`db={companies:[{id:'de',name:'A'},{id:'ws_2',name:'B'}], cloudUsers:{}, settings:{}}; session=null; this.db=db;`, sb);
    const has=vm.runInContext(`typeof settleMemberships==='function'`, sb);
    assert(has, 'P0-01: settleMemberships() decides what a login may open');
    const run=(code)=>{ try{ return vm.runInContext(code, sb); }catch(e){ return 'ERR '+e.message; } };
    assert(run(`resolveCloudProfile('new@x.de').role`)!=='developer', 'P0-01: an e-mail never seen on this device is not made developer');
    assert(run(`var p1=resolveCloudProfile('new@x.de'); settleMemberships(p1, {ok:true, rows:[]}, {})`)==='none', 'P0-01: the server says "no active membership" -> no access');
    assert(run(`session={user:p1}; visibleCompanies().length`)===0, 'P0-01: without membership no workshop of this device is visible');
    assert(run(`var p2=resolveCloudProfile('off@x.de'); settleMemberships(p2, null, {})`)==='unknown', 'P0-01: memberships not loaded (timeout) and never seen before -> no access, not "all workshops"');
    assert(run(`settleMemberships(p2, {ok:false, rows:[]}, {})`)==='unknown', 'P0-01: a failed request is not read as "no memberships"');
    assert(run(`session={user:p2}; visibleCompanies().length`)===0, 'P0-01: an unconfirmed login sees no workshop');
    assert(run(`var p3=resolveCloudProfile('m@x.de'); settleMemberships(p3, {ok:true, rows:[{company_id:'ws_2',role:'mechanic',active:true}]}, {})`)==='ok', 'P0-01: a confirmed membership opens its workshop');
    assert(run(`session={user:p3}; visibleCompanies().map(c=>c.id).join()`)==='ws_2' && run(`roleForCompany(p3,'ws_2')`)==='mechanic', 'P0-01: role and workshop come from the membership only');
    assert(run(`var p4=resolveCloudProfile('m@x.de'); settleMemberships(p4, null, {})`)==='cached' && run(`session={user:p4}; visibleCompanies().map(c=>c.id).join()`)==='ws_2' && run(`roleForCompany(p4,'ws_2')`)==='mechanic',
      'P0-01: without network the membership confirmed at the last login is used, nothing wider');
    assert(run(`var p5=resolveCloudProfile('m@x.de'); settleMemberships(p5, {ok:true, rows:[{company_id:'ws_2',role:'mechanic',active:false}]}, {})`)==='none' && run(`settleMemberships(resolveCloudProfile('m@x.de'), null, {})`)==='unknown',
      'P0-01: a membership switched off on the server also clears the copy on the device');
    assert(run(`roleForCompany({role:'developer', roles:{de:'boss'}}, 'de')`)!=='developer', 'P0-01: an unknown role never falls back to developer');
    const ap=read('js/app.js'), au=read('js/auth.js');
    const body=ap.slice(ap.indexOf('async function completeLogin'), ap.indexOf('\n}', ap.indexOf('async function completeLogin')));
    assert(/settleMemberships\(profile, m, user\.user_metadata\)/.test(body) && !/\|\|db\.companies\[0\]/.test(body), 'P0-01: completeLogin uses the decision and has no fallback to the first workshop of the device');
    assert(/access==='none'\|\|access==='unknown'|access!=='ok'&&access!=='cached'/.test(body) && /signOutCloud/.test(body), 'P0-01: no access -> no session, the cloud login is closed again');
    assert(/m\.error \|\| !Array\.isArray\(m\.data\)\) return \{ok:false/.test(au), 'P0-01: loadMemberships reports a failed request as failed');
  }

  /* ---- P0-02: purchases of two workshops are never merged ---- */
  {
    const sb=core();
    vm.runInContext(`db={purchases:[{id:'p1', companyId:'ws_a', supplier:'Lieferant', invoice_number:'R-100', total_amount:10, updatedAt:'2026-01-01T00:00:00.000Z'}]}; session={company:{id:'ws_b'}}; this.db=db;`, sb);
    vm.runInContext(`upsertRow('purchases', {id:'p2', companyId:'ws_b', supplier:'Lieferant', invoice_number:'R-100', total_amount:99, updatedAt:'2026-01-02T00:00:00.000Z'})`, sb);
    const rows=vm.runInContext(`JSON.stringify(db.purchases.map(p=>[p.id,p.companyId,p.total_amount]))`, sb);
    assert(rows==='[["p1","ws_a",10],["p2","ws_b",99]]', 'P0-02: same supplier and invoice number in two workshops stay two purchases ('+rows+')');
    vm.runInContext(`upsertRow('purchases', {id:'p9', companyId:'ws_a', supplier:'Lieferant', invoice_number:'R-100', total_amount:11, updatedAt:'2026-01-03T00:00:00.000Z'})`, sb);
    assert(vm.runInContext(`db.purchases.length===2 && db.purchases[0].total_amount===11 && db.purchases[0].companyId==='ws_a'`, sb), 'P0-02: inside one workshop the purchase is still found by supplier and number');
    vm.runInContext(`db.invoices=[{id:'i1', cloudId:'77', companyId:'ws_a', number:'RE-1'}]; upsertRow('invoices', {id:'ix', cloudId:'77', companyId:'ws_b', number:'RE-1', updatedAt:'2026-02-01T00:00:00.000Z'})`, sb);
    assert(vm.runInContext(`db.invoices[0].companyId`, sb)==='ws_a', 'P0-02: a merge never changes the workshop a row belongs to');
  }

  /* ---- P0-03: stock, prices and article memory are per workshop ---- */
  {
    const src=read('js/invoice-edit.js');
    const mk=()=>{ const db={inventory:[{id:'n1',companyId:'ws_a',sku:'OX1',name:'Filter',sell:20,buy:10}], katyCache:[], invoices:[{companyId:'ws_a', lines:[{sku:'ZZ9',name:'Alt',price:5}]}]}, session={company:{id:'ws_b'}};
      const f=new Function('db','session','save','id', fn(src,'lookupKatyArticle')+fn(src,'rememberKatyArticle')+fn(src,'importHenryArticles')+'; return {look:lookupKatyArticle, remember:rememberKatyArticle, imp:importHenryArticles};');
      return Object.assign(f(db,session,()=>{},()=>'n_new'), {db, session}); };
    const A=mk();
    assert(A.look('OX1')===null && A.look('ZZ9')===null, 'P0-03: workshop B does not find stock or invoice lines of workshop A');
    A.session.company.id='ws_a';
    assert(A.look('OX1') && A.look('OX1').price===20, 'P0-03: workshop A finds its own article');
    A.remember({sku:'K1',name:'Kerze',price:80}); A.session.company.id='ws_b';
    assert(A.look('K1')===null, 'P0-03: the article memory of workshop A is not offered in workshop B');
    A.remember({sku:'K1',name:'Kerze',price:30});
    assert(A.look('K1').price===30 && (A.session.company.id='ws_a') && A.look('K1').price===80, 'P0-03: the same article number keeps its own price in each workshop');
    const B=mk();
    B.imp('OX1;Filter neu;80,00');
    const a=B.db.inventory.find(x=>x.companyId==='ws_a'), b=B.db.inventory.find(x=>x.companyId==='ws_b');
    assert(a.sell===20 && a.name==='Filter' && b && b.sell===80, 'P0-03: an article import in workshop B does not change the stock row of workshop A');
  }

  /* ---- P1-01: a VAT rate of 0 % stays 0 % ---- */
  {
    const ip=read('js/invoice-print.js');
    const f=new Function(fn(ip,'taxRate')+fn(ip,'lineSum')+fn(ip,'isLaborLine')+fn(ip,'computeInvoiceTotals')+'; return {tot:computeInvoiceTotals, rate:typeof taxRate==="function"?taxRate:null};')();
    const tt=f.tot([{name:'Export', qty:1, price:100, tax:0, kind:'parts'}], 0);
    assert(tt.total===100 && tt.vat===0, 'P1-01: a line with 0 % VAT is not charged 19 % (total '+tt.total+')');
    assert(f.tot([{name:'x', qty:1, price:100, kind:'parts'}], 0).total===119 && f.tot([{name:'x', qty:1, price:100, tax:'', kind:'parts'}], 0).total===119, 'P1-01: a line without a rate still gets the standard rate');
    assert(f.rate && f.rate(0)===0 && f.rate('0')===0 && f.rate(undefined)===19 && f.rate('',7)===7 && f.rate(null,undefined)===19, 'P1-01: taxRate() reads 0 as 0 and only a missing value as the default');
    const all=['js/invoice-print.js','js/invoice-edit.js','js/cloud.js','js/lookup.js','js/tax-book.js','js/invoice-lifecycle.js'].map(read).join('\n');
    assert(!/tax\|\|19|taxPercent\|\|19|tax\|\|x\.tax\|\|19|tax\|\|payload\.tax\|\|19/.test(all), 'P1-01: no "rate || 19" is left in the invoice code');
  }

  /* ---- P1-15: a restore whose files could not be put back does not report plain success ---- */
  {
    const cl=read('js/cloud.js'), ap=read('js/app.js');
    const body=fn(cl,'restoreWorkshopBackup');
    assert(/return files\.ok \? true : \{partial:true, problems:files\.problems\};/.test(body), 'P1-15: restoreWorkshopBackup returns the missing files instead of plain "true"');
    assert(/ok&&ok\.partial/.test(ap), 'P1-15: the screen says that documents or pictures are missing');
  }

  /* ---- P1-16: Teiltool documents are matched against the purchases of the open workshop only ---- */
  {
    const TT=require(path.join(root,'js/teiltool-belege.js'));
    const row={id:'gid://shopify/Order/555', name:'#1005', total:'119.00', tax:'19.00', paid:'PAID', outstanding:'0', invoice:{nr:'RE-1005', date:'2026-12-04'}, corrections:[]};
    const other=[{companyId:'ws_a', invoice_number:'RE-1005', payment_status:'pending', source:'teiltool'}];
    const p=TT.plan(other, [row], 'ws_b');
    assert(p.add.length===1 && p.paid.length===0, 'P1-16: a purchase of another workshop with the same number neither blocks the booking nor is marked paid');
    assert(TT.plan(other, [row], 'ws_a').add.length===0 && TT.plan(other, [row]).add.length===0, 'P1-16: in the own workshop (and without a workshop given) the document is booked once, as before');
    assert(/plan\(db\.purchases, rows, session\.company\.id\)/.test(read('js/teiltool-belege.js')), 'P1-16: sync passes the open workshop');
  }

  /* ---- P2-08: cancellation numbers above 9999 are not cut ---- */
  {
    const sql=read('supabase/integrity/migration-numbering.sql');
    assert(!/lpad\(n::text, 4, '0'\)/.test(sql) && /lpad\(n::text, greatest\(4, length\(n::text\)\), '0'\)/.test(sql), 'P2-08: the cancellation number is padded to at least 4 digits and never shortened');
  }

  /* ---- P2-05: a failed correction booking is counted and shown, not swallowed ---- */
  {
    const tb=read('js/teiltool-belege.js');
    assert(!/\}catch\(e\)\{\}\s*\n\s*\}\s*\n\s*if\(n\)\{ save\(\)/.test(tb) && /failed\+\+/.test(tb), 'P2-05: errors while booking corrections are counted');
  }
};
