/* Cash book with a connector for a certified TSE (added 2026-11-29).
 *
 * Owner's decision: cash handling is built now; the TSE subscription starts
 * with the first paying workshop. Until a TSE provider is connected this
 * module records NOTHING: recording cash without a TSE is exactly what the
 * law forbids, so "no provider" means "locked", never "record unsigned".
 *
 * Rules built in:
 *  - every cash movement is one entry with a gapless running number;
 *  - an entry is never changed or removed; a mistake is undone by a
 *    counter-entry that names the entry it reverses;
 *  - every entry carries the TSE data returned by the provider;
 *  - the day is closed with a closing report (opening balance, movements,
 *    expected cash, counted cash, difference); closed entries stay closed.
 *
 * Pure code (no DOM, no globals, no storage): the app decides where the
 * book is stored. Nothing here is wired into the invoice screens yet.
 */
(function(W){
  var WP = W.WP = W.WP || {};

  var TYPES = { opening:+1, sale:+1, deposit:+1, refund:-1, withdrawal:-1 };
  var NEEDS_NOTE = { deposit:true, withdrawal:true, opening:true };
  var TSE_FIELDS = ['serial','counter','signature','start','finish','txNumber'];

  function r2(n){ return Math.round((Number(n)||0)*100+Number.EPSILON)/100; }
  function err(code, msg){ var e=new Error(msg||code); e.code=code; return e; }

  function newBook(companyId){ return { companyId:String(companyId||''), entries:[], closings:[] }; }
  function lastSeq(book){ var e=book.entries; return e.length ? e[e.length-1].seq : 0; }
  function closedUpTo(book){ var c=book.closings; return c.length ? c[c.length-1].toSeq : 0; }

  // Is cash recording possible right now? {enabled, reason}
  function status(settings, provider){
    if(!settings || settings.cashMode!=='tse') return {enabled:false, reason:'cash_off'};
    if(!provider || typeof provider.sign!=='function') return {enabled:false, reason:'tse_missing'};
    return {enabled:true, reason:''};
  }

  // The entry as it will be signed. Throws on anything that must not enter the book.
  function buildEntry(book, d){
    d=d||{};
    if(!Object.prototype.hasOwnProperty.call(TYPES, d.type)) throw err('TYPE','Unbekannte Buchungsart');
    var amount=r2(d.amount);
    if(!(amount>0)) throw err('AMOUNT','Betrag muss größer als 0 sein');
    var note=String(d.note||'').trim();
    if(NEEDS_NOTE[d.type] && !note) throw err('NOTE','Buchungstext fehlt');
    if(d.type==='opening' && book.entries.length) throw err('OPENING','Anfangsbestand nur als erste Buchung');
    var at=String(d.at||''); if(!/^\d{4}-\d{2}-\d{2}T/.test(at)) throw err('TIME','Zeitpunkt fehlt');
    var prev=book.entries[book.entries.length-1];
    if(prev && at<prev.at) throw err('ORDER','Zeitpunkt liegt vor der letzten Buchung');
    return { seq:lastSeq(book)+1, companyId:book.companyId, type:d.type, amount:r2(TYPES[d.type]*amount), at:at,
             invoiceId:String(d.invoiceId||''), invoiceNumber:String(d.invoiceNumber||''), note:note,
             user:String(d.user||''), reverses:d.reverses||0 };
  }

  // Signs the entry with the TSE and appends it. Rejects without a provider
  // or when the provider's answer is incomplete; then nothing is appended.
  function record(book, d, provider){
    return Promise.resolve().then(function(){
      if(!provider || typeof provider.sign!=='function') throw err('TSE_REQUIRED','Keine TSE verbunden: Barbuchung nicht möglich');
      var entry=buildEntry(book, d);
      return Promise.resolve(provider.sign({seq:entry.seq, type:entry.type, amount:entry.amount, at:entry.at, invoiceNumber:entry.invoiceNumber})).then(function(tse){
        var missing=TSE_FIELDS.filter(function(k){ return !tse || tse[k]===undefined || tse[k]===null || tse[k]===''; });
        if(missing.length) throw err('TSE_INCOMPLETE','TSE-Antwort unvollständig: '+missing.join(', '));
        if(lastSeq(book)+1!==entry.seq) throw err('RACE','Kassenbuch wurde zwischenzeitlich geändert');
        entry.tse={}; TSE_FIELDS.forEach(function(k){ entry.tse[k]=String(tse[k]); });
        entry.tse.provider=String(provider.name||'');
        book.entries.push(Object.freeze(entry));
        return entry;
      });
    });
  }

  // Data for the entry that undoes one entry (to be passed to record()).
  function counterEntryData(book, seq, at, user){
    var e=book.entries.filter(function(x){ return x.seq===seq; })[0];
    if(!e) throw err('MISSING','Buchung nicht gefunden');
    if(e.reverses) throw err('REVERSAL','Eine Gegenbuchung wird nicht storniert');
    if(book.entries.some(function(x){ return x.reverses===seq; })) throw err('TWICE','Buchung ist bereits storniert');
    var type = e.amount>0 ? (e.type==='sale'?'refund':'withdrawal') : (e.type==='refund'?'sale':'deposit');
    return { type:type, amount:Math.abs(e.amount), at:at, user:user, reverses:seq, invoiceId:e.invoiceId, invoiceNumber:e.invoiceNumber,
             note:'Storno der Buchung Nr. '+seq };
  }

  function balance(book, uptoSeq){
    return r2(book.entries.reduce(function(s,e){ return (uptoSeq===undefined || e.seq<=uptoSeq) ? s+e.amount : s; },0));
  }

  // Daily closing over all entries since the previous closing.
  function buildClosing(book, d){
    d=d||{};
    var from=closedUpTo(book)+1, to=lastSeq(book);
    if(to<from) throw err('EMPTY','Keine Buchungen seit dem letzten Abschluss');
    var counted=Number(d.counted);
    if(!isFinite(counted) || counted<0) throw err('COUNT','Gezählter Bestand fehlt');
    var at=String(d.at||''); if(!/^\d{4}-\d{2}-\d{2}T/.test(at)) throw err('TIME','Zeitpunkt fehlt');
    var sums={opening:0,sale:0,deposit:0,refund:0,withdrawal:0}, n=0;
    book.entries.forEach(function(e){ if(e.seq>=from && e.seq<=to){ sums[e.type]=r2(sums[e.type]+e.amount); n++; } });
    var openingBalance=balance(book, from-1), expected=balance(book, to);
    var closing={ number:book.closings.length+1, companyId:book.companyId, at:at, user:String(d.user||''), fromSeq:from, toSeq:to, entries:n,
                  openingBalance:openingBalance, sums:sums, expected:expected, counted:r2(counted), difference:r2(counted-expected) };
    book.closings.push(Object.freeze(closing));
    return closing;
  }

  // The instant (UTC, ISO) of HH:00 local time in `timeZone` on the local day of `iso`.
  function localCutoff(iso, hour, timeZone){
    var fmt=new Intl.DateTimeFormat('en-CA',{timeZone:timeZone, year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', hourCycle:'h23'});
    function parts(d){ var o={}; fmt.formatToParts(d).forEach(function(p){ o[p.type]=p.value; }); return o; }
    var p=parts(new Date(iso)), day=p.year+'-'+p.month+'-'+p.day;
    // Local time is UTC+0 ... UTC+14 or behind; try the offsets until the wall clock matches.
    for(var off=-14; off<=14; off++){
      var cand=new Date(Date.parse(day+'T'+String(hour).padStart(2,'0')+':00:00.000Z')-off*3600000), q=parts(cand);
      if(q.year+'-'+q.month+'-'+q.day===day && Number(q.hour)===hour) return cand.toISOString();
    }
    return new Date(Date.parse(day+'T'+String(hour).padStart(2,'0')+':00:00.000Z')).toISOString();
  }

  // Automatic closing (owner, 29.11.2026): the book of every workshop is closed at 23:00 local
  // time. A browser app only runs while it is open, so the closing is made at 23:00 when the
  // app is open, and otherwise at the next start -- dated 23:00 of that day and covering only
  // the entries made before it. Needs no internet. Nobody counted the cash, so `counted` and
  // `difference` stay empty and the closing is marked as automatic.
  function autoClose(book, nowIso, opts){
    opts=opts||{};
    var hour=opts.hour===undefined?23:Number(opts.hour), tz=opts.timeZone||'Europe/Berlin', made=[], guard=0;
    while(guard++<400){
      var from=closedUpTo(book)+1, first=book.entries[from-1];
      if(!first) break;
      var cutoff=localCutoff(first.at, hour, tz);
      if(first.at>=cutoff) cutoff=localCutoff(new Date(Date.parse(cutoff)+3*3600000).toISOString(), hour, tz);   // entry after 23:00 belongs to the next day
      if(cutoff>nowIso) break;
      var to=from-1;
      book.entries.forEach(function(e){ if(e.seq>=from && e.at<cutoff) to=e.seq; });
      if(to<from) break;
      var sums={opening:0,sale:0,deposit:0,refund:0,withdrawal:0}, n=0;
      book.entries.forEach(function(e){ if(e.seq>=from && e.seq<=to){ sums[e.type]=r2(sums[e.type]+e.amount); n++; } });
      var closing={ number:book.closings.length+1, companyId:book.companyId, at:cutoff, user:'', auto:true, fromSeq:from, toSeq:to, entries:n,
                    openingBalance:balance(book, from-1), sums:sums, expected:balance(book, to), counted:null, difference:null };
      book.closings.push(Object.freeze(closing));
      made.push(closing);
    }
    return made;
  }

  // Problems in a stored book ([] = consistent). Run after loading from storage.
  function verify(book){
    var p=[], prevAt='';
    (book.entries||[]).forEach(function(e,i){
      if(e.seq!==i+1) p.push('Lücke oder doppelte Nummer bei Position '+(i+1)+' (Nr. '+e.seq+')');
      if(!Object.prototype.hasOwnProperty.call(TYPES,e.type) || !(Math.abs(e.amount)>0) || (TYPES[e.type]>0)!==(e.amount>0)) p.push('Buchung Nr. '+e.seq+': Art und Betrag passen nicht');
      if(!e.tse || TSE_FIELDS.some(function(k){ return !e.tse[k]; })) p.push('Buchung Nr. '+e.seq+': TSE-Daten fehlen');
      if(e.at<prevAt) p.push('Buchung Nr. '+e.seq+': Zeitpunkt vor der vorherigen Buchung');
      prevAt=e.at;
      if(e.reverses && !(e.reverses<e.seq)) p.push('Buchung Nr. '+e.seq+': Gegenbuchung ohne gültigen Bezug');
    });
    var next=1;
    (book.closings||[]).forEach(function(c,i){
      if(c.number!==i+1) p.push('Abschluss Nr. '+c.number+': Nummer nicht fortlaufend');
      if(c.fromSeq!==next || c.toSeq<c.fromSeq || c.toSeq>(book.entries||[]).length) p.push('Abschluss Nr. '+c.number+': Bereich der Buchungen stimmt nicht');
      else if(r2(c.expected)!==balance(book, c.toSeq)) p.push('Abschluss Nr. '+c.number+': Bestand weicht von den Buchungen ab');
      next=c.toSeq+1;
    });
    return p;
  }

  // The TSE lines that have to stand on the receipt of a cash entry.
  function receiptLines(e){
    if(!e || !e.tse) return [];
    return ['Beleg-Nr.: '+e.seq, 'TSE-Seriennummer: '+e.tse.serial, 'TSE-Transaktion: '+e.tse.txNumber, 'Signaturzähler: '+e.tse.counter,
            'Start: '+e.tse.start, 'Ende: '+e.tse.finish, 'Signatur: '+e.tse.signature];
  }

  WP.Cash={ TYPES:Object.keys(TYPES), newBook:newBook, status:status, buildEntry:buildEntry, record:record, counterEntryData:counterEntryData,
            balance:balance, buildClosing:buildClosing, autoClose:autoClose, localCutoff:localCutoff, verify:verify, receiptLines:receiptLines, closedUpTo:closedUpTo, lastSeq:lastSeq };

  /* ---------------- glue to the app (browser only) ---------------- */
  if(typeof document==='undefined') return;
  var C=WP.Cash;

  W.cashBook=function(){
    try{
      var cid=session && session.company && session.company.id; if(!cid) return null;
      db.cashBooks=db.cashBooks||{};
      var b=db.cashBooks[cid]; if(!b) b=db.cashBooks[cid]=C.newBook(cid);
      b.sync=b.sync||{entries:0, closings:0};
      return b;
    }catch(e){ return null; }
  };
  // A TSE adapter registers itself as WP.CashTse = {name, sign(entry) -> Promise<tse data>}.
  W.cashStatus=function(){ return C.status(typeof workshop==='function'?workshop():{}, WP.CashTse||null); };

  function entryRow(e){ return {company_id:e.companyId, seq:e.seq, type:e.type, amount:e.amount, at:e.at, invoice_id:e.invoiceId||'', invoice_number:e.invoiceNumber||'', note:e.note||'', user_name:e.user||'', reverses:e.reverses||0, tse:e.tse}; }
  function closingRow(c){ return {company_id:c.companyId, number:c.number, at:c.at, user_name:c.user||'', from_seq:c.fromSeq, to_seq:c.toSeq, report:c}; }
  // Sends what the server does not have yet. Insert only; a row that is already there counts as sent.
  W.cashPushCloud=async function(){
    var sb=W.supabaseClient, b=W.cashBook();
    if(!sb || !b || (typeof navigator!=='undefined' && navigator.onLine===false)) return false;
    try{
      for(var i=b.sync.entries; i<b.entries.length; i++){
        var r=await sb.from('cash_entries').insert(entryRow(b.entries[i]));
        if(r.error && r.error.code!=='23505') return false;
        b.sync.entries=i+1;
      }
      for(var j=b.sync.closings; j<b.closings.length; j++){
        var r2=await sb.from('cash_closings').insert(closingRow(b.closings[j]));
        if(r2.error && r2.error.code!=='23505') return false;
        b.sync.closings=j+1;
      }
      save(); return true;
    }catch(e){ return false; }
  };
  // Takes over what another device recorded. Never overwrites a local entry.
  W.cashPullCloud=async function(){
    var sb=W.supabaseClient, b=W.cashBook();
    if(!sb || !b || (typeof navigator!=='undefined' && navigator.onLine===false)) return false;
    try{
      var er=await sb.from('cash_entries').select('*').eq('company_id', b.companyId).gt('seq', b.sync.entries).order('seq',{ascending:true});
      if(er.error) return false;
      (er.data||[]).forEach(function(r){
        if(r.seq===b.entries.length+1) b.entries.push({seq:r.seq, companyId:r.company_id, type:r.type, amount:Number(r.amount), at:new Date(r.at).toISOString(), invoiceId:r.invoice_id||'', invoiceNumber:r.invoice_number||'', note:r.note||'', user:r.user_name||'', reverses:r.reverses||0, tse:r.tse});
        else if(r.seq<=b.entries.length && r.seq>b.sync.entries) b.conflict=true;      // two devices used the same number
        if(r.seq<=b.entries.length && !b.conflict) b.sync.entries=Math.max(b.sync.entries, r.seq);
      });
      var cr=await sb.from('cash_closings').select('*').eq('company_id', b.companyId).gt('number', b.sync.closings).order('number',{ascending:true});
      if(cr.error) return false;
      (cr.data||[]).forEach(function(r){
        if(r.number===b.closings.length+1 && r.report) b.closings.push(r.report);
        if(r.number<=b.closings.length) b.sync.closings=Math.max(b.sync.closings, r.number);
      });
      save(); return true;
    }catch(e){ return false; }
  };

  // 23:00 closing: checked every minute while the app is open and once at start.
  W.cashAutoClose=function(){
    var b=W.cashBook(); if(!b || !b.entries.length) return [];
    var tz=(typeof workshop==='function' && workshop().cashTimeZone) || 'Europe/Berlin';
    var made=[]; try{ made=C.autoClose(b, new Date().toISOString(), {timeZone:tz}); }catch(e){ made=[]; }
    if(made.length){
      save(true);
      if(typeof audit==='function') audit('cash.autoclose', made.map(function(c){ return c.number; }).join(', '));
      W.cashPushCloud();
      if(typeof session!=='undefined' && session && session.page==='cashbook' && typeof render==='function') render();
    }
    return made;
  };
  setInterval(function(){ try{ W.cashAutoClose(); }catch(e){} }, 60000);
  setTimeout(function(){ try{ W.cashPullCloud().then(function(){ W.cashAutoClose(); W.cashPushCloud(); }); }catch(e){} }, 8000);
  W.addEventListener('online', function(){ try{ W.cashPullCloud().then(function(){ W.cashPushCloud(); }); }catch(e){} });

  /* ---- page "Kassenbuch" ---- */
  var TYPE_DE={opening:'Anfangsbestand', sale:'Barverkauf', deposit:'Einlage', refund:'Erstattung', withdrawal:'Entnahme'};
  function eur(n){ return (typeof money==='function') ? money(n) : Number(n).toFixed(2)+' €'; }
  function when(iso){ try{ return new Date(iso).toLocaleString('de-DE',{dateStyle:'short', timeStyle:'short'}); }catch(e){ return iso; } }
  function cashPage(){
    var b=W.cashBook(), st=W.cashStatus(), el=document.getElementById('content'); if(!el) return;
    if(!b){ el.innerHTML=head('Kassenbuch'); return; }
    var open=b.entries.length-C.closedUpTo(b), problems=C.verify(b);
    var lock = st.enabled ? '' : '<div class="card" style="border-left:4px solid #c62828;padding:12px;margin:0 0 12px"><b>Bargeld ist gesperrt.</b> '+
      (st.reason==='tse_missing' ? 'Es ist keine zertifizierte TSE verbunden. Ohne TSE wird keine Barbuchung angenommen.' : 'Das Kassenbuch ist für diese Werkstatt nicht eingeschaltet.')+'</div>';
    var warn = (problems.length||b.conflict) ? '<div class="card" style="border-left:4px solid #c62828;padding:12px;margin:0 0 12px"><b>Prüfung des Kassenbuchs:</b><br>'+
      problems.concat(b.conflict?['Zwei Geräte haben dieselbe Buchungsnummer verwendet.']:[]).map(esc).join('<br>')+'</div>' : '';
    var entries=b.entries.slice(-200).reverse().map(function(e){
      return [String(e.seq), esc(when(e.at)), esc(TYPE_DE[e.type]||e.type)+(e.reverses?' (Storno von Nr. '+e.reverses+')':''), eur(e.amount), esc(e.invoiceNumber||e.note||''), esc(e.user||''), esc((e.tse&&e.tse.txNumber)||'')];
    });
    var closings=b.closings.slice(-60).reverse().map(function(c){
      return [String(c.number)+(c.auto?' · automatisch':''), esc(when(c.at)), c.fromSeq+'–'+c.toSeq, eur(c.openingBalance), eur(c.expected), c.counted===null?'nicht gezählt':eur(c.counted), c.difference===null?'—':eur(c.difference)];
    });
    el.innerHTML=head('Kassenbuch', '<div class="toolbar"><input id="cashCounted" inputmode="decimal" placeholder="Gezählter Bestand in €" style="max-width:190px"><button class="btn primary" id="cashClose"'+(open>0?'':' disabled')+'>Tagesabschluss</button></div>')+
      lock+warn+
      '<div class="card" style="padding:12px;margin:0 0 12px">Kassenbestand laut Buch: <b>'+eur(C.balance(b))+'</b> · offene Buchungen seit dem letzten Abschluss: <b>'+open+'</b> · Der Abschluss erfolgt täglich um 23:00 Uhr automatisch (ohne gezählten Bestand), auch ohne Internet, sobald die App geöffnet ist.</div>'+
      '<h3>Tagesabschlüsse</h3>'+table(['Nr.','Zeitpunkt','Buchungen','Anfangsbestand','Soll','Gezählt','Differenz'], closings)+
      '<h3>Buchungen</h3>'+table(['Nr.','Zeitpunkt','Art','Betrag','Beleg / Text','Benutzer','TSE-Transaktion'], entries);
    var btn=document.getElementById('cashClose');
    if(btn) btn.onclick=function(){
      var v=Number(String(document.getElementById('cashCounted').value||'').replace(/\./g,'').replace(',','.'));
      try{
        var c=C.buildClosing(b, {counted:v, at:new Date().toISOString(), user:(session.user&&session.user.name)||''});
        save(true); if(typeof audit==='function') audit('cash.close', String(c.number)); W.cashPushCloud(); cashPage();
        if(typeof toast==='function') toast('Tagesabschluss Nr. '+c.number+' · Differenz '+eur(c.difference));
      }catch(e){ if(typeof toast==='function') toast(e.message||'Abschluss nicht möglich'); }
    };
  }
  WP.pages=WP.pages||{}; WP.pages.cashbook=cashPage;
})(typeof window!=='undefined' ? window : this);
