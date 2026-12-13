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
    let number,date,supplier,net,tax,total,currency;
    if(root.localName==='CrossIndustryInvoice'){
      const header=at(root,'ExchangedDocument'), trade=at(root,'SupplyChainTradeTransaction');
      const settlement=at(trade,'ApplicableHeaderTradeSettlement');
      const sum=at(settlement,'SpecifiedTradeSettlementHeaderMonetarySummation');
      number=value(header,'ID');
      date=value(header,'IssueDateTime/DateTimeString').replace(/^(\d{4})(\d\d)(\d\d)$/,'$1-$2-$3');
      supplier=value(trade,'ApplicableHeaderTradeAgreement/SellerTradeParty/Name');
      currency=value(settlement,'InvoiceCurrencyCode');
      net=amount(sum,'TaxBasisTotalAmount'); tax=amount(sum,'TaxTotalAmount'); total=amount(sum,'GrandTotalAmount');
      if(value(header,'TypeCode')==='381') throw Error('Gutschrift separat prüfen');
    }else if(root.localName==='Invoice'){
      const party=at(root,'AccountingSupplierParty/Party'), sum=at(root,'LegalMonetaryTotal');
      supplier=value(party,'PartyLegalEntity/RegistrationName')||value(party,'PartyName/Name');
      number=value(root,'ID'); date=value(root,'IssueDate'); currency=value(root,'DocumentCurrencyCode');
      net=amount(sum,'TaxExclusiveAmount'); tax=amount(root,'TaxTotal/TaxAmount'); total=amount(sum,'TaxInclusiveAmount');
    }else throw Error('CII- oder UBL-Rechnung erwartet');
    if(!number || !supplier || !/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0,10)!==date || (currency && currency!=='EUR') || total<=0 || net+tax!==total)
      throw Error('Rechnungsdaten oder EUR-Summen prüfen');
    return {number,date,supplier,net:net/100,tax:tax/100,total:total/100};
  }

  async function prepare(file){
    if(!file?.size || file.size>limit) throw Error('Original bis 10 MB auswählen');
    const bytes=new Uint8Array(await file.arrayBuffer());
    const pdf=new TextDecoder().decode(bytes.subarray(0,5))==='%PDF-';
    const decode=data=>parse(new TextDecoder('utf-8',{fatal:true}).decode(data));
    let values;
    if(pdf){
      const reader=await WP.loadPdfReader();
      // PDF.js can transfer the supplied buffer to its worker. Retain the original bytes separately.
      const doc=await reader.getDocument({data:bytes.slice(),isEvalSupported:false}).promise;
      try{
        const attachments=Object.values(await doc.getAttachments()||{});
        const found=[];
        for(const a of attachments){
          if(!/\.xml$/i.test(a.filename) || a.content.length>limit) continue;
          try{ found.push(decode(a.content)); }catch(e){ /* unrelated attachment */ }
        }
        if(found.length!==1) throw Error('Genau eine lesbare CII-/UBL-Rechnung im PDF erforderlich');
        values=found[0];
      }finally{ await doc.destroy(); }
    }else values=decode(bytes);
    return {values,bytes,sha256:await WP.Backup.sha256(bytes),type:pdf?'application/pdf':'application/xml'};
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
    const result=await sb.storage.from('workshop-receipts').upload(path,bytes,{contentType:type,upsert:false});
    if(result.error) throw result.error;
    const original={ref:'storage:'+path,sha256,type};
    await verifiedBlob(sb,company,original);
    return original;
  }
  WP.InvoiceReceive={parse,prepare,upload,verifiedBlob};
})(window);
