/* Invoice HTML layout */
function workshopInfo(){
  const s=workshop();
  return {
    brand: (typeof stripTstToken==='function'?stripTstToken(s.workshopBrand):s.workshopBrand) || 'TABAH AUTO',
    name: (typeof stripTstToken==='function'?stripTstToken(s.workshopName||session?.company?.name||''): (s.workshopName || session?.company?.name || '')),
    country: s.workshopCountry||'',
    address: s.workshopAddress || '',
    phone: s.workshopPhone || '',
    email: s.workshopEmail || '',
    taxId: s.workshopTaxId || '',
    steuerNr: s.workshopSteuerNr || '',
    court: s.workshopCourt || '',
    owner: s.workshopOwner || '',
    bank: s.workshopBank || '',
    iban: s.workshopIban || '',
    accountHolder: s.workshopAccountHolder || s.workshopName || '',
    hrb: s.workshopHrb || '',
    bic: s.workshopBic || '',
    sitz: s.workshopSitz || '',
    paymentDays: Number(s.paymentDays||0),
    logo: /^data:image\/(png|jpeg);base64,/.test(String(s.workshopLogo||'')) ? s.workshopLogo : ''
  };
}
function dePrintName(s){
  s=String(s||'').trim();
  if(!s) return '';
  if(typeof dLabel==='function'){
    const d=dLabel(s);
    if(d && d!==s && !/[\u0600-\u06FF]/.test(d)) return d;
  }
  if(/[\u0600-\u06FF]/.test(s)){
    const map={'أحمد الخليل':'Ahmad Al-Khalil','يوسف منصور':'Youssef Mansour','راشد':'Rashid Tabah','رشيد':'Rashid'};
    if(map[s]) return map[s];
  }
  return s;
}
function printLineName(s){
  s=dePrintName(s);
  return String(s)
    .replace(/زيت محرك/g,'Motoröl')
    .replace(/زيت/g,'Öl')
    .replace(/فلتر هواء/g,'Luftfilter')
    .replace(/فلتر زيت/g,'Ölfilter')
    .replace(/فلتر/g,'Filter')
    .replace(/فرامل/g,'Bremsen')
    .replace(/مكابح/g,'Bremsen')
    .replace(/بطارية/g,'Batterie')
    .replace(/شمعات/g,'Zündkerzen')
    .replace(/إطارات/g,'Reifen')
    .replace(/أجور|عمالة|يد عاملة/g,'Arbeitswert')
    .replace(/[\u0600-\u06FF]+/g,'')
    .replace(/\s{2,}/g,' ')
    .trim();
}
window.printLineName=printLineName;
function customerBlock(cust,w){
  const rawFirma=cust.companyName|| (cust.type==='company'?cust.name:'');
  const rawPerson=cust.contact|| (!rawFirma?cust.name:'');
  const firma=dePrintName(rawFirma);
  const person=dePrintName(rawPerson);
  const tax=cust.taxId||cust.ustId||'';
  return `<div class="rh-cust">
    <div class="rh-sender" style="font-size:9.5px;color:#555;text-decoration:none;border-bottom:1px solid #999;display:inline-block;margin-bottom:6px;padding-bottom:1px">${esc(w.name)} · ${esc(w.address)}</div>
    <div class="muted">Rechnungsempfänger</div>
    ${firma?`<div><b>${esc(firma)}</b></div>`:''}
    ${person?`<div>${esc(((typeof salutationText==='function'&&salutationText(cust))?salutationText(cust)+' ':'')+person)}</div>`:''}
    ${cust.address?`<div>${esc(cust.address)}</div>`:''}
    ${tax?`<div>USt-IdNr. Empfänger: ${esc(tax)}</div>`:''}
  </div>`;
}
function deMoney(n){
  return Number(n||0).toLocaleString('de-DE',{minimumFractionDigits:2,maximumFractionDigits:2});
}
function latNum(v){
  const s=String(v??'').replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g,d=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(',','.');
  const n=parseFloat(s);
  return isNaN(n)?0:n;
}
function nextKdNr(){
  const nums=(db.customers||[]).map(c=>parseInt(String(c.kdNr||c.number||'').replace(/\D/g,''),10)).filter(n=>n>0);
  const n=(nums.length?Math.max(...nums):1000)+1;
  return String(n).padStart(4,'0');
}
// Security/correctness fix (audit 2026-11-08): preview/print must never
// write to the database -- it used to assign and *save* a real customer
// number (kdNr) as a side effect of simply opening a preview or rendering
// a PDF/email, which meant previewing invoices in any order could quietly
// hand out customer numbers out of order, with no invoice ever actually
// having been saved. Assigning a customer's permanent number now happens
// exactly once, deliberately, at the moment an invoice is actually saved
// for them (see assignKdNr below). This function is now read-only: if a
// customer still has no number yet, it fills one in for THIS render only,
// without writing or saving anything.
function ensureKd(cust){
  if(!cust || !cust.id) return cust||{};
  if(!cust.kdNr && !cust.number) return Object.assign({}, cust, {kdNr:nextKdNr()});
  return cust;
}
function assignKdNr(custId){
  if(!custId) return;
  const i=(db.customers||[]).findIndex(x=>x.id===custId);
  if(i<0) return;
  const cust=db.customers[i];
  if(cust.kdNr || cust.number) return;
  cust.kdNr=nextKdNr();
  save();
  try{ if(typeof upsertCustomerCloud==='function') upsertCustomerCloud(cust); }catch(e){}
}
window.assignKdNr=assignKdNr;
// Shared by print, CII and the tax book. Keep amounts in cents through allocation.
// Round ties symmetrically so reversing all quantities and the discount reverses every cent.
// Calculation rule of an invoice (review 14.12.2026, H14). Rule 2 rounds every VAT amount commercially (half a cent up:
// 42,50 at 19 % = 8,08). Invoices issued before it carry no mark and keep the amounts they were issued with (8,07):
// an issued invoice is never recalculated. Drafts and documents without a number always use rule 2.
function invoiceCalcExact(x){ return !!x && (Number(x.calc)>=2 || x.lifecycle==='draft' || !x.number); }
window.invoiceCalcExact=invoiceCalcExact;
function computeInvoiceTotals(lines, discount, defaultRate, exact){
  const round=n=>Math.sign(n)*Math.round(Math.abs(n)+Number.EPSILON*Math.abs(n));
  const buckets=new Map();
  const disc=round(Number(discount||0)*100);
  const rates=[...new Set((lines||[]).map(ln=>taxRate(ln.tax,defaultRate)))].sort((a,b)=>b-a);
  const preservePrint=!exact && rates.length===1 && !disc;
  let parts=0, labor=0;
  const lineRows=(lines||[]).map(ln=>{
    const raw=lineSum(ln)*100, rate=taxRate(ln.tax,defaultRate);
    const cents=preservePrint ? Math.sign(raw)*Math.round(Math.abs(raw)) : round(raw);
    buckets.set(rate,(buckets.get(rate)||0)+cents);
    if(isLaborLine(ln)) labor+=cents; else parts+=cents;
    return {rate,net:cents/100};
  });
  const lineTotalCents=parts+labor;
  let remainder=disc, vatCents=0;

  const taxRows=rates.map((rate,i)=>{
    const amount=buckets.get(rate);
    let share=i===rates.length-1 ? remainder : lineTotalCents ? round(disc*amount/lineTotalCents) : 0;
    // Two rounded shares must not turn a one-cent allowance into a negative final allowance.
    if(Math.sign(share)===Math.sign(disc) && Math.abs(share)>Math.abs(remainder)) share=remainder;
    remainder-=share;
    const basis=amount-share;
    let tax=round(basis*rate/100);
    // Keep the original print evaluation order for undiscounted single-rate half-cent ties
    // 42.50 at 19% stays 8.07 VAT and 50.57 gross for compatibility. Mirror its magnitude for a type-381 credit note.
    if(preservePrint && Math.abs(basis*rate%100)===50){
      const unrounded=lineRows.reduce((sum,l)=>sum+l.net*(rate/100),0);
      tax=Math.sign(unrounded)*Math.round(Math.abs(unrounded)*100);
    }
    vatCents+=tax;
    return {rate,basis:basis/100,tax:tax/100,allowance:share/100};
  });
  const net=lineTotalCents-disc;
  return {teile:parts/100,leist:labor/100,net:net/100,vat:vatCents/100,total:(net+vatCents)/100,
    vat19s:taxRows.find(t=>t.rate===19)?.tax||0,vat7s:taxRows.find(t=>t.rate===7)?.tax||0,
    lineTotal:lineTotalCents/100,allowanceTotal:disc/100,lineRows,taxRows};
}
// VAT rate of a line: 0 is a rate (0 %), only a missing value takes the default (review 12.12.2026, P1-01).
function taxRate(v, dflt){
  const d=(dflt===undefined||dflt===null||dflt==='')?19:Number(dflt);
  if(v===undefined||v===null||v==='') return d;
  const n=Number(v); return Number.isFinite(n)&&n>=0?n:d;
}
window.computeInvoiceTotals=computeInvoiceTotals;
function deDate(d){
  try{ return new Date(d||Date.now()).toLocaleDateString('de-DE'); }catch(e){ return d||''; }
}
function payCode(v){
  const s=String(v||'').toLowerCase();
  const eq=k=>{ try{ return s===String(t(k)||'').toLowerCase(); }catch(e){ return false; } };
  if(eq('payCash') || /cash|bar|نقد|kartein/.test(s)) return 'cash';
  if(eq('payCard') || /card|karte|بطاقة|ec-?karte/.test(s)) return 'card';
  if(eq('payBank') || /bank|überweis|uberweis|تحويل|iban/.test(s)) return 'bank';
  return 'open';
}
window.payCode=payCode;
function lineSum(ln){ return Number(ln.qty==null||ln.qty===''?1:ln.qty)*Number(ln.price||0); }
function isLaborLine(ln){ if(ln.kind==='parts'||ln.kind==='قطعة'||ln.kind==='Ersatzteil') return false; if(ln.kind==='labor'||ln.kind==='اجر'||ln.kind==='أجور') return true; return /lohn|أجر|اجور|أجور|عمالة|arbeit|Arbeitswert|Leist/i.test(String(ln.name||ln.sku||ln.kind||'')); }
function invoiceModel(x){
  // Seller as issued; a snapshot without seller data (older invoices) falls back to today's data.
  const sc=x.snapshot&&x.snapshot.company;
  const w=(sc && typeof sc==='object' && sc.name) ? {...sc} : workshopInfo();
  if(w.logo && !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(w.logo)) w.logo='';
  // An issued invoice prints the parties it was issued with (snapshot),
  // not whatever the customer/vehicle card says today.
  const snap=x.snapshot||{};
  const hasSnapCust=snap.customer && Object.keys(snap.customer).length>0;
  const hasSnapVeh=snap.vehicle && Object.keys(snap.vehicle).length>0;
  let cust=(hasSnapCust?snap.customer:null) || customerOfVehicle(x.vehicleId) || db.customers.find(c=>c.id===x.customerId) || {};
  const veh=(hasSnapVeh?snap.vehicle:null) || vehicleOf(x.vehicleId) || {};
  const lines=(x.lines&&x.lines.length)?x.lines:[{sku:'',name:'Arbeitswert',qty:1,price:x.labor||0,tax:19}].filter(l=>lineSum(l)||l.name);
  const {teile,leist,net,vat,vat19s,vat7s,total,lineRows}=computeInvoiceTotals(lines,x.discount,x.tax,invoiceCalcExact(x));
  const filled=lines.map((ln,i)=>{
    const labor=isLaborLine(ln);
    return {
      pos:i+1, sku:ln.sku||ln.number||'', name:printLineName(ln.name||ln.desc||''),
      kind: labor?'Arbeitsleistung':'Ersatzteil',
      qty:Number(ln.qty==null||ln.qty===''?1:ln.qty), price:Number(ln.price||0),
      tax:lineRows[i].rate, sum:lineRows[i].net
    };
  });
  cust=ensureKd(cust);
  const kd=cust.kdNr||cust.number||'';
  const beleg=String(x.number||'').replace(/^RE-\d+-/,'') || x.number || '';
  const repair=(db.repairs||[]).find(r=>r.id===x.repairId) || (db.repairs||[]).filter(r=>r.vehicleId===x.vehicleId).slice(-1)[0];
  const auftrag=x.auftrag || (repair&&repair.number) || '';
  const dueIso=snap.dueDate || window.WP.InvoiceLifecycle.dueDateIso(x.date,w.paymentDays);
  const dueDate=dueIso ? deDate(dueIso+'T12:00:00') : '';
  return {w,cust,veh,filled,teile,leist,net,vat,vat19s,vat7s,total,...window.WP.Payments.balance(x,total),kd,beleg,leistDate:deDate(x.serviceDate||x.date),dueDate,dueIso,auftrag,repair,x};
}
// The last column shows the tax AMOUNT of the line (line sum x rate), not
// the bare rate. If every line has the same rate, the rate stands once in
// the column head ("MwSt. 19 %"); with mixed rates each cell names its own.
function lineVat(l){ return Math.round(Number(l.sum||0)*Number(l.tax||0))/100; }
function posTable(filled){
  const rates=[...new Set(filled.map(l=>Number(l.tax||0)))];
  const one=rates.length===1;
  const pct=r=>String(r).replace('.',',')+' %';
  return `<table class="pos-tbl">
    <thead><tr><th>Pos.</th><th>Nummer</th><th>Beschreibung</th><th>Menge</th><th style="white-space:nowrap">E-Preis</th><th>Summe</th><th style="white-space:nowrap">MwSt.${one?' '+pct(rates[0]):''}</th></tr></thead>
    <tbody>${filled.map(l=>`<tr>
      <td>${l.pos}</td><td>${esc(l.sku)}</td><td>${esc(l.name)}</td>
      <td>${deMoney(l.qty)}</td>
      <td>${deMoney(l.price)}</td>
      <td>${deMoney(l.sum)}</td>
      <td style="white-space:nowrap">${deMoney(lineVat(l))}${one?'':' ('+pct(Number(l.tax||0))+')'}</td>
    </tr>`).join('')}</tbody></table>`;
}
function totBlock(m){
  return `<div class="rh-tot">
    <div>
      <div>Nettobetrag Teile<span>${deMoney(m.teile)}</span></div>
      <div>Nettobetrag Leistungen<span>${deMoney(m.leist)}</span></div>
    </div>
    <div>
      <div>Total EUR ohne MwSt.<span>${deMoney(m.net)}</span></div>
      <div>19% MwSt.<span>${deMoney(m.vat19s)}</span></div>
      ${Number(m.vat7s)?`<div>7% MwSt.<span>${deMoney(m.vat7s)}</span></div>`:''}
      <div class="grand">Gesamtbetrag EUR inkl. MwSt.<span>${deMoney(m.total)}</span></div>
      ${m.x.stornoOf?'':`<div>Bezahlt EUR<span>${deMoney(m.paidAmount)}</span></div>
      <div>Offener Betrag EUR<span>${deMoney(m.openAmount)}</span></div>`}
    </div>
  </div>
  ${m.x&&m.x.stornoOf
    ? `<p class="rh-pay">Mit dieser Stornorechnung wird die Rechnung Nr. ${esc(m.x.stornoOfNumber||'')} vollständig aufgehoben.</p>`
    : `${m.x&&m.x.replacesNumber?`<p class="rh-pay">Diese Rechnung ersetzt die stornierte Rechnung Nr. ${esc(m.x.replacesNumber)}${m.x.replacesDate?' vom '+esc(String(m.x.replacesDate).slice(0,10).split('-').reverse().join('.')):''}.</p>`:''}${m.openAmount?`<p class="rh-pay">Bei Zahlung bitte Kundennummer und Rechnungsnummer angeben. Zahlbar ${Number(m.w.paymentDays||0)>0?('bis zum '+esc(m.dueDate)):'sofort'} ohne Abzug.</p>`:''}
  <p class="rh-legalhint">Eigentumsvorbehalt: Gelieferte Teile bleiben bis zur vollständigen Bezahlung unser Eigentum.</p>`}`;
}
function footBlock(w){
  return `<div class="rh-foot">
    <div><b>${esc(w.name)}</b><br>${esc(w.address)}<br>Geschäftsführer: ${esc(w.owner)}</div>
    <div>Steuernummer: ${esc(w.steuerNr)}<br>USt-IdNr.: ${esc(w.taxId)}<br>HRB ${esc(w.hrb)} · Sitz ${esc(w.sitz)}<br>${esc(w.court)}<br>Mobil: ${esc(w.phone)}</div>
    <div>${esc(w.email)}<br>${esc(w.bank)}<br>Kontoinhaber: ${esc(w.accountHolder)}<br>IBAN: ${esc(w.iban)}<br>BIC: ${esc(w.bic)}</div>
  </div>`;
}
function metaTbl(m){
  const {cust,veh,kd,beleg,leistDate,x}=m;
  return `<table class="meta-tbl">
    <tr><td>Kundennummer:</td><td>${esc(kd||'-')}</td></tr>
    <tr><td>${x.stornoOf?'Belegnummer':'Rechnungsnummer'}:</td><td>${esc(beleg)}</td></tr>
    <tr><td>Auftragsnummer:</td><td>${esc(m.auftrag||'-')}</td></tr>
    <tr><td>Datum:</td><td>${deDate(x.date)}</td></tr>
    <tr><td>Fällig am:</td><td>${esc(m.dueDate)}</td></tr>
    <tr><td>Leistungsdatum:</td><td>${leistDate}</td></tr>
    <tr><td>Kennzeichen:</td><td>${esc(veh.plate||'-')}</td></tr>
    <tr><td>Hersteller:</td><td>${esc(veh.make||'-')}</td></tr>
    <tr><td>Modell:</td><td>${esc(veh.model||'-')}</td></tr>
    <tr><td>Ident-Nummer:</td><td>${esc(veh.vin||'-')}</td></tr>
    <tr><td>Erstzulassung:</td><td>${esc(veh.firstRegistration||veh.year||'')}</td></tr>
    <tr><td>KBA-Nr.:</td><td>${esc(veh.kba||'')}</td></tr>
    <tr><td>km-Stand:</td><td>${esc(x.km||veh.km||'')}</td></tr>
    <tr><td>Nächste-HU:</td><td>${esc(veh.nextHu||'')}</td></tr>
  </table>`;
}
function buildWorkshopRechnung(x){
  const m=invoiceModel(x);
  const tpl=workshop().invoiceTpl||db.settings.invoiceTpl||'modern';
  const {w,cust}=m;
  const logo=window.WP_INVOICE_LOGO||'logo-invoice.jpg';
  // Only the company's own workshop prints the TABAH AUTO logo and team
  // name. Any other workshop gets its own name as the letterhead -- never
  // another company's logo on its invoices.
  const brand=String(w.brand||w.name||'').trim();
  const ownBrand=/tabah/i.test(brand+' '+String(w.name||''));
  // A workshop's own uploaded logo (settings) is its letterhead; without one it prints its name.
  const head=(w.logo?`<div class="ta-head"><img class="ta-logo" src="${w.logo}" alt="${esc(brand)}"></div>`
      :ownBrand?`<div class="ta-head"><img class="ta-logo" src="${logo}" alt="TABAH AUTO"></div>`
      :`<div class="ta-head ta-head-text"><div class="ta-brand-text">${esc(brand)}</div></div>`)+`
      <div class="ta-rule"></div>`;
  const thanks=`<p class="rh-thanks">Vielen Dank für Ihr Vertrauen. Wir sind gerne für Sie da.<br><em>Mit freundlichen Grüßen<br>${ownBrand?'Ihr Tabah Auto Service Team':'Ihr Team von '+esc(brand)}</em></p>`;
  // Page frame: the content sits in a table whose footer row reserves the
  // room for the company footer; in print the footer is fixed to the bottom
  // of EVERY page, on screen (preview, PDF, saved file) it sits at the
  // bottom of an A4 sheet. Styles: js/print.js.
  return `<div class="rechnung tpl-tabah" dir="ltr" lang="de"><table class="pg"><tbody><tr><td><div class="rh-main">
      ${head}
      ${(!x.stornoOf)?`<div class="rh-title" style="margin:8px 0 0;font-weight:700;font-size:20px">${x.lifecycle==='draft'&&!x.number?'ENTWURF – noch keine Rechnung (die Nummer wird beim Ausstellen vergeben)':(x.type==='Barverkauf'?'Barverkauf / Rechnung':'Rechnung')+' Nr. '+esc(x.number||'')}</div>`:''}
      ${x.stornoOf?`<div class="rh-storno" style="margin:6px 0 10px;font-weight:700;font-size:15px">Stornorechnung Nr. ${esc(x.number||'')} zur Rechnung Nr. ${esc(x.stornoOfNumber||'')}${x.stornoOfDate?' vom '+deDate(x.stornoOfDate):''}</div>`:''}
      ${x.status==='storno'?`<div class="rh-storno" style="margin:6px 0 10px;font-weight:700;font-size:15px;color:#a40000">STORNIERT${x.stornoBy?' durch Stornorechnung Nr. '+esc(x.stornoBy):''}${x.stornoAt?' am '+deDate(x.stornoAt):''}</div>`:''}
      <div class="rh-grid">${customerBlock(cust,w)}<div class="rh-meta">${metaTbl(m)}</div></div>
      ${posTable(m.filled)}${totBlock(m)}${thanks}</div></td></tr></tbody><tfoot><tr><td><div class="pg-space"></div></td></tr></tfoot></table>${footBlock(w)}</div>`;
}

