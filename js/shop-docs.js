// Invoice and delivery note for a shop order (owner page "Shop"). Built from the order as the company's own
// server returns it; the seller's legal data come from the workshop profile (same company). Supplier prefixes in
// article numbers never reach a document for the customer.
(function(){
  const SUPPLIER_PREFIX=/^(AP|BGS|TOYA|NAP|IC|ISB)-/i;
  const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  const r2=n=>Math.round((Number(n)||0)*100)/100;
  const eur=n=>r2(n).toLocaleString('de-DE',{minimumFractionDigits:2,maximumFractionDigits:2})+' €';
  const deDate=s=>{ const m=String(s||'').match(/^(\d{4})-(\d{2})-(\d{2})/); return m?m[3]+'.'+m[2]+'.'+m[1]:''; };
  const artNo=sku=>String(sku||'').replace(SUPPLIER_PREFIX,'');
  const num=v=>Number((v&&v.amount)!=null?v.amount:v)||0;
  const DEFAULT_VAT=19;

  // Gross amounts per VAT rate -> net and VAT per rate (prices in the shop include VAT).
  function vatTable(o){
    const lines=(o.lines||[]).filter(l=>num(l.total)>0||num(l.price)>0).map(l=>({gross:num(l.total)||num(l.price)*(Number(l.qty)||0),rate:Number(l.vat)||DEFAULT_VAT}));
    (o.shippingLines||[]).forEach(s=>{ if(num(s.total)>0) lines.push({gross:num(s.total),rate:Number(s.vat)||DEFAULT_VAT}); });
    const by={};
    lines.forEach(l=>{ by[l.rate]=(by[l.rate]||0)+Math.round(l.gross*100); });
    const base=Object.values(by).reduce((a,b)=>a+b,0);
    const delta=Math.round(num(o.total)*100)-base, discount=delta/100;
    let remaining=delta;
    const rates=Object.keys(by).map(Number).sort((a,b)=>b-a).map((rate,i,keys)=>{
      const share=i===keys.length-1 ? remaining : Math.sign(delta)*Math.round(Math.abs(delta)*by[rate]/base);
      remaining-=share;
      const gross=(by[rate]+share)/100, net=r2(gross/(1+rate/100));
      return {rate,gross,net,vat:r2(gross-net)};
    });
    return {rates,discount:Math.abs(discount)>=0.01?discount:0,total:r2(rates.reduce((a,b)=>a+b.gross,0)),
      net:r2(rates.reduce((a,b)=>a+b.net,0)),vat:r2(rates.reduce((a,b)=>a+b.vat,0))};
  }
  function addressBlock(a){
    if(!a) return '';
    return [a.company,a.name,a.street,a.extra,[a.zip,a.city].filter(Boolean).join(' '),a.country&&a.country!=='DE'?a.country:''].filter(Boolean).map(esc).join('<br>');
  }
  // The seller is Teiltool (the owner's company). A workshop opening its own Belegarchiv gets the seller's data
  // with the order (o.seller, kept in the shop); only the owner's own page falls back to his workshop profile.
  function seller(o){
    if(o&&Object.prototype.hasOwnProperty.call(o,'seller')) return o.seller||{};
    let w={}; try{ w=(typeof workshopInfo==='function'&&workshopInfo())||{}; }catch(e){}
    return w;
  }
  const CSS='@page{size:A4;margin:16mm 16mm 22mm}body{font:11pt/1.4 Arial,Helvetica,sans-serif;color:#111;margin:0}'+
    '.hd{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:18mm}.brand{font-size:20pt;font-weight:700;color:#b80000}'+
    '.snd{font-size:8pt;color:#555;border-bottom:1px solid #999;display:inline-block;margin-bottom:3mm}.addr{min-height:30mm}'+
    '.meta{font-size:9.5pt}.meta td{padding:1px 0 1px 8px}.meta td:first-child{color:#555;padding-left:0}h1{font-size:15pt;margin:8mm 0 4mm}h3{font-size:11.5pt;margin:6mm 0 2mm}'+
    'table.it{width:100%;border-collapse:collapse;font-size:10pt}table.it th{background:#eee;text-align:left;padding:5px 6px;border-bottom:1px solid #999}'+
    'table.it td{padding:5px 6px;border-bottom:1px solid #ddd;vertical-align:top}.n{text-align:right;white-space:nowrap}small{color:#555}'+
    '.sum{margin:5mm 0 0 auto;width:85mm;font-size:10pt}.sum div{display:flex;justify-content:space-between;padding:2px 0}.sum .g{font-weight:700;border-top:1px solid #111;margin-top:3px;padding-top:4px}'+
    '.note{font-size:9.5pt;margin-top:6mm}.ft{position:fixed;bottom:-14mm;left:0;right:0;font-size:7.5pt;color:#555;display:flex;gap:8mm;border-top:1px solid #999;padding-top:2mm}'+
    '.box{display:inline-block;width:11px;height:11px;border:1px solid #111}.sig{margin-top:14mm;display:flex;gap:20mm;font-size:9pt}.sig div{border-top:1px solid #111;padding-top:2px;width:60mm}';
  function footer(w){
    return '<div class="ft"><div><b>'+esc(w.name)+'</b><br>'+esc(w.address)+'<br>Geschäftsführer: '+esc(w.owner)+'</div>'+
      '<div>USt-IdNr.: '+esc(w.taxId)+'<br>Steuernummer: '+esc(w.steuerNr)+'<br>'+esc(w.hrb?'HRB '+w.hrb:'')+' '+esc(w.court)+'</div>'+
      '<div>'+esc(w.email)+'<br>'+esc(w.phone)+'<br>'+(w.iban?'IBAN '+esc(w.iban)+(w.bic?' · BIC '+esc(w.bic):''):'')+'</div></div>';
  }
  function head(w,o,title,rows){
    const to=title==='Lieferschein'&&!o.pickup?(o.shippingAddress||o.billingAddress):(o.billingAddress||o.shippingAddress);
    return '<div class="hd"><div><div class="snd">'+esc(w.name)+' · '+esc(w.address)+'</div><div class="addr">'+addressBlock(to)+'</div></div>'+
      '<div><div class="brand">Teiltool24.de</div><table class="meta">'+rows.map(r=>'<tr><td>'+esc(r[0])+'</td><td>'+esc(r[1])+'</td></tr>').join('')+'</table></div></div>';
  }
  // Skonto per VAT rate (negative gross), from the difference between full and discounted line totals.
  function skontoLines(o){
    if(!o||!o.skonto) return null;
    const by={};
    (o.lines||[]).forEach(l=>{ const full=num(l.price)*(Number(l.qty)||0), d=r2(num(l.total)-full);
      if(d<0){ const rate=Number(l.vat)||DEFAULT_VAT; by[rate]=r2((by[rate]||0)+d); } });
    const rows=Object.keys(by).map(Number).sort((a,b)=>b-a).map(rate=>({rate,gross:by[rate]}));
    return rows.length?rows:null;
  }
  function invoiceHtml(o,inv){
    const w=seller(o), c=o.customerInfo||{}, t=vatTable(o);
    const delivered=(o.fulfillments||[]).map(f=>f.date).filter(Boolean).sort()[0];
    const rows=[['Rechnungsnummer',inv.nr],['Rechnungsdatum',deDate(inv.date)],['Bestellnummer',o.name],['Bestelldatum',deDate(o.date)],
      ['Kundennummer',c.nr||'–'],['Lieferdatum',delivered?deDate(delivered):'entspricht Rechnungsdatum']];
    // Vorkasse Skonto (o.skonto, e.g. "2,5"): articles at their full price, the Skonto as its own line per VAT rate.
    const sk=skontoLines(o);
    const items=(o.lines||[]).map((l,i)=>'<tr><td>'+(i+1)+'</td><td>'+esc(artNo(l.sku))+'</td><td>'+esc(l.name)+'</td><td class="n">'+esc(l.qty)+'</td>'+
      '<td class="n">'+eur(num(l.price))+'</td><td class="n">'+esc(String(Number(l.vat)||DEFAULT_VAT))+' %</td><td class="n">'+eur(sk?r2(num(l.price)*(Number(l.qty)||0)):(num(l.total)||num(l.price)*l.qty))+'</td></tr>').join('')+
      (sk||[]).map(x=>'<tr><td></td><td></td><td><b>Skonto '+esc(o.skonto)+' % (Zahlung per Vorkasse)</b></td><td class="n">1</td><td class="n">'+eur(x.gross)+'</td><td class="n">'+x.rate+' %</td><td class="n"><b>'+eur(x.gross)+'</b></td></tr>').join('')+
      (o.shippingLines||[]).filter(s=>num(s.total)>0).map(s=>'<tr><td></td><td></td><td>Versand: '+esc(s.title)+'</td><td class="n">1</td><td class="n">'+eur(num(s.total))+'</td><td class="n">'+(Number(s.vat)||DEFAULT_VAT)+' %</td><td class="n">'+eur(num(s.total))+'</td></tr>').join('')+
      (t.discount?'<tr><td></td><td></td><td>Rabatt'+(o.pickup?' (Abholung)':'')+'</td><td class="n">1</td><td class="n">'+eur(t.discount)+'</td><td class="n">'+DEFAULT_VAT+' %</td><td class="n">'+eur(t.discount)+'</td></tr>':'');
    const paid=o.paid==='PAID'||o.paid==='PARTIALLY_REFUNDED';
    const PAYNAME={manual:'manuelle Zahlung',shopify_payments:'Karte / Apple Pay / Google Pay',paypal:'PayPal',klarna:'Klarna',bogus:'Testzahlung'};
    const how=(o.payment||[]).map(p=>PAYNAME[String(p).toLowerCase()]||p).join(', ');
    return head(w,o,'Rechnung',rows)+'<h1>Rechnung '+esc(inv.nr)+'</h1>'+
      '<table class="it"><thead><tr><th>Pos.</th><th>Art.-Nr.</th><th>Bezeichnung</th><th class="n">Menge</th><th class="n">Einzelpreis</th><th class="n">USt.</th><th class="n">Gesamt</th></tr></thead><tbody>'+items+'</tbody></table>'+
      '<div class="sum">'+t.rates.map(r=>'<div><span>Nettobetrag '+r.rate+' %</span><span>'+eur(r.net)+'</span></div><div><span>Umsatzsteuer '+r.rate+' %</span><span>'+eur(r.vat)+'</span></div>').join('')+
      '<div class="g"><span>Gesamtbetrag</span><span>'+eur(t.total)+'</span></div>'+
      (num(o.refunded)>0?'<div><span>bereits erstattet</span><span>− '+eur(num(o.refunded))+'</span></div>':'')+'</div>'+
      '<p class="note">'+(paid?'Der Betrag wurde bereits'+(how?' per '+esc(how):'')+' bezahlt. Vielen Dank für Ihren Einkauf.':
        (o.onAccount?'Kauf auf Rechnung. Bitte zahlen Sie den Betrag ohne Abzug'+(o.due?' bis zum '+deDate(o.due):' innerhalb von 7 Tagen')+' per Überweisung unter Angabe der Rechnungsnummer.':
        'Zahlungsart: '+esc(how||'–')+'. Bitte zahlen Sie den offenen Betrag '+(o.pickup?'bei Abholung':'sofort ohne Abzug')+' unter Angabe der Rechnungsnummer.'))+
      (sk?'<br>Für die Zahlung per Vorkasse wurde Ihnen ein Skonto von '+esc(o.skonto)+' % auf alle Artikel gewährt; er ist im Gesamtbetrag bereits abgezogen.':'')+
      '<br>Gelieferte Ware bleibt bis zur vollständigen Bezahlung unser Eigentum.</p>'+footer(w);
  }
  function deliveryHtml(o){
    const w=seller(o), c=o.customerInfo||{};
    const rows=[['Bestellnummer',o.name],['Bestelldatum',deDate(o.date)],['Kundennummer',c.nr||'–'],['Lieferart',o.pickup?'Abholung im Geschäft':(o.delivery||'Versand')]];
    const items=(o.lines||[]).filter(l=>Number(l.qty)>0).map((l,i)=>'<tr><td>'+(i+1)+'</td><td><b>'+esc(artNo(l.sku))+'</b>'+(l.ean?'<br><small>EAN '+esc(l.ean)+'</small>':'')+'</td><td>'+esc(l.name)+'</td>'+
      '<td class="n"><b>'+esc(l.qty)+'</b></td><td class="n"><span class="box"></span></td></tr>').join('');
    return head(w,o,'Lieferschein',rows)+'<h1>Lieferschein zu Bestellung '+esc(o.name)+'</h1>'+
      '<table class="it"><thead><tr><th>Pos.</th><th>Art.-Nr. / EAN</th><th>Bezeichnung</th><th class="n">Menge</th><th class="n">gepackt</th></tr></thead><tbody>'+items+'</tbody></table>'+
      '<p class="note">Anzahl Positionen: '+(o.lines||[]).length+' · Stück gesamt: '+(o.lines||[]).reduce((a,l)=>a+(Number(l.qty)||0),0)+
      (o.note?'<br>Hinweis des Kunden: '+esc(o.note):'')+'<br>Ein Lieferschein enthält keine Preise. Die Rechnung erhalten Sie gesondert.</p>'+
      '<div class="sig"><div>Gepackt von / Datum</div><div>'+(o.pickup?'Ware erhalten (Unterschrift Kunde)':'Kontrolliert')+'</div></div>'+footer(w);
  }
  // Kontoauszug of a workshop buying on account (owner page "Shop" › Werkstattkonten): open items with due dates,
  // credit, payments received in the period. It is a statement, not an invoice (no VAT, no new claim).
  function statementHtml(a){
    const w=seller(null), ad=a.anschrift||{};
    const to={company:ad.company,name:[ad.firstName,ad.lastName].filter(Boolean).join(' '),street:ad.address1,extra:ad.address2,zip:ad.zip,city:ad.city,country:ad.countryCodeV2};
    const rows=[['Kunde',a.name],['Datum',deDate(a.bis)],['Zeitraum',deDate(a.von)+' – '+deDate(a.bis)],['Handelslimit',eur(a.limit)],['Zahlungsziel',(a.zahlungsziel||7)+' Tage']];
    const head2='<div class="hd"><div><div class="snd">'+esc(w.name)+' · '+esc(w.address)+'</div><div class="addr">'+addressBlock(to)+'</div></div>'+
      '<div><div class="brand">Teiltool24.de</div><table class="meta">'+rows.map(r=>'<tr><td>'+esc(r[0])+'</td><td>'+esc(r[1])+'</td></tr>').join('')+'</table></div></div>';
    const open=(a.rechnungen||[]).map(r=>'<tr><td>'+esc(r.name)+'</td><td>'+deDate(r.datum)+'</td><td>'+deDate(r.faellig)+(r.ueberfaellig?' <b>überfällig</b>':'')+'</td>'+
      '<td class="n">'+eur(r.betrag)+'</td><td class="n">'+eur(Number(r.betrag)-Number(r.offen))+'</td><td class="n">'+eur(r.offen)+'</td></tr>').join('');
    const WAY={ueberweisung:'Überweisung',bar:'bar',lastschrift:'Lastschrift',verrechnung:'Verrechnung'};
    const pays=(a.zahlungen||[]).map(p=>'<tr><td>'+deDate(p.datum)+'</td><td>'+esc(WAY[p.art]||p.art||'')+'</td><td>'+esc(p.referenz||'')+'</td><td>'+esc((p.rechnungen||[]).join(', ')||'–')+'</td><td class="n">'+eur(p.betrag)+'</td></tr>').join('');
    return head2+'<h1>Kontoauszug</h1>'+
      '<h3>Offene Posten</h3>'+(open?'<table class="it"><thead><tr><th>Bestellung</th><th>Datum</th><th>fällig am</th><th class="n">Betrag</th><th class="n">bezahlt / verrechnet</th><th class="n">offen</th></tr></thead><tbody>'+open+'</tbody></table>':'<p class="note">Keine offenen Posten.</p>')+
      '<div class="sum"><div class="g"><span>Offen gesamt</span><span>'+eur(a.offen)+'</span></div>'+
      (Number(a.guthaben)>0?'<div><span>Guthaben (noch nicht verrechnet)</span><span>'+eur(a.guthaben)+'</span></div>':'')+
      '<div><span>Verfügbares Limit</span><span>'+eur(a.verfuegbar)+'</span></div></div>'+
      '<h3>Zahlungseingänge im Zeitraum</h3>'+(pays?'<table class="it"><thead><tr><th>Datum</th><th>Art</th><th>Verwendungszweck</th><th>ausgeglichen</th><th class="n">Betrag</th></tr></thead><tbody>'+pays+'</tbody></table>':'<p class="note">Keine Zahlungen im Zeitraum.</p>')+
      '<p class="note">Dieser Kontoauszug ist keine Rechnung. Zahlungen werden auf die jeweils älteste offene Rechnung angerechnet. '+
      'Bitte überweisen Sie fällige Beträge unter Angabe der Bestell- bzw. Rechnungsnummern. Ist eine Rechnung überfällig, ist der Kauf auf Rechnung bis zum Ausgleich gesperrt.</p>'+footer(w);
  }
  // Rechnungskorrektur for a refund (§ 31 Abs. 5 UStDV): refers to the original invoice, amounts negative.
  function correctionHtml(o,c){
    const w=seller(o), cu=o.customerInfo||{}, inv=o.invoice||{}, nr=inv.nr+'-K'+c.k;
    const rows=[['Korrekturnummer',nr],['Datum',deDate(c.date)],['zur Rechnung',inv.nr],['Rechnungsdatum',deDate(inv.date)],['Bestellnummer',o.name],['Kundennummer',cu.nr||'–']];
    const by={}; let lineGross=0;
    const items=(c.lines||[]).map((l,i)=>{ const net=num(l.net), tax=num(l.tax), rate=Number(l.vat)||DEFAULT_VAT; lineGross+=net+tax;
      by[rate]=by[rate]||{net:0,vat:0}; by[rate].net+=net; by[rate].vat+=tax;
      return '<tr><td>'+(i+1)+'</td><td>'+esc(artNo(l.sku))+'</td><td>'+esc(l.name)+'</td><td class="n">'+esc(l.qty)+'</td><td class="n">'+rate+' %</td><td class="n">− '+eur(net+tax)+'</td></tr>'; }).join('');
    const total=num(c.amount), rest=r2(total-lineGross);
    let restRow='';
    if(rest>=0.01){ const tot=num(o.total), share=tot>0?num(o.tax)/tot:0, vat=r2(rest*share), rate=share>0?DEFAULT_VAT:0;
      by[rate]=by[rate]||{net:0,vat:0}; by[rate].net+=rest-vat; by[rate].vat+=vat;
      restRow='<tr><td></td><td></td><td>Weitere Erstattung (z. B. Versand, Kulanz)</td><td class="n">1</td><td class="n">'+rate+' %</td><td class="n">− '+eur(rest)+'</td></tr>'; }
    const rates=Object.keys(by).map(Number).sort((a,b)=>b-a);
    return head(w,o,'Rechnungskorrektur',rows)+'<h1>Rechnungskorrektur '+esc(nr)+'</h1>'+
      '<p class="note">Korrektur zur Rechnung '+esc(inv.nr)+' vom '+deDate(inv.date)+' wegen Rücksendung bzw. Erstattung. Die folgenden Beträge mindern die ursprüngliche Rechnung.</p>'+
      '<table class="it"><thead><tr><th>Pos.</th><th>Art.-Nr.</th><th>Bezeichnung</th><th class="n">Menge</th><th class="n">USt.</th><th class="n">Betrag</th></tr></thead><tbody>'+items+restRow+'</tbody></table>'+
      '<div class="sum">'+rates.map(rt=>'<div><span>Nettobetrag '+rt+' %</span><span>− '+eur(by[rt].net)+'</span></div><div><span>Umsatzsteuer '+rt+' %</span><span>− '+eur(by[rt].vat)+'</span></div>').join('')+
      '<div class="g"><span>Korrekturbetrag</span><span>− '+eur(total)+'</span></div></div>'+
      (c.note?'<p class="note">'+esc(c.note)+'</p>':'')+'<p class="note">Der Betrag wurde bzw. wird Ihnen erstattet.</p>'+footer(w);
  }
  function page(title,body){
    return '<!doctype html><html lang="de"><head><meta charset="utf-8"><title>'+esc(title)+'</title><style>'+CSS+'</style></head><body>'+body+'</body></html>';
  }
  function print(title,body){
    const html=page(title,body);
    let f=document.getElementById('shopDocFrame');
    if(!f){ f=document.createElement('iframe'); f.id='shopDocFrame'; f.setAttribute('aria-hidden','true'); f.style.cssText='position:fixed;right:0;bottom:0;width:210mm;height:297mm;opacity:0;border:0;z-index:-1'; document.body.appendChild(f); }
    let done=false; const go=()=>{ if(done) return; done=true; try{ f.contentWindow.focus(); f.contentWindow.print(); }catch(e){} };
    f.onload=go; f.srcdoc=html; setTimeout(go,900);
  }
  window.WP=window.WP||{};
  window.WP.ShopDocs={vatTable,invoiceHtml,deliveryHtml,correctionHtml,page,artNo,
    invoice:(o,inv)=>print('Rechnung '+inv.nr,invoiceHtml(o,inv)),
    delivery:o=>print('Lieferschein '+o.name,deliveryHtml(o)),
    statementHtml, statement:a=>print('Kontoauszug '+a.name,statementHtml(a)),
    deliveries:list=>print('Lieferscheine',list.map(o=>'<section style="page-break-after:always">'+deliveryHtml(o)+'</section>').join(''))};
})();
