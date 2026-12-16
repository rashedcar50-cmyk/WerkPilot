// Teiltool -> Tabah Werkstatt cart hand-over.
//
// The Teiltool cart opens Tabah Werkstatt with "#tt=<base64url JSON>". The payload
// carries parts and the vehicle TYPE only (no customer, no VIN, no plate).
// After login it is opened as an invoice DRAFT in the editor: nothing gets a
// number, nothing is booked, until the workshop reviews and issues it.
//
// Payload: {v:1, id:'<random>', inv:'<open draft id, optional>', ti:1|0, l:[[sku,name,qty,priceCents],...],
//           veh:{h:'0035', t:'ASL', mk:'OPEL', md:'ASTRA J', n:'label'}}
(function(){
  const KEY='wp-tt-import';
  // Capture early and take the data out of the address bar / history.
  try{
    const m=(location.hash||'').match(/^#tt=([A-Za-z0-9_-]{8,60000})$/);
    if(m){
      sessionStorage.setItem(KEY,m[1]);
      history.replaceState(null,'',location.pathname+location.search);
    }
  }catch(e){}

  function decode(b64){
    try{
      const s=String(b64||'').replace(/-/g,'+').replace(/_/g,'/');
      const bin=atob(s+'==='.slice((s.length+3)%4));
      const bytes=Uint8Array.from(bin,c=>c.charCodeAt(0));
      return JSON.parse(new TextDecoder('utf-8').decode(bytes));
    }catch(e){ return null; }
  }
  const clean=(v,max)=>String(v==null?'':v).replace(/[\u0000-\u001f<>]/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
  // Nothing from the link is trusted: types, sizes and ranges are checked.
  function validate(p){
    if(!p || p.v!==1 || !Array.isArray(p.l) || !p.l.length || p.l.length>100) return null;
    const id=clean(p.id,40); if(!/^[A-Za-z0-9_-]{6,40}$/.test(id)) return null;
    const lines=[];
    for(const r of p.l){
      if(!Array.isArray(r)) return null;
      const sku=clean(r[0],60), name=clean(r[1],200), qty=Number(r[2]), cents=Number(r[3]);
      if(!name && !sku) return null;
      if(!(qty>0 && qty<=999) || !Number.isFinite(cents) || cents<0 || cents>10000000 || Math.round(cents)!==cents) return null;
      lines.push({sku,name:name||sku,qty,cents});
    }
    let veh=null;
    if(p.veh && typeof p.veh==='object'){
      const h=clean(p.veh.h,4), t=clean(p.veh.t,3).toUpperCase();
      const ok=/^[0-9]{4}$/.test(h) && /^[A-Z0-9]{3}$/.test(t);
      const label=clean(p.veh.n,120);
      // Without KBA numbers the vehicle is still shown by name.
      const cid=/^[0-9]{1,9}$/.test(String(p.veh.id==null?'':p.veh.id))?String(p.veh.id):'';
      if(ok || label) veh={hsn:ok?h:'',tsn:ok?t:'',cid,make:clean(p.veh.mk,40),model:clean(p.veh.md,80),label};
    }
    const inv=/^[A-Za-z0-9_-]{4,60}$/.test(String(p.inv||''))?String(p.inv):'';
    return {id,taxIncluded:p.ti!==0,lines,veh,inv};
  }
  // Teiltool shows prices including VAT; the editor works with net prices.
  function toLines(p,rate,costs){
    rate=(rate===''||rate==null||!Number.isFinite(Number(rate))||Number(rate)<0)?19:Number(rate);   // 0 % stays 0 % (review 14.12.2026, B07)
    // The shop price is what the workshop pays (buy); its own margin is added
    // in the editor (see partsMarkup in invoice-edit.js). The owner's own workshop is the
    // same company as the shop: it takes the parts at cost (net purchase price), owner 03.12.2026.
    const m=typeof partsMarkup==='function'?partsMarkup():0;
    return p.lines.map(l=>{
      const cost=costs&&costs[l.sku];
      const buy=cost ? cost/100 : (p.taxIncluded ? Math.round(l.cents/(1+rate/100))/100 : l.cents/100);
      return {sku:l.sku,name:l.name,qty:l.qty,tax:rate,kind:'parts',buy,autoPrice:true,atCost:!!cost,
        price:typeof applyMarkup==='function'?applyMarkup(buy,m):buy};
    });
  }
  // Only the platform owner's own workshop is charged at cost; the server answers the owner only.
  const API='https://teiltool-fahrzeugsuche.onrender.com';
  function ownWorkshop(){ try{ return session.company.id==='de' && typeof isDev==='function' && isDev(); }catch(e){ return false; } }
  async function fetchCosts(p){
    if(!ownWorkshop()) return null;
    try{
      const s=await window.supabaseClient.auth.getSession(), tok=s&&s.data&&s.data.session&&s.data.session.access_token;
      if(!tok) return null;
      const skus=[...new Set(p.lines.map(l=>l.sku).filter(x=>/^[A-Za-z0-9][A-Za-z0-9 ._\/+-]{1,39}$/.test(x)))].slice(0,100);
      if(!skus.length) return null;
      const ctl=new AbortController(), tm=setTimeout(()=>ctl.abort(),45000);
      const r=await fetch(API+'/wp/shop/costs?skus='+encodeURIComponent(skus.join(',')),{headers:{Authorization:'Bearer '+tok},signal:ctl.signal}).finally(()=>clearTimeout(tm));
      const j=await r.json().catch(()=>null);
      return r.ok&&j&&j.costs&&typeof j.costs==='object'?j.costs:null;
    }catch(e){ return null; }
  }
  function findVehicle(veh){
    if(!veh) return [];
    // by catalogue vehicle id (chosen from the lists), else by KBA number
    if(veh.cid){ const byCat=companyRows('vehicles').filter(v=>String(v.catalogVehicleId||'')===veh.cid); if(byCat.length || !veh.hsn) return byCat; }
    if(!veh.hsn) return [];
    return companyRows('vehicles').filter(v=>String(v.hsn||'').trim()===veh.hsn && String(v.tsn||'').trim().toUpperCase().slice(0,3)===veh.tsn);
  }
  async function open(p,vehicle){
    const hits=vehicle?[vehicle]:findVehicle(p.veh);
    const v=hits.length===1?hits[0]:null;
    const own=ownWorkshop();
    // Owner 13.12.2026: the base is the Teiltool SELLING price (net of VAT), no cost price; the workshop's margin (default 40 %,
    // editable in the editor) is added on top. The cart is no sale in the shop: it is only a link, nothing is ordered or booked there.
    const lines=toLines(p,19,null);
    // The cart was sent from an open invoice draft: its parts are added to that draft (no new one).
    const target=p.inv && (db.invoices||[]).find(x=>x.id===p.inv && x.companyId===session.company.id && x.lifecycle==='draft');
    // The cart belongs to a draft of another workshop on this device: nothing is created here (review 14.12.2026, H12).
    if(p.inv && !target && (db.invoices||[]).some(x=>x.id===p.inv && x.companyId!==session.company.id)){
      toast((db.settings||{}).uiLang==='ar'?'هذه السلة تخص فاتورة في ورشة أخرى. اختر تلك الورشة ثم افتح الرابط من جديد.':'Dieser Warenkorb gehört zu einer Rechnung einer anderen Werkstatt. Bitte diese Werkstatt wählen und den Link erneut öffnen.');
      return false;
    }
    if(target){
      target.lines=(target.lines||[]).concat(lines);
      const tot=computeInvoiceTotals(target.lines, Number(target.discount)||0, undefined, true); target.calc=2;
      Object.assign(target,{parts:tot.teile,labor:tot.leist,net:tot.net,total:tot.total,updatedAt:new Date().toISOString()});
      save(); try{ upsertInvoiceCloud(target); }catch(e){} audit('invoice.draft.update','Teiltool '+lines.length);
      invoiceDesigner('invoice', target.customerId||'', target, target.vehicleId||'');
      toast((db.settings||{}).uiLang==='ar'?('أُضيفت '+lines.length+' قطعة إلى الفاتورة المفتوحة'):(lines.length+' Teil(e) zur offenen Rechnung hinzugefügt'));
      return;
    }
    if(p.inv) toast((db.settings||{}).uiLang==='ar'?'الفاتورة المفتوحة لم تعد مسودة أو حُذفت: فُتحت مسودة جديدة.':'Die offene Rechnung ist nicht mehr als Entwurf vorhanden: ein neuer Entwurf wurde angelegt.');
    // Known vehicle: the invoice is written at once as a draft (number and Leistungsdatum reserved, owner 04.12.2026).
    if(v && typeof createInvoiceDraft==='function'){
      const d=await createInvoiceDraft(v, lines, {source:'teiltool'});
      invoiceDesigner('invoice', d.customerId||'', d, v.id);
    } else invoiceDesigner('invoice', v&&v.customerId||'', null, v?v.id:'', {lines, tax:19, discount:0});
    const main=document.querySelector('.hy-main'); if(!main) return;
    const box=document.createElement('div'); box.className='tt-import-note';
    const vehTxt=p.veh?[p.veh.label||[p.veh.make,p.veh.model].filter(Boolean).join(' '),p.veh.hsn?'HSN/TSN '+p.veh.hsn+' / '+p.veh.tsn:''].filter(Boolean).join(' · '):'';
    const ar=(db.settings||{}).uiLang==='ar';
    const costNote=own?'<br>'+esc(ar?'الأساس = سعر بيع القطع في تايلتول 24 (صافي) + نسبة ربحك (قابلة للتغيير يساراً). لا تُسجَّل القطع مبيعة في تايلتول 24.':'Basis = Verkaufspreis im Teiltool24-Shop (netto) + Ihre Marge (links änderbar). Im Shop wird nichts als verkauft gebucht.'):'';
    box.innerHTML='<b>'+esc(t('ttImported'))+'</b> '+esc(t('ttDraftHint'))+' '+esc(t('mkNote'))+costNote+(vehTxt?'<br>'+esc(t('vehicle'))+': '+esc(vehTxt):'')
      +(p.veh&&!v?(hits.length>1?'<br>'+esc(t('ttVehMany')):'<br>'+esc(t('ttVehNew'))+' <button type="button" class="btn small" id="ttVehAdd">'+esc(t('addVehicle'))+'</button>'):'');
    main.insertBefore(box,main.firstChild);
    const add=document.getElementById('ttVehAdd');
    if(add) add.onclick=()=>{
      // Keep the cart while the vehicle form is open; resume() reopens it.
      api._resume={p,company:session.company.id,at:Date.now()};
      const cust=document.getElementById('fcust'); const cid=cust&&cust.value!=='walkin'?cust.value:'';
      vehicleModal({hsn:p.veh.hsn,tsn:p.veh.tsn,make:p.veh.make,model:p.veh.model||p.veh.label,catalogVehicleId:p.veh.cid||'',customerId:cid});
      // Closing the form without saving ends the wait: a later, unrelated vehicle never reopens this cart (review 14.12.2026, H09).
      ['xmod','mcancel'].forEach(k=>{ const b=document.getElementById(k); if(b){ const was=b.onclick; b.onclick=function(ev){ api._resume=null; if(was) return was.call(this,ev); }; } });
    };
  }
  function seen(id){ return (db.settings.ttImports||[]).includes(id); }
  function mark(id){ db.settings.ttImports=(db.settings.ttImports||[]).filter(x=>x!==id).concat([id]).slice(-50); save(); }
  const api={
    decode, validate, toLines, fetchCosts, _resume:null,
    pending(){ try{ return sessionStorage.getItem(KEY)||''; }catch(e){ return ''; } },
    // Logout or workshop change: a waiting cart is dropped.
    clear(){ api._resume=null; try{ sessionStorage.removeItem(KEY); }catch(e){} },
    // Called once after login.
    consume(){
      const raw=api.pending(); if(!raw) return false;
      try{ sessionStorage.removeItem(KEY); }catch(e){}
      const p=validate(decode(raw));
      if(!p){ toast(t('ttBad')); return false; }
      if(typeof canEdit==='function' && !canEdit()){ toast(t('ttBad')); return false; }
      const go=()=>{ session.page='invoices'; render(); setTimeout(()=>{
        Promise.resolve().then(()=>open(p)).then(r=>{ if(r!==false) mark(p.id); }).catch(e=>{
          console.error(e);
          try{ sessionStorage.setItem(KEY,raw); }catch(x){}
          toast((t('errorGeneric')||'Fehler')+': '+((e&&e.message)||''));
        });
      },150); };
      // The same cart is not imported twice by accident (reload, back button).
      if(seen(p.id)) askConfirm(t('ttAgain'), t('ttAgainHint'), go); else go();
      return true;
    },
    // After the vehicle from the cart was created: back to the draft.
    resume(vehicle){
      const r=api._resume; api._resume=null;
      if(!r || !r.p || !session || !session.company || r.company!==session.company.id || Date.now()-r.at>30*60*1000) return false;
      setTimeout(()=>open(r.p,vehicle),150); return true;
    }
  };
  window.WP=window.WP||{}; WP.TeiltoolImport=api;
})();
