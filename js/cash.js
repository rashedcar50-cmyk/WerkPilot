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

  // Reads an amount typed by a person. Returns {ok, value (euro, exact to the cent), cents, code}.
  // Accepts 12,50 / 12.50 / 1.234,56 / 1,234.56 / 1 234,56 / 12 € / Arabic-Indic digits and separators.
  // Rejects: empty, letters, negative, more than two decimals, and the ambiguous "1.250" / "1,250".
  // A written zero ("0", "0,00") is a valid amount.
  function parseAmount(input){
    function bad(code){ return {ok:false, value:null, cents:null, code:code}; }
    if(input===null || input===undefined) return bad('EMPTY');
    if(typeof input==='number'){
      if(!isFinite(input)) return bad('INVALID');
      if(input<0) return bad('NEGATIVE');
      var c=Math.round(input*100);
      if(Math.abs(c-input*100)>1e-6) return bad('DECIMALS');
      return {ok:true, value:c/100, cents:c, code:''};
    }
    var t=String(input).replace(/[\u200e\u200f\u202a-\u202e]/g,'');
    t=t.replace(/[\u0660-\u0669]/g,function(d){ return String(d.charCodeAt(0)-0x0660); })
       .replace(/[\u06f0-\u06f9]/g,function(d){ return String(d.charCodeAt(0)-0x06f0); })
       .replace(/\u066b/g,',').replace(/\u066c/g,'.');                 // Arabic decimal and thousands separators
    t=t.replace(/[\s\u00a0\u202f']/g,'').replace(/€|eur$/i,'');
    if(!t) return bad('EMPTY');
    if(t[0]==='-' || t[0]==='\u2212') return bad('NEGATIVE');
    if(!/^[0-9.,]+$/.test(t)) return bad('INVALID');
    if(!/[0-9]/.test(t) || /^[.,]|[.,]$/.test(t) || /[.,]{2}/.test(t)) return bad('INVALID');
    var dots=(t.match(/\./g)||[]).length, commas=(t.match(/,/g)||[]).length, intPart, frac='';
    if(dots && commas){
      var dec=t.lastIndexOf('.')>t.lastIndexOf(',') ? '.' : ',', grp=dec==='.' ? ',' : '.';
      if(t.split(dec).length!==2 || t.indexOf(grp)<0 || t.lastIndexOf(grp)>t.indexOf(dec)) return bad('INVALID');
      var parts=t.split(dec); intPart=parts[0]; frac=parts[1];
      if(!/^\d{1,3}(?:[.,]\d{3})+$/.test(intPart) && !/^\d{1,3}$/.test(intPart)) return bad('INVALID');
      intPart=intPart.replace(/[.,]/g,'');
    } else if(dots+commas>=1){
      var sep=dots?'.':',', n=dots||commas, pieces=t.split(sep);
      if(n>1){                                              // 1.234.567 : only thousands groups are possible
        if(!/^\d{1,3}(?:[.,]\d{3}){2,}$/.test(t)) return bad('INVALID');
        intPart=pieces.join('');
      } else {
        var after=pieces[1];
        if(after.length===3 && pieces[0].length>=1 && pieces[0].length<=3 && pieces[0]!=='0') return bad('AMBIGUOUS');   // 1.250 : thousands or decimals?
        if(after.length>2) return bad('DECIMALS');
        intPart=pieces[0]; frac=after;
      }
    } else intPart=t;
    if(!/^\d+$/.test(intPart) || intPart.length>9 || (frac && !/^\d{1,2}$/.test(frac))) return bad('INVALID');
    var cents=Number(intPart)*100+Number((frac+'00').slice(0,2));
    return {ok:true, value:cents/100, cents:cents, code:''};
  }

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
    if(book.conflict) throw err('CONFLICT','Kassenbuch gesperrt: zwei Geräte haben dieselbe Buchungsnummer verwendet. Bitte zuerst klären.');
    if(!Object.prototype.hasOwnProperty.call(TYPES, d.type)) throw err('TYPE','Unbekannte Buchungsart');
    var amount=r2(d.amount);
    if(!(amount>0)) throw err('AMOUNT','Betrag muss größer als 0 sein');
    var note=String(d.note||'').trim();
    if(NEEDS_NOTE[d.type] && !note) throw err('NOTE','Buchungstext fehlt');
    if(d.type==='opening' && book.entries.length) throw err('OPENING','Anfangsbestand nur als erste Buchung');
    if(d.type==='sale' && d.invoiceId && book.entries.some(function(x){ return x.type==='sale' && x.invoiceId===String(d.invoiceId) && !book.entries.some(function(y){ return y.reverses===x.seq; }); }))
      throw err('DUPLICATE','Für diese Rechnung ist die Barzahlung bereits gebucht');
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
    var parsed=parseAmount(d.counted);        // empty / unreadable / ambiguous never becomes 0; a written 0 is fine
    if(!parsed.ok) throw err('COUNT', parsed.code==='AMBIGUOUS' ? 'Betrag nicht eindeutig (1.250 oder 1,25?): bitte mit Komma und zwei Nachkommastellen schreiben' : 'Gezählter Bestand fehlt oder ist ungültig');
    var counted=parsed.value;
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


  /* ---------------- cloud copy (pure: the client is passed in, so it can be tested) ---------------- */
  function entryRow(e){ return {company_id:e.companyId, seq:e.seq, type:e.type, amount:e.amount, at:e.at, invoice_id:e.invoiceId||'', invoice_number:e.invoiceNumber||'', note:e.note||'', user_name:e.user||'', reverses:e.reverses||0, tse:e.tse}; }
  function closingRow(c){ return {company_id:c.companyId, number:c.number, at:c.at, user_name:c.user||'', from_seq:c.fromSeq, to_seq:c.toSeq, report:c}; }
  function entryOf(r){ return {seq:r.seq, companyId:r.company_id, type:r.type, amount:Number(r.amount), at:new Date(r.at).toISOString(), invoiceId:r.invoice_id||'', invoiceNumber:r.invoice_number||'', note:r.note||'', user:r.user_name||'', reverses:r.reverses||0, tse:r.tse}; }
  // The same movement? (number, kind, amount, time, invoice, TSE signature and transaction.)
  function sameEntry(a, b){
    if(!a || !b) return false;
    var ta=a.tse||{}, tb=b.tse||{};
    return a.seq===b.seq && a.type===b.type && r2(a.amount)===r2(b.amount) && new Date(a.at).getTime()===new Date(b.at).getTime() &&
           String(a.invoiceNumber||'')===String(b.invoiceNumber||'') && (a.reverses||0)===(b.reverses||0) &&
           String(ta.signature||'')===String(tb.signature||'') && String(ta.txNumber||'')===String(tb.txNumber||'') && String(ta.serial||'')===String(tb.serial||'');
  }
  function sameClosing(a, b){
    return !!a && !!b && a.number===b.number && a.fromSeq===b.fromSeq && a.toSeq===b.toSeq && r2(a.expected)===r2(b.expected) &&
           new Date(a.at).getTime()===new Date(b.at).getTime();
  }
  function isNetwork(r){ return !r || (r.error && r.error.code!=='23505'); }

  // One run at a time per book: push, pull and the 23:00 closing may fire together (online event, timer, start).
  var chains={};
  function serial(book, fn){
    var k=book.companyId||'', prev=chains[k]||Promise.resolve();
    var next=prev.then(fn, fn); chains[k]=next.catch(function(){}); return next;
  }

  function failed(table,error,book){
    WP.Diagnostics?.record('sync',table,error,book.companyId);
    return false;
  }
  // Sends what the server does not have yet. Insert only. If the server already has this number, the stored
  // movement is compared: the same movement (a repeated send, e.g. the answer got lost) counts as sent; a
  // different movement under the same number is a conflict -- nothing is overwritten, renumbered or marked as sent.
  function pushCloud(sb, book){
    return serial(book, async function(){
      if(!sb || !book) return false;
      book.sync=book.sync||{entries:0, closings:0};
      let table='cash_entries';
      try{
        for(var i=book.sync.entries; i<book.entries.length; i++){
          var e=book.entries[i], r=await sb.from('cash_entries').insert(entryRow(e));
          if(r && r.error){
            if(r.error.code!=='23505') return failed(table,r.error,book);
            var got=await sb.from('cash_entries').select('*').eq('company_id', book.companyId).eq('seq', e.seq);
            if(!got || got.error || !got.data || !got.data.length) return failed(table,got?.error,book);       // cannot prove it: do not advance
            if(!sameEntry(e, entryOf(got.data[0]))){ book.conflict={seq:e.seq, side:'push'}; return failed(table,'constraint',book); }
          }
          book.sync.entries=i+1;
        }
        table='cash_closings';
        for(var j=book.sync.closings; j<book.closings.length; j++){
          var c=book.closings[j], r2x=await sb.from('cash_closings').insert(closingRow(c));
          if(r2x && r2x.error){
            if(r2x.error.code!=='23505') return failed(table,r2x.error,book);
            var gc=await sb.from('cash_closings').select('*').eq('company_id', book.companyId).eq('number', c.number);
            if(!gc || gc.error || !gc.data || !gc.data.length) return failed(table,gc?.error,book);
            if(!sameClosing(c, gc.data[0].report)){ book.conflict={closing:c.number, side:'push'}; return failed(table,'constraint',book); }
          }
          book.sync.closings=j+1;
        }
        return true;
      }catch(x){ return failed(table,x,book); }
    });
  }

  async function cashPages(query){
    const data=[], size=1000;
    for(let from=0;;from+=size){
      const page=await query.range(from,from+size-1);
      if(!page || page.error || !Array.isArray(page.data)) return page?.error?{error:page.error}:null;
      data.push(...page.data);
      if(page.data.length<size) return {data};
    }
  }

  // Takes over what another device recorded. Never overwrites or renumbers a local entry; a different movement
  // under a number we already hold is a conflict. The sync marker only moves over rows proven identical.
  function pullCloud(sb, book){
    return serial(book, async function(){
      if(!sb || !book) return false;
      book.sync=book.sync||{entries:0, closings:0};
      let table='cash_entries';
      try{
        var er=await cashPages(sb.from('cash_entries').select('*').eq('company_id', book.companyId).gt('seq', book.sync.entries).order('seq',{ascending:true}));
        if(!er || er.error) return failed(table,er?.error,book);
        var rows=er.data||[];
        for(var i=0;i<rows.length;i++){
          var r=entryOf(rows[i]);
          if(r.seq===book.entries.length+1){
            if(!r.tse || TSE_FIELDS.some(function(k){ return !r.tse[k]; })){ book.conflict={seq:r.seq, side:'pull'}; break; }
            book.entries.push(Object.freeze(r)); book.sync.entries=r.seq;
          } else if(r.seq<=book.entries.length){
            if(sameEntry(book.entries[r.seq-1], r)){ if(r.seq===book.sync.entries+1) book.sync.entries=r.seq; }
            else { book.conflict={seq:r.seq, side:'pull'}; break; }
          } else break;                                                                      // a gap: wait for the missing number
        }
        table='cash_closings';
        var cr=await cashPages(sb.from('cash_closings').select('*').eq('company_id', book.companyId).gt('number', book.sync.closings).order('number',{ascending:true}));
        if(!cr || cr.error) return failed(table,cr?.error,book);
        var crow=cr.data||[];
        for(var k=0;k<crow.length;k++){
          var rep=crow[k].report, n=crow[k].number;
          if(n===book.closings.length+1 && rep && rep.number===n){ book.closings.push(Object.freeze(rep)); book.sync.closings=n; }
          else if(n<=book.closings.length){
            if(sameClosing(book.closings[n-1], rep)){ if(n===book.sync.closings+1) book.sync.closings=n; }
            else { book.conflict={closing:n, side:'pull'}; break; }
          } else break;
        }
        if(book.conflict) return failed(book.conflict.closing?'cash_closings':'cash_entries','constraint',book);
        return true;
      }catch(x){ return failed(table,x,book); }
    });
  }

  WP.Cash={ pushCloud:pushCloud, pullCloud:pullCloud, sameEntry:sameEntry, sameClosing:sameClosing, parseAmount:parseAmount, TYPES:Object.keys(TYPES), newBook:newBook, status:status, buildEntry:buildEntry, record:record, counterEntryData:counterEntryData,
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

  // Staff without the cash book (mechanic, warehouse) never close, push or pull it on their device.
  function cashAllowed(){ try{ return typeof roleCan!=='function' || typeof session==='undefined' || !session || !session.user || roleCan('cashbook'); }catch(e){ return true; } }
  // The accountant reads the cash book but never books, closes or uploads (owner 10.12.2026).
  function cashWriteAllowed(){ try{ return cashAllowed() && !(typeof session!=='undefined' && session && session.user && session.user.role==='accountant'); }catch(e){ return cashAllowed(); } }
  W.cashPushCloud=async function(){
    if(!cashWriteAllowed()) return false;
    var b=W.cashBook(); if(!W.supabaseClient || !b || (typeof navigator!=='undefined' && navigator.onLine===false)) return false;
    var ok=await C.pushCloud(W.supabaseClient, b); save(); return ok;
  };
  W.cashPullCloud=async function(){
    if(!cashAllowed()) return false;
    var b=W.cashBook(); if(!W.supabaseClient || !b || (typeof navigator!=='undefined' && navigator.onLine===false)) return false;
    var ok=await C.pullCloud(W.supabaseClient, b); save(); return ok;
  };

  // 23:00 closing: checked every minute while the app is open and once at start.
  W.cashAutoClose=function(){
    if(!cashWriteAllowed()) return [];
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
      problems.concat(b.conflict?['Zwei Geräte haben unterschiedliche Buchungen unter derselben Nummer ('+(b.conflict.seq||('Abschluss '+b.conflict.closing))+'). Nichts wurde überschrieben; neue Buchungen sind gesperrt, bis dies geklärt ist.']:[]).map(esc).join('<br>')+'</div>' : '';
    var entries=b.entries.slice(-200).reverse().map(function(e){
      return [String(e.seq), esc(when(e.at)), esc(TYPE_DE[e.type]||e.type)+(e.reverses?' (Storno von Nr. '+e.reverses+')':''), eur(e.amount), esc(e.invoiceNumber||e.note||''), esc(e.user||''), esc((e.tse&&e.tse.txNumber)||'')];
    });
    var closings=b.closings.slice(-60).reverse().map(function(c){
      return [String(c.number)+(c.auto?' · automatisch':''), esc(when(c.at)), c.fromSeq+'–'+c.toSeq, eur(c.openingBalance), eur(c.expected), c.counted===null?'nicht gezählt':eur(c.counted), c.difference===null?'—':eur(c.difference)];
    });
    el.innerHTML=head('Kassenbuch', !cashWriteAllowed()?'':'<div class="toolbar"><input id="cashCounted" inputmode="decimal" placeholder="Gezählter Bestand in €" style="max-width:190px"><button class="btn primary" id="cashClose"'+(open>0?'':' disabled')+'>Tagesabschluss</button></div>')+
      lock+warn+
      '<div class="card" style="padding:12px;margin:0 0 12px">Kassenbestand laut Buch: <b>'+eur(C.balance(b))+'</b> · offene Buchungen seit dem letzten Abschluss: <b>'+open+'</b> · Der Abschluss erfolgt täglich um 23:00 Uhr automatisch (ohne gezählten Bestand), auch ohne Internet, sobald die App geöffnet ist.</div>'+
      '<h3>Tagesabschlüsse</h3>'+table(['Nr.','Zeitpunkt','Buchungen','Anfangsbestand','Soll','Gezählt','Differenz'], closings)+
      '<h3>Buchungen</h3>'+table(['Nr.','Zeitpunkt','Art','Betrag','Beleg / Text','Benutzer','TSE-Transaktion'], entries);
    var btn=document.getElementById('cashClose');
    if(btn) btn.onclick=function(){
      var v=document.getElementById('cashCounted').value;
      try{
        var c=C.buildClosing(b, {counted:v, at:new Date().toISOString(), user:(session.user&&session.user.name)||''});
        save(true); if(typeof audit==='function') audit('cash.close', String(c.number)); W.cashPushCloud(); cashPage();
        if(typeof toast==='function') toast('Tagesabschluss Nr. '+c.number+' · Differenz '+eur(c.difference));
      }catch(e){ if(typeof toast==='function') toast(e.message||'Abschluss nicht möglich'); }
    };
  }
  WP.pages=WP.pages||{}; WP.pages.cashbook=cashPage;
})(typeof window!=='undefined' ? window : this);
