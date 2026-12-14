// Invoice drafts (owner 04.12.2026). A job is written down when the parts are bought; it is issued later,
// after the working time has been added. Since 06.12.2026 (owner) a draft gets NO invoice number: the number is
// the next free one at the moment the invoice is issued, so several carts can wait as drafts and the numbers
// still follow the order of issue. A draft keeps its Leistungsdatum (the day the work/parts belong to); the
// invoice date is the day it is issued (§ 14 Abs. 4 UStG). A draft without number can be discarded at once
// (it is hidden, no gap). Older drafts that already reserved a number keep it; discarding one keeps the number
// as "verworfen" with a reason, so the number series has no gap.
(function(W){
  var WP=W.WP=W.WP||{};
  function isDraft(x){ return !!x && x.lifecycle==='draft'; }
  function isVoid(x){ return !!x && x.lifecycle==='void'; }
  function isLabor(l){ return l && (l.kind==='labor' || /^(arbeitswert|arbeitszeit|lohn)/i.test(String(l.name||''))); }
  // Working time on the invoice: a labour line with quantity and price.
  function hasLabor(lines){ return (lines||[]).some(function(l){ return isLabor(l) && Number(l.qty)>0 && Number(l.price)>0; }); }
  // An invoice for a vehicle is only issued with working time on it (parts-only counter sales are free).
  function needsLabor(inv, kind){ return kind!=='bar' && !!(inv&&inv.vehicleId) && !hasLabor(inv&&inv.lines); }
  function ageDays(x, now){ var a=Date.parse((x&&x.draftAt)||(x&&x.date)||''); return isFinite(a)?Math.floor(((now||Date.now())-a)/864e5):0; }
  WP.InvoiceDrafts={isDraft:isDraft, isVoid:isVoid, isLabor:isLabor, hasLabor:hasLabor, needsLabor:needsLabor, ageDays:ageDays};
  if(typeof module!=='undefined' && module.exports) module.exports=WP.InvoiceDrafts;
  if(typeof document==='undefined') return;

  var D=WP.InvoiceDrafts;
  var ar=function(){ try{ return (db.settings||{}).uiLang==='ar'; }catch(e){ return false; } };
  var T=function(de,a){ return ar()?a:de; };
  // Issued invoices only: drafts and discarded drafts are no sales.
  W.issuedInvoices=function(){ return companyRows('invoices').filter(function(x){ return !isDraft(x) && !isVoid(x); }); };
  W.pendingDrafts=function(){ return companyRows('invoices').filter(isDraft).sort(function(a,b){ return String(a.draftAt||'').localeCompare(String(b.draftAt||'')); }); };

  // A draft written straight from a Teiltool cart for a known vehicle.
  W.createInvoiceDraft=async function(vehicle, lines, extra){
    var tot=computeInvoiceTotals(lines, 0, undefined, true), now=new Date().toISOString();
    var obj=Object.assign({id:id('i'), companyId:session.company.id, vehicleId:vehicle.id, customerId:vehicle.customerId||'', km:vehicle.km||'',
      parts:tot.teile, labor:tot.leist, discount:0, tax:19, net:tot.net, total:tot.total, type:'Rechnung', payment:'open', paid:false,
      lines:lines, calc:2, lifecycle:'draft', draftAt:now, date:now, serviceDate:todayISO(), updatedAt:now}, extra||{});
    obj.number='';
    db.invoices.push(obj); save(); try{ upsertInvoiceCloud(obj); }catch(e){}
    audit('invoice.draft', 'Entwurf '+(vehicle.plate||''));
    return obj;
  };
  W.discardDraft=function(iid){
    var x=(db.invoices||[]).find(function(i){ return i.id===iid; }); if(!x||!isDraft(x)) return;
    if(!x.number){
      return askConfirm(T('Entwurf verwerfen?','إلغاء المسودة؟'), T('Der Entwurf hat noch keine Rechnungsnummer und wird entfernt.','المسودة ليس لها رقم فاتورة بعد، وستُحذف.'), function(){
        x.lifecycle='void'; x.voidReason='Entwurf ohne Nummer verworfen'; x.voidAt=new Date().toISOString(); x.updatedAt=x.voidAt;
        save(); try{ upsertInvoiceCloud(x); }catch(e){} audit('invoice.draft.discard', (x.vehicleId&&typeof vehicleName==='function'?vehicleName(x.vehicleId):'')||x.id);
        closeModal(); render();
      });
    }
    modal(T('Entwurf verwerfen','إلغاء المسودة')+' '+esc(x.number),'<p>'+T('Die Rechnungsnummer bleibt als „verworfen“ bestehen, damit keine Lücke entsteht.','يبقى رقم الفاتورة مسجّلاً «ملغى» حتى لا تحدث فجوة في الأرقام.')+'</p>'+
      '<div class="field"><label>'+T('Grund','السبب')+' *</label><input id="voidWhy" maxlength="200"></div>',function(){
      var why=($('#voidWhy').value||'').trim(); if(!why) return toast(T('Bitte einen Grund angeben.','اكتب السبب.'));
      x.lifecycle='void'; x.voidReason=why; x.voidAt=new Date().toISOString(); x.updatedAt=x.voidAt;
      save(); try{ upsertInvoiceCloud(x); }catch(e){} audit('invoice.void', x.number+' – '+why); closeModal(); render(); setTimeout(W.draftsModal,150);
    }, T('Verwerfen','إلغاء'));
  };
  W.openDraft=function(iid){
    var x=(db.invoices||[]).find(function(i){ return i.id===iid; }); if(!x) return;
    closeModal(); session.page='invoices'; render(); setTimeout(function(){ invoiceDesigner('invoice', x.customerId||'', x, x.vehicleId||''); },80);
  };
  W.draftsModal=function(){
    var list=W.pendingDrafts();
    var rows=list.map(function(x){
      var v=(typeof vehicleOf==='function'&&vehicleOf(x.vehicleId))||{}, c=(db.customers||[]).find(function(c){ return c.id===x.customerId; })||{}, age=D.ageDays(x);
      return '<tr><td><b>'+esc(x.number||T('ohne Nummer','بدون رقم'))+'</b><br><small>'+T('Leistung','العمل')+' '+esc(deDate(x.serviceDate||x.date))+'</small></td>'+
        '<td>'+esc(v.plate||'—')+'<br><small>'+esc([v.make,v.model].filter(Boolean).join(' '))+'</small></td><td>'+esc(c.companyName||c.name||'—')+'</td>'+
        '<td class="n">'+money(x.total)+'</td><td>'+(D.hasLabor(x.lines)?'<span class="badge ok">'+T('Arbeitszeit ✓','وقت العمل ✓')+'</span>':'<span class="badge bad">'+T('ohne Arbeitszeit','بدون وقت عمل')+'</span>')+
        (age>=30?' <span class="badge warn">'+age+' '+T('Tage','يوم')+'</span>':'')+'</td>'+
        '<td><button class="btn small primary" onclick="openDraft(\''+x.id+'\')">'+T('Öffnen','فتح')+'</button> <button class="btn small bad" onclick="discardDraft(\''+x.id+'\')">'+T('Verwerfen','إلغاء')+'</button></td></tr>';
    }).join('');
    modal(T('Rechnungen zum Ausstellen','فواتير بانتظار الحفظ')+' ('+list.length+')',
      list.length?'<p class="hint">'+T('Arbeitszeit eintragen, dann ausstellen. Die Rechnungsnummer wird beim Ausstellen vergeben (nächste freie Nummer); das Rechnungsdatum ist der Tag des Ausstellens.','أضف وقت العمل ثم احفظ الفاتورة. رقم الفاتورة يُعطى عند الحفظ (الرقم التالي المتاح)، وتاريخ الفاتورة هو يوم الحفظ.')+'</p>'+
        '<div class="tb-scroll"><table class="tb-t"><thead><tr><th>'+T('Nummer','الرقم')+'</th><th>'+T('Fahrzeug','السيارة')+'</th><th>'+T('Kunde','الزبون')+'</th><th>'+T('Betrag','المبلغ')+'</th><th></th><th></th></tr></thead><tbody>'+rows+'</tbody></table></div>'
        :'<div class="okbox">'+T('Keine offenen Rechnungen.','لا توجد فواتير معلّقة.')+'</div>', null, t('closeBtn'));
  };
  window.issuedInvoices=W.issuedInvoices; window.pendingDrafts=W.pendingDrafts;
})(typeof window!=='undefined' ? window : this);
