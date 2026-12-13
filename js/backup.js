/* Workshop backup and restore (rewritten 2026-12-05).
 *
 * What the old snapshot did wrong, and what this module does instead:
 *  - A restore was undone by the next sync: restored rows kept their old `updatedAt`, so the newer cloud rows won,
 *    and rows that were not in the snapshot came straight back. Now restored rows are stamped as newest (they are
 *    pushed back to the cloud) and the rows a restore removed are remembered in a guard that the sync respects.
 *  - Issued invoices and the cash book are never removed by a restore (legal retention); the archive of issued
 *    invoices is kept too.
 *  - Large pictures were silently cut out of the snapshot. Now they are listed in the manifest and their content is
 *    copied into a separate storage bucket (workshop-backup-files); the receipts (storage:<path>) are copied there
 *    too, with a SHA-256 fingerprint of every file. A restore checks the fingerprints and puts the files back.
 *  - A snapshot carried no proof of its content. Now it has a manifest (counts, sums, files, SHA-256 of the data) that
 *    is verified before anything is restored; a snapshot that does not match is refused.
 *  - A snapshot is called "complete" only when nothing was left out and every file was copied (manifest.complete).
 *
 * Pure code: no DOM, no globals. The Supabase client and the data are passed in.
 */
(function(W){
  var WP = W.WP = W.WP || {};
  var SKIP={companies:1, audit:1};
  var INLINE_MAX=24000;                       // longer picture data is stored as a file of its own
  var BUCKET_RECEIPTS='workshop-receipts', BUCKET_BACKUP='workshop-backup-files';

  function clone(x){ return JSON.parse(JSON.stringify(x)); }
  function r2(n){ return Math.round((Number(n)||0)*100+Number.EPSILON)/100; }
  function canonical(v){
    if(v===null || typeof v!=='object') return JSON.stringify(v===undefined?null:v);
    if(Array.isArray(v)) return '['+v.map(canonical).join(',')+']';
    return '{'+Object.keys(v).sort().map(function(k){ return JSON.stringify(k)+':'+canonical(v[k]); }).join(',')+'}';
  }
  async function sha256(input){
    var data = typeof input==='string' ? new TextEncoder().encode(input) : input;
    var buf = await W.crypto.subtle.digest('SHA-256', data);
    return Array.prototype.map.call(new Uint8Array(buf), function(b){ return ('0'+b.toString(16)).slice(-2); }).join('');
  }
  function isIssued(inv){ return !!inv && !!inv.number && inv.lifecycle!=='draft' && inv.lifecycle!=='void'; }

  function counts(pack){ var c={}; Object.keys(pack||{}).forEach(function(k){ if(Array.isArray(pack[k])) c[k]=pack[k].length; }); return c; }
  function sums(pack){
    var inv=(pack.invoices||[]).filter(isIssued), cb=pack.cashBook||null;
    return { issuedInvoices:inv.length, invoiceTotal:r2(inv.reduce(function(s,x){ return s+Number(x.total||0); },0)),
             cashEntries:cb&&cb.entries?cb.entries.length:0, cashBalance:cb&&cb.entries?r2(cb.entries.reduce(function(s,e){ return s+Number(e.amount||0); },0)):0 };
  }
  // Every "storage:<path>" reference anywhere in the pack.
  function fileRefs(pack){
    var out={};
    (function walk(v){
      if(typeof v==='string'){ if(/^storage:[A-Za-z0-9_-]+\/(einkauf|ausgaben)\/[A-Za-z0-9._-]+$/.test(v)) out[v]=true; }
      else if(Array.isArray(v)) v.forEach(walk);
      else if(v && typeof v==='object') Object.keys(v).forEach(function(k){ walk(v[k]); });
    })(pack);
    return Object.keys(out).sort();
  }

  // The snapshot of one workshop. Big pictures are taken out and returned as `blobs` (to be stored as files).
  function build(db, cid, nowIso){
    var co=(db.companies||[]).find(function(c){ return c.id===cid; })||{};
    var pack={company:clone(co), exportedAt:nowIso||new Date().toISOString()};
    Object.keys(db).forEach(function(k){
      if(SKIP[k] || !Array.isArray(db[k])) return;
      var rows=db[k].filter(function(r){ return r && r.companyId===cid; });
      if(rows.length) pack[k]=clone(rows);
    });
    if(db.cashBooks && db.cashBooks[cid]) pack.cashBook=clone(db.cashBooks[cid]);
    var blobs=[], omitted=[];
    function take(list, row, field, text, idx){
      var path=cid+'/inline/'+list+'-'+String(row.id||row.cloudId||'x').replace(/[^A-Za-z0-9._-]/g,'_')+'-'+field+(idx===undefined?'':'-'+idx)+'.txt';
      blobs.push({path:path, text:text}); omitted.push({list:list, id:row.id, field:field, index:idx, path:path, bytes:text.length});
    }
    (pack.vehicles||[]).forEach(function(v){ if((v.photo||'').length>INLINE_MAX){ take('vehicles', v, 'photo', v.photo); v.photo=''; } });
    (pack.repairs||[]).forEach(function(r){ (r.photos||[]).forEach(function(p,i){ if(p && p.url && String(p.url).length>INLINE_MAX){ take('repairs', r, 'photos', String(p.url), i); p.url=''; } }); });
    pack.manifest={version:2, counts:counts(pack), sums:sums(pack), omitted:omitted, files:fileRefs(pack).map(function(ref){ return {ref:ref}; }), failed:[], filesCopied:false, complete:false, sha256:''};
    return {pack:pack, blobs:blobs};
  }
  // New manifests seal the copy results too. Keep the original digest for existing snapshots.
  function fingerprint(pack){
    var body=clone(pack), m=body.manifest;
    m.sha256='';
    if(!Array.isArray(m.failed)){
      m.complete=null; m.filesCopied=null;
      m.files=(m.files||[]).map(function(f){ return {ref:f.ref}; });
      (m.omitted||[]).forEach(function(o){ delete o.sha256; });
    }
    return sha256(canonical(body));
  }
  async function seal(pack){
    var m=pack.manifest;
    m.complete=m.filesCopied===true && m.failed?.length===0 &&
      m.omitted.concat(m.files).every(f=>!!f.sha256);
    m.sha256=await fingerprint(pack);
    return pack;
  }
  // Is the snapshot what it says it is? (Old snapshots without a manifest are reported as legacy.)
  async function verify(pack){
    var problems=[];
    if(!pack || typeof pack!=='object') return {ok:false, legacy:false, problems:['no data']};
    var m=pack.manifest; if(!m) return {ok:true, legacy:true, problems:[]};
    var c=counts(pack), s=sums(pack);
    Object.keys(m.counts||{}).forEach(function(k){ if(c[k]!==m.counts[k]) problems.push('count of '+k+': '+c[k]+' instead of '+m.counts[k]); });
    Object.keys(c).forEach(function(k){ if(!(k in (m.counts||{}))) problems.push('unexpected list '+k); });
    ['issuedInvoices','invoiceTotal','cashEntries','cashBalance'].forEach(function(k){ if(s[k]!==m.sums[k]) problems.push('sum '+k+': '+s[k]+' instead of '+m.sums[k]); });
    if(await fingerprint(pack)!==m.sha256) problems.push('fingerprint of the data does not match');
    return {ok:problems.length===0, legacy:false, problems:problems};
  }

  /* ---- files ---- */
  // Copies every picture taken out of the pack and every receipt into the backup bucket (never overwrites).
  async function backupFiles(sb, cid, built){
    var m=built.pack.manifest;
    m.complete=false; m.filesCopied=false; m.failed=[]; m.sha256='';
    m.omitted.concat(m.files).forEach(f=>{ delete f.sha256; });
    async function copy(item,path,bytes,type,hash){
      if(!path.startsWith(cid+'/')) throw new Error('workshop');
      const bucket=sb.storage.from(BUCKET_BACKUP);
      const up=await bucket.upload(path,bytes,{contentType:type,upsert:false});
      if(up.error && !/exists|duplicate|already/i.test(up.error.message||up.error.error||'')) throw new Error('upload');
      // Upload conflicts are only a success when the stored content matches this run.
      const stored=await bucket.download(path);
      if(stored.error || !stored.data) throw new Error('readback');
      if(await sha256(new Uint8Array(await stored.data.arrayBuffer()))!==hash) throw new Error('hash');
      item.bytes=bytes.length; item.sha256=hash;
    }
    for(const [i,o] of m.omitted.entries()){
      try{
        const blob=built.blobs[i];
        if(!blob || blob.path!==o.path || !blob.text) throw new Error('missing');
        const bytes=new TextEncoder().encode(blob.text), hash=await sha256(bytes);
        // A changed photo gets its own immutable object; old snapshots keep their original path.
        blob.path=o.path=cid+'/inline/'+hash+'.txt';
        await copy(o,o.path,bytes,'text/plain',hash);
      }catch(e){ m.failed.push({path:o.path,kind:'picture'}); }
    }
    const originals=[...(built.pack.purchases||[]),...(built.pack.expenses||[])].map(r=>r.original).filter(Boolean);
    const expected=new Map();
    for(const original of originals){
      const ref=original.ref;
      if(!m.files.some(f=>f.ref===ref) || !original.sha256 || (expected.has(ref) && expected.get(ref)!==original.sha256))
        m.failed.push({path:ref,kind:'original'});
      expected.set(ref,original.sha256);
    }
    for(const f of m.files){
      const path=f.ref.slice(8);
      delete f.bytes;
      try{
        if(!path.startsWith(cid+'/')) throw new Error('workshop');
        const dl=await sb.storage.from(BUCKET_RECEIPTS).download(path);
        if(dl.error || !dl.data) throw new Error('download');
        const bytes=new Uint8Array(await dl.data.arrayBuffer());
        const hash=await sha256(bytes);
        if(expected.has(f.ref) && expected.get(f.ref)!==hash) throw Error('original hash');
        await copy(f,path,bytes,dl.data.type||'application/octet-stream',hash);
      }catch(e){ m.failed.push({path,kind:'receipt'}); }
    }
    m.filesCopied=m.failed.length===0;
    if(!m.filesCopied) WP.Diagnostics?.record('backup','workshop_backups',null,cid);
    return m.filesCopied;
  }
  // Puts the pictures back into the rows and the missing / damaged receipts back into the receipts bucket.
  async function restoreFiles(sb, pack){
    var m=pack.manifest, problems=[]; if(!m) return {ok:true, problems:[]};
    for(var i=0;i<(m.omitted||[]).length;i++){
      var o=m.omitted[i];
      try{
        if(m.failed && !o.sha256) throw new Error('not backed up');
        var dl=await sb.storage.from(BUCKET_BACKUP).download(o.path); if(dl.error||!dl.data) throw new Error('missing');
        var buf=new Uint8Array(await dl.data.arrayBuffer());
        if(o.sha256 && await sha256(buf)!==o.sha256) throw new Error('fingerprint');
        var text=new TextDecoder().decode(buf), row=(pack[o.list]||[]).find(function(r){ return r.id===o.id; });
        if(row){ if(o.field==='photo') row.photo=text; else if(o.field==='photos' && row.photos && row.photos[o.index]) row.photos[o.index].url=text; }
      }catch(e){ problems.push('picture '+o.path+': '+e.message); }
    }
    const originals=new Map([...(pack.purchases||[]),...(pack.expenses||[])].filter(r=>r.original).map(r=>[r.original.ref,r.original.sha256]));
    for(var j=0;j<(m.files||[]).length;j++){
      var f=m.files[j], path=f.ref.slice(8);
      try{
        const immutable=originals.has(f.ref) || /\/[^/]*original-[a-f0-9]+\.(xml|pdf)$/i.test(path);
        if(originals.has(f.ref) && (!f.sha256 || originals.get(f.ref)!==f.sha256)) throw Error('original fingerprint');
        if(m.failed && !f.sha256) throw new Error('not backed up');
        var have=await sb.storage.from(BUCKET_RECEIPTS).download(path), same=false;
        if(have && !have.error && have.data){ var hb=new Uint8Array(await have.data.arrayBuffer()); same=!!f.sha256 && (await sha256(hb))===f.sha256; }
        if(same) continue;
        if(immutable && have?.data) throw Error('original fingerprint conflict');
        var src=await sb.storage.from(BUCKET_BACKUP).download(path); if(src.error||!src.data) throw new Error('missing in backup');
        var sb2=new Uint8Array(await src.data.arrayBuffer());
        if(f.sha256 && await sha256(sb2)!==f.sha256) throw new Error('fingerprint');
        var up=await sb.storage.from(BUCKET_RECEIPTS).upload(path, sb2, {contentType:src.data.type||'application/octet-stream', upsert:!immutable});
        if(up.error) throw new Error(up.error.message);
      }catch(e){ problems.push('file '+path+': '+e.message); }
    }
    return {ok:problems.length===0, problems:problems};
  }

  /* ---- restore ---- */
  // Puts a snapshot back into `store` (the data of this device). Returns what was kept and what was removed.
  // - rows of the snapshot become the newest version (so the next sync pushes them to the cloud),
  // - rows that are not in the snapshot are removed, EXCEPT issued invoices, the archive of issued invoices and the cash
  //   book (legal retention); the removed rows with a cloud id go into the guard so the sync does not bring them back.
  function apply(store, cid, pack, nowIso){
    var now=nowIso||new Date().toISOString(), removed={}, kept={invoices:0, archive:0};
    var inPack={}, prior=[];                                                     // prior: this device's version of invoices the snapshot also holds
    Object.keys(pack||{}).forEach(function(k){ if(!SKIP[k] && Array.isArray(pack[k])) inPack[k]=pack[k].filter(function(r){ return r && r.companyId===cid; }); });
    function same(a,b){
      return a.companyId===cid && b.companyId===cid && ((a.id && a.id===b.id) || (a.cloudId && a.cloudId===b.cloudId));
    }
    Object.keys(store).forEach(function(k){
      if(SKIP[k] || !Array.isArray(store[k])) return;
      var snap=inPack[k]||[], keepRows=[], gone=[];
      store[k].forEach(function(r){
        if(!(r && r.companyId===cid)){ keepRows.push(r); return; }
        // An older snapshot must not undo attachment, review or void decisions.
        if(k==='purchases' && r.original){ keepRows.push(r); return; }
        var inSnap=snap.some(function(s){ return same(s,r); });
        if(inSnap){ if(k==='invoices') prior.push(r); return; }                  // replaced by the snapshot's version below
        if((k==='invoices' && isIssued(r)) || (k==='archive' && r.locked)){ keepRows.push(r); kept[k]++; return; }
        if(r.cloudId) gone.push(String(r.cloudId));
        // dropped
      });
      if(gone.length) removed[k]=gone;
      store[k]=keepRows;
    });
    Object.keys(inPack).forEach(function(k){
      if(!Array.isArray(store[k])) store[k]=[];
      inPack[k].forEach(function(r){
        var c=clone(r); c.updatedAt=now; delete c.syncError; delete c.syncPending; delete c.deleteRejected;
        var i=store[k].findIndex(function(x){ return x && same(x,c); });
        if(k==='purchases' && i>=0 && store[k][i].original) return;
        var cur=k==='invoices' ? prior.filter(function(x){ return same(x,c); })[0] : null;
        if(cur){
          // An issue or a cancellation that happened after the snapshot is never taken back (review 12.12.2026, P0-07).
          if(isIssued(cur) && !isIssued(c)){ store[k].push(cur); kept.invoices++; return; }
          if(cur.issuedXml) c.issuedXml=clone(cur.issuedXml);
          var newer=(Date.parse(cur.updatedAt)||0)>=(Date.parse(r.updatedAt)||0);
          ['replacedBy','replacedById','replaces','replacesNumber'].forEach(function(f){
            if(cur[f] && (newer || !c[f])) c[f]=cur[f];
          });
          if(cur.status==='storno' && (c.status!=='storno' || newer)){
            ['status','stornoAt','stornoBy','stornoById','stornoRequest'].forEach(function(f){ if(cur[f]!==undefined) c[f]=cur[f]; });
            kept.invoices++;
          }
          if(WP.Payments && (Array.isArray(cur.payments) || Array.isArray(c.payments))){
            if(cur.paymentLedger){
              c.paymentLedger=true;
              c.payments=WP.Payments.history(cur);
              c.paymentReview=cur.paymentReview;
            }else c.payments=WP.Payments.combine(WP.Payments.history(c),WP.Payments.history(cur));
            WP.Payments.apply(c);
          }
        }
        if(i>=0) store[k][i]=c; else store[k].push(c);
      });
    });
    if(pack && pack.cashBook && Array.isArray(pack.cashBook.entries)){
      store.cashBooks=store.cashBooks||{};
      var cur=store.cashBooks[cid];
      if(!cur || (!cur.server && (!(cur.entries||[]).length || (cur.entries||[]).length<pack.cashBook.entries.length))) store.cashBooks[cid]=clone(pack.cashBook);   // never goes back to fewer entries
    }
    var co=(store.companies||[]).find(function(c){ return c.id===cid; });
    if(co && pack && pack.company && pack.company.profile) co.profile=Object.assign({}, pack.company.profile, {_updatedAt:now});
    store.settings=store.settings||{}; store.settings.restoreGuard=store.settings.restoreGuard||{};
    var g=store.settings.restoreGuard[cid]||{at:'', ids:{}}; g.at=now;
    Object.keys(removed).forEach(function(k){ g.ids[k]=(g.ids[k]||[]).concat(removed[k]); });
    // A snapshot supersedes older restore exclusions and queued deletes for its own rows.
    g.restored={};
    Object.keys(inPack).forEach(function(k){
      var ids=new Set(inPack[k].filter(function(r){ return r.cloudId; }).map(function(r){ return String(r.cloudId); }));
      if(!ids.size) return;
      g.restored[k]=Array.from(ids);
      if(g.ids[k]) g.ids[k]=g.ids[k].filter(function(id){ return !ids.has(id); });
      var queued=store.settings.cloudDeletes && store.settings.cloudDeletes[cid];
      if(queued && queued[k]) queued[k]=queued[k].filter(function(id){ return !ids.has(id); });
      var copies=store.settings.cloudDeleteRows && store.settings.cloudDeleteRows[cid];
      if(copies && copies[k]) ids.forEach(function(id){ delete copies[k][id]; });
    });
    store.settings.restoreGuard[cid]=g;
    return {removed:removed, kept:kept};
  }
  // Cloud rows that a restore removed stay away unless somebody changed them after the restore.
  function guardFilter(store, cid, key, rows){
    var g=store && store.settings && store.settings.restoreGuard && store.settings.restoreGuard[cid];
    if(!g || !g.ids || !g.ids[key] || !g.ids[key].length) return rows;
    var ids={}; g.ids[key].forEach(function(x){ ids[x]=true; });
    return (rows||[]).filter(function(r){ return !(r && r.cloudId && ids[String(r.cloudId)] && String(r.updatedAt||'')<=g.at); });
  }

  WP.Backup={canonical:canonical, sha256:sha256, build:build, seal:seal, verify:verify, backupFiles:backupFiles, restoreFiles:restoreFiles, apply:apply, guardFilter:guardFilter, fileRefs:fileRefs, counts:counts, sums:sums, BUCKET_BACKUP:BUCKET_BACKUP};
})(typeof window!=='undefined' ? window : this);
