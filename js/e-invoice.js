/* E-Rechnung (added 2026-11-29).
 *
 * Builds the structured electronic invoice that German law asks for between
 * businesses (EN 16931, syntax UN/CEFACT Cross Industry Invoice, profile
 * "urn:cen.eu:en16931:2017"). The XML carries exactly the amounts of the
 * printed invoice; when the two cannot be made to agree to the cent, or a
 * mandatory field is missing, NO file is produced and the reason is returned.
 *
 * Everything here is pure (no DOM, no globals) so it is tested in Node.
 * The glue to the app is at the end of the file.
 */
(function(W){
  var WP = W.WP = W.WP || {};

  function r2(n){ return Math.round((Number(n)||0)*100+Number.EPSILON)/100; }
  function amt(n){ var v=r2(n); if(v===0) v=0; return v.toFixed(2); }
  function num(n){ var s=String(Math.round((Number(n)||0)*10000)/10000); return s; }
  function x(s){ return String(s==null?'':s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').trim(); }
  function d102(d){ var m=String(d||'').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[1]+m[2]+m[3] : ''; }

  // "Hans-Muster-Weg 12, 21493 Musterstadt" -> {street, zip, city}
  function splitAddress(a){
    var s=String(a||'').replace(/\s+/g,' ').trim(); if(!s) return {};
    var m=s.match(/^(.*?)[,;\n]?\s*(?:D-|DE-)?(\d{5})\s+(.+)$/);
    if(m) return {street:m[1].replace(/[,;]\s*$/,'').trim(), zip:m[2], city:m[3].trim()};
    return {street:s};
  }
  function party(p){
    p=p||{};
    var a=splitAddress(p.address);
    return {
      name: String(p.companyName||p.name||'').trim(),
      street: String(p.street||a.street||'').trim(),
      zip: String(p.zip||a.zip||'').trim(),
      city: String(p.city||a.city||'').trim(),
      country: String(p.country||'DE').trim().toUpperCase().slice(0,2) || 'DE',
      vatId: String(p.vatId||p.taxId||'').replace(/\s+/g,'').toUpperCase(),
      taxNo: String(p.steuerNr||'').trim()
    };
  }

  /* inv: the stored invoice. seller: workshopInfo(). buyer: customer (snapshot).
     opts: {isLabor(line) -> bool, dueDate 'YYYY-MM-DD', printedTotal, precedingNumber, precedingDate}
     Returns {ok:true, xml, fileName, totals} or {ok:false, errors:[...]} */
  function build(inv, seller, buyer, opts){
    opts=opts||{}; inv=inv||{};
    var errors=[];
    var S=party(seller), B=party(buyer);
    var credit = inv.type==='Stornorechnung' || !!inv.stornoOf;
    var sign = credit ? -1 : 1;                       // a cancellation document is sent as a credit note with positive amounts
    var isLabor = typeof opts.isLabor==='function' ? opts.isLabor : function(l){ return l.kind==='labor'; };

    if(!inv.number) errors.push('Rechnungsnummer fehlt');
    var issue=d102(inv.date); if(!issue) errors.push('Rechnungsdatum fehlt');
    if(!S.name) errors.push('Werkstatt: Name fehlt');
    if(!S.street || !S.zip || !S.city) errors.push('Werkstatt: Anschrift unvollständig (Straße, PLZ, Ort)');
    var sVat=/^[A-Z]{2}[A-Z0-9]{2,12}$/.test(S.vatId) ? S.vatId : '';
    if(!sVat && !S.taxNo) errors.push('Werkstatt: USt-IdNr. oder Steuernummer fehlt');
    if(!B.name) errors.push('Kunde: Name fehlt');
    if(!B.street || !B.zip || !B.city) errors.push('Kunde: Anschrift unvollständig (Straße, PLZ, Ort)');

    var lines=(inv.lines||[]).filter(function(l){ return l && (l.name||l.sku||Number(l.price)); }).map(function(l,i){
      var qty=sign*Number(l.qty===undefined||l.qty===''?1:l.qty), price=Number(l.price||0);
      var rate=Number(l.tax===undefined||l.tax===''?(inv.tax||19):l.tax);
      if(price<0) errors.push('Position '+(i+1)+': negativer Einzelpreis');
      return {id:i+1, sku:String(l.sku||l.number||''), name:String(l.name||l.desc||'Position '+(i+1)), qty:qty, price:price, rate:rate,
              unit:isLabor(l)?'HUR':'C62', net:r2(qty*price)};
    });
    if(!lines.length) errors.push('Keine Positionen');

    // Totals the way EN 16931 wants them: per VAT rate, discount as document level allowance.
    var rates={}, lineTotal=0;
    lines.forEach(function(l){ rates[l.rate]=r2((rates[l.rate]||0)+l.net); lineTotal=r2(lineTotal+l.net); });
    var disc=r2(sign*Number(inv.discount||0));
    if(disc<0) errors.push('Negativer Rabatt');
    var keys=Object.keys(rates).map(Number).sort(function(a,b){ return b-a; });
    var allowances=[], left=disc;
    if(disc>0 && lineTotal>0){
      keys.forEach(function(k,i){
        var part = i===keys.length-1 ? left : r2(disc*rates[k]/lineTotal);
        left=r2(left-part);
        if(part>0) allowances.push({rate:k, amount:part});
      });
    }
    var taxRows=keys.map(function(k){
      var al=(allowances.filter(function(a){ return a.rate===k; })[0]||{amount:0}).amount;
      var basis=r2(rates[k]-al);
      return {rate:k, basis:basis, tax:r2(basis*k/100), cat:k>0?'S':'Z'};
    });
    var allowanceTotal=r2(allowances.reduce(function(s,a){ return s+a.amount; },0));
    var taxBasis=r2(lineTotal-allowanceTotal);
    var taxTotal=r2(taxRows.reduce(function(s,t){ return s+t.tax; },0));
    var grand=r2(taxBasis+taxTotal);
    var printed = opts.printedTotal===undefined ? undefined : r2(sign*Number(opts.printedTotal));
    if(printed!==undefined && Math.abs(printed-grand)>0.004)
      errors.push('Summe der E-Rechnung ('+amt(grand)+') weicht von der gedruckten Rechnung ('+amt(printed)+') ab');
    if(lineTotal<0 || grand<0) errors.push('Negativer Rechnungsbetrag');

    var paid = !credit && (inv.paid===true || inv.payment==='cash' || inv.payment==='card');
    var due = paid ? 0 : grand;
    var iban=String((seller&&seller.iban)||'').replace(/\s+/g,'').toUpperCase();
    var means = inv.payment==='cash' ? '10' : inv.payment==='card' ? '48' : (iban ? '58' : '1');
    var dueDate=d102(opts.dueDate);
    var terms = credit ? ('Storno'+(opts.precedingNumber?' der Rechnung Nr. '+opts.precedingNumber:'')+'. Kein Zahlbetrag offen.') : due>0 ? (dueDate ? 'Zahlbar bis '+String(opts.dueDate).slice(0,10).split('-').reverse().join('.')+' ohne Abzug.' : 'Zahlbar sofort ohne Abzug.') : '';
    var delivery=d102(inv.serviceDate||inv.date);

    if(errors.length) return {ok:false, errors:errors};

    var o=[];
    o.push('<?xml version="1.0" encoding="UTF-8"?>');
    o.push('<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100" xmlns:qdt="urn:un:unece:uncefact:data:standard:QualifiedDataType:100">');
    o.push('<rsm:ExchangedDocumentContext><ram:GuidelineSpecifiedDocumentContextParameter><ram:ID>urn:cen.eu:en16931:2017</ram:ID></ram:GuidelineSpecifiedDocumentContextParameter></rsm:ExchangedDocumentContext>');
    o.push('<rsm:ExchangedDocument><ram:ID>'+x(inv.number)+'</ram:ID><ram:TypeCode>'+(credit?'381':'380')+'</ram:TypeCode><ram:IssueDateTime><udt:DateTimeString format="102">'+issue+'</udt:DateTimeString></ram:IssueDateTime>'+
      (opts.note?'<ram:IncludedNote><ram:Content>'+x(opts.note)+'</ram:Content></ram:IncludedNote>':'')+'</rsm:ExchangedDocument>');
    o.push('<rsm:SupplyChainTradeTransaction>');
    lines.forEach(function(l){
      o.push('<ram:IncludedSupplyChainTradeLineItem><ram:AssociatedDocumentLineDocument><ram:LineID>'+l.id+'</ram:LineID></ram:AssociatedDocumentLineDocument>'+
        '<ram:SpecifiedTradeProduct>'+(l.sku?'<ram:SellerAssignedID>'+x(l.sku)+'</ram:SellerAssignedID>':'')+'<ram:Name>'+x(l.name)+'</ram:Name></ram:SpecifiedTradeProduct>'+
        '<ram:SpecifiedLineTradeAgreement><ram:NetPriceProductTradePrice><ram:ChargeAmount>'+num(l.price)+'</ram:ChargeAmount></ram:NetPriceProductTradePrice></ram:SpecifiedLineTradeAgreement>'+
        '<ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="'+l.unit+'">'+num(l.qty)+'</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>'+
        '<ram:SpecifiedLineTradeSettlement><ram:ApplicableTradeTax><ram:TypeCode>VAT</ram:TypeCode><ram:CategoryCode>'+(l.rate>0?'S':'Z')+'</ram:CategoryCode><ram:RateApplicablePercent>'+num(l.rate)+'</ram:RateApplicablePercent></ram:ApplicableTradeTax>'+
        '<ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>'+amt(l.net)+'</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation></ram:SpecifiedLineTradeSettlement></ram:IncludedSupplyChainTradeLineItem>');
    });
    function addr(p){ return '<ram:PostalTradeAddress><ram:PostcodeCode>'+x(p.zip)+'</ram:PostcodeCode><ram:LineOne>'+x(p.street)+'</ram:LineOne><ram:CityName>'+x(p.city)+'</ram:CityName><ram:CountryID>'+x(p.country)+'</ram:CountryID></ram:PostalTradeAddress>'; }
    o.push('<ram:ApplicableHeaderTradeAgreement>'+
      '<ram:SellerTradeParty><ram:Name>'+x(S.name)+'</ram:Name>'+addr(S)+
        (sVat?'<ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">'+x(sVat)+'</ram:ID></ram:SpecifiedTaxRegistration>':'')+
        (S.taxNo?'<ram:SpecifiedTaxRegistration><ram:ID schemeID="FC">'+x(S.taxNo)+'</ram:ID></ram:SpecifiedTaxRegistration>':'')+'</ram:SellerTradeParty>'+
      '<ram:BuyerTradeParty><ram:Name>'+x(B.name)+'</ram:Name>'+addr(B)+
        (/^[A-Z]{2}[A-Z0-9]{2,12}$/.test(B.vatId)?'<ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">'+x(B.vatId)+'</ram:ID></ram:SpecifiedTaxRegistration>':'')+'</ram:BuyerTradeParty>'+
      '</ram:ApplicableHeaderTradeAgreement>');
    o.push('<ram:ApplicableHeaderTradeDelivery>'+(delivery?'<ram:ActualDeliverySupplyChainEvent><ram:OccurrenceDateTime><udt:DateTimeString format="102">'+delivery+'</udt:DateTimeString></ram:OccurrenceDateTime></ram:ActualDeliverySupplyChainEvent>':'')+'</ram:ApplicableHeaderTradeDelivery>');
    o.push('<ram:ApplicableHeaderTradeSettlement><ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>'+
      '<ram:SpecifiedTradeSettlementPaymentMeans><ram:TypeCode>'+means+'</ram:TypeCode>'+
        (means==='58'?'<ram:PayeePartyCreditorFinancialAccount><ram:IBANID>'+x(iban)+'</ram:IBANID>'+((seller&&seller.accountHolder)?'<ram:AccountName>'+x(seller.accountHolder)+'</ram:AccountName>':'')+'</ram:PayeePartyCreditorFinancialAccount>'+
          ((seller&&seller.bic)?'<ram:PayeeSpecifiedCreditorFinancialInstitution><ram:BICID>'+x(String(seller.bic).replace(/\s+/g,''))+'</ram:BICID></ram:PayeeSpecifiedCreditorFinancialInstitution>':''):'')+
      '</ram:SpecifiedTradeSettlementPaymentMeans>'+
      taxRows.map(function(t){ return '<ram:ApplicableTradeTax><ram:CalculatedAmount>'+amt(t.tax)+'</ram:CalculatedAmount><ram:TypeCode>VAT</ram:TypeCode><ram:BasisAmount>'+amt(t.basis)+'</ram:BasisAmount><ram:CategoryCode>'+t.cat+'</ram:CategoryCode><ram:RateApplicablePercent>'+num(t.rate)+'</ram:RateApplicablePercent></ram:ApplicableTradeTax>'; }).join('')+
      allowances.map(function(a){ return '<ram:SpecifiedTradeAllowanceCharge><ram:ChargeIndicator><udt:Indicator>false</udt:Indicator></ram:ChargeIndicator><ram:ActualAmount>'+amt(a.amount)+'</ram:ActualAmount><ram:Reason>Rabatt</ram:Reason><ram:CategoryTradeTax><ram:TypeCode>VAT</ram:TypeCode><ram:CategoryCode>'+(a.rate>0?'S':'Z')+'</ram:CategoryCode><ram:RateApplicablePercent>'+num(a.rate)+'</ram:RateApplicablePercent></ram:CategoryTradeTax></ram:SpecifiedTradeAllowanceCharge>'; }).join('')+
      (terms?'<ram:SpecifiedTradePaymentTerms><ram:Description>'+x(terms)+'</ram:Description>'+(dueDate&&!credit?'<ram:DueDateDateTime><udt:DateTimeString format="102">'+dueDate+'</udt:DateTimeString></ram:DueDateDateTime>':'')+'</ram:SpecifiedTradePaymentTerms>':'')+
      '<ram:SpecifiedTradeSettlementHeaderMonetarySummation><ram:LineTotalAmount>'+amt(lineTotal)+'</ram:LineTotalAmount>'+
        (allowanceTotal>0?'<ram:AllowanceTotalAmount>'+amt(allowanceTotal)+'</ram:AllowanceTotalAmount>':'')+
        '<ram:TaxBasisTotalAmount>'+amt(taxBasis)+'</ram:TaxBasisTotalAmount><ram:TaxTotalAmount currencyID="EUR">'+amt(taxTotal)+'</ram:TaxTotalAmount><ram:GrandTotalAmount>'+amt(grand)+'</ram:GrandTotalAmount>'+
        (due!==grand?'<ram:TotalPrepaidAmount>'+amt(r2(grand-due))+'</ram:TotalPrepaidAmount>':'')+
        '<ram:DuePayableAmount>'+amt(due)+'</ram:DuePayableAmount></ram:SpecifiedTradeSettlementHeaderMonetarySummation>'+
      (opts.precedingNumber?'<ram:InvoiceReferencedDocument><ram:IssuerAssignedID>'+x(opts.precedingNumber)+'</ram:IssuerAssignedID>'+(d102(opts.precedingDate)?'<ram:FormattedIssueDateTime><qdt:DateTimeString format="102">'+d102(opts.precedingDate)+'</qdt:DateTimeString></ram:FormattedIssueDateTime>':'')+'</ram:InvoiceReferencedDocument>':'')+
      '</ram:ApplicableHeaderTradeSettlement>');
    o.push('</rsm:SupplyChainTradeTransaction>');
    o.push('</rsm:CrossIndustryInvoice>');
    return {ok:true, xml:o.join('\n'), fileName:String(inv.number).replace(/[^A-Za-z0-9._-]+/g,'_')+'.xml',
            totals:{lineTotal:lineTotal, allowanceTotal:allowanceTotal, taxBasis:taxBasis, taxTotal:taxTotal, grand:grand, due:due, taxRows:taxRows}};
  }

  WP.EInvoice={ build:build, splitAddress:splitAddress };

  /* ---------------- glue to the app (browser only) ---------------- */
  if(typeof document==='undefined') return;

  W.eInvoiceFor=function(iid){
    var inv=(db.invoices||[]).find(function(i){ return i.id===iid; });
    if(!inv) return {ok:false, errors:['Rechnung nicht gefunden']};
    var m=typeof invoiceModel==='function' ? invoiceModel(inv) : null;
    var snap=inv.snapshot||{};
    var seller=(snap.company && Object.keys(snap.company).length) ? snap.company : workshopInfo();
    var buyer=(m&&m.cust) || snap.customer || {};
    var dueIso='';
    var days=Number((workshopInfo()||{}).paymentDays||0);
    if(days>0 && inv.date){ var d=new Date(String(inv.date).slice(0,10)+'T12:00:00'); d.setDate(d.getDate()+days); dueIso=d.toISOString().slice(0,10); }
    return build(inv, seller, buyer, {
      isLabor: typeof isLaborLine==='function' ? isLaborLine : undefined,
      dueDate: dueIso, printedTotal: m ? m.total : inv.total,
      precedingNumber: inv.stornoOfNumber || inv.replacesNumber || '', precedingDate: inv.stornoOfDate || inv.replacesDate || ''
    });
  };
  W.downloadEInvoice=function(iid){
    var r=W.eInvoiceFor(iid);
    if(!r.ok){ if(typeof toast==='function') toast('E-Rechnung nicht möglich:\n'+r.errors.join('\n')); return false; }
    var blob=new Blob([r.xml],{type:'application/xml'}), a=document.createElement('a');
    a.href=URL.createObjectURL(blob); a.download=r.fileName; document.body.appendChild(a); a.click();
    setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    if(typeof audit==='function') audit('invoice.einvoice', r.fileName);
    return true;
  };
})(typeof window!=='undefined' ? window : this);
