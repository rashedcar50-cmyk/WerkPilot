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
            balance:balance, buildClosing:buildClosing, verify:verify, receiptLines:receiptLines, closedUpTo:closedUpTo, lastSeq:lastSeq };
})(typeof window!=='undefined' ? window : this);
