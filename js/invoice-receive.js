// Preserve the complete source file. XML fields are suggestions for the booking, never an OCR replacement.
(function(W){
  const WP=W.WP=W.WP||{};
  const limit=10*1024*1024;
  function parse(text){
    if(!text || text.length>limit || /<!DOCTYPE|<!ENTITY/i.test(text)) throw Error('XML nicht zulässig');
    const doc=new W.DOMParser().parseFromString(text,'application/xml');
    const root=doc.documentElement;
    if(!root || doc.getElementsByTagNameNS('*','parsererror').length) throw Error('Ungültiges XML');
    // Direct children only. A line ID, prepaid balance or preceding invoice must not supply header data.
    function at(node,path){
      for(const name of path.split('/')){
        node=Array.from(node?.children||[]).find(c=>c.localName===name);
        if(!node) break;
      }
      return node;
    }
    const value=(n,path)=>at(n,path)?.textContent.trim()||'';
    const amount=(n,path)=>{
      const field=at(n,path), str=field?.textContent.trim()||'';
      if((field?.getAttribute('currencyID')||'EUR')!=='EUR' || !/^-?\d+(?:\.\d{1,2})?$/.test(str)) throw Error('EUR-Beträge prüfen');
      const cents=Math.round(Number(str)*100);
      if(!Number.isSafeInteger(cents)) throw Error('Betrag zu groß');
      return cents;
    };
    let number,date,supplier,net,tax,total,currency,vatId='';
    if(root.localName==='CreditNote') throw Error('UBL CreditNote: Gutschrift separat prüfen');
    if(root.localName==='CrossIndustryInvoice'){
      const header=at(root,'ExchangedDocument'), trade=at(root,'SupplyChainTradeTransaction');
      const settlement=at(trade,'ApplicableHeaderTradeSettlement');
      const sum=at(settlement,'SpecifiedTradeSettlementHeaderMonetarySummation');
      number=value(header,'ID');
      date=value(header,'IssueDateTime/DateTimeString').replace(/^(\d{4})(\d\d)(\d\d)$/,'$1-$2-$3');
      supplier=value(trade,'ApplicableHeaderTradeAgreement/SellerTradeParty/Name');
      const seller=at(trade,'ApplicableHeaderTradeAgreement/SellerTradeParty');
      for(const field of seller?.children||[]){
        if(field.localName!=='SpecifiedTaxRegistration') continue;
        const id=at(field,'ID');
        if(id?.getAttribute('schemeID')==='VA') vatId=id.textContent.trim();
      }
      if(value(header,'TypeCode')==='381') throw Error('CII 381: Gutschrift separat prüfen');
      currency=value(settlement,'InvoiceCurrencyCode');
      if(currency!=='EUR') throw Error('Währung fehlt oder ist nicht EUR');
      net=amount(sum,'TaxBasisTotalAmount'); tax=amount(sum,'TaxTotalAmount'); total=amount(sum,'GrandTotalAmount');
    }else if(root.localName==='Invoice'){
      const party=at(root,'AccountingSupplierParty/Party'), sum=at(root,'LegalMonetaryTotal');
      supplier=value(party,'PartyLegalEntity/RegistrationName')||value(party,'PartyName/Name');
      number=value(root,'ID'); date=value(root,'IssueDate'); currency=value(root,'DocumentCurrencyCode');
      if(value(root,'InvoiceTypeCode')==='381') throw Error('Gutschrift separat prüfen');
      if(currency!=='EUR') throw Error('Währung fehlt oder ist nicht EUR');
      for(const field of party?.children||[]){
        if(field.localName==='PartyTaxScheme' && value(field,'TaxScheme/ID')==='VAT') vatId=value(field,'CompanyID');
      }
      net=amount(sum,'TaxExclusiveAmount'); tax=amount(root,'TaxTotal/TaxAmount'); total=amount(sum,'TaxInclusiveAmount');
    }else throw Error('CII- oder UBL-Rechnung erwartet');
    if(total<=0) throw Error('Bruttobetrag ist null oder negativ');
    if(net<0 || tax<0 || net+tax!==total) throw Error('Netto und Steuer stimmen nicht mit Brutto überein');
    if(!number || !supplier || !/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0,10)!==date)
      throw Error('Rechnungsdaten oder EUR-Summen prüfen');
    return {number,date,supplier,currency,vatId,net:net/100,tax:tax/100,total:total/100};
  }

  async function prepare(file){
    if(!file?.size || file.size>limit) throw Error('Original bis 10 MB auswählen');
    const bytes=new Uint8Array(await file.arrayBuffer());
    const pdf=new TextDecoder().decode(bytes.subarray(0,5))==='%PDF-';
    return {bytes,sha256:await WP.Backup.sha256(bytes),type:pdf?'application/pdf':'application/xml'};
  }

  async function receive(sb,company,kind,file){
    const prepared=await prepare(file);
    // Persist and verify the exact bytes before passing any data to the XML or PDF reader.
    const original=await upload(sb,company,kind,prepared);
    try{
      let xml=prepared.bytes;
      if(original.type==='application/pdf'){
        const reader=await WP.loadPdfReader();
        const doc=await reader.getDocument({data:xml.slice(),isEvalSupported:false}).promise;
        try{
          const files=Object.values(await doc.getAttachments()||{}).filter(a=>/\.xml$/i.test(a.filename));
          if(files.length!==1 || files[0].content.length>limit) throw Error('Genau eine XML-Rechnung im PDF erforderlich');
          xml=files[0].content.slice();
        }finally{ await doc.destroy(); }
      }
      original.parsed=parse(new TextDecoder('utf-8',{fatal:true}).decode(xml));
    }catch(error){
      original.review=error.message||'Original konnte nicht gelesen werden';
    }
    return original;
  }

  function mismatch(row,v,currency){
    const norm=x=>String(x||'').trim().replace(/\s+/g,' ').toUpperCase();
    const vat=x=>norm(x).replace(/\s/g,'');
    if(v.total!==Number(row.total_amount)) return 'Bruttobetrag';
    if(v.number!==String(row.invoice_number||'').trim()) return 'Rechnungsnummer';
    if(norm(v.supplier)!==norm(row.supplier)) return 'Lieferant';
    if(v.date!==String(row.date||'').slice(0,10)) return 'Rechnungsdatum';
    if(v.currency!==norm(row.currency||currency)) return 'Währung';
    if(vat(v.vatId)!==vat(row.vatId||row.supplierVatId||row.vat_id||row.taxId)) return 'USt-IdNr.';
    return '';
  }

  function withEdits(original,row){
    const edits={}, v=original.parsed;
    if(v){
      for(const [key,value] of Object.entries({supplier:row.supplier??row.supplier_name,number:row.invoice_number??row.receipt_number,date:row.date})){
        if(value!==v[key]) edits[key]=value;
      }
    }
    return {...original,edits};
  }

  async function verifiedBlob(sb,company,original){
    if(!isStorageReceipt(original.ref) || !original.ref.startsWith('storage:'+company+'/')) throw Error('Original nicht verfügbar');
    const r=await sb.storage.from('workshop-receipts').download(original.ref.slice(8));
    if(r.error || !r.data || await WP.Backup.sha256(await r.data.arrayBuffer())!==original.sha256)
      throw Error('Original fehlt oder SHA-256 stimmt nicht');
    return r.data;
  }
  async function upload(sb,company,kind,prepared){
    if(!sb || !company) throw Error('Keine Verbindung');
    const {bytes,type,sha256}=prepared;
    const filename='original-'+sha256.slice(0,16)+(type==='application/pdf'?'.pdf':'.xml');
    const path=receiptPath(company,kind,filename);
    const result=await sb.storage.from('workshop-receipts').upload(path,bytes,{contentType:type,upsert:false,metadata:{sha256}});
    if(result.error) throw result.error;
    const original={ref:'storage:'+path,sha256,type};
    await verifiedBlob(sb,company,original);
    return original;
  }
  WP.InvoiceReceive={parse,prepare,upload,verifiedBlob,receive,mismatch,withEdits};
})(window);
