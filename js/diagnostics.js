// Device-only support log. Never serialize the caller's text, stack, row, URL or error object.
(function(W){
  const key='wp.diagnostics.v1', limit=200, ring=[];
  let next=0;
  const version=W.document?.currentScript?.src?.match(/[?&]v=(\d+\.\d+\.\d+)(?:&|$)/)?.[1]||'unknown';
  const labels={sync:'Sync failed',storage:'Storage failure',delete:'Delete refused',number:'Number reservation failed',
    invoice:'Invoice validation failed',error:'Uncaught error',rejection:'Unhandled rejection',backup:'Backup incomplete'};
  const tables='customers vehicles inventory purchases expenses repairs appointments invoices workshop_profiles workshop_backups workshop-receipts cash_entries cash_closings document_counters teiltool'.split(' ');
  const reasons='company auth network data unknown DENIED UNAVAILABLE NOT_FOUND OFFLINE ALREADY'.split(' ');
  const rules=/^(?:BR-(?:\d{2}|(?:CO|S|Z|DE)-\d{1,2})|PEPPOL-EN16931-R0[12]0)$/;
  const workshop=id=>typeof id==='string' && /^(?:[a-z]{1,3}|ws_[a-z0-9_-]{1,32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.test(id)?id:'-';
  function context(){
    try{ return session; }catch(e){ return null; } // before core.js initializes
  }
  function allowed(){
    const s=context();
    return !!s?.company?.id && ['manager','developer'].includes(s.user?.role);
  }
  function reason(kind,detail){
    if(kind==='invoice') return (Array.isArray(detail)?detail:[]).filter(v=>typeof v==='string' && rules.test(v)).slice(0,6).join(',')||'unknown';
    if(kind==='number') return reasons.includes(detail)?detail:'unknown';
    if(kind!=='sync') return '';
    if(detail?.code==='42501' || detail?.status===403) return 'company';
    if(detail?.status===401) return 'auth';
    const msg=typeof detail==='string'?detail:detail?.message;
    const value=typeof classifySyncError==='function' && typeof msg==='string'?classifySyncError(msg):null;
    return reasons.includes(value)?value:'unknown';
  }
  function push(time,id,release,kind,table,code){
    if(typeof kind!=='string' || !Object.hasOwn(labels,kind)) return;
    const target=tables.includes(table)?table:(kind==='sync'?'unknown':'');
    const message=[labels[kind],target,code].filter(Boolean).join(' ');
    const entry={time,workshop:workshop(id),version:release,kind,table:target,code,message};
    ring[next]=entry;
    next=(next+1)%limit;
    return entry;
  }
  function ordered(){ return ring.slice(next).concat(ring.slice(0,next)); }
  // Treat persisted data as untrusted too. Rebuild the message from permitted codes.
  let lastSaved=null;
  function refresh(){
    try{
      const raw=W.localStorage.getItem(key);
      if(!raw || raw===lastSaved) return;
      const rows=JSON.parse(raw);
      if(!Array.isArray(rows)) return;
      next=ring.length=0;
      for(const r of rows.slice(-limit)){
        if(typeof r?.time!=='string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(r.time) ||
           typeof r.version!=='string' || !/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(r.version)) continue;
        const code=r.kind==='invoice'?reason('invoice',typeof r.code==='string'?r.code.split(','):[]):reasons.includes(r.code)?r.code:'';
        push(r.time,r.workshop,r.version,r.kind,r.table,code);
      }
      lastSaved=raw;
    }catch(e){ /* storage itself may be unavailable */ }
  }
  function record(kind,table,detail,id=context()?.company?.id){
    try{
      refresh(); // include problems recorded in other tabs
      const row=push(new Date().toISOString(),id,version,kind,table,reason(kind,detail));
      if(!row) return;
      console.warn('[Tabah Werkstatt]',row.message);
      const raw=JSON.stringify(ordered());
      W.localStorage.setItem(key,raw);
      lastSaved=raw;
    }catch(e){ /* keep the in-memory ring, never recurse on a storage failure */ }
  }
  function report(){
    if(!allowed()) return '';
    refresh();
    const id=workshop(context().company.id);
    return ordered().filter(r=>r.workshop===id || r.workshop==='-')
      .map(r=>[r.time,r.workshop,'v'+r.version,r.message].join(' | ')).join('\n');
  }
  async function copy(){
    if(!allowed()) return false;
    try{ await W.navigator.clipboard.writeText(report()); return true; }
    catch(e){ return false; }
  }
  function open(){
    if(!allowed()) return false;
    modal('Diagnostics','<button class="btn" id="diagCopy">Copy report</button><pre id="diagText" style="white-space:pre-wrap;overflow:auto;max-height:60vh"></pre>');
    $('#diagText').textContent=report()||'—';
    $('#diagCopy').onclick=async()=>{
      if(!allowed()) return;
      $('#diagText').textContent=report()||'—';
      toast(await copy()?'Copied':'Copy failed');
    };
    return true;
  }
  W.WP=W.WP||{};
  W.WP.Diagnostics={record,allowed,report,copy,open};
  W.addEventListener('error',()=>record('error'));
  W.addEventListener('unhandledrejection',()=>record('rejection'));
})(window);
