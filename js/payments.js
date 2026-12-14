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
      ? [{id:'issue',amount:cents(inv.total)/100,date:today(),method:inv.payment,note:''}] : [];
    return apply(inv);
  }
  // Two devices may append different payments to the same issued invoice.
  function combine(a,b){
    const entries=new Map();
    for(const list of [a,b]) (list||[]).forEach((p,i)=>{
      const key=p.id || 'missing:'+i;
      const variants=entries.get(key)||new Map();
      const content=JSON.stringify(Object.keys(p).sort().filter(k=>k!=='conflict').map(k=>[k,p[k]]));
      if(!variants.has(content) || p.conflict) variants.set(content,p);
      entries.set(key,variants);
    });
    return [...entries.values()].flatMap(group=>[...group.values()].map(p=>group.size>1?{...p,conflict:true}:p))
      .sort((x,y)=>String(x.date).localeCompare(String(y.date))||String(x.id).localeCompare(String(y.id)));
  }
  function today(){
    return W.supabaseClient && WP.Cash?.businessDate ? WP.Cash.businessDate() : todayISO();
  }
  // Persist the request before sending. A dropped response must reuse the same key.
  async function post(inv,movement){
    const sb=W.supabaseClient;
    if(!sb && !inv.paymentLedger) return null;
    const pending=db.settings.paymentRequests ||= {};
    const key=JSON.stringify([inv.companyId,inv.cloudId||inv.id]);
    const args={p_company:inv.companyId,p_invoice:inv.cloudId||null,p_method:movement.method,
      p_amount:movement.amount,p_date:movement.date,p_note:movement.note};
    if(pending[key] && JSON.stringify(pending[key].args)!==JSON.stringify(args))
      throw Error('Unbestätigte Zahlung: synchronisieren oder mit denselben Daten wiederholen.');
    const request=pending[key] ||= {args,id:movement.id};
    if(await save(true)===false) throw Error('Zahlung nicht gespeichert.');
    const res=sb?.rpc?await sb.rpc('wp_post_payment',{...args,p_key:request.id}):{error:{code:'PGRST202'}};
    if(res?.error){
      const missing=WP.Cash.missing(res.error);
      if(missing || ['P0001','42501','23505','23514'].includes(res.error.code)){
        delete pending[key];
        await save(true);
      }
      if(missing && !inv.paymentLedger){ WP.Cash.warnLegacy(); return null; }
      throw Error(inv.cloudId?'Zahlung nicht bestätigt. Synchronisieren und prüfen.':'Rechnung zuerst synchronisieren.');
    }
    if(!Array.isArray(res?.data) || !res.data.some(p=>p.id===request.id))
      throw Error('Zahlung nicht bestätigt. Synchronisieren und prüfen.');
    delete pending[key];
    return res.data;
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
       !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10)!==date || date>today())
      throw Error('Zahlungsart oder Datum ungültig.');
    const key=JSON.stringify([cid,inv.id]);
    if(busy.has(key)) throw Error('Buchung läuft noch.');
    busy.add(key);
    try{
      let ledger;
      const movement={id:W.crypto?.randomUUID?.()||id('pay'),amount,date,method,note};
      if(method==='cash'){
        if(!roleCan('cashbook') || !W.cashStatus?.().enabled || date!==today())
          throw Error('Barbuchungen benötigen eine aktive TSE und das heutige Datum.');
        const book=W.cashBook();
        if(!book || book.companyId!==cid) throw Error('Kassenbuch nicht verfügbar.');
        // A cash refund must name the cash booking it reverses; the TSE service refuses one without it (REFUND_REVIEW).
        // Refused here before anything is reserved (review 14.12.2026, B04/B05).
        if(n<0 && WP.CashTse && WP.CashTse.edge)
          throw Error('Barerstattung: Bitte die Barzahlung im Kassenbuch stornieren (Storno) oder per Bank erstatten.');
        const entry=await WP.Cash.record(book,{type:n>0?'sale':'refund',amount:Math.abs(amount),at:new Date().toISOString(),
          user:session.user.name,cloudId:inv.cloudId,requireServer:inv.paymentLedger,invoiceId:inv.id,invoiceNumber:inv.number,note},WP.CashTse);
        if(entry.operationId){
          if(!entry.payment) throw Error('Serverzahlung prüfen.');
          ledger=WP.Payments.combine(history(inv),[entry.payment]);
        }else movement.cashSeq=entry.seq;
      }else ledger=await post(inv,movement);
      const target=db.invoices.find(x=>x.companyId===cid && x.id===inv.id);
      if(!target) throw Error('Rechnung nicht mehr verfügbar. Kassenbuch prüfen.');
      if(ledger) target.paymentLedger=true;
      target.payments=ledger||history(target).concat(movement);
      target.updatedAt=new Date().toISOString();
      apply(target);
      return target;
    }finally{ busy.delete(key); }
  }
  WP.Payments={today,balance,apply,initialize,combine,history,record,posting:()=>busy.size>0};
})(window);
