// Teiltool-Belege (owner 04.12.2026, after the Matthies "Belegarchiv"): every workshop sees its own Teiltool
// orders with invoice and corrections, opens them as documents, and they are booked into "Einkäufe" by
// themselves, so they are part of the Steuerbuchhaltung (incl. the ZIP for the tax advisor).
// The server answers only with the orders of the shop customer whose e-mail is the login e-mail
// (fahrzeugsuche/belege.py). The owner's own workshop does not book them: shop and workshop are one company,
// the supplier's invoice is the purchase document there.
(function(W){
  var WP=W.WP=W.WP||{};
  var SUPPLIER='Teiltool24.de';
  var r2=function(n){ return Math.round((Number(n)||0)*100+Number.EPSILON)/100; };
  var digits=function(id){ return String(id||'').split('/').pop(); };
  var low=function(s){ return String(s||'').trim().toLowerCase(); };

  // A listed order with an issued invoice -> purchase entry (gross, VAT, net as on the invoice).
  function purchaseOf(row){
    if(!row||!row.invoice||!row.invoice.nr) return null;
    var total=r2(row.total), tax=r2(row.tax);
    return {id:'p_tt_'+digits(row.id), supplier:SUPPLIER, invoice_number:row.invoice.nr, date:row.invoice.date,
      total_amount:total, tax_amount:tax, subtotal:r2(total-tax), payment_status:paidStatus(row),
      notes:'Teiltool-Bestellung '+(row.name||''), receipt_url:'teiltool:'+digits(row.id), source:'teiltool'};
  }
  function paidStatus(row){ return /^(PAID|PARTIALLY_REFUNDED|REFUNDED)$/.test(String(row&&row.paid||''))?'paid':'pending'; }
  // A refund (from the order details) -> negative purchase entry "Rechnungskorrektur".
  // VAT from the refunded lines; the rest of the refund (shipping, goodwill) at the order's VAT share.
  function correctionOf(row, c, detail){
    if(!row||!row.invoice||!c) return null;
    var amount=r2(c.amount), lineGross=0, lineTax=0;
    ((detail&&detail.lines)||[]).forEach(function(l){ lineGross+=Number(l.net||0)+Number(l.tax||0); lineTax+=Number(l.tax||0); });
    var rest=r2(amount-lineGross), share=Number(row.total)>0?Number(row.tax)/Number(row.total):0;
    var tax=r2(lineTax+(rest>0?rest*share:0));
    return {id:'p_tt_'+digits(row.id)+'_k'+c.k, supplier:SUPPLIER, invoice_number:row.invoice.nr+'-K'+c.k, date:String(c.date||'').slice(0,10),
      total_amount:-amount, tax_amount:-tax, subtotal:-r2(amount-tax), payment_status:'paid',
      notes:'Rechnungskorrektur (Erstattung) zu '+row.invoice.nr, receipt_url:'teiltool:'+digits(row.id)+'#K'+c.k, source:'teiltool'};
  }
  // What is still missing in the purchases (matched by invoice number, so a manual entry is not booked twice).
  // cid: the open workshop. Purchases of other workshops on this device are not looked at (review 12.12.2026, P1-16).
  function plan(purchases, rows, cid){
    var have={}; (purchases||[]).forEach(function(p){ if(p.invoice_number && (!cid || p.companyId===cid)) have[low(p.invoice_number)]=p; });
    var add=[], corr=[], paid=[];
    (rows||[]).forEach(function(row){
      var p=purchaseOf(row); if(!p) return;
      var old=have[low(p.invoice_number)];
      if(!old) add.push(p); else if(old.payment_status!=='paid' && p.payment_status==='paid' && old.source==='teiltool') paid.push(old);
      (row.corrections||[]).forEach(function(c){ if(!have[low(row.invoice.nr+'-K'+c.k)]) corr.push({row:row, c:c}); });
    });
    return {add:add, corr:corr, paid:paid};
  }
  function parseRef(ref){
    var m=String(ref||'').match(/^teiltool:(\d{1,20})(?:#K(\d{1,3}))?$/);
    return m?{id:'gid://shopify/Order/'+m[1], k:m[2]?Number(m[2]):0}:null;
  }
  WP.TeiltoolBelege={purchaseOf:purchaseOf, correctionOf:correctionOf, plan:plan, parseRef:parseRef, paidStatus:paidStatus, SUPPLIER:SUPPLIER};
  if(typeof module!=='undefined' && module.exports) module.exports=WP.TeiltoolBelege;
  if(typeof document==='undefined') return;

  // ================= App =================
  var API='https://teiltool-fahrzeugsuche.onrender.com';
  var cache;
  function workshopState(){
    var cid=session?.company?.id, user=session?.user;
    if(!cache || cache.cid!==cid || cache.user!==user)
      cache={cid:cid,user:user,rows:null,error:'',loading:false,since:'',synced:0};
    return cache;
  }
  var ar=function(){ return ((db.settings||{}).uiLang)==='ar'; };
  var L=function(de,a){ return ar()?a:de; };
  var own=function(){ return !!(session&&session.company&&session.company.id==='de'); };
  async function api(path){
    var tok='';
    try{ var s=await W.supabaseClient.auth.getSession(); tok=(s.data&&s.data.session&&s.data.session.access_token)||''; }catch(e){}
    if(!tok) return {ok:false,status:401,data:null};
    var ctl=new AbortController(), tm=setTimeout(function(){ ctl.abort(); },45000);
    try{ var r=await fetch(API+path,{headers:{Authorization:'Bearer '+tok},signal:ctl.signal}); var j=null; try{ j=await r.json(); }catch(e){} return {ok:r.ok,status:r.status,data:j}; }
    catch(e){ return {ok:false,status:0,data:null}; }
    finally{ clearTimeout(tm); }
  }
  function sinceDefault(){ var d=new Date(); d.setFullYear(d.getFullYear()-1); return d.toISOString().slice(0,10); }
  async function load(state){
    var r=await api('/wp/my/orders?since='+(state.since||sinceDefault()));
    if(state!==workshopState()) return null;
    if(!r.ok){ state.error=r.status===401?L('Bitte mit dem Cloud-Konto anmelden.','سجّل الدخول بحساب السحابة.'):(r.data&&r.data.message)||L('Der Server antwortet nicht. Bitte in einer Minute erneut versuchen.','الخادم لا يستجيب، أعد المحاولة بعد دقيقة.'); return null; }
    state.error=''; state.customer=!!r.data.customer; state.rows=r.data.orders||[]; return state.rows;
  }
  async function order(id){
    var state=workshopState();
    var r=await api('/wp/my/order?id='+encodeURIComponent(id));
    if(state!==workshopState()) throw new Error('Workshop changed');
    if(!r.ok) throw new Error((r.data&&r.data.message)||'offline');
    return r.data;
  }
  // Books missing invoices/corrections into the purchases. Returns the number of changed entries.
  async function sync(quiet){
    if(own()||!W.supabaseClient) return 0;
    var state=workshopState();
    var rows=state.rows||await load(state); if(!rows || state!==workshopState()) return 0;
    var p=plan(db.purchases, rows, session.company.id), n=0, failed=0;
    p.add.forEach(function(x){ x.companyId=session.company.id; db.purchases.push(x); if(typeof upsertPurchaseCloud==='function') upsertPurchaseCloud(x); n++; });
    p.paid.forEach(function(x){ x.payment_status='paid'; if(typeof upsertPurchaseCloud==='function') upsertPurchaseCloud(x); n++; });
    for(var i=0;i<p.corr.length;i++){
      if(state!==workshopState()) return n;
      try{
        var o=await order(p.corr[i].row.id), d=(o.corrections||[]).find(function(c){ return c.k===p.corr[i].c.k; });
        if(state!==workshopState()) return n;
        var x=correctionOf(p.corr[i].row, p.corr[i].c, d); if(!x) continue;
        x.companyId=session.company.id; db.purchases.push(x); if(typeof upsertPurchaseCloud==='function') upsertPurchaseCloud(x); n++;
      }catch(e){ failed++; WP.Diagnostics?.record('sync','teiltool',e); }
    }
    if(failed && !quiet) toast(L(failed+' Korrektur(en) konnten nicht übernommen werden. Bitte später erneut versuchen.','تعذر إضافة '+failed+' تصحيح. حاول لاحقاً.'));
    if(n){ save(); if(typeof audit==='function') audit('teiltool.belege', String(n)); if(!quiet) toast(L(n+' Beleg(e) in Einkäufe übernommen.','أُضيف '+n+' مستند إلى المشتريات.')); }
    state.synced=Date.now();
    return n;
  }
  function docHtml(o, k){
    var D=WP.ShopDocs; if(!D) return '';
    if(!k) return D.invoiceHtml(o, o.invoice);
    var c=(o.corrections||[]).find(function(x){ return x.k===k; });
    return c?D.correctionHtml(o, c):'';
  }
  async function blob(ref){
    var r=parseRef(ref); if(!r) return null;
    try{ var o=await order(r.id); if(!o.invoice||!o.seller) return null; var h=docHtml(o, r.k); return h?new Blob([WP.ShopDocs.page(r.k?o.invoice.nr+'-K'+r.k:o.invoice.nr, h)],{type:'text/html'}):null; }catch(e){ return null; }
  }
  async function open(ref){
    var r=parseRef(ref); if(!r) return;
    toast(L('Beleg wird geladen …','جارٍ تحميل المستند …'));
    try{
      var o=await order(r.id);
      if(!o.invoice) return toast(L('Für diese Bestellung gibt es noch keine Rechnung (erst nach der Lieferung).','لا فاتورة بعد لهذا الطلب (تصدر بعد التسليم).'));
      if(!o.seller) return toast(L('Die Firmendaten von Teiltool24 fehlen noch. Bitte später erneut versuchen.','بيانات شركة تايلتول 24 غير مكتملة بعد، حاول لاحقاً.'));
      var title=r.k?o.invoice.nr+'-K'+r.k:o.invoice.nr, h=docHtml(o, r.k); if(!h) return toast(L('Beleg nicht gefunden.','المستند غير موجود.'));
      var full=WP.ShopDocs.page(title, h);
      modal((r.k?L('Rechnungskorrektur ','تصحيح فاتورة '):L('Rechnung ','فاتورة '))+esc(title),
        '<iframe id="ttDoc" title="'+esc(title)+'" style="width:100%;height:70vh;border:1px solid #ddd;background:#fff"></iframe>'+
        '<div class="toolbar" style="margin-top:8px"><button class="btn" id="ttPrint">'+L('Drucken / PDF','طباعة / PDF')+'</button></div>');
      var f=$('#ttDoc'); f.srcdoc=full;
      $('#ttPrint').onclick=function(){ try{ f.contentWindow.focus(); f.contentWindow.print(); }catch(e){} };
    }catch(e){ toast(e.message||'Fehler'); }
  }
  var PAID={PAID:['bezahlt','مدفوعة'],PENDING:['offen','غير مدفوعة'],AUTHORIZED:['offen','غير مدفوعة'],PARTIALLY_PAID:['teilweise bezahlt','مدفوعة جزئياً'],
    PARTIALLY_REFUNDED:['teilweise erstattet','مستردة جزئياً'],REFUNDED:['erstattet','مستردة'],VOIDED:['storniert','ملغاة']};
  function draw(){
    var state=workshopState();
    var c=$('#content'); if(!c||session.page!=='ttBelege') return;
    var eur=function(n){ return money(Number(n)||0); }, dd=function(s){ var m=String(s||'').match(/^(\d{4})-(\d{2})-(\d{2})/); return m?m[3]+'.'+m[2]+'.'+m[1]:''; };
    var booked={}; (db.purchases||[]).forEach(function(p){ if(p.companyId===state.cid && p.invoice_number) booked[low(p.invoice_number)]=1; });
    var rows=state.rows||[];
    var list=rows.map(function(o){
      var st=PAID[o.paid]||[String(o.paid||'').toLowerCase(),String(o.paid||'').toLowerCase()], paid=paidStatus(o)==='paid';
      var inv=o.invoice?'<a href="#" class="tt-doc" data-ref="teiltool:'+digits(o.id)+'">'+esc(o.invoice.nr)+'</a><div class="muted">'+dd(o.invoice.date)+'</div>'
        :'<span class="muted">'+(o.cancelled?L('storniert – keine Rechnung','ملغى – بلا فاتورة'):L('Rechnung nach Lieferung','الفاتورة بعد التسليم'))+'</span>';
      var corr=(o.corrections||[]).map(function(k){ return '<div><a href="#" class="tt-doc" data-ref="teiltool:'+digits(o.id)+'#K'+k.k+'">'+esc((o.invoice?o.invoice.nr:'')+'-K'+k.k)+'</a> <span class="muted">− '+eur(k.amount)+'</span></div>'; }).join('');
      var bk=own()?'':(o.invoice?(booked[low(o.invoice.nr)]?'✓':'…'):'');
      return '<tr><td>'+dd(o.date)+'</td><td>'+esc(o.name)+'</td><td>'+inv+corr+'</td><td class="num">'+eur(o.total)+'<div class="muted">'+L('USt. ','ضريبة ')+eur(o.tax)+'</div></td>'+
        '<td><span class="status '+(paid?'ok':'warn')+'">'+esc(ar()?st[1]:st[0])+'</span></td>'+(own()?'':'<td style="text-align:center">'+bk+'</td>')+'</tr>';
    }).join('');
    var openSum=r2(rows.filter(function(o){ return !o.cancelled&&paidStatus(o)!=='paid'; }).reduce(function(a,o){ return a+Number(o.outstanding||0); },0));
    var note=own()?L('Eigene Werkstatt: Shop und Werkstatt sind ein Unternehmen. Diese Belege werden nicht als Einkauf gebucht – Einkaufsbeleg ist die Lieferantenrechnung.','ورشتنا: المتجر والورشة شركة واحدة. هذه المستندات لا تُسجَّل كمشتريات؛ فاتورة المورّد هي مستند الشراء.')
      :L('Rechnungen und Korrekturen werden automatisch unter „Einkäufe“ gebucht und sind damit in der Steuerbuchhaltung und im Paket für die Steuerberatung.','الفواتير والتصحيحات تُسجَّل تلقائياً في «المشتريات»، فتدخل في المحاسبة الضريبية وملف المحاسب.');
    var body;
    if(state.loading&&!state.rows) body='<div class="card muted">'+L('Wird geladen …','جارٍ التحميل …')+'</div>';
    else if(state.error) body='<div class="card"><span class="status bad">!</span> '+esc(state.error)+'</div>';
    else if(state.rows&&!state.customer) body='<div class="card">'+L('Für Ihre Anmelde-E-Mail gibt es noch kein Kundenkonto bei Teiltool24.de. Bestellungen, die Sie mit dieser E-Mail aufgeben, erscheinen hier.','لا يوجد حساب زبون في Teiltool24.de بإيميل الدخول هذا بعد. الطلبات التي تتم بهذا الإيميل تظهر هنا.')+'</div>';
    else if(!rows.length) body='<div class="card muted">'+L('Noch keine Bestellungen im letzten Jahr.','لا طلبات خلال السنة الماضية.')+'</div>';
    else body='<div class="card"><div class="tb-scroll"><table class="tb-t"><thead><tr><th>'+L('Datum','التاريخ')+'</th><th>'+L('Bestellung','الطلب')+'</th><th>'+L('Beleg','المستند')+'</th><th>'+L('Betrag','المبلغ')+'</th><th>'+L('Zahlung','الدفع')+'</th>'+(own()?'':'<th>'+L('Gebucht','مسجّل')+'</th>')+'</tr></thead><tbody>'+list+'</tbody></table></div></div>';
    c.innerHTML=head(L('Teiltool24-Belege','مستندات تايلتول 24'),'<div class="toolbar"><button class="btn" id="ttReload">'+L('Aktualisieren','تحديث')+'</button></div>')+
      '<div class="grid tb-cards"><div class="card"><div class="muted">'+L('Bestellungen (12 Monate)','الطلبات (12 شهراً)')+'</div><div class="metric">'+rows.length+'</div></div>'+
      '<div class="card"><div class="muted">'+L('Rechnungen','الفواتير')+'</div><div class="metric">'+rows.filter(function(o){ return o.invoice; }).length+'</div></div>'+
      '<div class="card"><div class="muted">'+L('Offen zu zahlen','مبلغ غير مدفوع')+'</div><div class="metric">'+eur(openSum)+'</div></div></div>'+
      '<p class="okbox">'+note+'</p>'+body;
    c.querySelectorAll('.tt-doc').forEach(function(a){ a.onclick=function(e){ e.preventDefault(); open(a.dataset.ref); }; });
    var rb=$('#ttReload'); if(rb) rb.onclick=function(){ state.rows=null; start(); };
  }
  async function start(){
    var state=workshopState();
    state.loading=true; draw();
    var rows=await load(state); state.loading=false;
    if(state!==workshopState()) return;
    if(rows) await sync(true);
    if(state===workshopState()) draw();
  }
  WP.TeiltoolBelege.sync=sync; WP.TeiltoolBelege.open=open; WP.TeiltoolBelege.blob=blob;
  WP.pages=WP.pages||{}; WP.pages.ttBelege=function(){ var state=workshopState(); if(!state.rows&&!state.loading) start(); else draw(); };
})(typeof window!=='undefined'?window:globalThis);
