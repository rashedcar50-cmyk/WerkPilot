// DSFinV-K 2.4 Kassenbeleg-V1, gross amounts in the fixed five slots.
// BON_TYP differs from GV_TYP. A cash-only settlement must never tax the sale twice.
export const cases={
  sale:['RECEIPT','Beleg','Umsatz'],
  settlement:['RECEIPT','Beleg','Forderungsaufloesung'],
  deposit:['RECEIPT','Beleg','Einzahlung'],
  shop:['RECEIPT','Beleg',''], // Teiltool24: no second VAT, GV_TYP pending tax review.
  withdrawal:['RECEIPT','Beleg','Auszahlung'],
  opening:['RECEIPT','Beleg','Anfangsbestand'],
  training:['TRAINING','AVTraining','Training']
};
const buckets=['NORMAL','REDUCED_1','SPECIAL_RATE_1','SPECIAL_RATE_2','NULL'];
const cents=n=>Math.round(Number(n)*100);
const money=n=>(n/100).toFixed(2);
export function fail(code){ throw new FiscalError(code); }
export class FiscalError extends Error {}

// 3.0 has two distinct processes. Do not send a guessed schema to the v2 API.
export function processV3(op,invoice){
  return {enabled:false,steps:[{processType:'Positionen-V2',lines:invoice?.metadata?.lines},
    {processType:'Kassenbeleg-V2',amount:op.amount}]};
}
function saleAmounts(doc,amount){
  const md=doc?.metadata;
  if(!md?.lines?.length || Math.abs(amount)!==cents(doc.total)) fail('VAT_REVIEW');
  const net=new Map();
  for(const l of md.lines){
    const rate=Number(l.tax==null || l.tax===''?md.taxPercent:l.tax);
    if(![19,7,0].includes(rate)) fail('VAT_REVIEW');
    const value=Number(l.qty??1)*Number(l.price);
    const n=Math.sign(value)*Math.round(Math.abs(value*100)+Number.EPSILON*Math.abs(value*100));
    net.set(rate,(net.get(rate)||0)+n);
  }
  const slots=[0,0,0,0,0], rates=[...net.keys()].sort((a,b)=>b-a);
  const sum=[...net.values()].reduce((a,b)=>a+b,0), discount=cents(md.discount||0);
  let rest=discount;
  for(const [i,r] of rates.entries()){
    const n=net.get(r);
    const part=i===rates.length-1?rest:Math.min(rest,Math.round(discount*n/sum));
    rest-=part;
    const basis=n-part;
    // Preserve the frozen total, including the historical 42.50 half-cent convention.
    slots[r===19?0:r===7?1:4]=rates.length===1?amount:Math.sign(amount)*(basis+Math.round(basis*r/100));
  }
  if(slots.reduce((a,b)=>a+b,0)!==amount) fail('VAT_REVIEW');
  return slots;
}
export function processData(op,invoice){
  if(op.dsfinvk_version==='3.0') return processV3(op,invoice);
  if(op.dsfinvk_version && op.dsfinvk_version!=='2.4') fail('VERSION_UNSUPPORTED');
  const amount=cents(op.amount);
  if(!Number.isSafeInteger(amount)) fail('VAT_REVIEW');
  let kind=op.kind;
  if(kind==='deposit' && op.idempotency_key?.startsWith('teiltool:')) kind='shop';
  if(kind==='refund' || kind==='sale'){
    if(!invoice?.date) fail('VAT_REVIEW');
    // Later payment, deferred payment or collection in instalments: no new turnover.
    const deferred=invoice.date<op.business_date || ['open','bank'].includes(invoice.metadata?.payment) ||
      Math.abs(amount)!==cents(invoice.total);
    if(kind==='refund' && !op.reverses) fail('REFUND_REVIEW');
    kind=deferred?'settlement':'sale';
  }
  if(!Object.hasOwn(cases,kind)) fail('VAT_REVIEW');
  const [receipt_type,label,gv]=cases[kind];
  const slots=kind==='sale'?saleAmounts(invoice,amount):[0,0,0,0,amount];
  const receipt={receipt_type,amounts_per_vat_rate:buckets.map((vat_rate,i)=>({vat_rate,amount:money(slots[i])})),
    amounts_per_payment_type:[{payment_type:'CASH',amount:money(amount)}]};
  return {enabled:true,processType:'Kassenbeleg-V1',processData:label+'^'+slots.map(money).join('_')+'^'+money(amount)+':Bar',
    gv,schema:{standard_v1:{receipt}}};
}
