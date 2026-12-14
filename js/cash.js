/* Cash book with a connector for a certified TSE (added 2026-11-29).
 *
 * Owner's decision: cash handling is built now; the TSE subscription starts
 * with the first paying workshop. Until a TSE provider is connected this
 * module records NOTHING: recording cash without a TSE is exactly what the
 * law forbids, so "no provider" means "locked", never "record unsigned".
 *
 * Rules built in:
 *  - each reserved number ends in a receipt or documented abort;
 *  - an entry is never changed or removed; a mistake is undone by a
 *    counter-entry that names the entry it reverses;
 *  - every entry carries the TSE data returned by the provider;
 *  - the day is closed with a closing report (opening balance, movements,
 *    expected cash, counted cash, difference); closed entries stay closed.
 *
 * Legacy helpers support installations that have not yet applied 0015.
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
    if(!adapter(provider) && typeof provider?.sign!=='function') return {enabled:false, reason:'tse_missing'};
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
  function legacyRecord(book, d, provider){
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
      if(book.server ? e.seq<=(book.entries[i-1]?.seq||0) : e.seq!==i+1) p.push('Lücke oder doppelte Nummer bei Position '+(i+1)+' (Nr. '+e.seq+')');
      if(!Object.prototype.hasOwnProperty.call(TYPES,e.type) || !(Math.abs(e.amount)>0) || (TYPES[e.type]>0)!==(e.amount>0)) p.push('Buchung Nr. '+e.seq+': Art und Betrag passen nicht');
      if(!e.tse || TSE_FIELDS.some(function(k){ return !e.tse[k]; })) p.push('Buchung Nr. '+e.seq+': TSE-Daten fehlen');
      if(e.at<prevAt) p.push('Buchung Nr. '+e.seq+': Zeitpunkt vor der vorherigen Buchung');
      prevAt=e.at;
      if(e.reverses && !(e.reverses<e.seq)) p.push('Buchung Nr. '+e.seq+': Gegenbuchung ohne gültigen Bezug');
    });
    var next=1;
    (book.closings||[]).forEach(function(c,i){
      if(c.number!==i+1) p.push('Abschluss Nr. '+c.number+': Nummer nicht fortlaufend');
      if(c.fromSeq!==next || c.toSeq<c.fromSeq || c.toSeq>lastSeq(book)) p.push('Abschluss Nr. '+c.number+': Bereich der Buchungen stimmt nicht');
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
    if(error?.code==='42501' || error?.status===403){
      book.updateRequired=true;
      if(typeof toast==='function') toast('Direkte Kassenbuchung verweigert. Bitte App aktualisieren.');
    }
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

  // Only an absent API permits legacy writes. A timeout is an unknown outcome.
  function missing(e){
    return ['PGRST202','PGRST205','42P01','42883'].includes(e?.code);
  }
  const confirmedLegacy=new WeakSet();
  const legacyWarning='Server-Migration 0015 fehlt. Lokaler Altbetrieb ohne atomare Buchung.';
  function warnLegacy(){
    if(typeof toast==='function') toast(legacyWarning);
  }
  function adapter(p){
    return !!(p?.name && ['begin','finish','status','abort'].every(k=>typeof p[k]==='function'));
  }
  function businessDate(instant=new Date()){
    return new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'}).format(instant);
  }
  async function persist(){
    if(typeof save==='function' && await save(true)===false) throw Error('Speichern fehlgeschlagen. Kasse abgleichen.');
  }
  async function rpc(name,args){
    const res=await W.supabaseClient.rpc(name,args);
    if(res?.error) throw res.error;
    if(!res?.data) throw Error('Serverantwort fehlt. Kasse abgleichen.');
    return res.data;
  }
  function pendingArgs(op){
    return {p_company:op.company_id,p_register:op.register_id,p_kind:op.kind,p_amount:Math.abs(op.amount),
      p_invoice:op.invoice_id,p_idempotency_key:op.idempotency_key,p_note:op.note,p_reverses:op.reverses};
  }
  function forget(book,item){
    book.pending=book.pending.filter(x=>x.args.p_idempotency_key!==item.args.p_idempotency_key);
  }
  function rememberReceipt(book,item,receipt){
    if(!receipt?.operationId || receipt.companyId!==book.companyId || receipt.registerId!==book.registerId)
      throw Error('Falscher Kassenbeleg');
    if(!book.entries.some(x=>x.operationId===receipt.operationId))
      book.entries.push(receipt);
    book.entries.sort((a,b)=>a.seq-b.seq);
    if(receipt.payment && typeof db!=='undefined'){
      const inv=db.invoices.find(x=>x.companyId===book.companyId && x.cloudId===receipt.invoiceId);
      if(inv){
        inv.payments=WP.Payments.combine(WP.Payments.history(inv),[receipt.payment]);
        inv.paymentLedger=true;
        WP.Payments.apply(inv);
      }
    }
    WP.ShopAccounts?.linkReceipt(item.args.p_idempotency_key,receipt);
    forget(book,item);
    return receipt;
  }
  async function resolveFiscal(book,item,provider,mode,reason){
    if(provider.company!==book.companyId) throw Error('Werkstatt gewechselt.');
    let result;
    if(!item.op){
      // A lost begin response is retried under the same business key and the same tx UUID.
      result=await provider.begin(item);
      if(result.op){
        item.op=result.op;
        await persist();
      }
    }
    if(!result || result.state==='started'){
      const op=item.op;
      if(mode==='abort') result=await provider.abort(op,reason);
      else if(mode==='outage'){
        result=await provider.outage(op,reason);
        item.op=result.op;
        return;
      }else if(mode==='reconcile') result=await provider.reconcile(op);
      else result=await provider.finish(op);
    }
    if(result.state==='aborted'){
      WP.ShopAccounts?.aborted(item.args.p_idempotency_key,book.companyId);
      forget(book,item);
      throw Error('Reservierung abgebrochen.');
    }
    if(result.state!=='finished') throw Error('TSE-Status prüfen.');
    const receipt=rememberReceipt(book,item,result.receipt);
    if(mode==='abort') toast('Bereits signiert. Bei Bedarf Gegenbuchung anlegen.');
    return receipt;
  }
  const running=new Set();
  // Never start a second fiscal transaction after an uncertain result, even after reload.
  async function resolve(book,item,provider,mode,reason){
    const key=item.args.p_idempotency_key;
    if(running.has(key)) throw Error('Buchung läuft noch.');
    running.add(key);
    try{
      if(provider?.edge) return await resolveFiscal(book,item,provider,mode,reason);
      if(item.edge || item.op?.fiscal_client_id) throw Error('TSE-Dienst erforderlich.');
      const op=await rpc('wp_cash_begin',item.args);
      item.op=op;
      if(op.state==='finished') return rememberReceipt(book,item,op.receipt);
      if(op.state==='aborted'){ forget(book,item); throw Error('Reservierung abgebrochen'); }
      if(mode==='start' && !op.fresh) mode='reconcile';
      if(op.state!=='reserved' || op.company_id!==book.companyId || op.register_id!==book.registerId)
        throw Error('Reservierung prüfen');
      await persist();
      if(mode==='abort'){
        if(!reason?.trim() || item.evidence || !adapter(provider)) throw Error('Abbruch nicht möglich.');
        const status=await provider.status(op);
        if(status?.state!=='aborted' && status?.state!=='not_started'){
          if(status?.state!=='started' || (await provider.abort(op))?.state!=='aborted')
            throw Error('TSE-Abbruch nicht bestätigt.');
        }
        await rpc('wp_cash_abort',{p_operation:op.id,p_reason:reason});
        forget(book,item);
        return;
      }
      if(!item.evidence){
        let response;
        if(mode==='reconcile'){
          if(!adapter(provider)) throw Error('TSE-Status beim Anbieter prüfen. Nicht erneut buchen.');
          response=await provider.status(op);
        }else if(adapter(provider)){
          await provider.begin(op);
          response=await provider.finish(op);
        }else{
          const tx=await provider.sign({...op,type:op.kind,at:op.created_at,invoiceNumber:op.invoice_number});
          response={provider:provider.name,processType:op.kind,state:'finished',...tx};
          for(const k of ['start','finish']){
            if(typeof response[k]==='number'){
              const epoch=response[k];
              response[k]=new Date(epoch<1e12?epoch*1000:epoch).toISOString();
            }
          }
        }
        const txs=response?.transactions || (Array.isArray(response)?response:[response]);
        if(!txs.length || txs.some(t=>t?.state!=='finished' || !t.signature))
          throw Error('TSE-Status unklar. Reservierung abgleichen.');
        item.evidence=txs;
        await persist();
      }
      const receipt=await rpc('wp_cash_finish',{p_operation:op.id,p_tse:item.evidence});
      return rememberReceipt(book,item,receipt);
    }finally{
      running.delete(key);
      await persist();
    }
  }
  async function record(book,d,provider){
    if(!adapter(provider) && typeof provider?.sign!=='function') throw err('TSE_REQUIRED','Keine TSE verbunden');
    const sb=W.supabaseClient;
    if(provider.edge && (!sb || provider.company!==book.companyId || !book.server))
      throw Error('TSE-Register zuerst aktualisieren.');
    const legacy=()=>legacyRecord(book,d,adapter(provider)?{name:provider.name,sign:async op=>{
      await provider.begin(op);
      const result=await provider.finish(op);
      return result?.transactions?.[0]||result;
    }}:provider);
    if(!sb && !book.server && !d.requireServer) return legacy();
    if(!sb) throw Error('Server nicht erreichbar');
    if(!book.registerId && !book.server){
      const available=await discover(sb,book);
      if(available) book=selected(book);
      else if(d.requireServer) throw Error('Server-Kasse erforderlich.');
      else return legacy();
    }
    if(!book.registerId || book.info?.valid_to) throw Error('Aktive Kasse auswählen.');
    if(!provider.name) throw Error('Name des TSE-Anbieters fehlt.');
    if(d.invoiceId && !d.cloudId && !d.reverses) throw Error('Rechnung zuerst synchronisieren.');
    // A closed business day takes no new booking (the server refuses it as well). Say so before anything is reserved.
    // A reversal is a booking too: it belongs to the next open day, so the finished closing stays as it is (review 14.12.2026, H16).
    if((book.closings||[]).some(c=>c && c.businessDate===businessDate() && (!c.registerId || c.registerId===book.registerId)))
      throw err('DAY_CLOSED','Der Kassentag '+businessDate()+' ist bereits abgeschlossen. Heute kann nichts mehr gebucht werden. Storno, Erstattung oder Ausgabe am nächsten Kassentag buchen.');
    book.pending ||= [];
    const key=d.idempotencyKey || W.crypto.randomUUID();
    const previous=book.pending.find(x=>x.args.p_idempotency_key===key);
    const args={p_company:book.companyId,p_register:book.registerId,p_kind:d.type,p_amount:d.amount,
      p_invoice:d.cloudId||(d.reverses && d.invoiceId)||null,p_idempotency_key:key,p_note:d.note||'',p_reverses:d.reverses||0};
    if(previous){
      if(JSON.stringify(previous.args)!==JSON.stringify(args)) throw Error('Idempotenzkonflikt');
      return resolve(book,previous,provider,'reconcile');
    }
    if(book.pending.length && !d.idempotencyKey) throw Error('Offene Reservierung zuerst abgleichen.');
    const item={args,edge:!!provider.edge};
    book.pending.push(item);
    try{
      await persist();
      return await resolve(book,item,provider,'start');
    }catch(e){
      if(!item.op && (missing(e) || ['P0001','23505','42501','23514','VAT_REVIEW','REFUND_REVIEW','VERSION_UNSUPPORTED','SHOP_CASH_REFUSED','RESERVATION_REFUSED','TEST_INVOICE_REFUSED','LIVE_REQUIRED'].includes(e.code))){
        forget(book,item);
        await persist();
        if(missing(e)) throw Error('Server-RPC fehlt. Bitte Migration 0015 prüfen.');
      }
      if(book.pending.includes(item)) throw Error('Buchung unklar. Im Kassenbuch abgleichen, nicht erneut buchen.');
      throw e;
    }
  }
  async function closeRegister(book,date,counted){
    if(!Number.isFinite(counted) || counted<0) throw Error('Zählbestand fehlt');
    const report=await rpc('wp_cash_close',{p_company:book.companyId,p_register:book.registerId,p_business_date:date,p_counted:counted});
    if(!book.closings.some(c=>c.number===report.number)) book.closings.push(report);
    await persist();
    return report;
  }
  function selected(root){
    return root.registers?.['id:'+root.activeRegister] || root;
  }
  async function discover(sb,root){
    const res=sb?.rpc?await cashPages(sb.from('cash_registers').select('*').eq('company_id',root.companyId).order('valid_from')):{error:{code:'PGRST202'}};
    if(missing(res?.error) && !root.server){
      if(!confirmedLegacy.has(root)) warnLegacy();
      confirmedLegacy.add(root);
      root.legacy=true;
      return false;
    }
    if(!res?.data) throw res?.error || Error('Kassenregister nicht verfügbar');
    confirmedLegacy.delete(root);
    root.server=true;
    root.legacy=false;
    root.registers ||= {};
    root.options=res.data.filter(r=>!r.valid_to);
    for(const r of res.data){
      const b=root.registers['id:'+r.register_id] ||= {...newBook(root.companyId),server:true,registerId:r.register_id,pending:[]};
      b.info=r;
    }
    root.sync ||= {entries:0,closings:0};
    if(root.activeRegister===undefined && root.options.length===1) root.activeRegister=root.options[0].register_id;
    return true;
  }
  async function refresh(sb,root){
    if(!await discover(sb,root)) return pullCloud(sb,root);
    const legacy=await cashPages(sb.from('cash_entries').select('*').eq('company_id',root.companyId).eq('register_id','legacy').order('seq'));
    if(!legacy?.data) throw legacy?.error || Error('Altbestand fehlt');
    for(const row of legacy.data){
      if(row.seq===root.entries.length+1) root.entries.push(entryOf(row));
      else if(!sameEntry(root.entries[row.seq-1],entryOf(row))){ root.conflict={seq:row.seq}; break; }
      root.sync.entries=row.seq;
    }
    const result=await cashPages(sb.from('cash_operations').select('*').eq('company_id',root.companyId).order('register_id').order('seq'));
    const reports=await cashPages(sb.from('cash_closings').select('*').eq('company_id',root.companyId).order('register_id').order('number'));
    if(!result?.data || !reports?.data) throw result?.error || reports?.error || Error('Abruf fehlgeschlagen');
    for(const c of reports.data.filter(c=>c.register_id==='legacy')){
      if(c.number===root.closings.length+1) root.closings.push(c.report);
      else if(!sameClosing(root.closings[c.number-1],c.report)){ root.conflict={closing:c.number}; break; }
      root.sync.closings=c.number;
    }
    for(const op of result.data){
      const b=root.registers['id:'+op.register_id];
      if(!b) continue;
      const item=b.pending.find(x=>x.args.p_idempotency_key===op.idempotency_key);
      if(op.state==='reserved'){
        if(item) item.op=op;
        if(!item && !b.entries.some(e=>e.operationId===op.id)) b.pending.push({op,args:pendingArgs(op)});
      }else{
        if(op.state==='aborted') WP.ShopAccounts?.aborted(op.idempotency_key,b.companyId);
        if(op.receipt && !item) WP.ShopAccounts?.linkReceipt(op.idempotency_key,op.receipt);
        if(item && op.receipt) rememberReceipt(b,item,op.receipt);
        else if(item) forget(b,item);
        if(op.receipt && !b.entries.some(e=>e.operationId===op.id)) b.entries.push(op.receipt);
        if(op.state==='aborted') (b.aborted ||= {})[op.seq]=op.abort_reason;
      }
    }
    for(const b of Object.values(root.registers)){
      b.entries.sort((a,b)=>a.seq-b.seq);
      b.closings=reports.data.filter(c=>c.register_id===b.registerId).map(c=>c.report);
    }
    return true;
  }

  function receiptText(entry){ return JSON.stringify(entry,null,2); }
  WP.Cash={ missing,warnLegacy,businessDate,resolve,closeRegister,refresh,receiptText, pushCloud:pushCloud, pullCloud:pullCloud, sameEntry:sameEntry, sameClosing:sameClosing, parseAmount:parseAmount, TYPES:Object.keys(TYPES), newBook:newBook, status:status, buildEntry:buildEntry, record:record, counterEntryData:counterEntryData,
            balance:balance, buildClosing:buildClosing, autoClose:autoClose, localCutoff:localCutoff, verify:verify, receiptLines:receiptLines, closedUpTo:closedUpTo, lastSeq:lastSeq };

  /* ---------------- glue to the app (browser only) ---------------- */
  if(typeof document==='undefined') return;
  var C=WP.Cash;

  function rootBook(){
    try{
      var cid=session && session.company && session.company.id; if(!cid) return null;
      db.cashBooks=db.cashBooks||{};
      var b=db.cashBooks[cid]; if(!b) b=db.cashBooks[cid]=C.newBook(cid);
      b.sync=b.sync||{entries:0, closings:0};
      return b;
    }catch(e){ return null; }
  };
  W.cashBook=function(){ const root=rootBook(); return root?selected(root):null; };
  // Fiscal adapters implement begin, finish, status and abort, or legacy sign.
  W.cashStatus=function(){ if(WP.Fiscal && (!WP.CashTse || WP.CashTse.edge)) return WP.Fiscal.status(); return C.status(typeof workshop==='function'?workshop():{}, WP.CashTse||null); };

  // Staff without the cash book (mechanic, warehouse) never close, push or pull it on their device.
  function cashAllowed(){ try{ return typeof roleCan!=='function' || typeof session==='undefined' || !session || !session.user || roleCan('cashbook'); }catch(e){ return true; } }
  // The accountant reads the cash book but never books, closes or uploads (owner 10.12.2026).
  function cashWriteAllowed(){ try{ return cashAllowed() && !(typeof session!=='undefined' && session && session.user && session.user.role==='accountant'); }catch(e){ return cashAllowed(); } }
  W.cashPushCloud=async function(){
    if(!cashWriteAllowed()) return false;
    var b=W.cashBook(); if(!W.supabaseClient || !b || (typeof navigator!=='undefined' && navigator.onLine===false)) return false;
    if(b.server || !confirmedLegacy.has(b)) return false;
    var ok=await C.pushCloud(W.supabaseClient, b); save(); return ok;
  };
  W.cashPullCloud=async function(){
    if(!cashAllowed()) return false;
    var b=W.cashBook(); if(!W.supabaseClient || !b || (typeof navigator!=='undefined' && navigator.onLine===false)) return false;
    const root=rootBook();
    try{
      const ok=await refresh(W.supabaseClient,root);
      save();
      if(session?.page==='cashbook') cashPage();
      return ok;
    }catch(e){ return failed('cash_entries',e,b); }
  };

  // 23:00 closing: checked every minute while the app is open and once at start.
  W.cashAutoClose=function(){
    if(!cashWriteAllowed()) return [];
    var b=W.cashBook(); if(!b || b.server || (W.supabaseClient && !confirmedLegacy.has(b)) || !b.entries.length) return [];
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
  function controls(root,b){
    if(!root.server) return '<button id="cashRefresh">Aktualisieren</button>'+(root.legacy?'<p role="alert">'+legacyWarning+'</p>':'');
    const options=Object.values(root.registers).map(x=>'<option value="'+esc(x.registerId)+'"'+(x===b?' selected':'')+'>'+
      esc(x.info.name+' · '+x.info.location+' · '+x.info.serial+(x.info.valid_to?' (Archiv)':''))+'</option>');
    return '<label>Kasse <select id="cashRegister"><option value="">Bitte wählen</option>'+options.join('')+'</select></label>'+
      '<button id="cashRefresh">Aktualisieren</button>'+
      (root.conflict || root.entries.length>root.sync.entries || root.closings.length>root.sync.closings?
        '<p role="alert">Nicht synchronisierter Altbestand. Bitte App aktualisieren und Altbestand prüfen.</p>':'')+
      (b.pending||[]).map((item,i)=>'<p>Reserviert · '+esc(item.op?.seq||'?')+' · '+eur(item.args.p_amount)+
        (WP.Fiscal && item.op?.fiscal_client_id && cashWriteAllowed()?(item.op?.outage_at?
          '<button data-outage-print="'+i+'">TSE ausgefallen · Beleg</button>':
          '<button data-outage="'+i+'">Ausfall dokumentieren</button>'):'')+
        (cashWriteAllowed()?'<button data-resolve="'+i+'">Abgleichen</button><button data-abort="'+i+'">Abbruch prüfen</button>':'')+'</p>').join('')+
      Object.entries(b.aborted||{}).map(([seq,reason])=>'<p>Abbruch Nr. '+esc(seq)+' · '+esc(reason)+'</p>').join('');
  }
  function bindControls(root,b,el){
    WP.ShopAccounts?.bindRetries(el,cashPage);
    const select=document.getElementById('cashRegister');
    if(select) select.onchange=()=>{ root.activeRegister=select.value; save(true); cashPage(); };
    const refreshBtn=document.getElementById('cashRefresh');
    if(refreshBtn) refreshBtn.onclick=async()=>{ await WP.Fiscal?.observe(true); await W.cashPullCloud(); cashPage(); };
    el.querySelectorAll('[data-resolve],[data-abort]').forEach(btn=>btn.onclick=async()=>{
      if(!cashWriteAllowed()) return;
      const abort=btn.dataset.abort!==undefined;
      const reason=abort?W.prompt('Grund des Abbruchs'):'';
      if(abort && !reason?.trim()) return;
      // A reserved number does not prove that money changed hands. Only the cashier can say so.
      if(!abort && !W.confirm('Wurde der Betrag tatsächlich bar entgegengenommen bzw. ausgezahlt? Nur dann abgleichen. Sonst abbrechen.')) return;
      try{ await resolve(b,b.pending[btn.dataset.abort??btn.dataset.resolve],WP.CashTse,abort?'abort':'reconcile',reason); }
      catch(e){ toast(e.message); }
      cashPage();
    });
    el.querySelectorAll('[data-outage]').forEach(btn=>btn.onclick=async()=>{
      if(!cashWriteAllowed()) return;
      const reason=W.prompt('Ausfall der TSE dokumentieren – Ursache');
      if(!reason?.trim()) return;
      try{
        const item=b.pending[btn.dataset.outage];
        const data=await WP.Fiscal.outage(b.companyId,item.op,reason);
        item.op=data.op; item.environment=data.environment;
        await persist();
      }
      catch(e){ toast(e.message); }
      cashPage();
    });
    el.querySelectorAll('[data-outage-print]').forEach(btn=>btn.onclick=()=>{
      const op=b.pending[btn.dataset.outagePrint].op;
      WP.Fiscal.print({seq:op.seq,at:op.created_at,amount:op.amount,type:op.kind,invoiceNumber:op.invoice_number,
        registerId:b.registerId,registerSerial:b.info.serial,tse:{environment:b.pending[btn.dataset.outagePrint].environment||WP.CashTse?.environment},
        outage:{at:op.outage_at,reason:op.outage_reason}});
    });
    el.querySelectorAll('[data-correct]').forEach(btn=>btn.onclick=async()=>{
      if(!cashWriteAllowed() || !W.cashStatus().enabled) return;
      const reason=W.prompt('Grund der Gegenbuchung');
      if(!reason?.trim()) return;
      try{
        const data=C.counterEntryData(b,Number(btn.dataset.correct),new Date().toISOString(),session.user.name);
        data.note+=' · '+reason.trim();
        await C.record(b,data,WP.CashTse);
        cashPage();
      }catch(e){ toast(e.message); }
    });
    el.querySelectorAll('[data-receipt]').forEach(btn=>btn.onclick=()=>{
      const entry=b.entries.find(e=>e.seq===Number(btn.dataset.receipt));
      if(WP.Fiscal && entry.tse?.provider==='fiskaly') return WP.Fiscal.print(entry,true);
      const popup=W.open('','_blank');
      if(!popup) return toast('Druckfenster freigeben');
      const pre=popup.document.createElement('pre');
      pre.style.whiteSpace='pre-wrap';
      pre.textContent='Kassenbeleg · Kopie\n'+receiptText(entry);
      popup.document.body.appendChild(pre);
      popup.print();
    });
  }
  function cashPage(){
    var b=W.cashBook(), st=W.cashStatus(), el=document.getElementById('content'); if(!el) return;
    if(!b){ el.innerHTML=head('Kassenbuch'); return; }
    const root=rootBook(), unclosed=b.entries.filter(e=>e.seq>C.closedUpTo(b));
    const open=unclosed.length, problems=C.verify(b);
    if(b.updateRequired) problems.push('Bitte App aktualisieren.');
    var lock = st.enabled || st.label ? '' : '<div class="card" style="border-left:4px solid #c62828;padding:12px;margin:0 0 12px"><b>Bargeld ist gesperrt.</b> '+
      (st.reason==='tse_missing' ? 'Es ist keine zertifizierte TSE verbunden. Ohne TSE wird keine Barbuchung angenommen.' : 'Das Kassenbuch ist für diese Werkstatt nicht eingeschaltet.')+'</div>';
    var warn = (problems.length||b.conflict) ? '<div class="card" style="border-left:4px solid #c62828;padding:12px;margin:0 0 12px"><b>Prüfung des Kassenbuchs:</b><br>'+
      problems.concat(b.conflict?['Zwei Geräte haben unterschiedliche Buchungen unter derselben Nummer ('+(b.conflict.seq||('Abschluss '+b.conflict.closing))+'). Nichts wurde überschrieben; neue Buchungen sind gesperrt, bis dies geklärt ist.']:[]).map(esc).join('<br>')+'</div>' : '';
    const reversed=new Set(b.entries.map(e=>e.reverses));
    var entries=b.entries.slice().reverse().map(function(e){
      return [String(e.seq), esc(when(e.at)), esc(TYPE_DE[e.type]||e.type)+(e.reverses?' (Storno von Nr. '+e.reverses+')':''), eur(e.amount), esc(e.invoiceNumber||e.note||'')+(WP.ShopAccounts?.entryWarning(e)||''), esc(e.user||''), esc((e.tse&&e.tse.txNumber)||'')+' <button data-receipt="'+Number(e.seq)+'">Nachdruck</button>'+
        (e.operationId && st.enabled && cashWriteAllowed() && !e.reverses && !reversed.has(e.seq)?
          '<button data-correct="'+Number(e.seq)+'">Gegenbuchung</button>':'')];
    });
    var closings=b.closings.slice(-60).reverse().map(function(c){
      return [String(c.number)+(c.auto?' · automatisch':''), esc(when(c.at)), c.fromSeq+'–'+c.toSeq, eur(c.openingBalance), eur(c.expected), c.counted===null?'nicht gezählt':eur(c.counted), c.difference===null?'—':eur(c.difference)];
    });
    el.innerHTML=head('Kassenbuch', !cashWriteAllowed()?'':'<div class="toolbar"><input id="cashCounted" inputmode="decimal" placeholder="Gezählter Bestand in €" style="max-width:190px"><button class="btn primary" id="cashClose"'+(open>0?'':' disabled')+'>Tagesabschluss</button></div>')+
      (st.label?'<h2 id="fiscalState">'+esc(st.label)+'</h2>':'')+controls(root,b)+lock+warn+
      '<div class="card" style="padding:12px;margin:0 0 12px">Kassenbestand laut Buch: <b>'+eur(C.balance(b))+'</b> · offene Buchungen seit dem letzten Abschluss: <b>'+open+'</b> · '+(b.server?'Gezählter Serverabschluss · '+esc(unclosed[0]?.businessDate||'—'):'Altbetrieb · Automatischer Abschluss 23:00 Uhr')+'</div>'+
      '<h3>Tagesabschlüsse</h3>'+table(['Nr.','Zeitpunkt','Buchungen','Anfangsbestand','Soll','Gezählt','Differenz'], closings)+
      '<h3>Buchungen</h3>'+table(['Nr.','Zeitpunkt','Art','Betrag','Beleg / Text','Benutzer','TSE-Transaktion'], entries);
    bindControls(root,b,el);
    var btn=document.getElementById('cashClose');
    if(btn) btn.onclick=async function(){
      var v=document.getElementById('cashCounted').value;
      try{
        if(b.server){
          const parsed=parseAmount(v);
          if(!parsed.ok || !v.trim() || !b.registerId) throw Error('Bitte Kasse und Zählbestand prüfen.');
          const report=await closeRegister(b,unclosed[0].businessDate,parsed.value);
          await W.cashPullCloud();
          toast('Differenz '+eur(report.difference));
          return;
        }
        if(W.supabaseClient && !confirmedLegacy.has(b)) throw Error('Zuerst Kassenregister abrufen.');
        var c=C.buildClosing(b, {counted:v, at:new Date().toISOString(), user:(session.user&&session.user.name)||''});
        save(true); if(typeof audit==='function') audit('cash.close', String(c.number)); W.cashPushCloud(); cashPage();
        if(typeof toast==='function') toast('Tagesabschluss Nr. '+c.number+' · Differenz '+eur(c.difference));
      }catch(e){ if(typeof toast==='function') toast(e.message||'Abschluss nicht möglich'); }
    };
  }
  WP.pages=WP.pages||{}; WP.pages.cashbook=cashPage;
})(typeof window!=='undefined' ? window : this);
