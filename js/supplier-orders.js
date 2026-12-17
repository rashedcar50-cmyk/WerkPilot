// Owner page "Lieferantenbestellungen": open shop orders grouped by the supplier of each article,
// so one order per supplier can be placed before the daily cut-off. Data, supplier names and the
// Excel files come from the company's own server, which answers the platform owner only.
// Only line IDs and mark times travel in the existing workshop profile.
(function(){
  const API='https://teiltool-fahrzeugsuche.onrender.com';
  const KEY='wp-supplier-ordered';
  const state={data:null,loading:false,error:'',showOrdered:false,view:'customers'};
  // Owner 17.12.2026: the page lists customer orders and workshop orders separately (two buttons); the print buttons
  // and PDFs cover what is shown -- with "show ordered" ticked also the already ordered positions (paid ones only).
  const vis=p=>state.view==='workshops'?!!p.workshop:!p.workshop;
  const printable=p=>vis(p)&&p.paid&&(state.showOrdered||!p.ordered);
  const openLine=p=>vis(p)&&p.paid&&!p.ordered;
  const sumRows=list=>{ const m={}; list.forEach(p=>{ const r=m[p.article]||(m[p.article]={article:p.article,ean:p.ean,brand:p.brand,title:p.title,quantity:0,orders:[]}); r.quantity+=p.quantity; if(r.orders.indexOf(p.order)<0) r.orders.push(p.order); }); return Object.keys(m).map(k=>m[k]); };
  // Page texts: German, with Arabic for the owner's interface language (other languages fall back to German).
  const AR={soOpen:'مفتوح',soUnpaid:'غير مدفوع',soOrdered:'تم الطلب',soPdfSum:'PDF طلب مجمّع',soPdfDirect:'PDF إرسال للزبون',soMarkAll:'علّم الكل «تم الطلب»',
    soOrder:'الطلب',soCustomer:'الزبون / عنوان التسليم',soArticle:'رقم القطعة',soTitle:'الوصف',soQty:'الكمية',soAllDone:'تم طلب كل شيء.',
    soLogin:'سجّل الدخول بحساب السحابة أولاً.',soSetup:'الاتصال بالمتجر غير مُعدّ بعد.',soOffline:'الخادم لا يرد. حاول بعد دقيقة.',
    soShowOrdered:'أظهر ما تم طلبه',soPrintAll:'طباعة كل الطلبات',soOverview:'ورقة مجمّعة لكل الموردين',soReload:'تحديث',soLoading:'جارٍ تحميل الطلبات …',soNone:'لا توجد طلبات مفتوحة.',soStand:'آخر تحديث',
    soHint:'طلبات المتجر المفتوحة والمدفوعة لكل مورد. آخر موعد للطلب الساعة 16:00. بعد أن تطلب من المورد علّم المواضع حتى لا تظهر غداً في الملف من جديد.',
    soCancelBtn:'إلغاء: القطعة غير متوفرة',soCancelAsk:'إلغاء الطلب وإرسال الاعتذار للزبون؟',soCancelWarn:'عند التأكيد يحدث فوراً ولا رجوع: يُلغى الطلب في المتجر، يُرجع المبلغ كاملاً، يُنشأ كود خصم 3% ويُرسل إيميل اعتذار للزبون.',soCancelDone:'أُلغي الطلب وأُرسل الإيميل إلى',soCancelNoSrv:'الخادم لا يدعم الإلغاء بعد. لم يتغير شيء ولم يُرسل شيء.',soCancelFail:'فشل الإلغاء. تحقق من الطلب في Shopify قبل المحاولة مرة أخرى.',soCancelDup:'هذا الطلب ملغى من قبل.',soCancelNoOrd:'لا يوجد طلب في المتجر لهذا البند. لم يتغير شيء ولم يُرسل شيء؛ عالج الفاتورة يدوياً.',soViewC:'طلبات الزبائن',soViewW:'طلبات الورش',soMarkAllAsk:'تعليم كل المواضع المفتوحة لهذا المورد «تم الطلب»؟'};
  const L=(k,de)=>{ try{ const v=t(k); if(v&&v!==k) return v; if(((db.settings||{}).uiLang)==='ar'&&AR[k]) return AR[k]; }catch(e){} return de; };

  // Signed timestamps let clearing a mark win over an older offline copy.
  function mergeMarks(a,b){
    const out={};
    for(const source of [a,b]) for(const [key,value] of Object.entries(source||{})){
      if(!/^(\d{1,20}|ws:[A-Za-z0-9_-]{1,60}:\d{1,3})$/.test(key) || !Number.isFinite(value) || value===0) continue;
      const prev=out[key]||0;
      if(Math.abs(value)>Math.abs(prev) || (value<0 && value===-prev)) out[key]=value;
    }
    return out;
  }
  function lineId(inv){ return inv.cloudId?'cloud_'+inv.cloudId:inv.id; }
  function marks(){
    const co=session?.company;
    if(!co) return {};
    const profile=co.profile ||= {};
    // The old key had no workshop ID. Never attribute it to an arbitrary workshop.
    if(!profile.supplierMarks && db.companies?.length===1 && typeof isDev==='function' && isDev()){
      try{
        const old=JSON.parse(localStorage.getItem(KEY)||'null');
        if(old){
          profile.supplierMarks=mergeMarks(old);
          save(true);
          localStorage.removeItem(KEY);
        }
      }catch(e){}
    }
    const all=mergeMarks(profile.supplierMarks);
    // A local draft may have gained its cloud ID since it was marked.
    let moved=false;
    for(const inv of companyRows('invoices')){
      if(!inv.cloudId || inv.source!=='teiltool') continue;
      (inv.lines||[]).forEach((_,i)=>{
        const local='ws:'+inv.id+':'+i, stable='ws:'+lineId(inv)+':'+i;
        if(!all[local] || local===stable) return;
        all[stable]=mergeMarks({[stable]:all[local]},{[stable]:all[stable]})[stable];
        delete all[local]; moved=true;
      });
    }
    if(moved){ profile.supplierMarks=all; save(); }
    return Object.fromEntries(Object.entries(all).filter(([,at])=>at>0));
  }
  function saveMarks(m){
    if(!session?.company || typeof isDev!=='function' || !isDev()) return;
    const profile=session.company.profile ||= {};
    const all=mergeMarks(profile.supplierMarks);
    for(const key of new Set([...Object.keys(all),...Object.keys(m)])){
      if((all[key]>0)===!!m[key]) continue;
      const at=Math.max(Date.now(),Math.abs(all[key]||0)+1);
      all[key]=m[key]?at:-at;
    }
    profile.supplierMarks=mergeMarks(all);
    save(true);
  }
  // Parts of the owner's own workshop: every Teiltool cart written for a car (draft or issued, not discarded,
  // regardless of age) -- listed with the shop orders under the mark WERKSTATT (owner 04.12.2026).
  function workshopItems(){
    const out=[];
    (typeof companyRows==='function'?companyRows('invoices'):[]).forEach(inv=>{
      if(inv.source!=='teiltool' || inv.lifecycle==='void' || inv.status==='storno') return;
      const v=(typeof vehicleOf==='function'&&vehicleOf(inv.vehicleId))||{};
      (inv.lines||[]).forEach((l,i)=>{
        const sku=String(l.sku||'').trim(), qty=Math.round(Number(l.qty)||0);
        if(l.kind==='labor' || !/^[A-Za-z0-9][A-Za-z0-9 ._\/+-]{1,39}$/.test(sku) || !(qty>0&&qty<=999) || !/^[A-Za-z0-9_-]{1,60}$/.test(String(inv.id))) return;
        out.push({line:'ws:'+(inv.cloudId?'cloud_'+inv.cloudId:inv.id)+':'+i, order:String(inv.number||''), date:String(inv.serviceDate||inv.date||'').slice(0,10),
          plate:String(v.plate||''), sku, qty, title:String(l.name||'')});
      });
    });
    return out;
  }
  async function load(){
    const company=session.company, request=state.request={};
    state.company=company; state.loading=true; state.error=''; draw();
    let tok='';
    try{ const s=await window.supabaseClient.auth.getSession(); tok=(s.data&&s.data.session&&s.data.session.access_token)||''; }catch(e){}
    if(request!==state.request || session?.company!==company) return;
    if(!tok){ state.loading=false; state.error='login'; return draw(); }
    const skip=Object.keys(marks()).filter(k=>/^(\d{1,20}|ws:[A-Za-z0-9_-]{1,60}:\d{1,3})$/.test(k)).join(',');
    state.skip=skip;
    const ws=workshopItems();
    const ctl=new AbortController(); const tm=setTimeout(()=>ctl.abort(),60000);
    try{
      const r=ws.length || skip.length>1500
        ? await fetch(API+'/wp/supplier-orders',{method:'POST',headers:{Authorization:'Bearer '+tok,'Content-Type':'application/json'},body:JSON.stringify({skip,workshop:ws}),signal:ctl.signal})
        : await fetch(API+'/wp/supplier-orders'+(skip?'?skip='+skip:''),{headers:{Authorization:'Bearer '+tok},signal:ctl.signal});
      const j=await r.json().catch(()=>null);
      if(request!==state.request || session?.company!==company) return;
      if(r.ok&&j&&Array.isArray(j.suppliers)){ state.data=j; }
      else state.error=r.status===403?'owner':r.status===401?'login':r.status===503?'setup':'offline';
    }catch(e){ if(request===state.request) state.error='offline'; }
    finally{ clearTimeout(tm); if(request===state.request){ state.loading=false; if(session?.company===company) draw(); } }
  }

  function address(p){
    if(p.workshop) return '<b class="so-ws">WERKSTATT</b>'+(p.customer&&p.customer.name?'<br>'+esc(String(p.customer.name).replace(/^WERKSTATT\s*/,'')):'');
    if(p.pickup){ const c=p.customer||{}; return '<b>ABHOLUNG</b>'+[c.name&&esc(c.name),c.phone&&'Tel. '+esc(c.phone)].filter(Boolean).map(x=>'<br>'+x).join(''); }
    const c=p.customer||{};
    return [c.name&&'<b>'+esc(c.name)+'</b>',esc(c.company),esc(c.street),esc(c.extra),esc([c.zip,c.city].filter(Boolean).join(' ')),esc(c.country),c.phone&&'Tel. '+esc(c.phone)].filter(Boolean).join('<br>');
  }
  function download(s){
    try{
      const bin=atob(s.xlsx), bytes=new Uint8Array(bin.length);
      for(let i=0;i<bin.length;i++) bytes[i]=bin.charCodeAt(i);
      const url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
      const a=document.createElement('a'); a.href=url; a.download=s.file||'Bestellung.xlsx';
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),5000);
    }catch(e){ toast(L('saveFailed','Speichern fehlgeschlagen')); }
  }
  function sender(){
    const w=(typeof workshop==='function'&&workshop())||{};
    return [w.name||w.brand,w.street||w.address,[w.zip,w.city].filter(Boolean).join(' ')].filter(Boolean).map(esc).join(' · ');
  }
  function tableHtml(s,direct){
    const open=s.positions.filter(printable);
    if(direct) return '<table><thead><tr><th>Bestellung</th><th>Lieferadresse</th><th>Artikelnummer</th><th>Bezeichnung</th><th class="n">Menge</th></tr></thead><tbody>'+
        open.map(p=>'<tr><td>'+esc(p.order)+'<br><small>'+esc(p.date)+'</small></td><td>'+address(p)+'</td><td><b>'+esc(p.article)+'</b>'+(p.ean?'<br><small>EAN '+esc(p.ean)+'</small>':'')+'</td><td>'+esc(p.title)+(p.note?'<br><small>Hinweis: '+esc(p.note)+'</small>':'')+'</td><td class="n">'+p.quantity+'</td></tr>').join('')+'</tbody></table>';
    return '<table><thead><tr><th>Artikelnummer</th><th>EAN</th><th>Marke</th><th>Bezeichnung</th><th class="n">Menge</th><th>Bestellungen</th></tr></thead><tbody>'+
        sumRows(open).map(r=>'<tr><td><b>'+esc(r.article)+'</b></td><td>'+esc(r.ean)+'</td><td>'+esc(r.brand)+'</td><td>'+esc(r.title)+'</td><td class="n">'+r.quantity+'</td><td>'+esc((r.orders||[]).join(', '))+'</td></tr>').join('')+'</tbody></table>';
  }
  function printHtml(title,body){
    const html='<!doctype html><html lang="de"><head><meta charset="utf-8"><title>'+esc(title)+'</title><style>'+
      '@page{size:A4;margin:14mm}body{font:12px/1.4 Arial,Helvetica,sans-serif;color:#111}h1{font-size:18px;margin:0 0 2px}h2{font-size:14px;margin:14px 0 6px}p{margin:0 0 12px;color:#444}'+
      'table{width:100%;border-collapse:collapse}th,td{border:1px solid #999;padding:5px 6px;text-align:left;vertical-align:top}th{background:#eee}.n{text-align:right;white-space:nowrap}small{color:#555}tr{page-break-inside:avoid}'+
      'section{page-break-after:always}section:last-child{page-break-after:auto}'+
      '</style></head><body>'+body+'</body></html>';
    let f=document.getElementById('supplierPrintFrame');
    if(!f){ f=document.createElement('iframe'); f.id='supplierPrintFrame'; f.setAttribute('aria-hidden','true'); f.style.cssText='position:fixed;right:0;bottom:0;width:210mm;height:297mm;opacity:0;border:0;z-index:-1'; document.body.appendChild(f); }
    let done=false; const go=()=>{ if(done) return; done=true; try{ f.contentWindow.focus(); f.contentWindow.print(); }catch(e){ toast(L('printFail','Drucken fehlgeschlagen')); } };
    f.onload=go; f.srcdoc=html; setTimeout(go,800);
  }
  function printDoc(s,direct){
    const day=new Date().toLocaleDateString('de-DE');
    printHtml((direct?'Kundenversand ':'Bestellung ')+s.name+' '+day,
      '<h1>'+esc(direct?'Bestellung mit Direktversand an Kunden':'Bestellung')+' – '+esc(s.name)+'</h1><p>'+esc(day)+' · '+sender()+
      (direct?'<br>Bitte je Position direkt an die angegebene Lieferadresse senden, ohne Rechnung und ohne Preise im Paket.':'')+'</p>'+tableHtml(s,direct));
  }
  // Every supplier with open positions in one print job: one supplier per page, summed list + customer list.
  function printAllBody(suppliers){
    const day=new Date().toLocaleDateString('de-DE');
    return suppliers.filter(s=>s.positions.some(printable)).map(s=>
      '<section><h1>Bestellung – '+esc(s.name)+'</h1><p>'+esc(day)+' · '+sender()+'</p><h2>Sammelbestellung</h2>'+tableHtml(s,false)+
      '<h2>Kunden und Lieferadressen</h2>'+tableHtml(s,true)+'</section>').join('');
  }
  // One compact sheet for all suppliers: per supplier every article with its total and the customers behind it.
  function overviewBody(suppliers){
    const day=new Date().toLocaleDateString('de-DE');
    const blocks=suppliers.map(s=>{
      const open=s.positions.filter(printable); if(!open.length) return '';
      const rows={}; open.forEach(p=>{ const r=rows[p.article]||(rows[p.article]={article:p.article,brand:p.brand,title:p.title,quantity:0,who:[]});
        r.quantity+=p.quantity; r.who.push(esc(p.pickup?'ABHOLUNG':((p.customer||{}).name||''))+' ('+esc(p.order)+(p.quantity>1?', '+p.quantity+'×':'')+')'); });
      const list=Object.keys(rows).map(k=>rows[k]);
      return '<h2>'+esc(s.name)+' – '+list.reduce((n,r)=>n+r.quantity,0)+' Stück, '+new Set(open.map(p=>p.order)).size+' Bestellung(en)</h2>'+
        '<table><thead><tr><th>Artikelnummer</th><th>Marke</th><th>Bezeichnung</th><th class="n">Menge</th><th>Kunden</th></tr></thead><tbody>'+
        list.map(r=>'<tr><td><b>'+esc(r.article)+'</b></td><td>'+esc(r.brand)+'</td><td>'+esc(r.title)+'</td><td class="n">'+r.quantity+'</td><td>'+r.who.join('<br>')+'</td></tr>').join('')+'</tbody></table>';
    }).join('');
    return blocks?'<section><h1>Übersicht aller Bestellungen je Lieferant</h1><p>'+esc(day)+' · '+sender()+'</p>'+blocks+'</section>':'';
  }
  function printOverview(){
    const body=overviewBody((state.data&&state.data.suppliers)||[]);
    if(!body) return toast(L('soNone','Keine offenen Bestellungen.'));
    printHtml('Übersicht Lieferantenbestellungen '+new Date().toLocaleDateString('de-DE'),body);
  }
  function printAll(){
    const list=(state.data&&state.data.suppliers)||[];
    const body=overviewBody(list)+printAllBody(list);
    if(!body) return toast(L('soNone','Keine offenen Bestellungen.'));
    printHtml('Lieferantenbestellungen '+new Date().toLocaleDateString('de-DE'),body);
  }
  function supplierCard(s,i){
    const open=s.positions.filter(openLine).length, prn=s.positions.filter(printable).length;
    const unpaidN=s.positions.filter(p=>vis(p)&&!p.paid).length, orderedN=s.positions.filter(p=>vis(p)&&p.ordered).length;
    const rows=s.positions.filter(p=>vis(p)&&(state.showOrdered||!p.ordered));
    return `<div class="card so-card">
      <div class="so-head"><h2>${esc(s.name)}</h2>
        <span class="so-pill">${open} ${L('soOpen','offen')}</span>
        ${unpaidN?`<span class="so-pill warn">${unpaidN} ${L('soUnpaid','nicht bezahlt')}</span>`:''}
        ${orderedN?`<span class="so-pill ok">${orderedN} ${L('soOrdered','bestellt')}</span>`:''}
      </div>
      <div class="toolbar">
        <button class="btn primary" data-so="xlsx" data-i="${i}" ${s.xlsx?'':'disabled'}>⬇ Excel</button>
        <button class="btn" data-so="pdf" data-i="${i}" ${prn?'':'disabled'}>🖨 ${L('soPdfSum','PDF Sammelbestellung')}</button>
        <button class="btn" data-so="pdfd" data-i="${i}" ${prn?'':'disabled'}>🖨 ${L('soPdfDirect','PDF Kundenversand')}</button>
        <button class="btn ok" data-so="all" data-i="${i}" ${open?'':'disabled'}>✓ ${L('soMarkAll','Alle als bestellt markieren')}</button>
      </div>
      <div class="table-wrap"><table class="so-table"><thead><tr><th></th><th>${L('soOrder','Bestellung')}</th><th>${L('soCustomer','Kunde / Lieferadresse')}</th><th>${L('soArticle','Artikelnummer')}</th><th>${L('soTitle','Bezeichnung')}</th><th>${L('soQty','Menge')}</th></tr></thead><tbody>
      ${rows.map(p=>`<tr class="${p.ordered?'so-done':''} ${p.paid?'':'so-unpaid'}">
        <td><input type="checkbox" data-line="${esc(p.line)}" ${p.ordered?'checked':''} ${p.paid?'':'disabled'} title="${L('soOrdered','bestellt')}"></td>
        <td><b>${esc(p.order)}</b><br><small>${esc(p.date)}</small>${p.paid?'':`<br><small class="so-warn">${esc(p.payment)}</small>`}<br><button type="button" class="btn small bad" data-cancel="${esc(p.line)}" data-i="${i}">✕ ${L('soCancelBtn','Stornieren: Artikel nicht lieferbar')}</button></td>
        <td>${address(p)}${p.shipping?`<br><small>${esc(p.shipping)}</small>`:''}</td>
        <td><b>${esc(p.article)}</b>${p.ean?`<br><small>EAN ${esc(p.ean)}</small>`:''}<br><small>${esc(p.brand)}</small></td>
        <td>${esc(p.title)}${p.note?`<br><small>${esc(p.note)}</small>`:''}</td>
        <td class="so-qty">${p.quantity}</td></tr>`).join('')||`<tr><td colspan="6" class="muted">${L('soAllDone','Alles bestellt.')}</td></tr>`}
      </tbody></table></div></div>`;
  }
  function draw(){
    const host=document.getElementById('content'); if(!host||session.page!=='supplierOrders') return;
    const company=session.company;
    const d=state.data;
    const msg={login:L('soLogin','Bitte mit dem Cloud-Konto anmelden.'),owner:L('ownerOnly','Nur Inhaber'),setup:L('soSetup','Die Verbindung zum Shop ist noch nicht eingerichtet.'),offline:L('soOffline','Der Server antwortet nicht. Bitte in einer Minute erneut versuchen.')}[state.error]||'';
    host.innerHTML=head(L('supplierOrders','Lieferantenbestellungen'),`<div class="toolbar">
        <button class="btn ${state.view==='customers'?'primary':''}" id="soViewC">${L('soViewC','Kundenbestellungen')}</button>
        <button class="btn ${state.view==='workshops'?'primary':''}" id="soViewW">${L('soViewW','Werkstattbestellungen')}</button>
        <label class="so-toggle"><input type="checkbox" id="soShow" ${state.showOrdered?'checked':''}> ${L('soShowOrdered','Bestellte anzeigen')}</label>
        <button class="btn" id="soOverview" ${d&&d.suppliers.some(x=>x.positions.some(printable))&&!state.loading?'':'disabled'}>🖨 ${L('soOverview','Übersicht (ein Blatt)')}</button>
        <button class="btn" id="soPrintAll" ${d&&d.suppliers.some(x=>x.positions.some(printable))&&!state.loading?'':'disabled'}>🖨 ${L('soPrintAll','Alle Bestellungen drucken')}</button>
        <button class="btn primary" id="soReload" ${state.loading?'disabled':''}>↻ ${L('soReload','Aktualisieren')}</button></div>`)+
      `<div class="card so-hint">${L('soHint','Offene, bezahlte Shop-Bestellungen je Lieferant. Bestellschluss 16:00 Uhr. Nach dem Bestellen die Positionen abhaken, damit sie morgen nicht erneut in der Datei stehen.')}</div>`+
      (state.loading?`<div class="card muted">${L('soLoading','Bestellungen werden geladen …')}</div>`:'')+
      (msg?`<div class="alert bad">${esc(msg)}</div>`:'')+
      (d&&!state.loading?(
        (d.notes||[]).map(n=>`<div class="alert">${esc(n)}</div>`).join('')+
        (d.suppliers.some(x=>x.positions.some(vis))?d.suppliers.map((x,i)=>x.positions.some(vis)?supplierCard(x,i):'').join(''):`<div class="card">${L('soNone','Keine offenen Bestellungen.')}</div>`)+
        `<p class="muted">${L('soStand','Stand')}: ${esc(new Date(d.generated).toLocaleString('de-DE'))}</p>`):'');
    const re=document.getElementById('soReload'); if(re) re.onclick=load;
    const pa=document.getElementById('soPrintAll'); if(pa) pa.onclick=printAll;
    const ov=document.getElementById('soOverview'); if(ov) ov.onclick=printOverview;
    const vc=document.getElementById('soViewC'); if(vc) vc.onclick=()=>{ state.view='customers'; draw(); };
    const vw=document.getElementById('soViewW'); if(vw) vw.onclick=()=>{ state.view='workshops'; draw(); };
    const sh=document.getElementById('soShow'); if(sh) sh.onchange=()=>{ state.showOrdered=sh.checked; draw(); };
    host.querySelectorAll('[data-so]').forEach(b=>b.onclick=()=>{
      const s=d.suppliers[Number(b.dataset.i)]; if(!s) return;
      if(b.dataset.so==='xlsx') return download(s);
      if(b.dataset.so==='pdf') return printDoc(s,false);
      if(b.dataset.so==='pdfd') return printDoc(s,true);
      askConfirm(L('soMarkAllAsk','Alle offenen Positionen dieses Lieferanten als bestellt markieren?'),s.name,()=>{
        if(session?.company!==company) return;
        const m=marks(); s.positions.forEach(p=>{ if(openLine(p)) m[p.line]=Date.now(); }); saveMarks(m); load();
      });
    });
    // Owner 17.12.2026: this button IS the order to cancel and to send the apology mail with a one-time 3 % code.
    // The server (not this page) cancels the order, refunds it, creates the code and sends the mail from the official address.
    host.querySelectorAll('[data-cancel]').forEach(b=>b.onclick=()=>{
      const s=d.suppliers[Number(b.dataset.i)]; const p=s&&s.positions.find(x=>String(x.line)===b.dataset.cancel); if(!p) return;
      const c=p.customer||{};
      askConfirm(L('soCancelAsk','Bestellung stornieren und Entschuldigung an den Kunden senden?'),
        p.order+' · '+(c.name||'')+'\n'+p.article+' · '+p.title+'\n\n'+L('soCancelWarn','Sofort und nicht rückgängig: Die Bestellung wird im Shop storniert, der Betrag vollständig erstattet, ein einmaliger 3-%-Code erzeugt und die Entschuldigungs-Mail an den Kunden gesendet.'),
        async()=>{
          if(session?.company!==company) return;
          let tok=''; try{ const ss=await window.supabaseClient.auth.getSession(); tok=(ss.data&&ss.data.session&&ss.data.session.access_token)||''; }catch(e){}
          if(!tok) return toast(L('soLogin','Bitte mit dem Cloud-Konto anmelden.'));
          try{
            const r=await fetch(API+'/wp/cancel-order',{method:'POST',headers:{Authorization:'Bearer '+tok,'Content-Type':'application/json'},body:JSON.stringify({order:p.order,line:p.line,reason:'unavailable',workshop:!!p.workshop,sku:p.article,title:p.title})});
            const j=await r.json().catch(()=>null);
            if(r.ok&&j&&j.ok){ toast(L('soCancelDone','Bestellung storniert, Mail gesendet an')+' '+(j.to||'')); return load(); }
            if(r.status===404||r.status===405||r.status===501) return toast(L('soCancelNoSrv','Der Server kann das noch nicht. Es wurde nichts geändert und nichts gesendet.'));
            if(r.status===422&&j&&j.error==='no_shop_order') return toast(L('soCancelNoOrd','Zu dieser Position gibt es keine Shop-Bestellung. Nichts wurde geändert und nichts gesendet; bitte die Rechnung manuell klären.'));
            if(r.status===409) return toast(L('soCancelDup','Diese Bestellung ist bereits storniert.'));
            toast(L('soCancelFail','Stornierung fehlgeschlagen. Bitte die Bestellung im Shop prüfen, bevor Sie es erneut versuchen.'));
          }catch(e){ toast(L('soCancelFail','Stornierung fehlgeschlagen. Bitte die Bestellung im Shop prüfen, bevor Sie es erneut versuchen.')); }
        });
    });
    host.querySelectorAll('input[data-line]').forEach(c=>c.onchange=()=>{
      const m=marks(); if(c.checked) m[c.dataset.line]=Date.now(); else delete m[c.dataset.line]; saveMarks(m); load();
    });
  }
  function pageFn(){
    if(typeof isDev!=='function'||!isDev()){ toast(L('ownerOnly','Nur Inhaber')); session.page='dashboard'; return render(); }
    if(state.company!==session.company){
      state.request=null; state.data=null; state.loading=false; state.error='';
    }
    if(!state.loading && (!state.data || state.skip!==Object.keys(marks()).join(','))) return load();
    draw();
  }
  window.WP=window.WP||{}; WP.pages=WP.pages||{}; WP.pages.supplierOrders=pageFn;
  WP.SupplierOrders={marks,saveMarks,mergeMarks,address,printAllBody,overviewBody,workshopItems};
})();
