// Append-only invoice movements. All sums and limits are evaluated in integer cents.
(function(W){
  const WP=W.WP=W.WP||{};
  const cents=n=>Math.round(Number(n||0)*100);
  function balance(inv,total=inv.total){
    const gross=cents(total);
    const credit=!!inv.stornoOf || inv.type==='Stornorechnung';
    const legacyPaid=inv.paid===true || (inv.paid==null && ['cash','card'].includes(inv.payment));
    const received=Array.isArray(inv.payments)
      ? inv.payments.reduce((sum,p)=>sum+cents(p.amount),0)
      : legacyPaid ? gross : cents(inv.paidAmount);
    const paid=credit || received>=gross;
    return {paidAmount:received/100,paid,openAmount:credit||inv.status==='storno'?0:Math.max(0,gross-received)/100,
      paymentStatus:paid?'paid':received>0?'partial':'open'};
  }
  function apply(inv){ return Object.assign(inv,balance(inv)); }
  function history(inv){
    if(Array.isArray(inv.payments)) return inv.payments.slice();
    const amount=balance(inv).paidAmount;
    if(!amount) return [];
    return [{id:'legacy',amount,date:String(inv.date||'').slice(0,10),method:inv.payment||'open',note:'Altbestand'}];
  }
  function initialize(inv){
    // Cash is only settled by a separate signed booking in record().
    inv.payments=inv.payment!=='cash' && inv.paid && inv.total>0
      ? [{id:'issue',amount:cents(inv.total)/100,date:todayISO(),method:inv.payment,note:''}] : [];
    return apply(inv);
  }
  // Two devices may append different payments to the same issued invoice.
  function combine(a,b){
    const entries=new Map();
    for(const list of [a,b]) (list||[]).forEach((p,i)=>entries.set(p.id||JSON.stringify([i,p]),p));
    return [...entries.values()].sort((x,y)=>String(x.date).localeCompare(String(y.date))||String(x.id).localeCompare(String(y.id)));
  }
  const busy=new Set();
  async function record(inv,input){
    const cid=session?.company?.id;
    if(!cid || !inv || inv.companyId!==cid || !db.invoices.includes(inv) || !canEdit() || !roleCan('invoices') ||
       !inv.number || ['draft','void'].includes(inv.lifecycle) || inv.stornoOf || inv.type==='Stornorechnung')
      throw Error('Buchung für diese Rechnung nicht möglich.');
    const {amount,date,method}=input, note=String(input.note||'').trim();
    const n=cents(amount), current=balance(inv);
    if(!Number.isFinite(amount) || !Number.isSafeInteger(n) || !n || n/100!==amount ||
       n>cents(current.openAmount) || -n>cents(current.paidAmount)) throw Error('Betrag außerhalb des offenen oder bezahlten Betrags.');
    if(!['cash','card','bank'].includes(method) || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
       !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10)!==date || date>todayISO())
      throw Error('Zahlungsart oder Datum ungültig.');
    const key=JSON.stringify([cid,inv.id]);
    if(busy.has(key)) throw Error('Buchung läuft noch.');
    busy.add(key);
    try{
      const movement={id:id('pay'),amount,date,method,note};
      if(method==='cash'){
        if(!roleCan('cashbook') || !W.cashStatus?.().enabled || date!==todayISO())
          throw Error('Barbuchungen benötigen eine aktive TSE und das heutige Datum.');
        const book=W.cashBook();
        if(!book || book.companyId!==cid) throw Error('Kassenbuch nicht verfügbar.');
        const entry=await WP.Cash.record(book,{type:n>0?'sale':'refund',amount:Math.abs(amount),at:new Date().toISOString(),
          user:session.user.name,invoiceId:inv.id,invoiceNumber:inv.number,note},WP.CashTse);
        movement.cashSeq=entry.seq;
      }
      const target=db.invoices.find(x=>x.companyId===cid && x.id===inv.id);
      if(!target) throw Error('Rechnung nicht mehr verfügbar. Kassenbuch prüfen.');
      target.payments=history(target).concat(movement);
      target.updatedAt=new Date().toISOString();
      apply(target);
      return target;
    }finally{ busy.delete(key); }
  }
  WP.Payments={balance,apply,initialize,combine,history,record,posting:()=>busy.size>0};
})(window);
