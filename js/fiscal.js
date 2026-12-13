// Only the Supabase Edge Function has provider credentials. Health is workshop scoped.
(function(W){
  const WP=W.WP;
  const messages={
    NOT_CONFIGURED:'Kein TSE-Anbieter konfiguriert',MIGRATION_MISSING:'TSE-Migration 0016 fehlt',
    TSS_NOT_INITIALIZED:'TSE nicht initialisiert',CLIENT_UNKNOWN:'Kasse nicht registriert',
    PROVIDER_UNREACHABLE:'Anbieter nicht erreichbar – Vorgang abgleichen',TX_UNKNOWN:'TSE-Status unklar – abgleichen',
    ENVIRONMENT_MISMATCH:'TEST/LIVE oder TSE gewechselt. Konfiguration prüfen.',
    DENIED:'Keine Berechtigung',ADMIN_REJECTED:'Administrator-Anmeldung abgelehnt. PIN prüfen.',
    RETIRE_FIRST:'Zuerst alle Kassen stilllegen',RESERVED:'Offene Reservierung zuerst abgleichen',
    FISCAL_UNAVAILABLE:'TSE-Dienst nicht verfügbar',VAT_REVIEW:'Steueraufteilung prüfen',
    RESERVATION_REFUSED:'Reservierung abgelehnt. Kasse, Abschluss und Rechnungsbetrag prüfen.',
    REFUND_REVIEW:'Erstattung über die ursprüngliche Gegenbuchung prüfen',
    DATABASE_UNAVAILABLE:'Buchungsstatus unklar. Server prüfen und abgleichen.'
  };
  let current,owner,revision=0,checked=0;
  function cid(){ return typeof session==='undefined'?null:session?.company?.id; }
  function error(code){
    return Object.assign(Error(messages[code]||('TSE · '+code)),{code});
  }
  async function invoke(company,action,fields={}){
    if(!company || company!==cid()) throw error('DENIED');
    const sb=W.supabaseClient;
    if(!sb?.functions?.invoke) throw error('NOT_CONFIGURED');
    const r=await sb.functions.invoke('fiscal',{body:{...fields,company,action}});
    if(company!==cid()) throw error('DENIED');
    if(r.error){
      // Supabase returns HTTP 404 when the function has not been deployed yet.
      if(action==='health' && r.error.context?.status===404) throw error('NOT_CONFIGURED');
      let code;
      try{ code=(await r.error.context.json()).code; }catch{}
      throw error(/^[A-Z_]+$/.test(code||'')?code:'FISCAL_UNAVAILABLE');
    }
    if(!r.data || r.data.code) throw error(r.data?.code||'FISCAL_UNAVAILABLE');
    return r.data;
  }
  function adapter(company,h){
    const send=(action,fields)=>invoke(company,action,{...fields,tss:h.tss,environment:h.environment});
    return {name:'fiskaly',edge:true,company,environment:h.environment,
      begin:op=>send('begin',{args:op.args}),finish:op=>send('finish',{id:op.id}),
      status:op=>send('status',{id:op.id}),reconcile:op=>send('reconcile',{id:op.id}),
      abort:(op,reason)=>send('abort',{id:op.id,reason}),outage:(op,reason)=>send('outage',{id:op.id,reason})};
  }
  function status(){
    const h=owner===cid()?current:null;
    const label=h?.environment==='TEST'?'TEST – NICHT FÜR ECHTE UMSÄTZE':h?.environment==='LIVE'?'LIVE':'';
    const reason=h?.code || (!h?.configured?'NOT_CONFIGURED':h.state!=='INITIALIZED'||h.stored!=='INITIALIZED'?
      'TSS_NOT_INITIALIZED':!h.clients.some(c=>c.state==='REGISTERED')?'CLIENT_UNKNOWN':'');
    return {enabled:!reason,reason,known:!!h,environment:h?.environment,
      label:[label,reason?messages[reason]||reason:'fiskaly SIGN DE · bereit'].filter(Boolean).join(' · ')};
  }
  function mark(){
    let banner=document.getElementById('tseEnvironment');
    if(!banner){
      banner=document.createElement('div'); banner.id='tseEnvironment';
      banner.style.cssText='position:sticky;top:0;z-index:9999;background:#ffca28;color:black;font:bold 18px sans-serif;text-align:center';
      document.body.prepend(banner);
    }
    banner.textContent=status().environment==='TEST'?'TEST – KEINE ECHTEN UMSÄTZE':'';
  }
  async function observe(force=false){
    const company=cid(), identity=company+'|'+session?.user?.id+'|'+session?.user?.role;
    if(!force && identity===observe.identity && Date.now()-checked<60000) return;
    observe.identity=identity;
    const seq=++revision;
    checked=Date.now();
    owner=company;
    current=null;
    if(WP.CashTse?.edge) delete WP.CashTse;
    mark();
    if(!company || !['manager','developer','office'].includes(session?.user?.role)) return;
    let h;
    try{ h=await invoke(company,'health'); }catch(e){ h={code:e.code||'FISCAL_UNAVAILABLE'}; }
    if(seq!==revision || company!==cid()) return;
    current=h;
    if(status().enabled){
      WP.CashTse=adapter(company,h);
      if(!W.cashBook?.()?.server) W.cashPullCloud?.();
    }
    mark();
    if(session.page==='settings') mount();
    if(session.page==='cashbook') WP.pages.cashbook();
  }
  function receiptText(entry,copy=false){
    const t=entry.tse||{}, lines=[t.environment==='TEST'?'*** TEST – KEIN ECHTBELEG ***':t.environment||'',
      copy?'Kassenbeleg · Kopie':'Kassenbeleg',entry.registerName,entry.location,'Kasse: '+entry.registerId,
      'Seriennummer Kasse: '+(entry.registerSerial||t.registerSerial||''),'Beleg: '+(entry.seq??''),
      entry.invoiceNumber,entry.type,entry.note,'Betrag EUR: '+Number(entry.amount).toFixed(2),entry.at];
    const doc=t.document;
    if(doc){
      lines.push(doc.seller,doc.address,doc.invoiceDate);
      for(const row of doc.items||[]){
        lines.push([row.qty,row.name,row.price!=null?row.price+' EUR netto':'',row.tax!=null?row.tax+' %':''].filter(Boolean).join(' · '));
      }
      if(doc.discount) lines.push('Rabatt EUR: '+doc.discount);
      if(doc.total!=null) lines.push('Rechnung EUR: '+doc.total+' · darin USt: '+(doc.vat??''));
    }
    const outage=t.outage || entry.outage;
    if(outage) lines.push('TSE ausgefallen',outage.at,outage.reason,outage.completed?'Nachträglich abgeschlossen':'Noch nicht abgeschlossen');
    for(const tx of entry.transactions||[t]){
      if(!tx.signature) continue;
      lines.push('TSE-Seriennummer: '+tx.serial,'Transaktion: '+tx.txNumber,'Start: '+tx.start,'Stopp: '+tx.finish,
        'Signaturzähler: '+tx.counter,'Signatur: '+tx.signature,'Zeitformat: '+(tx.timeFormat||''),
        'Signatur-/Hashalgorithmus: '+(tx.algorithm||''),'Öffentlicher Schlüssel: '+(tx.publicKey||''),
        tx.processType,tx.processData,tx.gv,tx.qrCodeData);
    }
    return lines.filter(Boolean).join('\n');
  }
  function print(entry,copy=false){
    const popup=W.open('','_blank');
    if(!popup) return toast('Druckfenster freigeben');
    const doc=popup.document, pre=doc.createElement('pre');
    pre.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px';
    pre.textContent=receiptText(entry,copy);
    doc.body.appendChild(pre);
    for(const t of entry.transactions||[entry.tse]){
      if(!t?.qrCodeData) continue;
      const qr=W.qrcode(0,'M');
      qr.addData(t.qrCodeData,'Byte'); qr.make();
      const svg=doc.createElement('div');
      svg.innerHTML=qr.createSvgTag(3,12);
      svg.firstChild.style.cssText='max-width:100%;height:auto';
      doc.body.appendChild(svg);
    }
    popup.print();
  }
  // Secrets are read only at submission and removed immediately. No application form state.
  function ask(fields){
    return new Promise(resolve=>{
      const dialog=document.createElement('dialog'), form=document.createElement('form');
      form.autocomplete='off';
      for(const [name,label,value] of fields){
        const row=document.createElement('label'), input=document.createElement('input');
        row.style.display='block'; row.textContent=label;
        input.name=name; input.required=true; input.value=value||'';
        if(['pin','puk'].includes(name)){ input.type='password'; input.autocomplete='new-password'; }
        row.appendChild(input); form.appendChild(row);
      }
      const ok=document.createElement('button'), cancel=document.createElement('button');
      ok.textContent='Bestätigen'; cancel.textContent='Abbrechen'; cancel.type='button';
      cancel.onclick=()=>dialog.close();
      let values=null;
      form.onsubmit=e=>{ e.preventDefault(); values=Object.fromEntries(new FormData(form)); dialog.close(); };
      dialog.onclose=()=>{ form.reset(); dialog.remove(); resolve(values); };
      form.append(ok,cancel); dialog.appendChild(form); document.body.appendChild(dialog); dialog.showModal();
    });
  }
  function mount(){
    if(!['manager','developer'].includes(session?.user?.role)) return;
    let panel=document.getElementById('fiscalSettings');
    if(!panel){
      panel=document.createElement('section'); panel.className='card'; panel.id='fiscalSettings';
      document.getElementById('content').appendChild(panel);
    }
    const company=cid(), h=owner===company?current:null;
    panel.replaceChildren();
    function line(s){ const p=document.createElement('p'); p.textContent=s; panel.appendChild(p); }
    line('TSE · '+status().label);
    function button(label,fn){
      const btn=document.createElement('button'); btn.className='btn'; btn.textContent=label;
      btn.onclick=async()=>{
        if(company!==cid()) return;
        btn.disabled=true;
        try{ await fn(); }catch(e){ W.alert(messages[e.code]||'TSE · '+(e.code||'Unbekannter Status. Bitte aktualisieren.')); }
        finally{ btn.disabled=false; }
      };
      panel.appendChild(btn);
    }
    button('TSE-Status aktualisieren',()=>observe(true));
    if(!h?.configured) return;
    line('Status: '+h.state+' · '+(h.tss||''));
    const pin=['pin','Administrator-PIN (mindestens 6 Zeichen)'];
    function action(label,name,fields=[],extra={},confirmation=''){
      button(label,async()=>{
        if(confirmation && !W.confirm(h.environment+' · '+confirmation)) return;
        const values=fields.length?await ask(fields):{};
        if(!values) return;
        const result=await invoke(company,name,{...extra,...values,confirm:!!confirmation,environment:h.environment,tss:h.tss});
        if(result.puk) W.alert('Administrator-PUK jetzt sicher außerhalb der App verwahren. Nach Bereitstellung nicht mehr abrufbar.\n'+result.puk);
        if(result.pinSet) W.alert('PIN gesetzt. Jetzt initialisieren.');
        if(result.receipt) W.alert(receiptText(result.receipt));
        await observe(true);
        if(['register','retire'].includes(name)) await W.cashPullCloud();
      });
    }
    if(['MISSING','PENDING','CREATED'].includes(h.state))
      action('1 · TSS anlegen / PUK abrufen','create',[],{},'Eigene TSS für diese Werkstatt anlegen oder fortsetzen?');
    if(h.state==='CREATED' || h.stored==='CREATED') action('2 · Bereitstellen','deploy',[],{},'PUK sicher verwahrt? Danach ist sie nicht mehr abrufbar.');
    if(['UNINITIALIZED','INITIALIZED'].includes(h.state))
      action('3 · PIN setzen / zurücksetzen','pin',[['puk','Administrator-PUK'],pin]);
    if(h.state==='UNINITIALIZED' && h.stored==='UNINITIALIZED'){
      action('4 · Initialisieren','initialize',[pin]);
    }
    if(h.state==='INITIALIZED' && h.stored==='UNINITIALIZED') action('Initialisierung übernehmen','initialize');
    if(h.state==='INITIALIZED' && h.stored==='INITIALIZED'){
      function register(c){
        action(c?'Registrierung fortsetzen':'5 · Kasse anlegen / ersetzen','register',
          [['register','Kassen-ID',c?.register],['serial','Echte Seriennummer',c?.serial],['name','Name',c?.name],['location','Standort',c?.location],pin]);
      }
      register();
      for(const c of h.clients){
        const extra={register:c.register,client:c.id};
        line([c.name,c.register,c.serial,c.location,c.state].join(' · '));
        if(c.state==='PENDING'){ register(c); continue; }
        if(h.environment==='TEST' && c.state==='REGISTERED')
          action(c.tested?'TEST-Beleg anzeigen':'6 · Signierten Test ausführen','test',[],extra);
        action('Kasse stilllegen','retire',[pin,['reason','Grund']],extra,'Kasse '+c.register+' stilllegen?');
      }
    }
    if(['INITIALIZED','UNINITIALIZED','DISABLING'].includes(h.stored))
      action('TSS endgültig deaktivieren','disable',[pin,['reason','Grund']],{},'TSS dauerhaft und unwiderruflich deaktivieren?');
  }
  async function outage(company,op,reason){
    return invoke(company,'outage',{id:op.id,reason});
  }
  WP.Fiscal={observe,mount,status,adapter,receiptText,print,outage};
})(window);
