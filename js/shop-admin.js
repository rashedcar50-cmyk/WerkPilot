// Owner page "Shop": orders and customers of the Teiltool shop without opening Shopify.
// Everything comes from the company's own server, which answers the platform owner only (checked there
// with the cloud login); workshops using Tabah Werkstatt never see this page. Unfinished cash settlements are kept on this device until acknowledged.
(function(){
  const API='https://teiltool-fahrzeugsuche.onrender.com';
  const state={tab:'orders',filter:'open',q:'',cq:'',orders:null,next:null,customers:null,cnext:null,overview:null,accounts:null,loading:false,error:''};
  // Page texts: German, with Arabic for the owner's interface language.
  const AR={shopAdmin:'المتجر',saOverview:'نظرة عامة',saOrders:'الطلبات',saCustomers:'الزبائن',saToday:'طلبات اليوم',saTodaySum:'مبيعات اليوم',
    saOpen:'مفتوحة',saUnpaid:'غير مدفوعة',saDone:'منجزة',saCancelled:'ملغاة',saAll:'الكل',saSearch:'بحث (رقم الطلب، الاسم، البريد)',
    saCSearch:'بحث (الاسم، البريد، الهاتف، TT-…)',saMore:'المزيد',saReload:'تحديث',saLoading:'جارٍ التحميل …',saNone:'لا شيء هنا.',
    saOrder:'الطلب',saDate:'التاريخ',saCustomer:'الزبون',saTotal:'المبلغ',saPay:'الدفع',saShip:'التنفيذ',saDelivery:'التسليم',
    saPickup:'استلام من المحل',saItems:'القطع',saQty:'العدد',saOpenQty:'متبقٍ',saPrice:'السعر',saNote:'ملاحظة',
    saShipTo:'عنوان التوصيل',saBillTo:'عنوان الفاتورة',saTracking:'رقم التتبع',saCarrier:'شركة الشحن',saNotify:'أرسل إيميلاً للزبون',
    saReady:'جاهز للاستلام',saPickedUp:'تم الاستلام',saShipped:'تم الشحن',saPaid:'تم استلام الدفع (تحويل بنكي)',saCancel:'إلغاء الطلب',
    saReason:'السبب',saRefund:'أعد المبلغ المدفوع للزبون',saDoneMsg:'تم.',saOrders2:'طلبات',saSpent:'مجموع المشتريات',saNr:'رقم الزبون',
    saSince:'زبون منذ',saNewsletter:'النشرة البريدية',saYes:'نعم',saNo:'لا',saDelete:'حذف الزبون',saErase:'حذف بياناته الشخصية (DSGVO)',
    saDeleteAsk:'حذف هذا الزبون نهائياً؟ ممكن فقط إذا لم يكن له طلبات.',saEraseAsk:'طلب حذف البيانات الشخصية لهذا الزبون؟ ينفّذه Shopify خلال أيام ولا يمكن التراجع.',
    saScope:'يجب أولاً منح تطبيق «Teiltool Tabah Werkstatt» صلاحية الطلبات في Shopify. الأزرار تعمل بعد ذلك.',saLogin:'سجّل الدخول بحساب السحابة أولاً.',
    saSetup:'الاتصال بالمتجر غير مُعدّ بعد.',saOffline:'الخادم لا يرد. حاول بعد دقيقة.',saTest:'تجريبي',saOpenShopify:'افتح في Shopify',
    saCustomers2:'عدد الزبائن',saWeek:'هذا الأسبوع',saMonth:'هذا الشهر',saReturns:'مرتجعات',saInvoice:'الفاتورة',saDelivery2:'ليفرشاين',
    saDeliveries:'طباعة ليفرشاين للطلبات المفتوحة',saReturnOpen:'فتح مرتجع',saReturnClose:'إغلاق المرتجع (البضاعة وصلت)',saRefund2:'إعادة المبلغ',
    saShippingCost:'أعد تكلفة الشحن أيضاً',saChoose:'اختر القطع والعدد',saNoPay:'لا يوجد دفع إلكتروني: سجّل الإرجاع فقط وأعد المبلغ نقداً.',
    saReturnsTitle:'المرتجعات',saInvoiceAsk:'إنشاء رقم فاتورة لهذا الطلب؟ يبقى ثابتاً بعد ذلك.',saHint:'كل البيانات مباشرة من المتجر. هذه الصفحة تظهر لك فقط.',
    saAccounts:'حسابات الورش',saLimit:'حد التداول',saAvail:'المتاح',saOverdue:'متأخرة',saBlocked:'موقوف',saOk:'سليم',saCredit:'رصيد دائن',
    saDue:'تاريخ الاستحقاق',saBooked:'دفعة',saBookPay:'تسجيل دفعة',saAmount:'المبلغ',saPayDate:'تاريخ الدفع',saPayWay:'طريقة الدفع',saRef:'البيان / المرجع',
    saSettles:'ستُسدَّد',saSettled:'الفواتير المسدَّدة',saCreditAfter:'الرصيد بعدها',saStatement:'كشف حساب',saSetLimit:'تغيير الحد',saLimitHint:'فارغ = الحد الافتراضي',
    saBlock:'إيقاف الشراء بالآجل',saUnblock:'إلغاء الإيقاف',saPayments:'الدفعات المسجّلة',saNoWorkshops:'لا توجد ورش مفعّلة بعد (وسم ws-m… على الزبون).',
    saDuplicate:'هذه الدفعة مسجّلة من قبل (نفس التاريخ والمبلغ والبيان). تسجيلها مرة أخرى؟',saPayFailed:'لم تُعلَّم كمدفوعة في المتجر — علّمها يدوياً من الطلب:',
    saOpenTotal:'مجموع المفتوح',saOnAccount:'على الحساب',saOldestFirst:'تُخصم الدفعة من أقدم فاتورة أولاً. ما لا يغطي فاتورة كاملة يبقى رصيداً دائناً.'};
  const L=(k,de)=>{ try{ const v=t(k); if(v&&v!==k) return v; if(((db.settings||{}).uiLang)==='ar'&&AR[k]) return AR[k]; }catch(e){} return de; };
  const isAr=()=>{ try{ return ((db.settings||{}).uiLang)==='ar'; }catch(e){ return false; } };
  const PAY={PENDING:['offen','بانتظار الدفع'],AUTHORIZED:['autorisiert','مُفوَّض'],PAID:['bezahlt','مدفوع'],PARTIALLY_PAID:['teilweise bezahlt','مدفوع جزئياً'],
    REFUNDED:['erstattet','مُسترد'],PARTIALLY_REFUNDED:['teilw. erstattet','مُسترد جزئياً'],VOIDED:['storniert','ملغى'],EXPIRED:['abgelaufen','منتهي']};
  const FUL={UNFULFILLED:['offen','غير منفّذ'],FULFILLED:['erledigt','منفّذ'],PARTIALLY_FULFILLED:['teilweise','منفّذ جزئياً'],
    READY_FOR_PICKUP:['abholbereit','جاهز للاستلام'],IN_PROGRESS:['in Arbeit','قيد التنفيذ'],ON_HOLD:['angehalten','معلّق'],
    SCHEDULED:['geplant','مجدول'],PENDING_FULFILLMENT:['wartet','بانتظار التنفيذ'],OPEN:['offen','مفتوح'],RESTOCKED:['zurückgelegt','أعيد للمخزون'],PICKED_UP:['abgeholt','تم الاستلام']};
  const lab=(map,k)=>{ const v=map[k]; return v?(isAr()?v[1]:v[0]):String(k||'').toLowerCase().replace(/_/g,' '); };
  const eur=m=>{ m=m||{}; try{ return Number(m.amount||0).toLocaleString('de-DE',{style:'currency',currency:m.currency||'EUR'}); }catch(e){ return (m.amount||'0')+' '+(m.currency||''); } };
  const day=s=>{ try{ return new Date(s).toLocaleString('de-DE',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}); }catch(e){ return ''; } };
  const num=id=>String(id||'').split('/').pop();

  async function api(path,body){
    let tok='';
    try{ const s=await window.supabaseClient.auth.getSession(); tok=(s.data&&s.data.session&&s.data.session.access_token)||''; }catch(e){}
    if(body?.action==='ws_zahlung' && !owner()) return {ok:false,status:403,data:null};
    if(!tok) return {ok:false,status:401,data:null};
    const ctl=new AbortController(); const tm=setTimeout(()=>ctl.abort(),45000);
    try{
      const opt={headers:{Authorization:'Bearer '+tok},signal:ctl.signal};
      if(body){ opt.method='POST'; opt.headers['Content-Type']='application/json'; opt.body=JSON.stringify(body); }
      const r=await fetch(API+path,opt); let j=null; try{ j=await r.json(); }catch(e){}
      return {ok:r.ok,status:r.status,data:j};
    }catch(e){ return {ok:false,status:0,data:null}; }
    finally{ clearTimeout(tm); }
  }
  function errText(r){
    if(r.status===409) return L('saScope','Dem Shop-Zugang fehlt noch die Berechtigung für Bestellungen.');
    if(r.status===401) return L('saLogin','Bitte mit dem Cloud-Konto anmelden.');
    if(r.status===403) return L('ownerOnly','Nur Inhaber');
    if(r.status===503) return L('saSetup','Die Verbindung zum Shop ist noch nicht eingerichtet.');
    if(r.data&&r.data.message&&(r.status===422||r.status===400||r.status===404||(r.status===409&&r.data.error!=='scope'))) return r.data.message;
    return L('saOffline','Der Server antwortet nicht. Bitte in einer Minute erneut versuchen.');
  }
  async function loadOverview(){
    const r=await api('/wp/shop/overview'); if(r.ok) state.overview=r.data; else state.error=errText(r);
  }
  async function loadOrders(more){
    state.loading=true; state.error=''; draw();
    const p='/wp/shop/orders?filter='+encodeURIComponent(state.filter)+(state.q?'&q='+encodeURIComponent(state.q):'')+(more&&state.next?'&cursor='+encodeURIComponent(state.next):'');
    const [r]=await Promise.all([api(p), more?null:loadOverview()]);
    if(r.ok){ state.orders=(more&&state.orders?state.orders:[]).concat(r.data.orders||[]); state.next=r.data.next||null; }
    else state.error=errText(r);
    state.loading=false; draw();
  }
  async function loadCustomers(more){
    state.loading=true; state.error=''; draw();
    const r=await api('/wp/shop/customers?'+(state.cq?'q='+encodeURIComponent(state.cq):'')+(more&&state.cnext?'&cursor='+encodeURIComponent(state.cnext):''));
    if(r.ok){ state.customers=(more&&state.customers?state.customers:[]).concat(r.data.customers||[]); state.cnext=r.data.next||null; }
    else state.error=errText(r);
    state.loading=false; draw();
  }
  async function act(body,after){
    const r=await api('/wp/shop/action',body);
    if(!r.ok){ toast(errText(r)); return false; }
    toast(L('saDoneMsg','Erledigt.')); closeModal(); if(after) after(); return true;
  }

  function stats(){
    const o=state.overview; if(!o) return '';
    const box=(n,l,tab)=>tab?`<button type="button" class="sa-stat sa-stat-link" data-tab="${tab}" title="${esc(l)}"><b>${esc(String(n))}</b><span>${esc(l)} ›</span></button>`:`<div class="sa-stat"><b>${esc(String(n))}</b><span>${esc(l)}</span></div>`;
    return `<div class="sa-stats">${box(o.todayOrders,L('saToday','Bestellungen heute'))}${box(eur({amount:o.todayTotal}),L('saTodaySum','Umsatz heute'))}${box(eur({amount:o.weekTotal})+' · '+o.weekOrders,L('saWeek','diese Woche'))}${box(eur({amount:o.monthTotal})+' · '+o.monthOrders,L('saMonth','dieser Monat'))}${box(o.open,L('saOpen','offen'))}${box(o.unpaid,L('saUnpaid','unbezahlt'))}${box(o.returns||0,L('saReturns','Rücksendungen'))}${box(o.customers,L('saCustomers2','Kunden'),'customers')}</div>`;
  }
  function orderTable(list){
    if(!list.length) return `<div class="card muted">${L('saNone','Keine Einträge.')}</div>`;
    return `<div class="table-wrap"><table class="sa-table"><thead><tr><th>${L('saOrder','Bestellung')}</th><th>${L('saDate','Datum')}</th><th>${L('saCustomer','Kunde')}</th><th>${L('saTotal','Betrag')}</th><th>${L('saPay','Zahlung')}</th><th>${L('saShip','Erfüllung')}</th></tr></thead><tbody>`+
      list.map(o=>`<tr class="sa-row ${o.cancelled?'sa-cancel':''}" data-order="${esc(o.id)}"><td><b>${esc(o.name)}</b>${o.pickup?` <span class="so-pill">${L('saPickup','Abholung')}</span>`:''}${o.test?` <span class="so-pill warn">${L('saTest','Test')}</span>`:''}</td>
        <td>${esc(day(o.date))}</td><td>${esc(o.customer||'–')}</td><td>${esc(eur(o.total))}</td>
        <td><span class="so-pill ${o.paid==='PAID'?'ok':'warn'}">${esc(lab(PAY,o.paid))}</span></td><td>${o.cancelled?esc(L('saCancelled','storniert')):esc(lab(FUL,o.fulfilled))}</td></tr>`).join('')+'</tbody></table></div>';
  }
  function customerTable(list){
    if(!list.length) return `<div class="card muted">${L('saNone','Keine Einträge.')}</div>`;
    return `<div class="table-wrap"><table class="sa-table"><thead><tr><th>${L('saNr','Kundennr.')}</th><th>${L('saCustomer','Kunde')}</th><th>E-Mail</th><th>${L('saOrders2','Bestellungen')}</th><th>${L('saSpent','Umsatz')}</th></tr></thead><tbody>`+
      list.map(c=>`<tr class="sa-row" data-customer="${esc(c.id)}"><td><b>${esc(c.nr||'–')}</b></td><td>${esc(c.name)}${c.company?`<br><small>${esc(c.company)}</small>`:''}${c.city?`<br><small>${esc(c.city)}</small>`:''}</td>
        <td>${esc(c.email)}${c.phone?`<br><small>${esc(c.phone)}</small>`:''}</td><td>${esc(String(c.orders||0))}</td><td>${esc(eur(c.spent))}</td></tr>`).join('')+'</tbody></table></div>';
  }
  function draw(){
    const host=document.getElementById('content'); if(!host||session.page!=='shopAdmin') return;
    const tab=(id,txt)=>`<button class="btn ${state.tab===id?'primary':''}" data-tab="${id}">${esc(txt)}</button>`;
    const flt=(id,txt)=>`<button class="btn small ${state.filter===id?'primary':'ghost'}" data-filter="${id}">${esc(txt)}</button>`;
    let body='';
    if(state.tab==='orders'){
      body=`<div class="toolbar">${flt('open',L('saOpen','Offen'))}${flt('unpaid',L('saUnpaid','Unbezahlt'))}${flt('done',L('saDone','Erledigt'))}${flt('cancelled',L('saCancelled','Storniert'))}${flt('all',L('saAll','Alle'))}
        <input id="saQ" placeholder="${esc(L('saSearch','Suche (Bestellnr., Name, E-Mail)'))}" value="${esc(state.q)}" style="min-width:220px">
        ${state.filter==='open'&&state.orders&&state.orders.some(o=>!o.cancelled)?`<button class="btn" id="saSlips">🖨 ${L('saDeliveries','Lieferscheine aller offenen Bestellungen')}</button>`:''}</div>`+
        (state.orders?orderTable(state.orders):'')+(state.next&&!state.loading?`<button class="btn" id="saMore">${L('saMore','Mehr laden')}</button>`:'');
    } else if(state.tab==='konten'){
      body=pendingPanel()+accountsView();
    } else {
      body=`<div class="toolbar"><input id="saCQ" placeholder="${esc(L('saCSearch','Suche (Name, E-Mail, Telefon, TT-…)'))}" value="${esc(state.cq)}" style="min-width:260px"></div>`+
        (state.customers?customerTable(state.customers):'')+(state.cnext&&!state.loading?`<button class="btn" id="saCMore">${L('saMore','Mehr laden')}</button>`:'');
    }
    host.innerHTML=head(L('shopAdmin','Shop'),`<div class="toolbar">${tab('orders',L('saOrders','Bestellungen'))}${tab('customers',L('saCustomers','Kunden'))}${tab('konten',L('saAccounts','Werkstattkonten'))}<button class="btn" id="saReload" ${state.loading?'disabled':''}>↻ ${L('saReload','Aktualisieren')}</button></div>`)+
      `<div class="card so-hint">${L('saHint','Alle Daten kommen direkt aus dem Shop. Diese Seite sehen nur Sie.')}</div>`+stats()+
      (state.error?`<div class="alert bad">${esc(state.error)}</div>`:'')+(state.loading?`<div class="card muted">${L('saLoading','Wird geladen …')}</div>`:'')+body;
    bindRetries(host,()=>loadAccounts());
    host.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{ state.tab=b.dataset.tab; state.error=''; if(state.tab==='customers'&&!state.customers) loadCustomers(); else if(state.tab==='konten'&&!state.accounts) loadAccounts(); else draw(); });
    host.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{ state.filter=b.dataset.filter; loadOrders(); });
    const re=document.getElementById('saReload'); if(re) re.onclick=()=>state.tab==='orders'?loadOrders():state.tab==='konten'?loadAccounts():loadCustomers();
    host.querySelectorAll('[data-account]').forEach(r=>r.onclick=()=>openAccount(r.dataset.account));
    const q=document.getElementById('saQ'); if(q) q.onkeydown=e=>{ if(e.key==='Enter'){ state.q=q.value.trim(); loadOrders(); } };
    const cq=document.getElementById('saCQ'); if(cq) cq.onkeydown=e=>{ if(e.key==='Enter'){ state.cq=cq.value.trim(); loadCustomers(); } };
    const mo=document.getElementById('saMore'); if(mo) mo.onclick=()=>loadOrders(true);
    const sl=document.getElementById('saSlips'); if(sl) sl.onclick=printSlips;
    const cm=document.getElementById('saCMore'); if(cm) cm.onclick=()=>loadCustomers(true);
    host.querySelectorAll('[data-order]').forEach(r=>r.onclick=()=>openOrder(r.dataset.order));
    host.querySelectorAll('[data-customer]').forEach(r=>r.onclick=()=>openCustomer(r.dataset.customer));
  }

  function addr(a){
    if(!a) return '–';
    return [a.name&&'<b>'+esc(a.name)+'</b>',esc(a.company),esc(a.street),esc(a.extra),esc([a.zip,a.city].filter(Boolean).join(' ')),esc(a.country),a.phone&&'Tel. '+esc(a.phone)].filter(Boolean).join('<br>');
  }
  async function openOrder(id){
    modal(L('saOrder','Bestellung'),`<div class="muted">${L('saLoading','Wird geladen …')}</div>`);
    const r=await api('/wp/shop/order?id='+encodeURIComponent(id));
    if(!r.ok){ modal(L('saOrder','Bestellung'),`<div class="alert bad">${esc(errText(r))}</div>`); return; }
    const o=r.data, c=o.customerInfo||{}, open=!o.cancelled&&o.fulfilled!=='FULFILLED';
    const btn=(k,txt,cls)=>`<button class="btn ${cls||''}" data-act="${k}">${esc(txt)}</button>`;
    const buttons=o.scopeMissing?`<div class="alert">${esc(L('saScope','Dem Shop-Zugang fehlt noch die Berechtigung für Bestellungen.'))}</div>`:
      [o.pickup&&open&&o.fulfilled!=='READY_FOR_PICKUP'?btn('ready','📦 '+L('saReady','Abholbereit'),'primary'):'',
       open&&o.pickup?btn('pickedup','✓ '+L('saPickedUp','Abgeholt'),'ok'):'',
       open&&!o.pickup?btn('ship','🚚 '+L('saShipped','Versendet'),'primary'):'',
       !o.cancelled&&o.paid!=='PAID'&&o.paid!=='REFUNDED'?btn('paid','💶 '+L('saPaid','Zahlung erhalten (Überweisung)')):'',
       !o.cancelled&&o.fulfilled!=='FULFILLED'?btn('cancel','✕ '+L('saCancel','Stornieren'),'bad'):''].join('');
    const docs=(o.cancelled?'':btn('invoice','🧾 '+L('saInvoice','Rechnung')+(o.invoice?' '+o.invoice.nr:'')))+btn('slip','📄 '+L('saDelivery2','Lieferschein'));
    const fulfilledLines=[].concat(...(o.fulfillments||[]).map(f=>f.lines||[]));
    const retBtns=o.returnsScopeMissing?'':[
      fulfilledLines.length&&!o.cancelled?btn('retopen','↩ '+L('saReturnOpen','Rücksendung anlegen')):'',
      !o.cancelled&&['PAID','PARTIALLY_PAID','PARTIALLY_REFUNDED'].indexOf(o.paid)>=0?btn('refund','💶 '+L('saRefund2','Erstatten')):''].join('');
    const rets=(o.returns||[]).length?`<h3>${L('saReturnsTitle','Rücksendungen')}</h3>`+(o.returns||[]).map(r=>`<p><b>${esc(r.name)}</b> · ${esc(String(r.status||'').toLowerCase())} · ${esc((r.lines||[]).map(x=>x.qty+'× '+x.name).join(', '))}
      ${r.status==='OPEN'?`<button class="btn small" data-retclose="${esc(r.id)}">${L('saReturnClose','Abschließen (Ware erhalten)')}</button>`:''}</p>`).join(''):'';
    modal(esc(o.name)+' · '+esc(day(o.date)),`
      <div class="sa-grid">
        <div><h3>${L('saCustomer','Kunde')}</h3>${c.name?`<b>${esc(c.name)}</b>${c.nr?` · ${esc(c.nr)}`:''}<br>`:''}${esc(c.email||o.email||'')}${(c.phone||o.phone)?'<br>'+esc(c.phone||o.phone):''}</div>
        <div><h3>${L('saDelivery','Lieferung')}</h3>${o.pickup?'<b>'+L('saPickup','Abholung im Geschäft')+'</b>':esc(o.delivery||'–')}<br>${L('saPay','Zahlung')}: ${esc(lab(PAY,o.paid))} · ${esc((o.payment||[]).join(', '))}<br>${L('saShip','Erfüllung')}: ${o.cancelled?esc(L('saCancelled','storniert')):esc(lab(FUL,o.fulfilled))}</div>
        <div><h3>${L('saShipTo','Lieferadresse')}</h3>${addr(o.shippingAddress)}</div>
        <div><h3>${L('saBillTo','Rechnungsadresse')}</h3>${addr(o.billingAddress)}</div>
      </div>
      <div class="table-wrap"><table class="sa-table"><thead><tr><th>${L('saItems','Artikel')}</th><th>${L('saQty','Menge')}</th><th>${L('saOpenQty','offen')}</th><th>${L('saPrice','Preis')}</th></tr></thead><tbody>
      ${(o.lines||[]).map(l=>`<tr><td>${esc(l.name)}<br><small>${esc(l.sku)}</small></td><td>${esc(String(l.qty))}</td><td>${esc(String(l.open))}</td><td>${esc(eur(l.price))}</td></tr>`).join('')}</tbody></table></div>
      <p class="sa-sum">${L('saTotal','Summe')}: <b>${esc(eur(o.total))}</b>${Number((o.discount||{}).amount)>0?` · Rabatt ${esc(eur(o.discount))}`:''}${Number((o.refunded||{}).amount)>0?` · erstattet ${esc(eur(o.refunded))}`:''}${Number((o.outstanding||{}).amount)>0?` · offen ${esc(eur(o.outstanding))}`:''}</p>
      ${(o.fulfillments||[]).map(f=>(f.tracking||[]).map(tk=>`<p>${L('saTracking','Sendungsnummer')}: ${tk.url?`<a href="${esc(tk.url)}" target="_blank" rel="noopener">${esc(tk.number)}</a>`:esc(tk.number)} ${esc(tk.company)}</p>`).join('')).join('')}
      ${o.note?`<p><b>${L('saNote','Notiz')}:</b> ${esc(o.note)}</p>`:''}
      ${rets}
      <div class="toolbar">${docs}${retBtns}</div>
      <div class="toolbar">${buttons}<a class="btn ghost" href="https://admin.shopify.com/store/kfcjjs-ri/orders/${esc(num(o.id))}" target="_blank" rel="noopener">${L('saOpenShopify','In Shopify öffnen')}</a></div>`);
    const after=()=>loadOrders();
    document.querySelectorAll('#modalRoot [data-act]').forEach(b=>b.onclick=()=>{
      const k=b.dataset.act;
      if(k==='ready') return askConfirm(L('saReady','Abholbereit')+' – '+o.name,L('saNotify','Kunde bekommt eine E-Mail.'),()=>act({action:'ready',id:o.id},after));
      if(k==='paid') return askConfirm(L('saPaid','Zahlung erhalten (Überweisung)')+' – '+o.name,eur(o.outstanding&&Number(o.outstanding.amount)>0?o.outstanding:o.total),()=>act({action:'paid',id:o.id,art:'bank'},after));
      if(k==='pickedup') return askConfirm(L('saPickedUp','Abgeholt')+' – '+o.name,'',()=>act({action:'fulfill',id:o.id,notify:true},after));
      if(k==='ship') return shipForm(o,after);
      if(k==='cancel') return cancelForm(o,after);
      if(k==='slip') return WP.ShopDocs.delivery(o);
      if(k==='invoice') return invoiceFor(o);
      if(k==='retopen') return returnForm(o,fulfilledLines);
      if(k==='refund') return refundForm(o);
    });
    document.querySelectorAll('#modalRoot [data-retclose]').forEach(b=>b.onclick=()=>askConfirm(L('saReturnClose','Rücksendung abschließen'),o.name,
      ()=>act({action:'return_close',id:b.dataset.retclose},()=>openOrder(o.id))));
  }
  async function invoiceFor(o){
    const go=async()=>{
      const r=await api('/wp/shop/action',{action:'invoice',id:o.id});
      if(!r.ok||!r.data||!r.data.invoice) return toast(errText(r));
      o.invoice=r.data.invoice; WP.ShopDocs.invoice(o,o.invoice);
    };
    if(o.invoice) return WP.ShopDocs.invoice(o,o.invoice);
    askConfirm(L('saInvoice','Rechnung')+' – '+o.name,L('saInvoiceAsk','Rechnungsnummer für diese Bestellung festlegen? Sie bleibt danach gleich.'),go);
  }
  function qtyRows(list){
    return `<p class="muted">${L('saChoose','Positionen und Menge wählen')}</p><table class="sa-table">`+list.map((l,i)=>`<tr><td>${esc(l.name)}</td>
      <td><input type="number" min="0" max="${Number(l.qty)||0}" value="0" data-q="${i}" style="width:70px"> / ${esc(String(l.qty))}</td></tr>`).join('')+'</table>';
  }
  function picked(list){
    return list.map((l,i)=>({id:l.id,qty:Math.min(Number(l.qty)||0,Math.max(0,parseInt(($(`#modalRoot [data-q="${i}"]`)||{}).value,10)||0))})).filter(x=>x.qty>0);
  }
  function returnForm(o,lines){
    modal(L('saReturnOpen','Rücksendung anlegen')+' – '+esc(o.name),qtyRows(lines)+
      `<label><input type="checkbox" id="saNot"> ${L('saNotify','Kunden per E-Mail informieren')}</label>`,
      ()=>{ const ls=picked(lines); if(!ls.length) return toast(L('saChoose','Positionen wählen')); act({action:'return_open',id:o.id,lines:ls,notify:$('#saNot').checked},()=>openOrder(o.id)); },
      L('saReturnOpen','Rücksendung anlegen'));
  }
  function refundForm(o){
    const lines=(o.lines||[]).filter(l=>Number(l.qty)>0);
    modal(L('saRefund2','Erstatten')+' – '+esc(o.name),qtyRows(lines)+
      `<label><input type="checkbox" id="saShip"> ${L('saShippingCost','Versandkosten ebenfalls erstatten')}</label><br>
       <label><input type="checkbox" id="saNot" checked> ${L('saNotify','Kunden per E-Mail informieren')}</label>`,
      ()=>{ const ls=picked(lines), ship=$('#saShip').checked; if(!ls.length&&!ship) return toast(L('saChoose','Positionen wählen'));
        api('/wp/shop/action',{action:'refund',id:o.id,lines:ls,shipping:ship,notify:$('#saNot').checked}).then(r=>{
          if(!r.ok) return toast(errText(r));
          toast(eur({amount:r.data.amount})+(r.data.paidOut?'':' – '+L('saNoPay','ohne Zahlungsrückbuchung (bar erstatten)')));
          closeModal(); openOrder(o.id);
        }); },L('saRefund2','Erstatten'));
  }
  async function printSlips(){
    const list=(state.orders||[]).filter(o=>!o.cancelled);
    if(!list.length) return;
    toast(L('saLoading','Wird geladen …'));
    const full=[];
    for(const o of list.slice(0,40)){ const r=await api('/wp/shop/order?id='+encodeURIComponent(o.id)); if(r.ok) full.push(r.data); }
    if(full.length) WP.ShopDocs.deliveries(full); else toast(L('saOffline','Der Server antwortet nicht.'));
  }
  function shipForm(o,after){
    modal(L('saShipped','Versendet')+' – '+esc(o.name),`<div class="field"><label>${L('saTracking','Sendungsnummer')}</label><input id="saTrk" maxlength="40"></div>
      <div class="field"><label>${L('saCarrier','Versanddienst')}</label><select id="saCar"><option>DHL</option><option>DPD</option><option>GLS</option><option>Hermes</option><option>UPS</option></select></div>
      <label><input type="checkbox" id="saNot" checked> ${L('saNotify','Kunden per E-Mail informieren')}</label>`,
      ()=>act({action:'fulfill',id:o.id,tracking:($('#saTrk').value||'').trim(),carrier:$('#saCar').value,notify:$('#saNot').checked},after),L('saShipped','Versendet'));
  }
  function cancelForm(o,after){
    const paid=['PAID','PARTIALLY_PAID','PARTIALLY_REFUNDED'].indexOf(o.paid)>=0;
    modal(L('saCancel','Stornieren')+' – '+esc(o.name),`<div class="field"><label>${L('saReason','Grund')}</label><select id="saWhy">
        <option value="CUSTOMER">Kunde</option><option value="INVENTORY">Ware nicht verfügbar</option><option value="DECLINED">Zahlung abgelehnt</option><option value="FRAUD">Betrug</option><option value="OTHER">Sonstiges</option></select></div>
      ${paid?`<label><input type="checkbox" id="saRef" checked> ${L('saRefund','Bezahlten Betrag erstatten')} (${esc(eur(o.total))})</label><br>`:''}
      <label><input type="checkbox" id="saNot" checked> ${L('saNotify','Kunden per E-Mail informieren')}</label>`,
      ()=>act({action:'cancel',id:o.id,reason:$('#saWhy').value,refund:paid&&!!($('#saRef')&&$('#saRef').checked),notify:$('#saNot').checked},after),L('saCancel','Stornieren'));
  }
  async function openCustomer(id){
    modal(L('saCustomer','Kunde'),`<div class="muted">${L('saLoading','Wird geladen …')}</div>`);
    const r=await api('/wp/shop/customer?id='+encodeURIComponent(id));
    if(!r.ok){ modal(L('saCustomer','Kunde'),`<div class="alert bad">${esc(errText(r))}</div>`); return; }
    const c=r.data;
    modal(esc(c.name)+(c.nr?' · '+esc(c.nr):''),`
      <div class="sa-grid">
        <div><h3>${L('saCustomer','Kunde')}</h3>${esc(c.email)}${c.phone?'<br>'+esc(c.phone):''}<br>${L('saSince','Kunde seit')}: ${esc(day(c.since).slice(0,10))}<br>${L('saNewsletter','Newsletter')}: ${c.newsletter?L('saYes','ja'):L('saNo','nein')}<br>${L('saSpent','Umsatz')}: ${esc(eur(c.spent))}</div>
        ${(c.addresses||[]).map(a=>`<div><h3>${L('saShipTo','Adresse')}</h3>${addr(a)}</div>`).join('')}
      </div>
      ${c.note?`<p><b>${L('saNote','Notiz')}:</b> ${esc(c.note)}</p>`:''}
      <h3>${L('saOrders','Bestellungen')}</h3>${orderTable(c.orderList||[])}
      <div class="toolbar">${Number(c.orders)>0?'':`<button class="btn bad" data-cact="delete">${L('saDelete','Kunde löschen')}</button>`}
        <button class="btn ghost" data-cact="erase">${L('saErase','Personenbezogene Daten löschen (DSGVO)')}</button>
        <a class="btn ghost" href="https://admin.shopify.com/store/kfcjjs-ri/customers/${esc(num(c.id))}" target="_blank" rel="noopener">${L('saOpenShopify','In Shopify öffnen')}</a></div>`);
    document.querySelectorAll('#modalRoot [data-order]').forEach(rw=>rw.onclick=()=>openOrder(rw.dataset.order));
    document.querySelectorAll('#modalRoot [data-cact]').forEach(b=>b.onclick=()=>{
      const del=b.dataset.cact==='delete';
      askConfirm(del?L('saDelete','Kunde löschen'):L('saErase','Daten löschen'),(del?L('saDeleteAsk','Diesen Kunden endgültig löschen?'):L('saEraseAsk','Löschung der personenbezogenen Daten beantragen? Nicht umkehrbar.'))+'\n'+c.name,
        ()=>act({action:del?'delete_customer':'erase_customer',id:c.id},()=>loadCustomers()));
    });
  }
  // ---- Werkstattkonten: workshops buying on account (server: werkstattkauf.py). Open items per workshop, payments
  // booked oldest invoice first (the rest stays as credit), own trade limit, block, account statement.
  const deD=s=>{ const m=String(s||'').match(/^(\d{4})-(\d{2})-(\d{2})/); return m?m[3]+'.'+m[2]+'.'+m[1]:''; };
  const money=v=>eur({amount:v});
  async function loadAccounts(){
    state.loading=true; state.error=''; draw();
    const r=await api('/wp/shop/konten');
    if(r.ok) state.accounts=r.data; else state.error=errText(r);
    state.loading=false; draw();
  }
  function accountsView(){
    const a=state.accounts; if(!a) return '';
    const box=(n,l)=>`<div class="sa-stat"><b>${esc(String(n))}</b><span>${esc(l)}</span></div>`;
    const head2=`<div class="sa-stats">${box(money(a.offen),L('saOpenTotal','offen gesamt'))}${box(a.ueberfaellig,L('saOverdue','überfällig'))}${box((a.konten||[]).length,L('saAccounts','Werkstattkonten'))}${box(money(a.standardlimit)+' · '+a.zahlungsziel+' T.',L('saLimit','Handelslimit'))}</div>`;
    if(!(a.konten||[]).length) return head2+`<div class="card muted">${L('saNoWorkshops','Noch keine freigeschaltete Werkstatt (Kunden-Tag ws-m…).')}</div>`;
    return head2+`<div class="table-wrap"><table class="sa-table"><thead><tr><th>${L('saCustomer','Werkstatt')}</th><th>${L('saLimit','Limit')}</th><th>${L('saOpen','offen')}</th><th>${L('saAvail','verfügbar')}</th><th>${L('saOverdue','überfällig')}</th><th></th></tr></thead><tbody>`+
      a.konten.map(k=>`<tr class="sa-row" data-account="${esc(k.kunde)}"><td><b>${esc(k.name)}</b>${k.firma?`<br><small>${esc(k.firma)}</small>`:''}${k.ort?`<br><small>${esc(k.ort)}</small>`:''}<br><small>${esc(k.code)}</small></td>
        <td>${esc(money(k.limit))}</td><td>${esc(money(k.offen))}${Number(k.guthaben)>0?`<br><small>${L('saCredit','Guthaben')} ${esc(money(k.guthaben))}</small>`:''}</td><td>${esc(money(k.verfuegbar))}</td>
        <td>${k.ueberfaellig?`<span class="so-pill bad">${esc(String(k.ueberfaellig))}</span>`:'0'}</td>
        <td>${k.sperre?`<span class="so-pill bad">${L('saBlocked','gesperrt')}</span>`:k.gesperrt?`<span class="so-pill warn">${esc(k.grund)}</span>`:`<span class="so-pill ok">${L('saOk','ok')}</span>`}</td></tr>`).join('')+'</tbody></table></div>';
  }
  // Which invoices a payment would settle: oldest first, whole invoices only (as the server books it).
  function settles(rows,amount){
    let pot=Math.round((Number(amount)||0)*100); const out=[];
    for(const r of rows||[]){ const o=Math.round((Number(r.offen)||0)*100); if(o<=0) continue; if(o>pot) break; pot-=o; out.push(r.name); }
    return {names:out,rest:pot/100};
  }
  async function openAccount(id){
    modal(L('saAccounts','Werkstattkonto'),`<div class="muted">${L('saLoading','Wird geladen …')}</div>`);
    const r=await api('/wp/shop/konto?id='+encodeURIComponent(id));
    if(!r.ok){ modal(L('saAccounts','Werkstattkonto'),`<div class="alert bad">${esc(errText(r))}</div>`); return; }
    const a=r.data, WAY={ueberweisung:'Überweisung',bar:'bar',lastschrift:'Lastschrift',verrechnung:'Verrechnung'};
    const open=(a.rechnungen||[]).map(x=>`<tr class="sa-row" data-order="${esc(x.id)}"><td><b>${esc(x.name)}</b></td><td>${esc(deD(x.datum))}</td><td>${esc(deD(x.faellig))}${x.ueberfaellig?` <span class="so-pill bad">${L('saOverdue','überfällig')}</span>`:''}</td><td>${esc(money(x.betrag))}</td><td><b>${esc(money(x.offen))}</b></td></tr>`).join('');
    const pays=(a.zahlungen||[]).slice().reverse().map(p=>`<tr><td>${esc(deD(p.datum))}</td><td>${esc(money(p.betrag))}</td><td>${esc(WAY[p.art]||p.art||'')}</td><td>${esc(p.referenz||'')}</td><td>${esc((p.rechnungen||[]).join(', ')||'–')}</td></tr>`).join('');
    modal(esc(a.name)+' · '+esc(a.code),`
      <div class="sa-stats"><div class="sa-stat"><b>${esc(money(a.offen))}</b><span>${L('saOpen','offen')}</span></div><div class="sa-stat"><b>${esc(money(a.verfuegbar))}</b><span>${L('saAvail','verfügbar')}</span></div>
        <div class="sa-stat"><b>${esc(money(a.limit))}</b><span>${L('saLimit','Handelslimit')}</span></div><div class="sa-stat"><b>${esc(money(a.guthaben))}</b><span>${L('saCredit','Guthaben')}</span></div></div>
      ${a.gesperrt?`<div class="alert ${a.sperre||a.ueberfaellig?'bad':''}">${esc(a.grund)}</div>`:''}
      <h3>${L('saOpen','Offene Posten')}</h3>${open?`<div class="table-wrap"><table class="sa-table"><thead><tr><th>${L('saOrder','Bestellung')}</th><th>${L('saDate','Datum')}</th><th>${L('saDue','fällig')}</th><th>${L('saTotal','Betrag')}</th><th>${L('saOpen','offen')}</th></tr></thead><tbody>${open}</tbody></table></div>`:`<div class="card muted">${L('saNone','Keine Einträge.')}</div>`}
      <h3>${L('saPayments','Gebuchte Zahlungen')} (${esc(deD(a.von))} – ${esc(deD(a.bis))})</h3>${pays?`<div class="table-wrap"><table class="sa-table"><thead><tr><th>${L('saDate','Datum')}</th><th>${L('saAmount','Betrag')}</th><th>${L('saPayWay','Art')}</th><th>${L('saRef','Verwendungszweck')}</th><th>${L('saSettled','ausgeglichen')}</th></tr></thead><tbody>${pays}</tbody></table></div>`:`<div class="card muted">${L('saNone','Keine Einträge.')}</div>`}
      ${pendingButton(pendingFor(a.kunde))}
      <div class="toolbar"><button class="btn primary" data-wact="pay">💶 ${L('saBookPay','Zahlung buchen')}</button>
        <button class="btn" data-wact="statement">🖨 ${L('saStatement','Kontoauszug')}</button>
        <button class="btn" data-wact="limit">${L('saSetLimit','Limit ändern')}</button>
        <button class="btn ${a.sperre?'ok':'bad'}" data-wact="block">${a.sperre?L('saUnblock','Sperre aufheben'):L('saBlock','Rechnungskauf sperren')}</button>
        <a class="btn ghost" href="https://admin.shopify.com/store/kfcjjs-ri/customers/${esc(num(a.kunde))}" target="_blank" rel="noopener">${L('saOpenShopify','In Shopify öffnen')}</a></div>`);
    document.querySelectorAll('#modalRoot [data-order]').forEach(rw=>rw.onclick=()=>openOrder(rw.dataset.order));
    const back=()=>{ openAccount(a.kunde); loadAccounts(); };
    bindRetries(document.getElementById('modalRoot'),back);
    document.querySelectorAll('#modalRoot [data-wact]').forEach(b=>b.onclick=()=>{
      const k=b.dataset.wact;
      if(k==='statement') return WP.ShopDocs.statement(a);
      if(k==='pay') return payForm(a,back);
      if(k==='limit') return modal(L('saSetLimit','Limit ändern')+' – '+esc(a.name),`<div class="field"><label>${L('saLimit','Handelslimit')} (EUR)</label><input id="saLim" inputmode="decimal" value="${esc(a.limit)}"><small class="muted">${L('saLimitHint','leer = Standardlimit')}</small></div>`,
        ()=>act({action:'ws_limit',id:a.kunde,limit:($('#saLim').value||'').trim()},back),L('saSetLimit','Speichern'));
      if(k==='block') return askConfirm(a.sperre?L('saUnblock','Sperre aufheben'):L('saBlock','Rechnungskauf sperren'),a.name,()=>act({action:'ws_sperre',id:a.kunde,gesperrt:!a.sperre},back));
    });
  }
  // Only the selling workshop can collect Teiltool receivables. The initial intent
  // and the later shop request are separate durable checkpoints on this device.
  const shopBusy=new Set();
  const testError='TEST-Kasse: keine echten Teiltool24-Zahlungen erlaubt.';
  const receiptError='Der Shop verlangt einen Kassenbeleg. Barzahlung über die LIVE-Kasse buchen.';
  function owner(){
    return session?.company?.id==='de' && typeof isDev==='function' && isDev();
  }
  function guard(){
    if(!owner()) throw Error('Bitte zur Inhaberwerkstatt wechseln.');
  }
  function requests(){
    return Object.values(db.settings.shopCashRequests||{}).filter(x=>x.company===session?.company?.id);
  }
  function pendingFor(id){
    return requests().find(x=>String(x.body.id)===String(id));
  }
  async function checkpoint(){
    if(await save(true)!==true) throw Error('Zahlung nicht gespeichert. Bitte Speicher prüfen und abgleichen.');
  }
  function linkReceipt(key,entry){
    const req=db.settings.shopCashRequests?.[key];
    if(!req || req.company!==entry.companyId || req.register!==entry.registerId ||
       entry.note!==req.note || entry.type!=='deposit' || Number(entry.amount)!==Number(req.body.betrag) ||
       !entry.operationId || !entry.seq || entry.tse?.provider!=='fiskaly' || entry.tse.environment!=='LIVE' ||
       entry.tse.state!=='finished' || !entry.tse.signature || entry.tse.txId!==entry.operationId) return false;
    if(req.kasse && req.kasse.vorgang!==entry.operationId) return false;
    req.kasse={vorgang:entry.operationId,kasse:entry.registerId,nr:entry.seq};
    req.body.datum=entry.businessDate;
    return true;
  }
  function aborted(key,company){
    const req=db.settings.shopCashRequests?.[key];
    if(req?.company===company && !req.kasse) delete db.settings.shopCashRequests[key];
  }
  function pendingButton(req){
    if(!owner() || !req) return '';
    return '<button class="btn" data-shop-retry="'+esc(req.key)+'">'+
      (req.kasse?'Im Shop nachbuchen':'Kasse abgleichen')+'</button>';
  }
  function pendingPanel(){
    if(!owner()) return '';
    return requests().map(req=>'<div class="alert bad">'+esc(req.note)+' · '+esc(money(req.body.betrag))+
      ' · '+pendingButton(req)+'</div>').join('');
  }
  function entryWarning(entry){
    if(!owner() || !entry.operationId) return '';
    const req=requests().find(x=>x.kasse?.vorgang===entry.operationId);
    return req?' <strong>Teiltool24 · Shopbuchung offen</strong> '+pendingButton(req):'';
  }
  function bindRetries(host,refresh){
    host.querySelectorAll('[data-shop-retry]').forEach(btn=>btn.onclick=async()=>{
      btn.disabled=true;
      try{
        const req=db.settings.shopCashRequests?.[btn.dataset.shopRetry];
        if(req) await runOnce(req.body.id,()=>resume(req));
      }catch(e){ toast(e.message); }
      finally{ btn.disabled=false; if(owner()) refresh(); }
    });
  }
  async function runOnce(id,fn){
    guard();
    const key=String(id);
    if(shopBusy.has(key)) throw Error('Zahlung läuft bereits.');
    shopBusy.add(key);
    try{ return await fn(); }finally{ shopBusy.delete(key); }
  }
  function liveBook(){
    guard();
    const st=window.cashStatus?.(), provider=WP.CashTse, book=window.cashBook?.();
    if(st?.environment==='TEST' || provider?.environment==='TEST') throw Error(testError);
    if(!st?.enabled){
      if(st?.reason && !['NOT_CONFIGURED','MIGRATION_MISSING','TSS_NOT_INITIALIZED','CLIENT_UNKNOWN'].includes(st.reason))
        throw Error('Kassenstatus unklar. Verbindung prüfen und erneut versuchen.');
      return null;
    }
    if(!provider?.edge || provider.name!=='fiskaly' || provider.company!==session.company.id ||
       provider.environment!=='LIVE' || st.environment!=='LIVE' || !book?.server ||
       book.companyId!==session.company.id || !book.registerId || book.info?.valid_to)
      throw Error('Bitte aktive LIVE-Kasse im Kassenbuch auswählen.');
    return book;
  }
  async function invoiceNumbers(rows,amount){
    const count=settles(rows,amount).names.length;
    const numbers=[];
    for(const row of (rows||[]).filter(r=>Number(r.offen)>0).slice(0,count)){
      // Account names can be Shopify order numbers. Read the issued number without creating one.
      let nr=row.invoice?.nr||row.rechnungsnummer;
      if(!nr && row.id){
        guard();
        const r=await api('/wp/shop/order?id='+encodeURIComponent(row.id));
        if(r.ok) nr=r.data?.invoice?.nr;
      }
      if(!String(nr||'').trim()) throw Error('Rechnungsnummer fehlt. Bestellung '+row.name+' prüfen.');
      numbers.push(String(nr).trim());
    }
    return numbers;
  }
  function success(d){
    toast(money(d.betrag)+(d.bezahlt?.length?' → '+d.bezahlt.join(', '):'')+
      (Number(d.guthaben)>0?' · '+L('saCredit','Guthaben')+' '+money(d.guthaben):''));
    if(d.fehler?.length) toast(L('saPayFailed','Im Shop nicht als bezahlt markiert – bitte in der Bestellung nachholen:')+' '+d.fehler.join(', '));
  }
  async function resume(req){
    guard();
    if(db.settings.shopCashRequests?.[req.key]!==req || req.company!==session.company.id ||
      req.body.art!=='bar') throw Error('Shopbuchung prüfen.');
    if(!req.kasse){
      const book=liveBook();
      if(!book || book.registerId!==req.register) throw Error('Bitte Kasse '+req.register+' auswählen und abgleichen.');
      await checkpoint();
      guard();
      let entry;
      try{
        entry=await WP.Cash.record(book,{type:'deposit',amount:Number(req.body.betrag),note:req.note,
          idempotencyKey:req.key,requireServer:true},WP.CashTse);
      }catch(e){
        if(['SHOP_CASH_REFUSED','RESERVATION_REFUSED'].includes(e.code)){ aborted(req.key,req.company); await checkpoint(); }
        throw e;
      }
      if(!linkReceipt(req.key,entry)) throw Error('Kein bestätigter LIVE-Beleg. Shopzahlung gesperrt.');
    }
    // A retry only needs the stored LIVE receipt, never another signature.
    const book=db.cashBooks?.[req.company]?.registers?.['id:'+req.register];
    const receipt=book?.entries.find(e=>e.operationId===req.kasse.vorgang);
    if(!receipt || !linkReceipt(req.key,receipt)) throw Error('LIVE-Beleg im Kassenbuch abgleichen.');
    await checkpoint();
    guard();
    const r=await api('/wp/shop/action',{...req.body,kasse:req.kasse});
    guard();
    const duplicate=r.status===409 && r.data?.error==='duplicate';
    if(duplicate){
      // A legacy duplicate by date/amount/reference alone is not evidence for this UUID.
      let same=r.data.kasse?.vorgang===req.kasse.vorgang || r.data.vorgang===req.kasse.vorgang;
      if(!same){
        const log=await api('/wp/shop/konto?id='+encodeURIComponent(req.body.id));
        same=log.ok && log.data?.zahlungen?.some(p=>p.kasse?.vorgang===req.kasse.vorgang);
      }
      if(!same) throw Error('Doppelmeldung ohne passenden Kassenbeleg. Shop-Zahlungsprotokoll prüfen.');
    }else if(!r.ok || !r.data){
      if(r.status===409 && r.data?.error==='cash_receipt') throw Error('LIVE-Beleg nicht akzeptiert. Im Shop nachbuchen.');
      throw Error('Kasse gebucht – Shopbuchung offen. Im Shop nachbuchen.');
    }
    guard();
    delete db.settings.shopCashRequests[req.key];
    try{ await checkpoint(); }catch(e){ db.settings.shopCashRequests[req.key]=req; throw e; }
    if(duplicate) toast('Bereits im Shop gebucht.');
    else success(r.data);
    return true;
  }
  async function submitPayment(a,body){
    return runOnce(a.kunde,async()=>{
      if(body.art==='bar'){
        if(pendingFor(a.kunde)) throw Error('Offene Barzahlung zuerst im Shop nachbuchen oder abgleichen.');
        if(window.cashStatus?.().environment==='TEST' || WP.CashTse?.environment==='TEST') throw Error(testError);
        await WP.Fiscal?.observe(true);
        const book=liveBook();
        if(book){
          if(body.datum!==WP.Cash.businessDate()) throw Error('Barzahlung nur am heutigen Geschäftstag.');
          if(!String(a.name||'').trim() || !a.kunde) throw Error('Werkstatt oder Kundennummer fehlt.');
          if(book.pending?.length) throw Error('Offene Reservierung im Kassenbuch abgleichen.');
          const numbers=await invoiceNumbers(a.rechnungen,body.betrag);
          if(liveBook()!==book) throw Error('Kasse gewechselt.');
          const note='Forderungseingang Teiltool · '+a.name+' · Kundennr. '+a.kunde+
            ' · Zahlung auf Rechnung(en) '+(numbers.join(', ')||'– (Guthaben)')+' · Teiltool24';
          const key='teiltool:'+window.crypto.randomUUID();
          const req={key,company:book.companyId,register:book.registerId,note,body:{...body}};
          (db.settings.shopCashRequests ||= {})[key]=req;
          return resume(req);
        }
        if(!window.confirm('Achtung: Diese Barzahlung wird in keiner Kasse erfasst. Trotzdem im Shop buchen?')) return false;
      }
      // Transfers and other non-cash payments keep the existing shop-only path.
      let again=false;
      while(true){
        guard();
        const r=await api('/wp/shop/action',again?{...body,erneut:true}:body);
        if(r.status===409 && r.data?.error==='cash_receipt') throw Error(receiptError);
        if(!again && r.status===409 && r.data?.error==='duplicate'){
          if(!window.confirm(L('saDuplicate','Diese Zahlung ist schon gebucht. Trotzdem noch einmal buchen?'))) return false;
          again=true;
          continue;
        }
        if(!r.ok || !r.data) throw Error(errText(r));
        success(r.data);
        return true;
      }
    });
  }
  function payForm(a,after){
    modal(L('saBookPay','Zahlung buchen')+' – '+esc(a.name),`<p class="muted">${L('saOldestFirst','Die Zahlung wird auf die älteste offene Rechnung angerechnet. Was keine ganze Rechnung deckt, bleibt als Guthaben.')}</p>
      <div class="field"><label>${L('saAmount','Betrag')} (EUR)</label><input id="saAmt" inputmode="decimal" placeholder="0,00"></div>
      <div class="field"><label>${L('saPayDate','Zahlungsdatum')}</label><input id="saDay" type="date" value="${WP.Cash.businessDate()}" max="${WP.Cash.businessDate()}"></div>
      <div class="field"><label>${L('saPayWay','Zahlungsart')}</label><select id="saWay"><option value="ueberweisung">Überweisung</option><option value="bar">bar</option><option value="lastschrift">Lastschrift</option><option value="verrechnung">Verrechnung</option></select></div>
      <div class="field"><label>${L('saRef','Verwendungszweck')}</label><input id="saRefx" maxlength="80"></div>
      <div class="card" id="saPrev"></div>`,
      async ()=>{
        const parsed=WP.Cash.parseAmount($('#saAmt').value);
        if(!parsed.ok || !parsed.cents) return toast(L('saAmount','Betrag')+'?');
        const body={action:'ws_zahlung',id:a.kunde,betrag:parsed.value.toFixed(2),datum:$('#saDay').value,
          art:$('#saWay').value,referenz:($('#saRefx').value||'').trim()};
        try{
          if(await submitPayment(a,body) && owner()){ closeModal(); after(); }
        }catch(e){
          toast(e.message);
          if(owner() && pendingFor(a.kunde)){ closeModal(); draw(); }
        }
      },L('saBookPay','Zahlung buchen'));
    const prev=()=>{ const amt=WP.Cash.parseAmount($('#saAmt').value).value||0, s=settles(a.rechnungen,amt);
      $('#saPrev').innerHTML=`${L('saSettles','Ausgeglichen werden')}: <b>${esc(s.names.join(', ')||'–')}</b><br>${L('saCreditAfter','Guthaben danach')}: <b>${esc(money(s.rest+(Number(a.guthaben)||0)))}</b>`; };
    $('#saAmt').oninput=prev; prev();
  }
  WP.ShopAccounts={payForm,settles,linkReceipt,aborted,entryWarning,bindRetries};

  // The company data on Teiltool invoices come from the owner's workshop profile; they are copied to the shop so a
  // workshop opening its Teiltool-Belege sees the same seller (once per session, when the page opens).
  let sellerSent=false;
  function sendSeller(){
    if(sellerSent||!session||!session.company||session.company.id!=='de'||typeof workshopInfo!=='function') return;
    const w=workshopInfo(); if(!w.name||!w.address) return;
    sellerSent=true;
    const seller={}; ['name','address','owner','taxId','steuerNr','hrb','court','email','phone','iban','bic'].forEach(k=>{ seller[k]=String(w[k]||''); });
    api('/wp/shop/action',{action:'seller',seller}).then(r=>{ if(!r.ok) sellerSent=false; });
  }
  WP.ShopSeller=sendSeller;
  function pageFn(){
    if(typeof isDev!=='function'||!isDev()){ toast(L('ownerOnly','Nur Inhaber')); session.page='dashboard'; return render(); }
    sendSeller();
    draw();
    if(!state.orders&&!state.loading) loadOrders();
  }
  window.WP=window.WP||{}; WP.pages=WP.pages||{}; WP.pages.shopAdmin=pageFn;
  WP.ShopAdmin={lab,eur,PAY,FUL,AR};
})();
