// Cash expenses reach the signed cash book once; booked ones are fixed. ChatGPT review 13.12.2026, P0-05.
const fs = require('fs'), path = require('path');
module.exports = async (assert, root) => {
  const src = fs.readFileSync(path.join(root, 'js/expenses.js'), 'utf8');
  const part = src.split('// <expense-cash>')[1].split('// </expense-cash>')[0];
  const plan = new Function(part + '; return expenseCashPlan;')();
  const today = '2026-12-14';
  const cash = (extra) => Object.assign({ id: 'x1', payment_method: 'cash', total_amount: 20, date: today }, extra);
  assert(plan({}, cash({ id: undefined }), true, today).book === true, 'X1: a new cash expense is booked as a withdrawal');
  assert(plan({}, cash({ id: undefined }), false, today).book === undefined && !plan({}, cash(), false, today).error,
    'X2: with the cash book off nothing is booked and nothing is blocked');
  assert(plan({}, { payment_method: 'bank', total_amount: 20, date: today }, true, today).book === undefined,
    'X3: a bank expense never touches the cash book');
  assert(plan({}, cash({ date: '2026-12-01' }), true, today).error === 'date', 'X4: a cash expense from the till needs today\'s date');
  assert(plan(cash({ cashOperation: 'op1' }), cash({ category: 'x' }), true, today).error === undefined,
    'X5: a booked expense can be relabelled');
  assert(plan(cash({ cashOperation: 'op1' }), cash({ total_amount: 25 }), true, today).error === 'booked' &&
    plan(cash({ cashOperation: 'op1' }), cash({ payment_method: 'bank' }), true, today).error === 'booked',
    'X6: amount and payment method of a booked expense are fixed');
  assert(!plan(cash(), cash({ note: 'renamed', date: '2026-11-01' }), true, today).error && !plan(cash(), cash({ date: '2026-11-01' }), true, today).book,
    'X7: an old cash expense that is only relabelled is not booked again');
  assert(plan(cash(), cash({ total_amount: 30 }), true, today).book === true, 'X8: a changed amount of an unbooked cash expense is booked');
  const cloud = fs.readFileSync(path.join(root, 'js/cloud.js'), 'utf8');
  assert(cloud.includes('cashOperation:x.cashOperation') && cloud.includes('cashOperation:(r.metadata'), 'X9: the cash link survives the cloud round trip');
};
