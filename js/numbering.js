/* Document numbers and cancellations, guaranteed by the server (added 2026-12-05).
 *
 * A number counter that lives on one device cannot be unique: two devices of the same workshop hand out the same
 * number. The numbers therefore come from the database (functions next_document_number / cancel_invoice in
 * supabase/integrity/migration-numbering.sql): one counter per workshop, series and year; each request carries a
 * request id, so a repeated request (answer lost, app reopened) gets the SAME number back and never a second one.
 *
 * Pure code: the Supabase client is passed in. The browser glue is in js/invoice-lifecycle.js and js/lookup.js.
 */
(function(W){
  var WP = W.WP = W.WP || {};

  function uuid(){
    try{ if(W.crypto && W.crypto.randomUUID) return W.crypto.randomUUID(); }catch(e){}
    var s='xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,function(c){ var r=Math.random()*16|0; return (c==='x'?r:(r&3|8)).toString(16); });
    return s;
  }
  // style 'yy' (owner 18.12.2026): invoices as two-digit year + four-digit counter, 260001, 270001 ...
  // Cancellations keep their own series ST-<prefix>-<year>-0001 (numbered on the server).
  function format(series, prefix, year, n, style){
    if(style==='yy' && series==='RE') return String(year).slice(-2)+String(n).padStart(4,'0');
    return series+'-'+prefix+'-'+year+'-'+String(n).padStart(4,'0');
  }
  // The sequence number inside a formatted number of the given series/year ("RE-DE-2026-0042" -> 42,
  // style 'yy': "260042" -> 42 for 2026), else 0.
  function seqOf(number, series, year, style){
    if(style==='yy' && series==='RE'){ var y=/^(\d{2})(\d{4,})$/.exec(String(number||'')); return y && y[1]===String(year).slice(-2) ? Number(y[2]) : 0; }
    var m=new RegExp('^'+series+'-[A-Z0-9ÄÖÜ]+-'+year+'-(\\d{4,})$').exec(String(number||'')); return m ? Number(m[1]) : 0;
  }
  // Why a call failed: the network, a function that is not installed yet, or a refusal.
  function classify(error){
    if(!error) return '';
    var code=String(error.code||''), msg=String(error.message||error);
    if(code==='PGRST202' || code==='42883' || /could not find the function|function .* does not exist/i.test(msg)) return 'UNAVAILABLE';
    if(code==='42501' || /not a member|permission|row-level/i.test(msg)) return 'DENIED';
    if(/NOT_FOUND/.test(msg)) return 'NOT_FOUND';
    return 'OFFLINE';
  }
  async function call(sb, name, args){
    try{
      if(!sb || typeof sb.rpc!=='function') return {ok:false, code:'UNAVAILABLE'};
      var r=await sb.rpc(name, args);
      if(r && r.error) return {ok:false, code:classify(r.error), message:String(r.error.message||'')};
      return {ok:true, data:r && r.data};
    }catch(e){ return {ok:false, code:'OFFLINE', message:String(e && e.message || e)}; }
  }

  // The next number of a series. `min` protects against reusing a number this device already knows
  // (e.g. issued offline earlier). Same `request` -> same number.
  async function allocate(sb, o){
    var r=await call(sb, 'next_document_number', {p_company:o.company, p_series:o.series, p_year:o.year, p_request:o.request, p_min:o.min||1});
    if(!r.ok){ WP.Diagnostics?.record('number','document_counters',r.code,o.company); return r; }
    var n=Number(r.data);
    if(!(n>0)){
      WP.Diagnostics?.record('number','document_counters','OFFLINE',o.company);
      return {ok:false, code:'OFFLINE', message:'bad answer'};
    }
    return {ok:true, value:n, number:format(o.series, o.prefix, o.year, n, o.style), source:'server'};
  }

  // Cancels one issued invoice in ONE transaction on the server: checks that it is not cancelled yet, takes the
  // next ST- number, writes the cancellation document and marks the original. Same `request` -> same result.
  // Answers: created | same (this very request was already done) | already (another cancellation exists).
  async function cancelOnServer(sb, o){
    var r=await call(sb, 'cancel_invoice', {p_company:o.company, p_original:o.original, p_request:o.request, p_year:o.year, p_prefix:o.prefix, p_doc:o.doc});
    if(!r.ok) return r;
    var d=r.data||{};
    if(d.status==='created' || d.status==='same') return {ok:true, status:d.status, number:d.number, id:d.id, at:d.at};
    if(d.status==='already') return {ok:false, code:'ALREADY', number:d.number};
    return {ok:false, code:'OFFLINE', message:'bad answer'};
  }

  WP.Numbers={uuid:uuid, format:format, seqOf:seqOf, classify:classify, allocate:allocate, cancelOnServer:cancelOnServer};
})(typeof window!=='undefined' ? window : this);
