// Cash expenses reach the signed cash book once; booked ones are fixed. ChatGPT review 13.12.2026, P0-05.
const fs = require('fs'), path = require('path');
module.exports = async (assert, root) => {
  const expSrc = fs.readFileSync(path.join(root, 'js/expenses.js'), 'utf8');
  const part = expSrc.split('// <expense-cash>')[1].split('// </expense-cash>')[0];
  const plan = new Function(part + '; return expenseCashPlan;')();
  const today = '2026-12-14';
  const cash = (extra) => Object.assign({ id: 'x1', payment_method: 'cash', total_amount: 20, date: today }, extra);
  assert(plan({}, cash({ id: undefined }), 'on', today).book === true, 'X1: a new cash expense is booked as a withdrawal');
  assert(plan({}, cash({ id: undefined }), 'off', today).book === undefined && !plan({}, cash(), 'off', today).error,
    'X2: with the cash book off nothing is booked and nothing is blocked');
  assert(plan({}, { payment_method: 'bank', total_amount: 20, date: today }, 'on', today).book === undefined,
    'X3: a bank expense never touches the cash book');
  assert(plan({}, cash({ date: '2026-12-01' }), 'on', today).error === 'date', 'X4: a cash expense from the till needs today\'s date');
  assert(plan(cash({ cashOperation: 'op1' }), cash({ category: 'x' }), 'on', today).error === undefined,
    'X5: a booked expense can be relabelled');
  assert(plan(cash({ cashOperation: 'op1' }), cash({ total_amount: 25 }), 'on', today).error === 'booked' &&
    plan(cash({ cashOperation: 'op1' }), cash({ payment_method: 'bank' }), 'on', today).error === 'booked',
    'X6: amount and payment method of a booked expense are fixed');
  assert(!plan(cash(), cash({ note: 'renamed', date: '2026-11-01' }), 'on', today).error && !plan(cash(), cash({ date: '2026-11-01' }), 'on', today).book,
    'X7: an old cash expense that is only relabelled is not booked again');
  assert(plan(cash(), cash({ total_amount: 30 }), 'on', today).book === true, 'X8: a changed amount of an unbooked cash expense is booked');
  assert(plan({}, cash({ id: undefined }), 'down', today).error === 'down' && !plan(cash(), cash({ note: 'x' }), 'down', today).error,
    'X10: a configured but unavailable cash book blocks a new cash expense and still allows relabelling an old one');
  assert(plan({}, cash({ id: undefined }), 'on', today).book === true && plan({}, { payment_method: 'bank', total_amount: 5, date: today }, 'down', today).error === undefined,
    'X11: a bank expense is never blocked by an unavailable cash book');
  assert(expSrc.includes("key:'expense:'+o.id") && expSrc.includes('idempotencyKey:o.cashPending.key') && expSrc.includes('x.id||newId'), 'X12: the withdrawal carries a stable key per expense, so a retry cannot book twice');
  assert(expSrc.includes("ai.payment_method==='cash'?''"), 'X13: a scanned receipt never stores a guessed cash payment');
  assert(fs.readFileSync(path.join(root, 'js/tax-book.js'), 'utf8').includes("!x.original?.review && !x.original?.void && inPeriod(x.date, p); }).map(function(x){\n      var total=Number(x.total_amount||x.amount||0)"), 'X14: a voided expense is not counted in the tax book');
  const state = new Function(part + '; return expenseCashState;')();
  assert(state({ enabled: true }, {}, null) === 'on' && state({ enabled: false, reason: 'NOT_CONFIGURED' }, {}, { entries: [] }) === 'off' && state(null, {}, null) === 'off',
    'X15: ready is on; nothing configured and no book is off');
  assert(state({ enabled: false, reason: 'TSS_NOT_INITIALIZED' }, {}, null) === 'down' && state({ enabled: false, reason: 'PROVIDER_UNREACHABLE' }, {}, null) === 'down' &&
    state({ enabled: false, reason: 'NOT_CONFIGURED' }, {}, { registerId: 'K1', entries: [] }) === 'down' && state({ enabled: false, reason: 'cash_off' }, { cashMode: 'tse' }, null) === 'down',
    'X16: a provider fault, an existing register or a switched-on cash mode never reads as "no cash register"');
  assert(plan(cash({ cashPending: { note: 'n' } }), cash({ date: '2026-12-01' }), 'on', today).book === true &&
    plan(cash({ cashPending: { note: 'n' } }), cash({ total_amount: 21 }), 'on', today).error === 'pending' &&
    plan(cash({ cashPending: { note: 'n' } }), cash(), 'down', today).error === 'down',
    'X17: a draft saved before signing completes the same booking on any day and cannot change amount or method');
  assert(plan(cash({ cashOperation: 'op1' }), cash({ date: '2026-12-01' }), 'on', today).error === 'booked', 'X18: the date of a booked cash expense is fixed');
  assert(expSrc.indexOf('put(); save();') > 0 && expSrc.indexOf('put(); save();') < expSrc.indexOf('await WP.Cash.record(') && expSrc.includes('note:o.cashPending.note') && expSrc.includes('requireServer:true'),
    'X19: the expense is stored before signing, with a fixed booking text, and only a server receipt links it');
  assert(expSrc.includes("existing&&!x.payment_method?[['',") && expSrc.includes("if(!$('#xPay').value) return"), 'X20: a scanned receipt without payment method must be chosen by hand, not defaulted to bank');
  assert(state({ enabled: false, reason: 'NOT_CONFIGURED', known: false }, {}, null) === 'down' && state({ enabled: false, reason: 'NOT_CONFIGURED', known: true }, {}, null) === 'off',
    'X21: a status the server has not answered yet is never read as "no cash register"');
  assert(expSrc.includes('if(x.cashPending) return deletePendingExpense(x);') && expSrc.includes("if(state==='reserved') return") && expSrc.includes("if(state==='finished') return") && expSrc.includes("if(state==='unknown') return"),
    'X22: an open draft is deleted only when the server reports no or an aborted withdrawal');
  assert(fs.readFileSync(path.join(root, 'js/tax-book.js'), 'utf8').includes('return !x.cashPending && !x.original?.review'), 'X23: an open draft is not counted in the tax book');
  assert(expSrc.includes("known.state==='finished' && known.id") && expSrc.includes("known.state==='none' || known.state==='aborted'") && !expSrc.includes('const unclear='),
    'X24: after a failed booking only the server state decides: finished links, none/aborted drops the draft, anything else keeps it');
  assert(fs.readFileSync(path.join(root, 'js/tax-export.js'), 'utf8').includes('cashPending:r.metadata?.cashPending||null'), 'X25: the server tax export sees open drafts');
  assert(expSrc.includes("known.kind==='withdrawal' && Math.abs(known.amount+Number(o.total_amount))<0.005") && expSrc.includes("Object.assign({},stored,{cashPending:null})") && expSrc.includes("key:'expense:'+o.id+':'+Date.now()"),
    'X26: a finished withdrawal is linked only with the same amount and kind; an aborted one frees the draft for a new key');
  const cloud = fs.readFileSync(path.join(root, 'js/cloud.js'), 'utf8');
  assert(cloud.includes('cashOperation:x.cashOperation') && cloud.includes('cashOperation:(r.metadata') && cloud.includes('cashPending:(r.metadata&&r.metadata.cashPending)||null'), 'X9: the cash link survives the cloud round trip');
  // X27: expenses.js is a plain script, so a bare `W.` is undefined there (it broke every cash expense save in the test project).
  assert(!/(^|[^\w.$])W\.\w+/m.test(expSrc), 'X27: expenses.js must not use a bare W. (only window.)');
  // X28: a closed business day is refused with its own message before a reservation is made.
  const cashSrc = fs.readFileSync(path.join(root, 'js/cash.js'), 'utf8');
  assert(cashSrc.includes("err('DAY_CLOSED'") && cashSrc.indexOf("err('DAY_CLOSED'") < cashSrc.indexOf('book.pending ||= []'),
    'X28: booking on a closed business day is refused clearly, before anything is reserved');
  // X29: cancelling a paid invoice opens the payments dialog for the refund.
  const appSrc = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  const del = appSrc.slice(appSrc.indexOf('function deleteInvoice('), appSrc.indexOf('function financeModal('));
  assert(del.includes('WP.Payments.balance(now).paidAmount>0') && del.indexOf('paymentModal(iid)') > del.indexOf('stornoInvoice(iid)'),
    'X29: after the storno of a paid invoice the refund dialog opens');
  // X30: issue and pay in one step; "Zahlung später" issues unpaid; no "review" wording; payment only after the invoice exists.
  const edSrc2 = fs.readFileSync(path.join(root, 'js/invoice-edit.js'), 'utf8');
  assert(edSrc2.includes("id='mlater'") && edSrc2.includes('window.__invPayLater=true') && edSrc2.includes("const payMethod=payLater?'open':payCode(") &&
    edSrc2.includes('await settleOnIssue(obj)') && edSrc2.indexOf('await settleOnIssue(obj)') > edSrc2.indexOf('obj.number=await reserveInvoiceNumber(') &&
    !edSrc2.includes("t('reviewIssue')") && edSrc2.includes("['cash','bank'].includes(obj.payment)") && edSrc2.includes('!payLater'),
    'X30: issuing pays by the chosen method after the number exists; "Zahlung später" issues unpaid');
  assert(edSrc2.includes('WP.Payments.record(target,{amount,date:WP.Payments.today(),method') && edSrc2.includes('Die Rechnung ist ausgestellt, die Zahlung wurde nicht gebucht'),
    'X31: the payment uses the same booking as the payments dialog; a refused payment leaves the issued invoice open with the reason');
  // X32: the part number field shows the Teiltool selling price while typing (debounced, stale answers ignored).
  const edSrc3 = fs.readFileSync(path.join(root, 'js/invoice-edit.js'), 'utf8');
  assert(edSrc3.includes("el.id==='katySku'") && edSrc3.includes("classList.contains('c-sku')") && edSrc3.includes('setTimeout(()=>show(v),600)') &&
    edSrc3.includes('if(mine!==seq') && edSrc3.includes('Verkaufspreis: '), 'X32: typing a part number shows the Teiltool selling price');
  // X33: typed customer and vehicle in the invoice editor (pure helpers run in a sandbox).
  {
    const src = fs.readFileSync(path.join(root, 'js/invoice-edit.js'), 'utf8');
    const part = src.split('// <invoice-parties>')[1].split('// </invoice-parties>')[0];
    const sandbox = { window: {} }; require('vm').runInNewContext(part.replace('window.WP=window.WP||{}; WP.InvoiceParties=InvoiceParties;', 'window.P=InvoiceParties;'), sandbox);
    const P = sandbox.window.P;
    const cars = [{ id: 'v1', plate: 'HH-AB 123', hsn: '0035', tsn: 'ASL', kba: '0035 ASL' }, { id: 'v2', plate: 'B XY 9', vin: 'WVWZZZ1KZAW000001' }];
    assert(P.parseKey('0035asl') && P.parseKey('0035 ASL').hsn === '0035' && P.parseKey(' 0035-asl ').tsn === 'ASL' && P.parseKey('0035AS') === null && P.parseKey('HH-AB 123') === null,
      'X33a: a key number is recognised in any case, with or without spaces');
    assert(P.findVehicles('0035 asl', cars)[0].id === 'v1' && P.findVehicles('hh ab123', cars)[0].id === 'v1' && P.findVehicles('wvwzzz1kzaw000001', cars)[0].id === 'v2' && P.findVehicles('zzz', cars).length === 0,
      'X33b: our own vehicles are found by key number, plate or VIN regardless of case and spacing');
    const custs = [{ id: 'c1', name: 'Müller GmbH', companyName: 'Müller GmbH', kdNr: '1001' }];
    assert(P.findCustomer('müller gmbh', custs).id === 'c1' && P.findCustomer('  MÜLLER  GMBH', custs).id === 'c1' && P.findCustomer('Meier', custs) === null,
      'X33c: a typed name finds the customer regardless of case and spacing');
    const nc = P.newCustomer('  Ali   Hassan ', 'de', 'c9');
    assert(nc.name === 'Ali Hassan' && nc.companyId === 'de' && nc.kdNr === '' && nc.id === 'c9', 'X33d: a new customer has no customer number until an invoice is issued');
    const nv = P.newVehicle({ key: { hsn: '0035', tsn: 'ASL' }, hit: { make: 'Opel', model: 'Astra', engine: '1.6', kw: 85.2, ccm: 1598, fuel: 'Benzin', vehicleId: 77 } }, 'de', 'v9', 'c9');
    assert(nv.hsn === '0035' && nv.kba === '0035 ASL' && nv.make === 'Opel' && nv.model === 'Astra 1.6' && nv.engine_power_kw === '85' && nv.engine_displacement_cm3 === '1598' && nv.customerId === 'c9',
      'X33e: a catalogue hit becomes a complete vehicle record');
    const pv = P.newVehicle({ plate: 'hh ab 1' }, 'de', 'v8', '');
    assert(pv.plate === 'HH AB 1' && pv.make === '', 'X33f: a typed plate becomes a vehicle with the plate only');
    assert(src.includes('materializeParties()') && src.indexOf('const issue=async ()=>{\n      materializeParties();') > 0 && src.includes('if(draftMode){\n      materializeParties();') &&
      src.includes('newCustName') && src.includes('window.__invPendingVehicle'), 'X33g: new customer and vehicle are created only when the invoice is saved or issued');
    // X35: a part number typed in an invoice row fills the row
    assert(src.includes("classList.contains('c-sku')) return;\n      const tr=el.closest('tr')") && src.includes('WP.Teiltool.article(sku,tax).then(a=>{\n        if(!a || !tr.isConnected'),
      'X35: a part number typed in an invoice row fills name and price (local list, then Teiltool)');
    // X36: Teiltool from an open invoice returns the parts to the same draft
    { const app=fs.readFileSync(path.join(root,'js/app.js'),'utf8'), imp=fs.readFileSync(path.join(root,'js/teiltool-import.js'),'utf8');
      assert(app.includes("'wpinv='+invId") && /function openTeiltool\(vehicleId, invId\)/.test(app) && src.includes('openTeiltool(o.vehicleId||\'\', o.id)') && src.includes('window.__invAfterDraft'),
        'X36a: the Teiltool button saves the invoice as a draft and opens the shop with the draft id');
      assert(imp.includes('inv,') === false && imp.includes("p.inv && (db.invoices||[]).find(x=>x.id===p.inv && x.companyId===session.company.id && x.lifecycle==='draft')") && imp.includes('target.lines=(target.lines||[]).concat(lines)'),
        'X36b: a cart carrying an invoice id is added to that draft only (same company, still a draft)');
    }
    // X37: payment method of a new invoice or draft defaults to cash
    assert(src.includes("existing.payment!=='open'&&existing.payment)||'cash')===v"), 'X37: a new invoice (or a draft still on open) starts with cash; the owner can change it');
    // X38: cash is always listed in the payments dialog, greyed out while the TSE is not active
    { const app=fs.readFileSync(path.join(root,'js/app.js'),'utf8');
      assert(app.includes("} else methods.push(['cash',t('payCash')+' – '") && app.includes("${off?'disabled':''}"), 'X38: cash is listed in the payments dialog (disabled until the TSE is active)'); }
    // X39: the Teiltool button opens the shop on a typed (unsaved) vehicle; the pending vehicle is shown as chosen with a tick
    assert(src.includes("v=WP.InvoiceParties.newVehicle(pv,session.company.id,'tmp','')") && src.includes("say('✓ '+(ar?'سيُنشأ"), 'X39: Teiltool opens on the typed vehicle; the vehicle shows a tick');
    // X34: the preview button shows the invoice without saving anything
    assert(src.includes("id='mpreview'") && src.includes('window.__invPreview=true') &&
      src.indexOf('if(previewMode){ showInvoiceDraftPreview') > 0 &&
      src.indexOf('if(previewMode){ showInvoiceDraftPreview') < src.indexOf('if(draftMode){\n      materializeParties();') &&
      /db\.invoices=db\.invoices\.filter\(x=>x!==tmp\)/.test(src) && !/showInvoiceDraftPreview[\s\S]{0,1500}save\(\)/.test(src.slice(src.indexOf('function showInvoiceDraftPreview'), src.indexOf('window.showInvoiceDraftPreview'))),
      'X34: preview button renders a temporary copy, removes it again and never saves');
  }
};
