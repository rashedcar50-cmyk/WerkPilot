const CACHE='baymeister-v1.77.38';
const PRECACHE=[
  './','./index.html','./manifest.json','./icon.svg','./icon-192.png','./icon-512.png',
  './css/app.css?v=1.77.38','./i18n.js?v=1.77.38','./js/vendor/supabase-2.120.0.js','./supabase-config.js',
  './js/config.js?v=1.77.38','./js/diagnostics.js?v=1.77.38','./js/engine.js?v=1.77.38','./js/payments.js?v=1.77.38','./js/core.js?v=1.77.38','./js/autosiastik.js?v=1.77.38','./js/ocr.js?v=1.77.38','./js/cloud.js?v=1.77.38',
  './js/lookup.js?v=1.77.38','./js/quality.js?v=1.77.38','./js/schein-engine.js?v=1.77.38','./js/schein-wizard.js?v=1.77.38','./js/logo-invoice-data.js?v=1.77.38','./js/invoice-print.js?v=1.77.38','./js/e-invoice.js?v=1.77.38','./js/invoice-receive.js?v=1.77.38','./js/cash.js?v=1.77.38','./js/vendor/qrcode-1.4.4.js','./js/fiscal.js?v=1.77.38','./js/teiltool-import.js?v=1.77.38','./js/teiltool-bridge.js?v=1.77.38','./js/supplier-orders.js?v=1.77.38','./js/workshops-admin.js?v=1.77.38','./js/staff.js?v=1.77.38','./js/team.js?v=1.77.38','./js/activity.js?v=1.77.38','./js/pl24-import.js?v=1.77.38','./js/tax-book.js?v=1.77.38','./js/tax-export.js?v=1.77.38','./js/shop-docs.js?v=1.77.38','./js/teiltool-belege.js?v=1.77.38','./js/shop-admin.js?v=1.77.38','./js/print.js?v=1.77.38','./js/camera.js?v=1.77.38','./js/customers.js?v=1.77.38','./js/repairs.js?v=1.77.38','./js/invoice-edit.js?v=1.77.38','./js/backup.js?v=1.77.38','./js/numbering.js?v=1.77.38','./js/invoice-lifecycle.js?v=1.77.38','./js/invoice-drafts.js?v=1.77.38','./js/auth.js?v=1.77.38','./js/purchases.js?v=1.77.38','./js/expenses.js?v=1.77.38','./js/workshop-settings.js?v=1.77.38','./js/app.js?v=1.77.38','./logo-app.jpg','./logo-werkpilot.png','./logo-invoice.jpg'
];
self.addEventListener('install', e=>{
  e.waitUntil(caches.open(CACHE).then(c=>c.addAll(PRECACHE).catch(()=>{})));
  self.skipWaiting();
});
self.addEventListener('activate', e=>{
  e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', e=>{
  const req=e.request;
  const url=new URL(req.url);
  if(req.method==='POST' && /share-target/i.test(url.pathname)){
    e.respondWith((async()=>{
      try{
        const data=await req.formData();
        const file=data.get('image')||data.get('file')||[...data.values()].find(v=>v&&v.type&&String(v.type).startsWith('image/'));
        if(file && file.size){
          const cache=await caches.open('share-inbox');
          await cache.put('latest', new Response(file,{headers:{'content-type':file.type||'image/jpeg','x-filename':file.name||'whatsapp.jpg'}}));
        }
      }catch(err){}
      return Response.redirect('./index.html?share=1', 303);
    })());
    return;
  }
  if(req.method!=='GET') return;
  if(url.origin!==location.origin) return;
  if(/tesseract|jspdf|html2canvas|supabase\.co/i.test(url.href)) return;
  e.respondWith((async()=>{
    try{
      const net=await fetch(req);
      const copy=net.clone();
      caches.open(CACHE).then(c=>c.put(req, copy)).catch(()=>{});
      return net;
    }catch{
      const hit=await caches.match(req) || await caches.match('./index.html');
      return hit || new Response('offline', {status:503});
    }
  })());
});
