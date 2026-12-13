/* BayMeister screens */
function vehicleOf(vid){ return (typeof rowById==='function' && rowById('vehicles',vid)) || (db.vehicles||[]).find(x=>x.id===vid); }
function customerOf(cid){ return (typeof rowById==='function' && rowById('customers',cid)) || (db.customers||[]).find(c=>c.id===cid); }
function waBtn(sel, cls){
  const lab=(typeof t==='function' && t('fromWhatsApp') && t('fromWhatsApp')!=='fromWhatsApp') ? t('fromWhatsApp') : 'WhatsApp';
  return `<button type="button" class="btn btn-wa ${cls||''}" onclick="pickWhatsApp('${sel}')"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2 22l5.25-1.38c1.45.79 3.08 1.21 4.79 1.21 5.46 0 9.91-4.45 9.91-9.91S17.5 2 12.04 2zm5.89 14.09c-.25.7-1.45 1.29-2.02 1.37-.52.07-1.17.1-1.89-.12-.43-.13-.99-.32-1.7-.63-3-1.3-4.96-4.33-5.11-4.53-.15-.2-1.25-1.66-1.25-3.17 0-1.5.79-2.24 1.07-2.54.28-.3.61-.37.81-.37h.58c.19 0 .44-.07.69.53.25.61.85 2.08.93 2.23.07.15.12.32.02.52-.1.2-.15.32-.3.5-.15.17-.31.38-.45.51-.15.15-.3.31-.13.6.17.3.76 1.25 1.63 2.03 1.12 1 2.07 1.31 2.36 1.46.3.15.47.12.64-.07.17-.2.74-.86.94-1.16.2-.3.4-.25.67-.15.28.1 1.75.83 2.05.98.3.15.5.22.57.34.07.12.07.7-.18 1.4z"/></svg> ${lab}</button>`;
}
window.waBtn=waBtn;
function customerOfVehicle(vid){
  const v = (typeof vehicleOf==='function') ? vehicleOf(vid) : ((db.vehicles||[]).find(x=>x.id===vid));
  if(v && v.customerId) return customerOf(v.customerId);
  return null;
}
function customerName(cid){ const c=customerOf(cid); return (c&&(c.companyName||c.name))||'-'; }
function vehicleName(vid){ const v=vehicleOf(vid); return v?`${v.plate||v.vin||'-'} · ${v.make||''} ${v.model||''}`:'-'; }
window.vehicleOf=vehicleOf; window.customerOf=customerOf; window.customerOfVehicle=customerOfVehicle;
window.customerName=customerName; window.vehicleName=vehicleName;
function nav(){
 return [
  ['dashboard', t('dash')],['customers', t('customers')],['vehicles', t('vehicles')],['repairs', t('repairs')],['appointments', t('appointments')],
  ['estimates', t('estimates')],['invoices', t('invoices')],['purchases', t('purchases')],
  ['ttBelege', (typeof db!=='undefined'&&db.settings&&db.settings.uiLang==='ar')?'مستندات تايلتول':'Teiltool-Belege'],
  ['inventory', t('inventory')],['employees', t('employees')],['expenses', t('expenses')],
  ['taxbook', (typeof db!=='undefined'&&db.settings&&db.settings.uiLang==='ar')?'المحاسبة الضريبية':'Steuerbuchhaltung'],
  ['journal', t('journal')],['cashbook', 'Kassenbuch'],['reports', t('reports')],['integrations', t('integrations')],
  ['audit', t('audit')],['help', t('help')||'Hilfe'],['settings', t('settings')],['studio', t('studio')]
 ].concat(typeof isDev==='function'&&isDev()?[['workshops', (typeof db!=='undefined'&&db.settings&&db.settings.uiLang==='ar')?'الورش':'Werkstätten'],['shopAdmin', (t('shopAdmin')!=='shopAdmin'&&t('shopAdmin'))||'Shop'],['supplierOrders', (t('supplierOrders')!=='supplierOrders'&&t('supplierOrders'))||'Lieferantenbestellungen']]:[]);
}

// Login-unification (2026-11-13): login is now a direct Supabase sign-in
// -- there is no separate local username/password check left to pass
// first. This is the actual fix for the original cross-device report:
// the old flow checked a LOCAL, per-device password and only tried the
// cloud as an optional, silently-tolerated afterthought, so two devices
// with two independently-set local passwords behaved like two different
// accounts even though both pointed at the same cloud identity. Now the
// same email+password genuinely has to work the same way everywhere,
// because it IS the one real account, checked against the one real
// database, every time.
// The owner's own workshop keeps its TABAH AUTO logo; every other workshop sees the program's logo.
// Owner 03.12.2026: an eye button in the account password fields shows or hides what was typed.
// Only the login and "new password" fields -- never the key fields of the developer pages.
const PW_EYE_FIELDS='#lp,#rp1,#rp2,#newpass';
function pwEyeEnhance(){
  document.querySelectorAll(PW_EYE_FIELDS).forEach(inp=>{
    if(inp.dataset.eye) return; inp.dataset.eye='1';
    const wrap=document.createElement('span'); wrap.className='pw-wrap';
    inp.parentNode.insertBefore(wrap,inp); wrap.appendChild(inp);
    const b=document.createElement('button'); b.type='button'; b.className='pw-eye'; b.textContent='👁';
    const label=()=>{ const shown=inp.type==='text'; b.setAttribute('aria-label',shown?'Passwort verbergen':'Passwort anzeigen'); b.title=b.getAttribute('aria-label'); b.classList.toggle('on',shown); };
    b.onclick=()=>{ inp.type=inp.type==='password'?'text':'password'; label(); try{ inp.focus(); }catch(e){} };
    label(); wrap.appendChild(b);
  });
}
if(typeof document!=='undefined' && typeof MutationObserver!=='undefined'){
  try{ new MutationObserver(()=>pwEyeEnhance()).observe(document.documentElement,{childList:true,subtree:true}); }catch(e){}
}
function appLogo(){
  const own=(typeof session!=='undefined'&&session&&session.company&&session.company.id)==='de';
  // A workshop that uploaded its own logo (settings) sees it in the menu and on its invoices.
  let mine=''; try{ if(typeof workshop==='function'&&session&&session.company) mine=workshop().workshopLogo||''; }catch(e){}
  if(mine) return {src:mine,alt:(session.company.name||'Logo')};
  return own?{src:'logo-app.jpg',alt:'TABAH AUTO'}:{src:'logo-werkpilot.png',alt:'WerkPilot'};
}
// Design 2026 (owner 29.11./03.12.2026): navy sidebar with icons, white cards, orange actions.
const NAV_ICONS={dashboard:'M4 4h7v9H4zM13 4h7v5h-7zM13 11h7v9h-7zM4 15h7v5H4z',customers:'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.6-6 8-6s8 2 8 6',
 vehicles:'M5 16l1.5-5.5A2 2 0 0 1 8.4 9h7.2a2 2 0 0 1 1.9 1.500L19 16M4 16h16v3H4zM7.5 19v1.500M16.5 19v1.500',repairs:'M4 5h16v14H4zM4 10h16M9 5v14',
 appointments:'M5 5h14v15H5zM5 10h14M9 3v4M15 3v4',estimates:'M6 3h9l4 4v14H6zM9 12h7M9 16h4',invoices:'M6 3h9l4 4v14H6zM9 12h7M9 16h7M9 8h3',
 purchases:'M3 4h2l2.5 11h10L20 7H6.5M9 19.500h.01M17 19.500h.01',inventory:'M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8',employees:'M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM2.500 20c0-3.500 3-5 6.500-5s6.500 1.500 6.500 5M17 11a3 3 0 1 0-1-5.800M18 15c2.200.4 3.500 1.800 3.500 4.500',
 expenses:'M4 7h16v11H4zM4 11h16M8 15h3',taxbook:'M6 3h12v18H6zM9 7h6M9 11h2M13 11h2M9 15h2M13 15h2',ttBelege:'M7 3h10v18l-2.5-1.5L12 21l-2.5-1.5L7 21zM9.5 8h5M9.5 12h5M9.5 16h3',journal:'M5 4h13v16H5zM9 4v16M12 9h3M12 13h3',cashbook:'M3 6h18v13H3zM3 10h18M7 15h3',reports:'M4 20V10M10 20V4M16 20v-7M21 20H3',
 integrations:'M9 7H6a4 4 0 0 0 0 8h3M15 7h3a4 4 0 0 1 0 8h-3M8 11h8',audit:'M12 3l8 3v6c0 4.500-3.200 7.800-8 9-4.800-1.200-8-4.500-8-9V6zM9 12l2 2 4-4',help:'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.500 9.500a2.500 2.500 0 1 1 3.500 2.300c-.700.400-1 1-1 1.700M12 17h.01',
 settings:'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12l2-1-2-3.500-2 .700-1.700-1L15 5h-4l-.300 2.200-1.700 1-2-.700L5 11l2 1v2l-2 1 2 3.500 2-.700 1.700 1L11 21h4l.300-2.200 1.700-1 2 .700 2-3.500-2-1z',
 studio:'M8 8l-4 4 4 4M16 8l4 4-4 4M13 5l-2 14',shopAdmin:'M4 9l1.500-5h13L20 9M4 9v11h16V9M4 9h16M9 20v-6h6v6',workshops:'M3 21V9l6-4v4l6-4v4l6-4v16zM7 21v-5h4v5M15 13h2M15 17h2',supplierOrders:'M3 7h11v9H3zM14 10h4l3 3v3h-7M7 19.500h.01M17 19.500h.01',shop:'M14 6l4 4-9 9H5v-4zM13 7l4 4'};
function navIcon(k){ const d=NAV_ICONS[k]||'M5 12h14'; return '<svg class="nav-ico" aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round"><path d="'+d+'"/></svg>'; }
const D26_TEXT={de:{newJob:'Neuer Auftrag',dueToday:'heute angenommen',waitParts:'wartet auf Teile',openInv:'Offene Rechnungen',unpaidN:'Rechnungen unbezahlt',jobsToday:'Fahrzeuge in der Werkstatt',allJobs:'Alle Aufträge',veh:'FAHRZEUG',cust:'KUNDE',work:'ARBEIT',status:'STATUS',quick:'SCHNELL STARTEN',qInv:'Neue Rechnung',qCust:'Kunde anlegen',qVeh:'Fahrzeug anlegen / Fahrzeugschein scannen',qShop:'Teile bei Teiltool bestellen',unpaid:'UNBEZAHLTE RECHNUNGEN',noUnpaid:'Keine offenen Rechnungen.',allInv:'Alle Rechnungen'},
 ar:{newJob:'أمر جديد',dueToday:'استُلمت اليوم',waitParts:'بانتظار القطع',openInv:'فواتير مفتوحة',unpaidN:'فواتير غير مدفوعة',jobsToday:'السيارات في الورشة',allJobs:'كل الأوامر',veh:'السيارة',cust:'الزبون',work:'العمل',status:'الحالة',quick:'بدء سريع',qInv:'فاتورة جديدة',qCust:'إضافة زبون',qVeh:'إضافة سيارة / مسح الرخصة',qShop:'طلب قطع من Teiltool',unpaid:'فواتير غير مدفوعة',noUnpaid:'لا توجد فواتير مفتوحة.',allInv:'كل الفواتير'}};
function D26(k){ const l=(db&&db.settings&&db.settings.uiLang)||'de'; return (D26_TEXT[l]&&D26_TEXT[l][k])||D26_TEXT.de[k]||k; }
function login(){
 applyUiLang();
 $('#app').innerHTML=`<div class="login-screen"><div class="login-card">
 <div class="brand-mark"><img class="app-logo login-logo" src="logo-werkpilot.png" alt="WerkPilot – Werkstattsoftware"></div>
 <div class="field"><label>${t('resetPasswordEmailLabel')}</label><input id="lu" type="email" autocomplete="username" autocapitalize="off" spellcheck="false"></div>
 <div class="field"><label>${t('pass')}</label><input id="lp" type="password" autocomplete="current-password"></div>
 <div class="field"><label>${t('language')}</label><select id="loginLang" class="lang-sel" data-lang="${esc(db.settings.uiLang||'de')}">${langOptions(db.settings.uiLang||'de')}</select></div>
 <button class="btn primary full" id="loginBtn">${t('login')}</button>
 <p style="margin-top:10px"><a href="#" id="forgotPassLink">${t('forgotPassword')}</a></p>
 <div class="login-fail" id="loginErr"></div>
 <div class="wp-pitch"><b>WerkPilot – Werkstattsoftware</b><br>Kunden, Fahrzeuge, Aufträge, Rechnungen und E-Rechnung für Kfz-Werkstätten. Zugang nur auf Einladung: <a href="mailto:teiltool.de@gmail.com?subject=WerkPilot%20Zugang">Zugang anfragen</a></div>
 <p class="muted" style="margin-top:14px;font-size:.8rem"><a href="impressum.html">${t('impressum')}</a> · <a href="privacy.html">${t('privacy')}</a></p>
 </div></div>`;
 if(typeof scrubUiLang==='function') scrubUiLang($('#app'));
 window._loginFails = window._loginFails || 0;
 const lg=$('#loginLang');
 if(lg){ lg.onchange=()=>{db.settings.uiLang=lg.value;save();login();}; }
 if($('#forgotPassLink')) $('#forgotPassLink').onclick=(e)=>{ e.preventDefault(); forgotPasswordModal(); };
 $('#loginBtn').onclick=async ()=>{
  if(lg) {db.settings.uiLang=lg.value;save();}
  if(window._loginFails>=5) return $('#loginErr').textContent=t('loginBlocked');
  const email=$('#lu').value.trim(), pass=$('#lp').value;
  if(!email || !pass){ window._loginFails++; $('#loginErr').textContent=t('loginBad'); return toast(t('loginBad')); }
  if(!(window.WP && WP.CloudAuth && WP.CloudAuth.cloudAuthAvailable())){
    $('#loginErr').textContent=t('cloudOffline'); return toast(t('cloudOffline'));
  }
  $('#loginBtn').disabled=true;
  let r;
  try{ r=await WP.CloudAuth.signInCloud(email, pass); } finally { $('#loginBtn').disabled=false; }
  if(!r || !r.ok){ window._loginFails++; $('#loginErr').textContent=t('loginBad'); return toast(t('loginBad')); }
  window._loginFails=0;
  completeLogin(r.user);
 };
}

// The one place a session is actually granted, now fed only by a real,
// just-verified Supabase user (see login() above) -- never a local
// record whose password could silently drift from the cloud's.
async function completeLogin(user){
  // Login button and session restore can both arrive here; only one runs.
  if(window._wpLoginBusy || session) return;
  window._wpLoginBusy=true; setTimeout(()=>{ window._wpLoginBusy=false; },8000);
  const startPage=(location.search.match(/[?&]page=([a-z]+)/)||[])[1]||'dashboard';
  const profile=resolveCloudProfile(user.email);
  // Which workshops does this login belong to? (see applyCloudMemberships)
  // Only a membership the server confirmed opens a workshop (settleMemberships in core.js).
  let m=null;
  try{
    if(window.WP && WP.CloudAuth && WP.CloudAuth.loadMemberships)
      m=await Promise.race([WP.CloudAuth.loadMemberships(), new Promise(r=>setTimeout(()=>r(null),6000))]);
  }catch(e){ m=null; }
  const access=settleMemberships(profile, m, user.user_metadata);
  session={user:profile, company:null, page:startPage};
  const vis=visibleCompanies();
  if(access==='none'||access==='unknown'||!vis.length){
    session=null; window._wpLoginBusy=false; save();
    try{ await WP.CloudAuth.signOutCloud(); }catch(e){}
    const ar=db.settings.uiLang==='ar';
    const msg=access==='none' ? (ar?'هذا الحساب غير مرتبط بأي ورشة فعّالة.':'Dieses Konto gehört zu keiner aktiven Werkstatt.')
                              : (ar?'تعذر التحقق من عضوية الورشة. تحقق من الإنترنت وحاول مجدداً.':'Die Werkstatt-Zugehörigkeit konnte nicht geprüft werden. Bitte Internet prüfen und erneut anmelden.');
    const le=document.getElementById('loginErr'); if(le) le.textContent=msg;
    if(typeof toast==='function') toast(msg);
    return;
  }
  // Reopen the workshop that was open last (e.g. when the Teiltool cart
  // opens the app in a new tab), not always the first one.
  session.company=vis.find(c=>c.id===db.settings.lastCompanyId)||vis[0];
  profile.role=roleForCompany(profile, session.company.id);
  window._wpLoginBusy=false;
  audit('login');
  try{ if(window.WP&&WP.Team&&WP.Team.autoClockIn) setTimeout(()=>WP.Team.autoClockIn(),1500); }catch(e){}   // opening the app = "Kommen" (owner 10.12.2026)
  db.settings.cloudAuthError='';
  db.settings.cloudAuthCheckedAt=new Date().toISOString();
  save();
  // manual:true -- a fresh login is itself a deliberate re-authentication;
  // retry even records previously stuck on a company/auth error instead
  // of leaving them skipped until an extra explicit "sync now" tap.
  syncAllCloud(true).finally(async ()=>{
    WP.run("afterLogin", session);
    if(/share=1/.test(location.search) || await consumeSharedWhatsApp()){
      session.page='customers';
      render();
      setTimeout(()=>{
        customerModal();
        setTimeout(()=>{
          applySharedFileTo('#doc');
          if(window._sharedWaFile) ingestScheinFile(window._sharedWaFile);
        }, 250);
      }, 200);
    } else {
      render();
      // A cart handed over from Teiltool opens as an invoice draft.
      if(window.WP && WP.TeiltoolImport) try{ WP.TeiltoolImport.consume(); }catch(e){}
    }
  });
}

// Cloud identity fix (2026-11-08): request-a-reset-link modal, reached
// from the login screen's "Forgot password?" link. Always shows the
// SAME generic message regardless of whether the typed email is
// actually linked to any account -- see js/auth.js's
// requestPasswordReset for why that's safe to do unconditionally
// (Supabase's own resetPasswordForEmail already never reveals which
// case it was).
function forgotPasswordModal(){
  applyUiLang();
  const cloudAvailable=window.WP && WP.CloudAuth && WP.CloudAuth.cloudAuthAvailable();
  $('#modalRoot').innerHTML=`<div class="modal-back"><div class="modal">
   <div class="modal-head"><h2>${t('resetPasswordTitle')}</h2><button type="button" class="btn ghost small" id="fpClose">✕</button></div>
   ${cloudAvailable?`
   <p class="muted" style="margin:0 0 12px">${t('resetPasswordHint')}</p>
   <div class="field"><label>${t('resetPasswordEmailLabel')}</label><input id="fpEmail" type="email" autocomplete="email" placeholder="name@example.com"></div>
   <div id="fpMsg" class="muted" style="margin:8px 0"></div>
   <div class="toolbar" style="margin-top:14px"><button class="btn primary" id="fpSend">${t('resetPasswordSendBtn')}</button></div>
   `:`<p class="muted">${t('resetPasswordUnavailable')}</p>`}
  </div></div>`;
  if(typeof scrubUiLang==='function') try{ scrubUiLang($('#modalRoot')); }catch(e){}
  if($('#fpClose')) $('#fpClose').onclick=closeModal;
  if($('#fpSend')) $('#fpSend').onclick=async()=>{
    const email=$('#fpEmail').value.trim();
    const msg=$('#fpMsg');
    if(!email){ msg.textContent=t('resetPasswordEmailLabel'); return; }
    $('#fpSend').disabled=true;
    await WP.CloudAuth.requestPasswordReset(email);
    // Deliberately the SAME message whether or not this email is
    // actually registered -- never branch this on the result.
    msg.textContent=t('resetPasswordSentGeneric');
    $('#fpSend').disabled=false;
  };
}
window.forgotPasswordModal=forgotPasswordModal;

// Cloud identity fix (2026-11-08): the screen a user lands on after
// clicking the link from the password-reset email. Shown instead of
// the normal login screen whenever the URL carries Supabase's recovery
// marker (see js/auth.js's isRecoveryLink). Handles an invalid/expired
// link with one clear, combined message rather than silently failing.
function passwordResetScreen(){
  applyUiLang();
  const info=(WP.CloudAuth.linkInfo&&WP.CloudAuth.linkInfo())||{};
  const ar=((typeof db!=='undefined'&&db&&db.settings)||{}).uiLang==='ar';
  const tx=(de,a)=>ar?a:de;
  const title=info.invite?tx('Willkommen bei WerkPilot','مرحباً بك في WerkPilot'):t('resetPasswordSetTitle');
  const hint=info.invite?tx('Legen Sie jetzt Ihr eigenes Passwort fest. Danach sind Sie sofort angemeldet.','اختر الآن كلمة السر الخاصة بك، وبعدها تدخل إلى البرنامج مباشرة.'):t('resetPasswordSetHint');
  const expiredHtml=`<h2>${tx('Link abgelaufen oder bereits benutzt','الرابط منتهي الصلاحية أو استُخدم من قبل')}</h2>
   <p class="muted" style="margin:0 0 12px">${tx('Geben Sie Ihre E-Mail-Adresse ein. Sie erhalten sofort einen neuen Link zum Festlegen des Passworts.','أدخل إيميلك وسيصلك فوراً رابط جديد لتعيين كلمة السر.')}</p>
   <div class="field"><label>E-Mail</label><input id="rpMail" type="email" autocomplete="email"></div>
   <div class="login-fail" id="rpErr"></div>
   <button class="btn primary full" id="rpResend">${tx('Neuen Link senden','أرسل رابطاً جديداً')}</button>`;
  const formHtml=`<h2>${title}</h2>
   <p class="muted" style="margin:0 0 12px">${hint}</p>
   <div class="field"><label>${t('newPassword')}</label><input id="rp1" type="password" autocomplete="new-password"></div>
   <div class="field"><label>${t('newPasswordConfirm')}</label><input id="rp2" type="password" autocomplete="new-password"></div>
   <p class="muted" style="margin:0 0 8px;font-size:.9em">${tx('Mindestens 8 Zeichen.','8 أحرف على الأقل.')}</p>
   <div class="login-fail" id="rpErr"></div>
   <button class="btn primary full" id="rpSave">${tx('Passwort speichern und anmelden','حفظ كلمة السر والدخول')}</button>`;
  $('#app').innerHTML=`<div class="login-screen"><div class="login-card">
   <div class="brand-mark"><img class="app-logo login-logo" src="logo-werkpilot.png" alt="WerkPilot – Werkstattsoftware"></div>
   ${info.expired?expiredHtml:formHtml}
   <p style="margin-top:14px"><a href="#" id="rpBackToLogin">${t('login')}</a></p>
  </div></div>`;
  if(typeof scrubUiLang==='function') scrubUiLang($('#app'));
  if(typeof pwEyeEnhance==='function') try{ pwEyeEnhance(); }catch(e){}
  $('#rpBackToLogin').onclick=(e)=>{ e.preventDefault(); WP.CloudAuth.clearRecoveryParamsFromUrl(); login(); };
  const showExpired=()=>{ WP.CloudAuth.clearRecoveryParamsFromUrl(); history.replaceState(null,'',WP.CloudAuth.redirectBase()+'#error_code=otp_expired'); passwordResetScreen(); };
  if(info.expired){
    $('#rpResend').onclick=async()=>{
      const mail=String($('#rpMail').value||'').trim(), err=$('#rpErr');
      if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)){ err.textContent=tx('Bitte eine gültige E-Mail-Adresse eingeben.','أدخل إيميلاً صحيحاً.'); return; }
      await WP.CloudAuth.requestPasswordReset(mail);
      err.textContent=''; toast(t('resetPasswordSentGeneric')); WP.CloudAuth.clearRecoveryParamsFromUrl(); login();
    };
    return;
  }
  $('#rpSave').onclick=async()=>{
    const p1=$('#rp1').value, p2=$('#rp2').value, err=$('#rpErr');
    if(!p1 || p1.length<8){ err.textContent=tx('Das Passwort muss mindestens 8 Zeichen haben.','يجب ألا تقل كلمة السر عن 8 أحرف.'); return; }
    if(p1!==p2){ err.textContent=t('setPasswordMismatch'); return; }
    $('#rpSave').disabled=true;
    const r=await WP.CloudAuth.completePasswordReset(p1);
    $('#rpSave').disabled=false;
    if(!r.ok){
      const m=String((r.error&&(r.error.code||r.error.message))||'');
      if(/expired|invalid|otp|not.?found|no-recovery-session/i.test(m)) return showExpired();
      err.textContent=(r.error&&r.error.message)||t('resetLinkInvalid'); return;
    }
    // Owner 04.12.2026: after setting the password the workshop is in the program right away.
    WP.CloudAuth.clearRecoveryParamsFromUrl();
    toast(tx('Passwort gespeichert. Willkommen!','حُفظت كلمة السر. أهلاً بك!'));
    login();
    try{ const rs=WP.CloudAuth.restoreCloudSession&&await WP.CloudAuth.restoreCloudSession(); if(rs&&rs.ok&&!session&&document.getElementById('loginBtn')) completeLogin(rs.user); }catch(e){}
  };
}
window.passwordResetScreen=passwordResetScreen;

function boot(){
  if(window.WP && WP.CloudAuth && WP.CloudAuth.isRecoveryLink()){ return passwordResetScreen(); }
  login();
  // Still signed in on this browser (server-checked)? Then open the app
  // without asking for the password again. "Logout" ends this.
  if(window.WP && WP.CloudAuth && WP.CloudAuth.restoreCloudSession){
    WP.CloudAuth.restoreCloudSession().then(r=>{
      if(r && r.ok && !session && document.getElementById('loginBtn')) completeLogin(r.user);
    }).catch(()=>{});
  }
}
window.boot=boot;

function closeMobileMenus(){
  const side=$('#side'); if(side) side.classList.remove('open');
  const slot=$('#toolsSlot'); if(slot) slot.classList.remove('open');
  const scrim=$('#navScrim'); if(scrim) scrim.classList.remove('on');
  document.body.classList.remove('nav-open');
}
function shopUrl(){
  const w=typeof workshop==='function'?workshop():{};
  return String(w.shopUrl||db.settings.shopUrl||'').trim();
}
// Opens the Teiltool parts shop. With a vehicle that has its KBA numbers
// (HSN/TSN) the shop opens directly on the parts for that vehicle.
const TEILTOOL_URL='https://teiltool24.de';
function teiltoolUrl(vehicleId){
  const w=typeof workshop==='function'?workshop():{};
  const base=String(w.teiltoolUrl||db.settings.teiltoolUrl||TEILTOOL_URL).trim().replace(/\/+$/,'');
  // vehicleId: a stored vehicle's id, or the vehicle data itself (the vehicle form before it is saved).
  const v=vehicleId && typeof vehicleId==='object' ? vehicleId : (vehicleId && typeof vehicleOf==='function' ? vehicleOf(vehicleId) : null);
  const hsn=String(v&&v.hsn||'').trim(), tsn=String(v&&v.tsn||'').trim().toUpperCase().slice(0,3);
  // wp=1 tells the shop the visitor comes from the workshop program, so the
  // cart offers "send to workshop program".
  if(/^[0-9]{4}$/.test(hsn) && /^[A-Z0-9]{3}$/.test(tsn)) return base+'/pages/fahrzeugsuche?hsn='+hsn+'&tsn='+tsn+'&wp=1';
  // A vehicle chosen from the catalogue (no KBA number): open the shop on
  // exactly this catalogue vehicle instead of whatever it showed last.
  const cid=String(v&&v.catalogVehicleId||'').trim();
  if(/^[0-9]{1,9}$/.test(cid) && v.make && v.model){
    const q=new URLSearchParams({fzv:cid, mk:String(v.make).slice(0,40), md:String(v.model).slice(0,80)});
    const kw=Number(v.engine_power_kw), cc=Number(v.engine_displacement_cm3);
    if(kw>0) q.set('kw',String(kw)); if(cc>0) q.set('cc',String(cc)); if(v.fuel_type) q.set('fu',String(v.fuel_type).slice(0,20));
    q.set('wp','1');
    return base+'/pages/fahrzeugsuche?'+q.toString();
  }
  // A vehicle the shop cannot identify (no KBA number, no catalogue id):
  // never let the shop show the vehicle it had open last. fzneu=1 clears it,
  // and make/model/year are shown as a hint so the right type can be chosen.
  if(v){
    const q=new URLSearchParams({fzneu:'1'});
    if(v.make) q.set('mk',String(v.make).slice(0,40));
    if(v.model) q.set('md',String(v.model).slice(0,80));
    if(/^(19|20)[0-9]{2}$/.test(String(v.year||'').trim())) q.set('bj',String(v.year).trim());
    q.set('wp','1');
    return base+'/pages/fahrzeugsuche?'+q.toString();
  }
  return base+'/pages/fahrzeugsuche?wp=1';
}
// The new shop design is live (theme 199720829261 published), so the shop opens normally on its own
// domain, without a theme preview (owner 04.12.2026: the preview showed the Shopify preview bar).
// A workshop can still set "teiltoolThemeId" to a theme number to open a preview theme on purpose.
const TEILTOOL_PREVIEW_THEME='';
function teiltoolOpenUrl(vehicleId){
  const u=teiltoolUrl(vehicleId);
  const w=typeof workshop==='function'?workshop():{};
  const theme=String(w.teiltoolThemeId||db.settings.teiltoolThemeId||TEILTOOL_PREVIEW_THEME).trim();
  if(!/^[0-9]{6,20}$/.test(theme)) return u;
  return u+(u.indexOf('?')>=0?'&':'?')+'preview_theme_id='+theme;
}
function openTeiltool(vehicleId){ window.open(teiltoolOpenUrl(vehicleId),'_blank','noopener'); }
function openPartsShop(){
  const u=shopUrl();
  if(!u){ toast('Shop-URL in Einstellungen eintragen'); return; }
  window.open(u,'_blank','noopener');
}
function bindShellEvents(){
 $$('[data-page]').forEach(b=>b.onclick=()=>{ closeMobileMenus(); goPage(b.dataset.page); });
 if($('#shopBtn')) $('#shopBtn').onclick=()=>{ closeMobileMenus(); openPartsShop(); };
 if($('#shopBtnTop')) $('#shopBtnTop').onclick=()=>{ closeMobileMenus(); openPartsShop(); };
 if($('#backBtn')) $('#backBtn').onclick=()=>{ closeMobileMenus(); goBack(); };
 const lo=$('#logout');
 if(lo) lo.onclick=async ()=>{audit('logout'); try{ if(WP.Team&&WP.Team.autoClockOut) await WP.Team.autoClockOut(); }catch(e){} try{ if(WP.Activity) await WP.Activity.flush(); }catch(e){} try{ await WP.CloudAuth.signOutCloud(); }catch(e){} session=null; const f=$('#devFab'); if(f)f.remove(); const p=$('#devPanel'); if(p)p.remove(); login()};
 if($('#company')) $('#company').onchange=e=>{
   const next=visibleCompanies().find(c=>c.id===e.target.value);
   if(!next) return;
   closeMobileMenus();
   session.company=next;
   session.user.role=roleForCompany(session.user,next.id);
   db.settings.lastCompanyId=next.id;
   save(); session.page='dashboard';
   syncAllCloud().finally(()=>render(true));
 };
 if($('#addWorkshop')) $('#addWorkshop').onclick=()=>{ closeMobileMenus(); newWorkshopModal(); };
 if($('#uiLangTop')) $('#uiLangTop').onchange=e=>{closeMobileMenus();db.settings.uiLang=e.target.value;save(true);applyUiLang();render(true);};
 if($('#menu')) $('#menu').onclick=()=>{
   const slot=$('#toolsSlot'); if(slot) slot.classList.remove('open');
   const side=$('#side');
   const open=!side.classList.contains('open');
   side.classList.toggle('open', open);
   const scrim=$('#navScrim'); if(scrim) scrim.classList.toggle('on', open);
   document.body.classList.toggle('nav-open', open);
 };
 if($('#moreBtn')) $('#moreBtn').onclick=e=>{
   e.preventDefault();
   e.stopPropagation();
   const side=$('#side'); if(side) side.classList.remove('open');
   const scrim=$('#navScrim'); if(scrim) scrim.classList.remove('on');
   document.body.classList.remove('nav-open');
   const slot=$('#toolsSlot'); if(!slot) return;
   slot.classList.toggle('open');
 };
 if($('#navScrim')) $('#navScrim').onclick=closeMobileMenus;
 if(!window._menuHideBound){
   window._menuHideBound=true;
   document.addEventListener('click', function(ev){
     const slot=$('#toolsSlot');
     if(!slot || !slot.classList.contains('open')) return;
     if(slot.contains(ev.target) || (ev.target.closest && ev.target.closest('#moreBtn'))) return;
     closeMobileMenus();
   });
 }
 const qs=$('#qsearch');
 if(qs){
  qs.onkeydown=e=>{
   if(e.key==='Enter'){
     const q=qs.value.trim();
     if(!q) return;
     showSearchResults(q);
   }
  };
 }
}
function markActivePage(){
 $$('[data-page]').forEach(b=>b.classList.toggle('active', b.dataset.page===session.page));
}
function render(force){
 applyUiLang();
 if(typeof flushRows==='function') flushRows();
 document.documentElement.style.setProperty('--font',db.settings.font+'px');
 const lang=db.settings.uiLang||'de';
 const uid=session&&session.user&&session.user.email;
 const cid=session&&session.company&&session.company.id;
 const shell=$('#app')&&$('#app').querySelector('.shell');
 if(!force && shell && $('#content') && WP._uiLang===lang && WP._uid===uid && WP._cid===cid){
  markActivePage();
  page();
  mountDevDock();
  return;
 }
 WP._uiLang=lang; WP._uid=uid; WP._cid=cid;
 const allowed=nav().filter(([k])=>roleCan(k));
 $('#app').innerHTML=`<div class="shell henry-skin wp26">
 <div class="henry-top"><span class="ver">v${esc((location.search.match(/[?&]v=([^&]*)/)||[])[1]||'')}</span> ${t('loggedInAs')}: ${esc(session.user.name||'')} · ${esc(companyLabel(session.company))}
  <span class="henry-top-right"><button class="btn ghost small" id="logout">${t('logout')}</button></span>
 </div>
 <aside class="sidebar" id="side"><div class="sidebrand"><div class="brand-mark"><img class="app-logo" src="${appLogo().src}" alt="${appLogo().alt}"></div></div><div class="nav">
 ${allowed.map(([k,l])=>`<button data-page="${k}" class="${session.page===k?'active':''}">${navIcon(k)}<span>${l}</span></button>`).join('')}
 <button type="button" id="shopBtn" class="shop-link">${navIcon('shop')}<span>Handwerkzeuge</span></button>
 </div>
 <div class="side-foot"><strong>${esc(companyLabel(session.company))}</strong><span>${t('loggedInAs')}: ${esc(session.user.name||'')}</span>
  <button type="button" class="side-logout" onclick="document.getElementById('logout').click()">${t('logout')}</button></div></aside>
 <div class="nav-scrim" id="navScrim"></div>
 <main class="main">
  <div class="topbar">
   <button class="ico-btn mobile-menu" id="menu" type="button" aria-label="Menu">☰</button>
   <button class="ico-btn" id="backBtn" type="button" aria-label="${t('prev')}">←</button>
   <div class="mob-title"><img class="app-logo" src="${appLogo().src}" alt="${appLogo().alt}"></div>
   <div class="tools-slot" id="toolsSlot">
    <select id="company">${visibleCompanies().map(c=>`<option value="${c.id}" ${c.id===session.company.id?'selected':''}>${esc(typeof companyLabel==='function'?companyLabel(c):(c.name||'TABAH AUTO'))} · ${c.country}</option>`).join('')}</select>
    <input class="searchbox" id="qsearch" placeholder="${t('search')}">
    <select id="uiLangTop" class="lang-sel" data-lang="${esc(db.settings.uiLang||'de')}" title="${t('language')}">${langOptions(db.settings.uiLang||'de')}</select>
    ${isDev()?`<button class="ico-btn" id="addWorkshop" type="button" title="${t('newWorkshop')}">＋</button>`:''}
   </div>
   ${roleCan('repairs')?`<button class="btn primary top-new" id="topNewJob" type="button" onclick="goPage('repairs')">+ ${esc(D26('newJob'))}</button>`:''}
   ${roleCan('invoices')&&pendingDrafts().length?`<button class="ico-btn drafts-btn" id="topDrafts" type="button" onclick="draftsModal()" title="${db.settings.uiLang==='ar'?'فواتير بانتظار الحفظ':'Rechnungen zum Ausstellen'}">🧾<span class="drafts-n">${pendingDrafts().length}</span></button>`:''}
   <button class="ico-btn" id="shopBtnTop" type="button" title="Handwerkzeuge">🛒</button>
   <button class="ico-btn mob-only" id="moreBtn" type="button" aria-label="More">⋯</button>
  </div>
  <div class="content" id="content"></div>
 </main>
 <nav class="bottom-nav">
  ${[['dashboard',t('todayShort')],['repairs',t('ordersShort')],['vehicles',t('carsShort')],['appointments',t('apptShort')],['invoices',t('invShort')]].filter(([k])=>roleCan(k)).map(([k,l])=>`<button data-page="${k}" class="${session.page===k?'active':''}">${l}</button>`).join('')}
 </nav>
</div>`;
 bindShellEvents();
 page();
 mountDevDock();
}
function grokPosLoad(){
  try{ return JSON.parse(localStorage.getItem('werkivo_gpos')||'null'); }catch(e){ return null; }
}
function grokPosSave(x,y){
  try{ localStorage.setItem('werkivo_gpos', JSON.stringify({x,y})); }catch(e){}
}
function placeGrokFab(fab, x, y){
  const w=fab.offsetWidth||48, h=fab.offsetHeight||48;
  const maxX=Math.max(8, window.innerWidth-w-8);
  const maxY=Math.max(8, window.innerHeight-h-8);
  x=Math.min(maxX, Math.max(8, x));
  y=Math.min(maxY, Math.max(8, y));
  fab.style.left=x+'px';
  fab.style.top=y+'px';
  fab.style.right='auto';
  fab.style.bottom='auto';
  const pan=$('#devPanel');
  if(pan){
    const pw=Math.min(400, window.innerWidth-16);
    let px=x-pw+w; if(px<8) px=8;
    let py=y+h+8;
    if(py+160>window.innerHeight) py=Math.max(8, y-Math.min(pan.offsetHeight||280, window.innerHeight-16)-8);
    pan.style.left=px+'px';
    pan.style.top=py+'px';
    pan.style.right='auto';
  }
  return {x,y};
}
function mountDevDock(){
  if(typeof isDev!=='function' || !isDev()) return;
  if($('#devFab')) return;
  const fab=document.createElement('div');
  fab.id='devFab'; fab.className='dev-fab'; fab.title='Grok — lange drücken zum Verschieben'; fab.setAttribute('role','button'); fab.textContent='G';
  document.body.appendChild(fab);
  const saved=grokPosLoad();
  requestAnimationFrame(()=>{
    if(saved && typeof saved.x==='number') placeGrokFab(fab, saved.x, saved.y);
  });
  let pressTimer=null, dragging=false, moved=false, armed=false, lastToggle=0, sx=0, sy=0, ox=0, oy=0;
  const tapOpen=()=>{
    if(Date.now()-lastToggle<450) return;
    lastToggle=Date.now();
    toggleDevPanel();
  };
  const point=e=>{
    const t=e.touches&&e.touches[0] || e.changedTouches&&e.changedTouches[0] || e;
    return {x:t.clientX, y:t.clientY};
  };
  const start=e=>{
    if(e.pointerType==='mouse' && e.button!==0) return;
    armed=true;
    const p=point(e);
    sx=p.x; sy=p.y; moved=false; dragging=false;
    const r=fab.getBoundingClientRect(); ox=r.left; oy=r.top;
    if(pressTimer) clearTimeout(pressTimer);
    pressTimer=setTimeout(()=>{
      dragging=true;
      fab.classList.add('dragging');
      if(navigator.vibrate) try{ navigator.vibrate(20); }catch(err){}
    }, 380);
  };
  const move=e=>{
    if(!armed) return;
    const p=point(e);
    if(Math.abs(p.x-sx)>18 || Math.abs(p.y-sy)>18){
      moved=true;
      if(pressTimer){ clearTimeout(pressTimer); pressTimer=null; }
      dragging=true; fab.classList.add('dragging');
    }
    if(!dragging) return;
    if(e.cancelable) e.preventDefault();
    placeGrokFab(fab, ox+(p.x-sx), oy+(p.y-sy));
  };
  const end=()=>{
    if(!armed) return;
    armed=false;
    if(pressTimer){ clearTimeout(pressTimer); pressTimer=null; }
    fab.classList.remove('dragging');
    if(dragging && moved){
      const r=fab.getBoundingClientRect();
      grokPosSave(r.left, r.top);
      dragging=false;
      return;
    }
    dragging=false;
    if(!moved) tapOpen();
  };
  fab.addEventListener('click', e=>{
    e.preventDefault();
    e.stopPropagation();
    if(dragging || moved) return;
    tapOpen();
  });
  if(window.PointerEvent){
    fab.addEventListener('pointerdown', start);
    fab.addEventListener('pointerup', end);
    window.addEventListener('pointermove', move, {passive:false});
    window.addEventListener('pointercancel', end);
  }else{
    fab.addEventListener('touchstart', start, {passive:true});
    fab.addEventListener('touchend', end);
    window.addEventListener('touchmove', move, {passive:false});
    fab.addEventListener('mousedown', start);
    window.addEventListener('mouseup', end);
  }
}
function grokOut(msg){
  const el=$('#devOut'); if(el) el.textContent=String(msg||'');
  toast(String(msg||'').slice(0,80));
}
function runGrokCommand(raw){
  if(typeof isDev!=='function' || !isDev()) return grokOut('Nur Entwickler');
  const text=String(raw||'').trim();
  if(!text) return grokOut('Befehl leer');
  db.settings.devRequests=db.settings.devRequests||[];
  db.settings.devRequests.push({ts:fmtWhen(new Date()),text});
  save(true);
  const low=text.toLowerCase();
  const go=p=>{ closeModal&&closeModal(); session.page=p; render(); grokOut('→ '+p); };
  if(/^(js:|>)/i.test(text)){
    try{
      const code=text.replace(/^(js:|>)\s*/i,'');
      const res=Function('db','session','WP','goPage','save','render','toast', '"use strict"; return (async()=>('+code+'))()')(db,session,window.WP,window.goPage,save,render,toast);
      Promise.resolve(res).then(v=>grokOut(v===undefined?'OK':JSON.stringify(v))).catch(e=>grokOut(e.message));
    }catch(e){ grokOut(e.message); }
    return;
  }
  if(/kunde|customer|عميل/.test(low) && /neu|new|جديد/.test(low)){ go('customers'); setTimeout(()=>{ if(typeof customerModal==='function') customerModal(); }, 60); return; }
  if(/fahrzeug|auto|سيارة|vehicle/.test(low) && /neu|new|جديد/.test(low)){ go('vehicles'); setTimeout(()=>{ const add=$('#add'); if(add) add.click(); }, 60); return; }
  if(/rechnung|invoice|فاتورة/.test(low) && /neu|new|جديد|erstell/.test(low)){ go('invoices'); setTimeout(()=>{ if(typeof invoiceDesigner==='function') invoiceDesigner('invoice'); }, 80); return; }
  if(/termin|موعد|appointment/.test(low) && /neu|new|جديد/.test(low)){ go('appointments'); setTimeout(()=>{ const add=$('#add'); if(add) add.click(); }, 60); return; }
  if(/auftrag|repair|إصلاح/.test(low)) return go('repairs');
  if(/lager|inventory|مخزون/.test(low)) return go('inventory');
  if(/integration|openai|katy/.test(low)) return go('integrations');
  if(/einstell|settings|إعداد/.test(low)) return go('settings');
  if(/bericht|report|تقرير/.test(low)) return go('reports');
  if(/heute|dashboard|اليوم/.test(low)) return go('dashboard');
  if(/deutsch|german|\bde\b/.test(low) && /sprache|language|لغة/.test(low)){ db.settings.uiLang='de'; save(true); render(true); return grokOut('Sprache: de'); }
  if(/arab|\bar\b|عربي/.test(low) && /sprache|language|لغة/.test(low)){ db.settings.uiLang='ar'; save(true); render(true); return grokOut('Sprache: ar'); }
  if(/english|\ben\b|إنكل/.test(low) && /sprache|language|لغة/.test(low)){ db.settings.uiLang='en'; save(true); render(true); return grokOut('Sprache: en'); }
  if(/backup|export|نسخ/.test(low)){
    try{
      const blob=new Blob([JSON.stringify(db)],{type:'application/json'});
      const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download='werkivo-backup.json'; a.click();
      return grokOut('Backup gestartet');
    }catch(e){ return grokOut(e.message); }
  }
  if(/speichern|save|حفظ/.test(low)){ save(true); return grokOut('Gespeichert'); }
  const pages='dashboard customers vehicles repairs appointments estimates invoices purchases inventory employees expenses journal reports integrations audit help settings studio'.split(' ');
  const hit=pages.find(p=>low===p || low.indexOf(p)>=0);
  if(hit) return go(hit);
  grokOut('Ausgeführt als Notiz. Beispiele: neue Rechnung · neuer Kunde · js: db.customers.length');
}
function toggleDevPanel(){
  const old=$('#devPanel');
  if(old){ old.remove(); return; }
  const box=document.createElement('div');
  box.id='devPanel'; box.className='dev-panel';
  const reqs=db.settings.devRequests||[];
  box.innerHTML=`<h3>Grok Steuerung</h3>
    <p class="muted">Volle Rechte — Seite öffnen, Beleg anlegen, oder js: Befehl.</p>
    <div class="dev-quick">
      <button type="button" class="btn small" data-g="neue Rechnung">Rechnung</button>
      <button type="button" class="btn small" data-g="neuer Kunde">Kunde</button>
      <button type="button" class="btn small" data-g="neuer Termin">Termin</button>
      <button type="button" class="btn small" data-g="repairs">Auftrag</button>
      <button type="button" class="btn small" data-g="integrations">OpenAI</button>
      <button type="button" class="btn small" data-g="settings">Settings</button>
      <button type="button" class="btn small" data-g="backup">Backup</button>
    </div>
    <textarea id="devAsk" placeholder="neue Rechnung · js: db.vehicles.length"></textarea>
    <div class="toolbar" style="margin-top:8px">
      <button type="button" class="btn primary" id="devRun">Ausführen</button>
      <button type="button" class="btn" id="devSave">${t('saveReq')||'Notiz'}</button>
      <button type="button" class="btn ghost" id="devClose">${t('closeBtn')}</button>
    </div>
    <div class="dev-out" id="devOut"></div>
    <div class="dev-req">${reqs.length?reqs.slice(-8).reverse().map(r=>`<div><b>${esc(r.ts)}</b><div>${esc(r.text)}</div></div>`).join(''):'<div class="muted">'+t('noReqs')+'</div>'}</div>`;
  document.body.appendChild(box);
  const fab=$('#devFab');
  if(fab){
    const r=fab.getBoundingClientRect();
    placeGrokFab(fab, r.left, r.top);
  }
  $('#devClose').onclick=()=>box.remove();
  const run=()=>{ const v=$('#devAsk').value.trim(); if(!v) return grokOut('Befehl leer'); runGrokCommand(v); };
  $('#devRun').onclick=run;
  $('#devAsk').addEventListener('keydown',e=>{ if(e.key==='Enter' && (e.metaKey||e.ctrlKey)){ e.preventDefault(); run(); }});
  box.querySelectorAll('[data-g]').forEach(b=>b.onclick=()=>runGrokCommand(b.getAttribute('data-g')));
  $('#devSave').onclick=()=>{
    const text=$('#devAsk').value.trim();
    if(!text) return toast(t('askWriteFirst'));
    db.settings.devRequests=db.settings.devRequests||[];
    db.settings.devRequests.push({ts:fmtWhen(new Date()),text});
    save(true); toast(t('reqSaved'));
  };
}
function page(){
 const m={dashboard,customers,vehicles,repairs,appointments,estimates,invoices,purchases,inventory,employees,expenses,journal,reports,integrations,audit:auditPage,help:helpPage,settings,studio};
 Object.keys(WP.pages||{}).forEach(k=>{ m[k]=WP.pages[k]; });
 // A page the role may not open (link, old state, typed call) falls back to the start page.
 if(session.page && session.page!=='dashboard' && typeof roleCan==='function' && !roleCan(session.page)) session.page='dashboard';
 const fn = m[session.page]||dashboard;
 WP.run('beforeRender', session);
 fn();
 if(typeof scrubUiLang==='function'){ scrubUiLang($('#app')); scrubUiLang($('#modalRoot')); }
 WP.run('afterRender', session);
}
function head(title,action=''){return `<div class="page-title"><h1>${title}</h1>${action}</div>`}
function archiveBeleg(inv){
  if(!inv) return;
  try{
    db.archive=db.archive||[];
    const existing=db.archive.find(x=>x.invoiceId===inv.id && x.locked);
    if(existing) return existing;
    let html='';
    try{ html=typeof buildWorkshopRechnung==='function'?buildWorkshopRechnung(inv):''; }catch(e){ html=''; }
    const snap={id:id('a'),invoiceId:inv.id,number:inv.number,total:inv.total,date:inv.date,html,ts:new Date().toISOString(),companyId:session&&session.company&&session.company.id,locked:true};
    const i=db.archive.findIndex(x=>x.invoiceId===inv.id);
    if(i>=0) db.archive[i]=snap; else db.archive.unshift(snap);
  }catch(e){ console.warn('archive',e); }
}
function helpPage(){
  $('#content').innerHTML=head(t('help')||'Hilfe')+`<div class="card">
    <h2>${t('helpTitle')}</h2>
    <ol>
      <li>${t('help1')}</li>
      <li>${t('help2')}</li>
      <li>${t('help3')}</li>
      <li>${t('help4')}</li>
      <li>${t('help5')}</li>
    </ol>
    <p>${t('helpInv')}</p>
    <p class="muted">${t('archive')||'Archiv'}: ${((db.archive)||[]).length}</p>
  </div>`;
}

const PAGE_SIZE = 50;
function table(headers, rows, pageKey){
  if(!rows.length) return `<div class="card muted">${t('noData')}</div>`;
  const key = pageKey || 'default';
  if(!window._tblPage) window._tblPage = {};
  if(window._tblPage[key] == null) window._tblPage[key] = 0;
  const total = rows.length;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if(window._tblPage[key] >= pages) window._tblPage[key] = pages - 1;
  const page = window._tblPage[key];
  const slice = rows.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
  const pager = pages > 1 ? `<div class="toolbar" style="margin-top:10px;justify-content:space-between">
    <span class="muted">${t('showing')} ${page*PAGE_SIZE+1}–${Math.min((page+1)*PAGE_SIZE,total)} ${t('of')} ${total}</span>
    <div class="toolbar">
      <button class="btn small ghost" ${page<=0?'disabled':''} onclick="window._tblPage['${key}']=${page-1};render()">${t('prev')}</button>
      <span class="muted">${page+1} / ${pages}</span>
      <button class="btn small ghost" ${page>=pages-1?'disabled':''} onclick="window._tblPage['${key}']=${page+1};render()">${t('next')}</button>
    </div>
  </div>` : `<div class="muted" style="margin-top:8px">${total} ${t('records')}</div>`;
  return `<div class="table-wrap"><table><thead><tr>${headers.map(h=>`<th>${h}</th>`).join('')}</tr></thead>
  <tbody>${slice.map(r=>`<tr>${r.map(c=>`<td>${c??''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>${pager}`;
}


function modal(title,body,onSave,saveText){
 saveText=saveText||t('save');
 const preview=/معاينة|Vorschau|preview|design/i.test(title);
 $('#modalRoot').innerHTML=`<div class="modal-back"><div class="modal wide">
 <div class="modal-head"><h2>${title}</h2><button class="btn ghost small" id="xmod">✕</button></div>
 ${body}${onSave?`<div class="toolbar" style="margin-top:14px"><button class="btn primary" id="msave">${saveText}</button><button class="btn ghost" id="mcancel">${t('cancelBtn')}</button></div>`:`<div class="toolbar" style="margin-top:14px"><button class="btn ghost" id="mcancel">${t('cancelBtn')}</button></div>`}
 </div></div>`;
 if(typeof scrubUiLang==='function') try{ scrubUiLang($('#modalRoot')); }catch(e){}
 $('#xmod').onclick=closeModal;
 if($('#mcancel')) $('#mcancel').onclick=closeModal;
 if($('#msave')) $('#msave').onclick=()=>{
   if($('#msave').dataset.busy) return;                       // a second tap while a save is running does nothing
   const fail=e=>{ console.error(e); toast((e&&e.message)||'Save'); };
   try{
     const r=onSave && onSave();
     if(r && typeof r.then==='function'){ const b=$('#msave'); if(b){ b.dataset.busy='1'; b.disabled=true; } r.catch(fail).finally(()=>{ const c=$('#msave'); if(c){ delete c.dataset.busy; c.disabled=false; } }); }
   }catch(e){ fail(e); }
 };
}
function closeModal(){$('#modalRoot').innerHTML=''}
window.goPage=function(p){
  if(!p) return;
  closeMobileMenus();
  session.hist=session.hist||[];
  if(session.page && session.page!==p) session.hist.push(session.page);
  if(session.hist.length>20) session.hist=session.hist.slice(-20);
  session.page=p; render();
};
window.goBack=function(){
  closeMobileMenus();
  session.hist=session.hist||[];
  session.page=session.hist.pop()||'dashboard';
  render();
};

// Mobile sync-diagnosis bugfix (2026-11-12): a bare "pending" badge
// never said WHY, and every device/state looked the same. Reads
// cloud.js's cloudDiagnostics() (one structured snapshot: online/
// link/auth/company/pending/last-error, each its own signal) and shows
// a short, specific line plus a DIRECT action button -- never just "go
// check Settings" -- so a phone, with no hover/tooltip, still gets a
// one-tap path instead of a silent, perpetual wait.
function cloudSyncBannerHtml(){
  if(typeof db==='undefined' || !db.settings || typeof cloudDiagnostics!=='function') return '';
  const d=cloudDiagnostics();
  const detailsBtn=`<button class="btn small" onclick="event.stopPropagation();cloudDiagModal();">${t('cloudDetailsBtn')}</button>`;
  const row=(title,body,actionHtml)=>`<div class="alert"><b>${title}</b>${body?(': '+body):''} ${actionHtml||''} ${detailsBtn}</div>`;
  switch(d.status){
    case 'offline': return row(t('cloudOffline'), '', '');
    // Login-unification (2026-11-13): "not linked"/"auth failed" as
    // separate states are gone -- there is no local account to drift
    // from the cloud anymore, so a session existing at all already means
    // the cloud sign-in succeeded. The one real remaining failure mode is
    // the token going stale mid-session (e.g. a mobile tab backgrounded
    // long enough that its refresh timer got suspended) -- fixed the same
    // way a normal session ever starts: sign out and log back in.
    case 'session-expired': return row(t('cloudSessionExpiredTitle'), t('cloudSessionExpiredBody'), `<button class="btn small primary" onclick="event.stopPropagation();cloudForceRelogin();">${t('cloudRelinkBtn')}</button>`);
    case 'no-company-access': return row(t('cloudNoCompanyAccessTitle'), t('cloudNoCompanyAccessBody'), '');
    case 'network': return row(t('cloudNetworkTitle'), t('cloudNetworkBody'), '');
    case 'data-error': return row(t('cloudDataErrorTitle'), esc((d.lastError&&d.lastError.message)||''), '');
    case 'pending': return row(t('cloudPendingTitle'), String(d.pendingCount), `<button class="btn small primary" onclick="event.stopPropagation();cloudSyncNowBtn(this);">${t('cloudSyncNowBtn')}</button>`);
    default: return '';
  }
}
// Login-unification (2026-11-13): the only self-heal a stale cloud
// session needs now -- there is no separate "link" step to re-run, just
// a fresh, real login (same path as any other login).
async function cloudForceRelogin(){
  try{ await WP.CloudAuth.signOutCloud(); }catch(e){}
  session=null; login();
}
window.cloudForceRelogin=cloudForceRelogin;
// One-tap manual sync -- useful the moment a phone regains connectivity
// and the user doesn't want to wait for the next automatic trigger.
// manual:true so it also retries anything stuck on a company/auth error.
async function cloudSyncNowBtn(btn){
  if(btn){ btn.disabled=true; btn.textContent=t('cloudSyncingNow'); }
  try{ await syncAllCloud(true); toast(t('cloudSyncDone')); render(); }
  catch(e){ console.warn(e); }
}
window.cloudSyncNowBtn=cloudSyncNowBtn;
// Full, plain-language diagnostic panel -- every signal cloudDiagnostics()
// tracks, shown separately (never collapsed into one generic status),
// with no key/token/password ever displayed.
function cloudDiagModal(){
  const d=(typeof cloudDiagnostics==='function')?cloudDiagnostics():{};
  modal(t('cloudDiagTitle'), `
    <div class="okbox"><b>${t('cloudDiagConnection')}:</b> ${d.online?t('cloudOnline'):t('cloudOffline')}</div>
    <div class="okbox"><b>${t('cloudDiagAccount')}:</b> ${d.status==='session-expired'?t('cloudSessionExpiredTitle'):t('cloudStatusOk')}</div>
    <div class="okbox"><b>${t('cloudDiagWorkshop')}:</b> ${esc(d.companyId||'-')}${d.status==='no-company-access'?(' -- '+t('cloudNoCompanyAccessBody')):''}</div>
    <div class="okbox"><b>${t('cloudDiagPending')}:</b> ${d.pendingCount}</div>
    <div class="okbox"><b>${t('cloudDiagLastError')}:</b> ${d.lastError?esc(d.lastError.message)+' ('+esc(d.lastError.at||'')+')':t('cloudDiagNone')}</div>
  `, null, t('closeBtn'));
}
window.cloudDiagModal=cloudDiagModal;
function dashboard(){
 const inv=issuedInvoices(),exp=companyRows('expenses'),rep=openRepairs(),veh=companyRows('vehicles');
 const sales=inv.reduce((a,x)=>a+Number(x.total||0),0),costs=exp.reduce((a,x)=>a+Number(x.amount||0),0);
 const low=lowStock(), due=maintenanceDue();
 const todayAp=companyRows('appointments').filter(a=>a.date===todayISO());
 const inside=rep.filter(r=>isOpenStatus(r.status));
 const unpaid=inv.filter(x=>x.lifecycle!=='draft' && x.lifecycle!=='void' && WP.Payments.balance(x).openAmount>0);
 const unpaidSum=unpaid.reduce((a,x)=>a+WP.Payments.balance(x).openAmount,0);
 const waitParts=inside.filter(r=>normStatus(r.status)==='wait_parts').length, newToday=rep.filter(r=>r.date===todayISO()).length;
 const kpi=(page,label,value,sub,dark)=>`<button type="button" class="d26-kpi${dark?' dark':''}" onclick="goPage('${page}')"><span class="k-l">${label}</span><span class="k-v">${value}</span><span class="k-s">${sub}</span></button>`;
 $('#content').innerHTML=head(t('todayBoard'))+`
 <div class="d26-kpis">
  ${kpi('repairs',t('openJobs'),rep.length,newToday+' '+D26('dueToday'))}
  ${kpi('repairs',t('carsInShop'),inside.length,waitParts+' '+D26('waitParts'))}
  ${roleCan('invoices')?kpi('invoices',D26('openInv'),money(unpaidSum),unpaid.length+' '+D26('unpaidN')):''}
  ${kpi('appointments',t('todayAppts'),todayAp.length,t('openBtn'))}
  ${roleCan('inventory')?kpi('inventory',t('lowStock'),low.length,t('openBtn')):''}
  ${roleCan('reports')?kpi('invoices',t('sales'),money(sales),session.user.role==='manager'?t('netApprox')+': '+money(sales-costs):t('openBtn'),true):''}
 </div>
 <div class="d26-cols">
  <section class="d26-panel d26-main">
   <div class="d26-ph"><h2>${D26('jobsToday')}</h2><a href="#" onclick="goPage('repairs');return false">${D26('allJobs')}</a></div>
   ${inside.length?`<div class="d26-scroll"><table class="d26-table"><thead><tr><th>${D26('veh')}</th><th>${D26('cust')}</th><th>${D26('work')}</th><th>${D26('status')}</th></tr></thead><tbody>
   ${inside.map(r=>`<tr class="tap" onclick="openRepair('${r.id}')"><td><strong>${esc(vehicleName(r.vehicleId))}</strong></td><td>${esc((typeof customerOfVehicle==='function'&&customerOfVehicle(r.vehicleId)||{}).name||'–')}</td><td>${esc(dLabel(r.description||r.complaint||''))}${r.tech?`<div class="muted">${esc(dLabel(r.tech))}</div>`:''}</td><td><span class="status ${repairStatusClass(r.status)}">${esc(stLabel(r.status))}</span></td></tr>`).join('')}
   </tbody></table></div>`:`<p class="muted d26-empty">${t('noCarsInShop')}</p>`}
  </section>
  <div class="d26-side">
   <section class="d26-panel"><h2 class="d26-cap">${D26('quick')}</h2>
    ${roleCan('invoices')?`<button type="button" class="d26-q" onclick="goPage('invoices')">${D26('qInv')}</button>`:''}
    <button type="button" class="d26-q" onclick="goPage('customers')">${D26('qCust')}</button>
    <button type="button" class="d26-q" onclick="goPage('vehicles')">${D26('qVeh')}</button>
    <button type="button" class="d26-q dark" onclick="openTeiltool('')">${D26('qShop')}</button>
   </section>
   ${roleCan('invoices')?`<section class="d26-panel"><h2 class="d26-cap">${D26('unpaid')}</h2>
    ${unpaid.length?unpaid.slice(0,6).map(x=>`<a href="#" class="d26-inv" onclick="goPage('invoices');return false"><span>${esc(x.number||'')} · ${esc((typeof customerOfVehicle==='function'&&customerOfVehicle(x.vehicleId)||{}).name||'')}</span><strong>${money(WP.Payments.balance(x).openAmount)}</strong></a>`).join(''):`<p class="muted">${D26('noUnpaid')}</p>`}
    ${unpaid.length>6?`<a href="#" onclick="goPage('invoices');return false">${D26('allInv')}</a>`:''}
   </section>`:''}
  </div>
 </div>
 ${low.length&&roleCan('inventory')?`<div class="alert tap" onclick="goPage('inventory')"><b>${t('stockAlert')}:</b> ${low.map(x=>esc(dLabel(x.name))+' ('+x.qty+')').join(' · ')}</div>`:''}
 ${due.length?`<div class="alert tap" onclick="goPage('vehicles')"><b>${t('maintDue')}:</b> ${due.map(v=>esc(v.plate||v.vin)+' '+Number(v.km)+' km').join(' · ')}</div>`:''}
 ${cloudSyncBannerHtml()}
 ${(roleCan('settings')&&window.WP&&WP.Quality&&WP.Quality.workshopLegalGaps().length)?`<div class="alert tap" onclick="goPage('settings')"><b>${t('legalGaps')}:</b> ${esc(WP.Quality.workshopLegalGaps().join(', '))}</div>`:''}
 ${!roleCan('reports')?'':(()=>{const list=issuedInvoices(); const teile=list.reduce((s,x)=>s+Number(x.parts||0),0); const leist=list.reduce((s,x)=>s+Number(x.labor||0),0); const vat=list.reduce((s,x)=>s+(Number(x.total||0)-Number(x.net||0)),0); const last=db.settings.lastBackup; const stale=!last||(Date.now()-new Date(last).getTime()>86400000);
 return `<div class="card" style="margin-top:12px"><b>${t('vatReport')}</b>
 <div class="grid" style="margin-top:8px">
  <div class="card tap" onclick="goPage('invoices')"><div class="muted">${t('netParts')}</div><div class="metric">${money(teile)}</div></div>
  <div class="card tap" onclick="goPage('invoices')"><div class="muted">${t('netLabor')}</div><div class="metric">${money(leist)}</div></div>
  <div class="card tap" onclick="goPage('invoices')"><div class="muted">${t('vat19')}</div><div class="metric">${money(vat)}</div></div>
 </div></div>`+(stale?`<div class="alert tap" onclick="goPage('settings')">${t('backupWarn')}</div>`:'');
 })()}
 <div class="card" style="margin-top:12px"><b>${t('todayApptsTitle')}</b>
 ${todayAp.length?todayAp.map(a=>`<div class="today-item tap" onclick="goPage('appointments')"><div>${esc(a.time||'')} · ${esc(vehicleName(a.vehicleId))}<div class="muted">${esc(dLabel(a.note||''))} · ${esc(dLabel(a.tech||''))}</div></div><span class="status info">${esc(stLabel(a.status))}</span></div>`).join(''):`<p class="muted">${t('noApptsToday')}</p>`}
 </div>`;
}
function showSearchResults(q){
  const s=globalSearch(q);
  $('#content').innerHTML=head(t('searchResults')+': '+esc(q))+`
  <div class="card"><b>${t('customers')}</b>${s.customers.length?table([t('name'),t('phone'),t('email')],s.customers.map(c=>[esc(c.name),esc(c.phone),esc(c.email)]),'s_c'):'<p class="muted">'+t('noResults')+'</p>'}</div>
  <div class="card" style="margin-top:10px"><b>${t('vehicles')}</b>${s.vehicles.length?table([t('plate'),'VIN',t('make'),t('model'),'km'],s.vehicles.map(v=>[esc(v.plate),esc(v.vin),esc(v.make),esc(v.model),v.km||'-']),'s_v'):'<p class="muted">'+t('noResults')+'</p>'}</div>
  <div class="card" style="margin-top:10px"><b>${t('repairs')}</b>${s.repairs.length?table([t('vehicle'),t('statement'),t('status')],s.repairs.map(r=>[esc(vehicleName(r.vehicleId)),esc(dLabel(r.description)),esc(stLabel(r.status))]),'s_r'):'<p class="muted">'+t('noResults')+'</p>'}</div>
  <div class="card" style="margin-top:10px"><b>${t('inventory')}</b>${s.inventory.length?table(['SKU',t('name'),t('qty')],s.inventory.map(i=>[esc(i.sku),esc(dLabel(i.name)),i.qty]),'s_i'):'<p class="muted">'+t('noResults')+'</p>'}</div>`;
}


function appointments(){
  const rows=companyRows('appointments').slice().sort((a,b)=>(a.date||'').localeCompare(b.date||'')||(a.time||'').localeCompare(b.time||''));
  $('#content').innerHTML=head(t('appointmentsTitle'))+
  // Fix (audit 2026-11-08): appointments had no print/PDF/share at all.
  listShareBar('appointments')+
  table([t('date'),t('time'),t('vehicle'),t('customer'),t('tech'),t('status'),t('action')],rows.map(a=>[
    esc(a.date),esc(a.time),esc(vehicleName(a.vehicleId)),esc(customerName(a.customerId)),esc(dLabel(a.tech||'-')),esc(stLabel(a.status||'')),
    ((normStatus(a.status)==='converted')?'—':`<button class="btn small primary" onclick="appointmentToRepair('${a.id}')">${t('convertJob')}</button>`)+rowDeleteButton('appointments',a)
  ]),'appointments')+
  `<div class="bottom-action"><button class="btn primary" id="add">${t('newApptBtn')}</button></div>`;
  $('#add').onclick=()=>{
    modal(t('newAppt'),`<div class="form-grid">
      <div class="field"><label>${t('vehicle')}</label><select id="av">${companyRows('vehicles').map(v=>`<option value="${v.id}">${esc(v.plate||v.vin)}</option>`).join('')}</select></div>
      <div class="field"><label>${t('date')}</label><input id="ad" class="latnum" lang="de" value="${todayISO()}" placeholder="2026-09-01"></div>
      <div class="field"><label>${t('time')}</label><input id="at" class="latnum" lang="de" value="09:00" placeholder="09:00"></div>
      <div class="field"><label>${t('tech')}</label><input id="atech" value="${esc(t('mechanic'))}"></div>
      <div class="field span2"><label>${t('note')}</label><input id="an"></div>
    </div>`,()=>{
      const vid=$('#av').value; const v=vehicleOf(vid);
      const clash=companyRows('appointments').some(x=>x.date===$('#ad').value && x.time===$('#at').value && x.tech===$('#atech').value);
      if(clash) return toast(t('clash'));
      db.appointments=db.appointments||[];
      db.appointments.push({id:id('ap'),companyId:session.company.id,vehicleId:vid,customerId:v?.customerId||'',date:$('#ad').value,time:$('#at').value,tech:$('#atech').value,note:$('#an').value,status:'confirmed'});
      upsertAppointmentCloud(db.appointments[db.appointments.length-1]); save(); audit('appointment.create',$('#ad').value+' '+$('#at').value); closeModal(); render();
    });
  };
}

function appointmentToRepair(aid){
  const a=db.appointments.find(x=>x.id===aid);
  if(!a) return toast(t('apptMissing'));
  if(normStatus(a.status)==='converted' && a.repairId){ session.repairId=a.repairId; session.page='repairs'; return render(); }
  const r={id:id('r'),companyId:session.company.id,vehicleId:a.vehicleId,complaint:a.note||t('shopAppt'),description:a.note||'',jobs:[],parts:[],photos:[],tech:a.tech||'',hours:1,status:'intake',km:'',fuel:'half',date:a.date||todayISO()};
  db.repairs.push(r); upsertRepairCloud(r);
  a.status='converted'; a.repairId=r.id; upsertAppointmentCloud(a);
  save(); audit('appointment.to_repair', a.date||''); session.repairId=r.id; session.page='repairs'; render(); toast(t('jobOpened'));
}
window.appointmentToRepair=appointmentToRepair;
function estimates(){
 const rows=companyRows('estimates');
 $('#content').innerHTML=head(t('estimates'),`<div class="toolbar"><button class="btn ok" id="scanEst">📷 ${t('scanSchein')}</button><button class="btn primary" id="add">${t('createQuote')}</button></div>`)+
 // Fix (audit 2026-11-08): this used to pass the invoices type here, so
 // the print/PDF/share buttons exported the unrelated invoices list, not
 // this estimates list.
 listShareBar('estimates')+
 table([t('vehicle'),t('partsCol'),t('laborCol'),t('discount'),t('tax'),t('total'),t('quoteFee')],rows.map(x=>[esc(vehicleName(x.vehicleId)),money(x.parts),money(x.labor),money(x.discount),x.tax+'%',money(x.total),money(x.fee)]), 'estimates');
 $('#add').onclick=()=>financeModal('estimate');
 if($('#scanEst')) $('#scanEst').onclick=()=>scanScheinStartRepair('estimate');
}
function invoices(){
 const filter=session.customerFilter||'';
 const payFilter=session.invoiceFilter||'';
 let rows=companyRows('invoices').filter(x=>!(x.lifecycle==='void'&&!x.number));   // discarded drafts without number
 if(filter) rows=rows.filter(x=>x.customerId===filter || (vehicleOf(x.vehicleId)||{}).customerId===filter);
 if(payFilter==='unpaid') rows=rows.filter(x=>x.lifecycle!=='draft' && x.lifecycle!=='void' && WP.Payments.balance(x).openAmount>0);
 const cust=filter && db.customers.find(c=>c.id===filter);
 const title=payFilter==='unpaid' ? (t('unpaidInvoices')||t('invoices')) : (cust?(t('invoicesOf')+' · '+(cust.companyName||cust.name)): t('invoices'));
 const ro=!canEdit();   // accountant: reads, prints and exports; issues or cancels nothing
 $('#content').innerHTML=head(title,ro?(filter||payFilter?`<div class="toolbar"><button class="btn" id="clrCust">${t('allInvoices')}</button></div>`:''):`<div class="toolbar"><button class="btn ok" id="scanInv">📷 ${t('scanSchein')}</button><button class="btn primary" id="inv">${t('createInvoice')}</button><button class="btn" id="bar">${t('cashSale')}</button>${filter||payFilter?`<button class="btn" id="clrCust">${t('allInvoices')}</button>`:''}</div>`)+
 listShareBar('invoices')+
 table([t('invoiceNo'),t('type'),t('vehicle'),t('total'),db.settings.uiLang==='ar'?'المتبقي':'Offen',t('payment'),t('design')],rows.map(x=>[
  esc(x.number||(x.lifecycle==='draft'?'—':x.id))+(x.lifecycle==='draft'?' <span class="badge bad">'+(db.settings.uiLang==='ar'?'مسودة':'ENTWURF')+'</span>':'')+(x.lifecycle==='void'?' <span class="badge">'+(db.settings.uiLang==='ar'?'ملغاة':'VERWORFEN')+'</span>':'')+(x.status==='storno'?' · STORNO'+(x.stornoBy?' ('+esc(x.stornoBy)+')':''):'')+(x.stornoOfNumber?' → '+esc(x.stornoOfNumber):'')+(x.replacedBy?' · ersetzt durch '+esc(x.replacedBy):'')+(x.replacesNumber?' · ersetzt '+esc(x.replacesNumber):''), esc(x.type||''), esc(vehicleName(x.vehicleId))||'—', money(x.total), x.number?money(WP.Payments.balance(x).openAmount):'—', esc(payLabel(x.payment||'-')),
  `<button class="btn small primary" onclick="previewInvoice('${x.id}')">${t('preview')}</button>
   ${x.number && !x.stornoOf && x.type!=='Stornorechnung' && !['draft','void'].includes(x.lifecycle)?`<button class="btn small" data-invoice="${esc(x.id)}" onclick="paymentModal(this.dataset.invoice)">${db.settings.uiLang==='ar'?'الدفعات':'Zahlungen'}</button>`:''}
   ${!ro&&x.lifecycle==='draft'?`<button class="btn small primary" onclick="openDraft('${x.id}')">${db.settings.uiLang==='ar'?'إكمال وحفظ':'Fertigstellen'}</button><button class="btn small bad" onclick="discardDraft('${x.id}')">${db.settings.uiLang==='ar'?'إلغاء':'Verwerfen'}</button>`:''}
   ${ro||(window.WP&&WP.InvoiceLifecycle&&!WP.InvoiceLifecycle.canCancel(x))?'':`<button class="btn small" onclick="editInvoice('${x.id}')">${t('stornoNew')}</button>
   <button class="btn small bad" onclick="deleteInvoice('${x.id}')">Storno</button>`}
   <button class="btn small" onclick="exportPrint('invoices','${x.id}')">${t('print')}</button>
   <button class="btn small" onclick="exportPDF('invoices','${x.id}')">${t('pdf')}</button>`
 ]), 'invoices')+
 (ro?'':`<div class="bottom-action"><button class="btn primary" id="inv2">${t('createInvoice')}</button></div>`);
 if($('#inv')) $('#inv').onclick=()=>invoiceDesigner('invoice', session.customerFilter||'');
 if($('#inv2')) $('#inv2').onclick=()=>invoiceDesigner('invoice', session.customerFilter||'');
 if($('#scanInv')) $('#scanInv').onclick=()=>scanScheinStartRepair('invoice');
 if($('#bar')) $('#bar').onclick=()=>invoiceDesigner('bar', session.customerFilter||'');
 if($('#clrCust')) $('#clrCust').onclick=()=>{session.customerFilter=''; session.invoiceFilter=''; invoices();};
}
function paymentModal(iid){
 const inv=rowById('invoices',iid);
 if(!inv || !roleCan('invoices')) return;
 const P=WP.Payments, balance=P.balance(inv), records=P.history(inv);
 const L=(de,ar)=>db.settings.uiLang==='ar'?ar:de;
 const label=L('Zahlungen','الدفعات');
 const cash=roleCan('cashbook') && window.cashStatus?.().enabled;
 const edit=canEdit() && (balance.openAmount>0 || balance.paidAmount>0);
 const methods=[['bank',t('payBank')],['card',t('payCard')]];
 if(cash) methods.push(['cash',t('payCash')]);
 const method=methods.some(m=>m[0]===inv.payment)?inv.payment:'';
 const history=records.map(p=>[esc(p.date),esc(payLabel(p.method)),money(p.amount),esc(p.note||'')]);
 const summary=`<p>${t('paid')} · ${money(balance.paidAmount)} &nbsp; ${L('Offen','المتبقي')} · ${money(balance.openAmount)}</p>`+
   (records.length?table([t('date'),t('payment'),L('Betrag','المبلغ'),L('Notiz','ملاحظة')],history):'');
 if(!edit) return modal(label,summary);
 modal(label+' · '+esc(inv.number),summary+`<div class="form-grid">
   <div class="field"><label>${L('Buchung','الحركة')}</label><select id="pmKind">
   ${balance.openAmount>0?`<option value="1">${L('Zahlung','دفعة')}</option>`:''}
   ${balance.paidAmount>0?`<option value="-1">${L('Erstattung','استرداد')}</option>`:''}</select></div>
   <div class="field"><label>${L('Betrag EUR','المبلغ باليورو')}</label><input id="pmAmount" inputmode="decimal" value="${balance.openAmount||balance.paidAmount}"></div>
   <div class="field"><label>${t('date')}</label><input id="pmDate" type="date" max="${todayISO()}" value="${todayISO()}"></div>
   <div class="field"><label>${t('payment')}</label><select id="pmMethod"><option value="" disabled ${method?'':'selected'}>—</option>${methods.map(([key,text])=>`<option value="${key}" ${key===method?'selected':''}>${esc(text)}</option>`).join('')}</select></div>
   <div class="field full"><label>${L('Notiz','ملاحظة')}</label><input id="pmNote" maxlength="500"></div>
   ${cash?'':`<p class="hint">${L('Barbuchungen erfordern eine aktive TSE.','الدفع النقدي يتطلب TSE مفعّلاً.')}</p>`}
 </div>`,async ()=>{
   const amount=WP.Cash.parseAmount($('#pmAmount').value);
   if(!amount.ok || !amount.cents) return toast(L('Betrag prüfen','تحقق من المبلغ'));
   const method=$('#pmMethod').value;
   const updated=await P.record(inv,{amount:amount.value*Number($('#pmKind').value),date:$('#pmDate').value,method,note:$('#pmNote').value});
   audit('invoice.payment',updated.number);
   const saved=await save(true);
   closeModal(); render();
   if(!saved || session?.company?.id!==updated.companyId) return;
   if(method==='cash') window.cashPushCloud();
   await upsertInvoiceCloud(updated);
 });
 $('#pmKind').onchange=()=>{ $('#pmAmount').value=$('#pmKind').value==='1'?balance.openAmount:balance.paidAmount; };
}
function invoiceForCustomer(cid){ invoiceDesigner('invoice', cid); }
function invoicesForCustomer(cid){ session.customerFilter=cid; session.page='invoices'; render(); }
function editInvoice(iid){
  const inv=db.invoices.find(x=>x.id===iid);
  if(!inv) return toast(t('invMissing'));
  const L=window.WP&&WP.InvoiceLifecycle;
  // An issued invoice is never overwritten (see js/invoice-lifecycle.js).
  // "Edit" on it means: cancel it with a cancellation document of its own
  // and open a NEW invoice with the same items.
  if(L && L.isIssued(inv)){
    if(!canEdit()) return;
    if(!L.canCancel(inv)) return toast(t('invLocked'));
    return askConfirm(
      t('stornoNew')+'  '+(inv.number||''),
      t('stornoNewHint'),
      async ()=>{
        const res=await stornoInvoice(iid), doc=res.doc;
        if(!doc){ render(); return toast(stornoError(res.error)); }
        render();
        toast(t('stornoDone')+'\n'+doc.number);
        invoiceDesigner(inv.type==='Barverkauf'?'bar':'invoice', inv.customerId||'', null, inv.vehicleId||'', inv);
      }
    );
  }
  invoiceDesigner(inv.type==='Barverkauf'?'bar':'invoice', inv.customerId||'', inv);
}
function stornoError(code){
  const ar=db.settings&&db.settings.uiLang==='ar';
  if(code==='OFFLINE') return ar?'لا يوجد اتصال بالخادم: لم يُنفَّذ الإلغاء ولم يتغيّر شيء. حاول مرة أخرى عند عودة الاتصال.':'Keine Verbindung zum Server: Die Stornierung wurde nicht ausgeführt, nichts wurde geändert. Bitte erneut versuchen.';
  if(code==='ALREADY') return ar?'هذه الفاتورة أُلغيت مسبقاً من جهاز آخر. حدّث الصفحة.':'Diese Rechnung wurde bereits von einem anderen Gerät storniert. Bitte aktualisieren.';
  if(code==='BUSY') return ar?'الإلغاء قيد التنفيذ…':'Stornierung läuft bereits …';
  if(code==='DENIED') return ar?'لا صلاحية للإلغاء.':'Keine Berechtigung zum Stornieren.';
  return t('stornoNotPossible');
}
function deleteInvoice(iid){
  if(!canEdit()) return;
  const inv=db.invoices.find(x=>x.id===iid);
  if(!inv) return;
  const L=window.WP&&WP.InvoiceLifecycle;
  if(L && !L.canCancel(inv)) return toast(t('stornoNotPossible'));
  askConfirm(
    (t('confirmDelInv')||'Storno')+'  '+ (inv.number||''),
    t('stornoHint')||'',
    async ()=>{
      const res=await stornoInvoice(iid), doc=res.doc;
      render();
      if(!doc) return toast(stornoError(res.error));
      toast(t('stornoDone')+'\n'+doc.number+' → '+(inv.number||''));
    }
  );
}
function financeModal(type, vehicleId='', customerId=''){
 const title=type==='estimate'?t('estimates'):type==='bar'?t('cashSale'):t('newInv');
 modal(title,`<div class="form-grid">
 <div class="field"><label>${t('vehicle')}</label><select id="fv"><option value="">${t('noCar')}</option>${companyRows('vehicles').map(v=>`<option value="${v.id}" ${v.id===vehicleId?'selected':''}>${esc(v.plate||v.vin)} · ${esc(v.make)} ${esc(v.model)}</option>`).join('')}</select></div>
 <div class="field"><label>${t('partsEuro')}</label><input id="fp" class="latnum" inputmode="decimal" lang="de" step=".01" value="0"></div>
 <div class="field"><label>${t('laborEuro')}</label><input id="fl" class="latnum" inputmode="decimal" lang="de" step=".01" value="0"></div>
 <div class="field"><label>${t('discEuro')}</label><input id="fd" class="latnum" inputmode="decimal" lang="de" step=".01" value="0"></div>
 <div class="field"><label>${t('taxPct2')}</label><input id="ft" class="latnum" inputmode="decimal" lang="de" step=".01" value="19"></div>
 ${type==='estimate'?`<div class="field"><label>${t('quoteFee2')}</label><input id="ff" class="latnum" inputmode="decimal" lang="de" step=".01" value="0"></div>`:`<div class="field"><label>${t('payMethod')}</label><select id="pay"><option value="open">${t('payOpen')}</option><option value="cash">${t('payCash')}</option><option value="card">${t('payCard')}</option><option value="bank">${t('payBank')}</option></select></div>`}
 </div>`,()=>{
  const parts=+$('#fp').value||0,labor=+$('#fl').value||0,discount=+$('#fd').value||0,tax=+$('#ft').value||0,net=Math.max(0,parts+labor-discount),total=net*(1+tax/100);
  const obj={id:id(type[0]),companyId:session.company.id,vehicleId:$('#fv').value,parts,labor,discount,tax,net,total,date:new Date().toISOString()};
  if(type==='estimate'){obj.fee=+$('#ff').value||0;db.estimates.push(obj);audit('estimate.create',money(total))}
  else{
    obj.type=type==='bar'?'Barverkauf':'Rechnung';
    obj.payment=payCode($('#pay').value);
    obj.paid=obj.payment==='card';
    WP.Payments.initialize(obj);
    obj.number=nextInvoiceNumber();
    obj.lines=[{name:'Teile',qty:1,price:parts,kind:'parts'},{name:'Arbeitswert',qty:1,price:labor,kind:'labor'}];
    db.invoices.push(obj);
    upsertInvoiceCloud(obj);
    if(obj.payment==='cash') toast('Barzahlung separat unter Zahlungen buchen.');
    db.journal.push({id:id('j'),companyId:session.company.id,date:todayISO(),account:t('sales'),debit:0,credit:total,note:obj.number});
    audit('invoice.create',obj.number);
  }
  save();closeModal();render();
 });
}

function applyPurchaseToInventory(p){
  const name = (p.item || p.notes || '').trim();
  const qty = Number(p.qty || 0);
  const price = Number(p.price || 0);
  if(!name || qty <= 0) return;
  let inv = db.inventory.find(x => x.companyId === (p.companyId||session?.company?.id) && (x.name === name || x.sku === name));
  if(inv){
    inv.qty = Number(inv.qty||0) + qty;
    if(price > 0) inv.buy = price;
    save();
    upsertInventoryCloud(inv);
  } else {
    const item = {
      id: id('inv'),
      companyId: p.companyId || session?.company?.id || 'de',
      sku: (p.invoice_number || 'AUTO') + '-' + Date.now().toString(36).slice(-4),
      name,
      qty,
      buy: price,
      sell: price ? Math.round(price * 1.6 * 100) / 100 : 0
    };
    db.inventory.push(item);
    save();
    upsertInventoryCloud(item);
  }
}

function purchases(){
  const rows = companyRows('purchases').slice().sort((a,b)=> (b.date||'').localeCompare(a.date||''));
  const totalSpend = rows.reduce((s,x)=> s + Number(x.total_amount || (x.qty||0)*(x.price||0) || 0), 0);

  $('#content').innerHTML = head(t('purchasesTitle'), `
    <div class="toolbar">
      <button class="btn primary" id="scanPurchase">📷 ${t('scanPurchase')}</button>
      <button class="btn primary" id="add">${t('manualBuy')}</button>
    </div>
  `) + listShareBar('purchases') + `
  <div class="grid" style="margin-bottom:14px">
    <div class="card"><div class="muted">${t('invCount')}</div><div class="metric">${rows.length}</div></div>
    <div class="card"><div class="muted">${t('purchaseTotal')}</div><div class="metric">${money(totalSpend)}</div></div>
  </div>
  ` + table(
    [t('supplier'),t('invNum'),t('date'),t('total'),t('status'),t('document'),t('send'),t('action')],
    rows.map(x=>{
      const total = Number(x.total_amount || (Number(x.qty||0)*Number(x.price||0)) || 0);
      const status = x.payment_status || 'pending';
      const statusLabel = status==='paid' ? t('paid') : status==='pending' ? t('pending') : status;
      const statusClass = status==='paid' ? 'ok' : 'warn';
      return [
        esc(x.supplier || '-'),
        esc(x.invoice_number || x.item || '-'),
        esc(x.date || '-'),
        money(total),
        `<span class="status ${statusClass}">${esc(statusLabel)}</span>`,
        originalButton(x,'purchases')+(x.receipt_url
          ? `<button class="btn small primary" onclick="viewReceipt('${esc(x.receipt_url)}')">📄 ${t('viewDoc')}</button>`
          : ''),
        `<button class="btn small" onclick="exportPrint('purchases','${x.id}')">🖨️</button>
         <button class="btn small" onclick="exportPDF('purchases','${x.id}')">📄</button>
         <button class="btn small" onclick="exportEmail('purchases','${x.id}')">✉️</button>
         <button class="btn small" onclick="exportWhatsApp('purchases','${x.id}')">💬</button>`,
        `<button class="btn small bad" onclick="deletePurchase('${x.id}')">${t('deleteBtn')}</button>`
      ];
    }), 'purchases'
  );

  $('#add').onclick = () => purchaseManualModal();
  $('#scanPurchase').onclick = scanPurchaseDocument;
}

// The scan and the signed-off source are separate files. Never send the XML through OCR.
function originalField(){
  return '<div class="field span2"><label>Original · E-Rechnung (XML / PDF mit XML)</label>'+
    '<input type="file" id="originalFile" accept=".xml,.pdf,application/xml,text/xml,application/pdf">'+
    '<div class="hint" id="originalInfo"></div></div>';
}
function originalButton(row,table){
  if(!row.original){
    if(table!=='purchases' || !canEditBooks() || !cloudTableAllowed(table)) return '';
    return '<button type="button" class="btn small" data-id="'+esc(row.id)+'" onclick="attachPurchaseOriginal(this.dataset.id)">+ Original</button>';
  }
  return '<button type="button" class="btn small" title="SHA-256 '+esc(row.original.sha256)+'" data-id="'+esc(row.id)+
    '" onclick="downloadOriginal(this.dataset.id,\''+table+'\')">Original</button>';
}
async function attachPurchaseOriginal(id){
  const row=rowById('purchases',id), cid=session.company.id;
  const allowed=()=>row && row.companyId===cid && session?.company?.id===cid && !row.original &&
    db.purchases.includes(row) && canEditBooks() && cloudTableAllowed('purchases');
  if(!allowed()) return;
  modal('Original · '+esc(row.invoice_number||row.supplier),originalField(),async()=>{
    const field=$('#originalFile');
    if(!allowed()) throw Error('Einkauf nicht verfügbar');
    const prepared=await WP.InvoiceReceive.prepare(field.files[0]);
    const v=prepared.values;
    if(v.total!==Number(row.total_amount) || (row.invoice_number && v.number!==row.invoice_number))
      throw Error('Rechnungsnummer oder Brutto weicht vom Einkauf ab.');
    if(!allowed() || !field.isConnected) return;
    const original=await WP.InvoiceReceive.upload(window.supabaseClient,cid,'purchase',prepared);
    if(!allowed()) throw Error('Einkauf wurde geändert');
    row.original=original; touch(row);
    save(); upsertPurchaseCloud(row);
    if(field.isConnected){ closeModal(); render(); }
  });
}
async function downloadOriginal(id,table){
  const row=rowById(table,id), cid=session.company.id;
  if(!row?.original || row.companyId!==cid || !cloudTableAllowed(table)) return;
  try{
    const original=row.original;
    const blob=await WP.InvoiceReceive.verifiedBlob(window.supabaseClient,cid,original);
    if(session?.company?.id!==cid) return;
    const link=document.createElement('a');
    link.download='Original-'+original.sha256.slice(0,16)+(original.type==='application/pdf'?'.pdf':'.xml');
    link.href=URL.createObjectURL(blob); document.body.appendChild(link); link.click(); link.remove();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  }catch(e){ toast(e.message); }
}
function bindOriginal(kind,existing){
  const purchase=kind==='purchase', cid=session.company.id;
  const file=$('#originalFile'), info=$('#originalInfo'), submit=$('#msave');
  const total=$(purchase?'#p_total':'#xTotal'), rate=$(purchase?'#p_rate':'#xRate');
  let prepared, failed=false;
  function show(values){
    total.value=values.total;
    total.readOnly=true;
    rate.disabled=true;
    rate.closest('.field').hidden=true;
    if(!purchase) $('#xSplit').textContent=money(values.net)+' / '+money(values.tax);
    if(info) info.textContent='Netto '+money(values.net)+' · USt '+money(values.tax)+' · Brutto '+money(values.total);
  }
  if(existing?.original) show(expenseAmounts(existing));
  if(file) file.onchange=async ()=>{
    const selected=file.files[0];
    prepared=null; failed=false;
    rate.disabled=false; rate.closest('.field').hidden=false; total.readOnly=false;
    info.textContent='';
    if(!selected) return;
    submit.disabled=true; file.disabled=true;
    try{
      prepared=await WP.InvoiceReceive.prepare(selected);
      if(!file.isConnected || session?.company?.id!==cid) return;
      const v=prepared.values;
      $(purchase?'#p_supplier':'#xSupp').value=v.supplier;
      $(purchase?'#p_inv':'#xNo').value=v.number;
      $(purchase?'#p_date':'#xDate').value=v.date;
      show(v);
    }catch(e){
      failed=true; file.value=''; info.textContent=e.message; toast(e.message);
    }
    finally{ file.disabled=false; submit.disabled=false; }
  };
  return async row=>{
    if(failed || file?.disabled) throw Error('Bitte Original prüfen oder erneut auswählen');
    if(session?.company?.id!==cid || row.companyId!==cid) throw Error('Werkstatt gewechselt');
    if(!prepared && !existing?.original) return;
    const v=prepared?.values||expenseAmounts(existing);
    if(prepared){
      file.disabled=true;
      try{ row.original=await WP.InvoiceReceive.upload(window.supabaseClient,cid,kind,prepared); }
      finally{ file.disabled=false; }
      if(session?.company?.id!==cid || !file.isConnected) throw Error('Werkstatt oder Formular gewechselt');
    }
    // Preserve the actual split even if several rates were used.
    row.total_amount=v.total; row.tax_amount=v.tax;
    if(purchase) row.subtotal=v.net;
    else { row.net_amount=v.net; row.amount=v.total; }
    row.taxRate=[0,7,19].find(r=>splitGross(v.total,r).tax===v.tax);
  };
}

function purchaseManualModal(){
  let getPurchaseReceipt=null;
  modal(t('manualBuyTitle'), `
    <div class="form-grid">
      <div class="field"><label>${t('supplier')}</label><input id="p_supplier" placeholder="z.B. carparts-cat.com"></div>
      <div class="field"><label>${t('invNum')}</label><input id="p_inv"></div>
      <div class="field"><label>${t('date')}</label><input id="p_date" class="latnum" lang="de" inputmode="numeric" value="${todayISO()}" placeholder="2026-09-01"></div>
      <div class="field"><label>${t('total')}</label><input id="p_total" class="latnum" inputmode="decimal" lang="de" step="0.01" value="0"></div>
      <div class="field"><label>${db.settings.uiLang==='ar'?'ضريبة القيمة المضافة (من الإجمالي)':'Umsatzsteuer (im Betrag enthalten)'}</label>
        <select id="p_rate"><option value="19">19 %</option><option value="7">7 %</option><option value="0">0 %</option></select></div>
      <div class="field"><label>${t('status')}</label>
        <select id="p_status">
          <option value="pending">${t('pending')}</option>
          <option value="paid">${t('paid')}</option>
        </select>
      </div>
      <div class="field span2"><label>${t('notesItems')}</label><textarea id="p_notes" placeholder="${t('notesItems')}"></textarea></div>
      ${originalField()}
      ${receiptField('pRc')}
    </div>
  `, async ()=>{
    const supplier = $('#p_supplier').value.trim();
    const total = Number($('#p_total').value)||0;
    if(!supplier) return toast(t('needName'));
    if(total <= 0) return toast(t('needQtyPrice'));

    const purchase = {
      id: id('p'),
      companyId: session.company.id,
      supplier,
      invoice_number: $('#p_inv').value.trim(),
      date: $('#p_date').value || todayISO(),
      total_amount: total,
      subtotal: splitGross(total, Number($('#p_rate').value)).net,
      tax_amount: splitGross(total, Number($('#p_rate').value)).tax,
      taxRate: Number($('#p_rate').value),
      payment_status: $('#p_status').value,
      notes: $('#p_notes').value.trim(),
      receipt_url: ''
    };
    await saveOriginal(purchase);
    const rf=getPurchaseReceipt&&getPurchaseReceipt();
    if(rf){ try{ $('#msave').disabled=true; purchase.receipt_url=await uploadReceipt(rf,'purchase'); }catch(e){ $('#msave').disabled=false; return toast((t('errorGeneric')||'Fehler')+': '+(e.message||'')); } }
    db.purchases.push(purchase);
    applyPurchaseToInventory(purchase);
    save();
    upsertPurchaseCloud(purchase);
    audit('purchase.create', purchase.supplier);
    closeModal();
    render();
    toast(t('purchaseAdded'));
  });
  getPurchaseReceipt=bindReceiptField('pRc');
  const saveOriginal=bindOriginal('purchase');
}

function rowDeleteButton(table,row){
  if(!canEdit() || !cloudTableAllowed(table)) return '';
  return `<button type="button" class="btn small bad" data-row="${esc(row.id)}" onclick="event.stopPropagation();confirmRowDelete('${table}',this.dataset.row)">${t('deleteBtn')}</button>`;
}
function confirmRowDelete(table,id){
  const cid=session.company.id;
  const row=companyRows(table).find(x=>String(x.id)===String(id));
  if(!row || !deletableTables.has(table) || !canEdit() || !cloudTableAllowed(table)) return;
  const label=row.plate || row.vin || row.name || row.complaint || row.description || [row.date,row.time].filter(Boolean).join(' ');
  askConfirm(t('deleteBtn')+' · '+t(table),label||id,()=>{
    if(session?.company?.id!==cid || !canEdit() || !db[table].includes(row)) return;
    deleteCloudRow(table,row);
    audit(table+'.delete',id); render(); toast(t('deleted'));
  });
}
function deletePurchase(pid){
  const row=companyRows('purchases').find(x=>x.id===pid);
  if(!row) return;
  return askConfirm(t('delPurchase'), '', ()=>{
    if(session?.company?.id!==row.companyId || !cloudTableAllowed('purchases')) return;
    deleteCloudRow('purchases',row);
    audit('purchase.delete',pid); render(); toast(t('deleted'));
  });
}

async function viewReceipt(ref){
  if(!ref) return toast(t('noReceipt'));
  if(/^teiltool:/.test(String(ref))) return (window.WP&&WP.TeiltoolBelege&&WP.TeiltoolBelege.open)?WP.TeiltoolBelege.open(ref):toast(t('noReceipt'));
  const w = window.open('', '_blank');
  const url = await receiptLink(ref);
  if(!url){ if(w) w.close(); return toast(t('noReceipt')); }
  if(w) w.location.href = url; else window.location.href = url;
}
window.viewReceipt=viewReceipt;
// A small "Beleg" picker for forms: file or camera; returns the chosen file.
function receiptField(idp){
  const ar=db.settings.uiLang==='ar';
  return `<div class="field span2"><label>${ar?'الإيصال / الفاتورة (صورة أو PDF)':'Beleg (Foto oder PDF)'}</label>
    <input id="${idp}File" type="file" accept="image/*,application/pdf,.pdf" class="hidden"><input id="${idp}Cam" type="file" accept="image/*" capture="environment" class="hidden">
    <div class="toolbar"><button type="button" class="btn small" id="${idp}Pick">📎 ${ar?'اختيار ملف':'Datei wählen'}</button><button type="button" class="btn small" id="${idp}Shot">📷 ${ar?'تصوير':'Fotografieren'}</button><span class="hint" id="${idp}Name"></span></div></div>`;
}
function bindReceiptField(idp){
  let chosen=null;
  const show=f=>{ chosen=f||null; const n=$('#'+idp+'Name'); if(n) n.textContent=f?f.name:''; };
  if($('#'+idp+'Pick')) $('#'+idp+'Pick').onclick=()=>$('#'+idp+'File').click();
  if($('#'+idp+'Shot')) $('#'+idp+'Shot').onclick=()=>$('#'+idp+'Cam').click();
  ['File','Cam'].forEach(k=>{ const el=$('#'+idp+k); if(el) el.onchange=()=>show(el.files&&el.files[0]); });
  return ()=>chosen;
}

async function viewReceiptPDF(url){
  // توافق مع الاستدعاءات القديمة
  return viewReceipt(url);
}


/** تصغير وضغط الصورة قبل OCR — أسرع وأقل حجماً */
function compressImageForOCR(file, maxSide=1280, quality=0.72){
  return new Promise((resolve, reject)=>{
    if(!file.type.startsWith('image/')){
      // PDF أو غير صورة: أرجعه كما هو
      const reader = new FileReader();
      reader.onload = ()=> resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = ()=>{
      try{
        let { width, height } = img;
        const scale = Math.min(1, maxSide / Math.max(width, height));
        width = Math.round(width * scale);
        height = Math.round(height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        URL.revokeObjectURL(url);
        // JPEG دائماً للـ OCR
        resolve(canvas.toDataURL('image/jpeg', quality));
      }catch(e){
        URL.revokeObjectURL(url);
        reject(e);
      }
    };
    img.onerror = (e)=>{ URL.revokeObjectURL(url); reject(e); };
    img.src = url;
  });
}

async function scanPurchaseDocument(){
  // حالة مؤقتة للفترة بين الرفع والحفظ
  let pendingFile = null;
  let pendingPreviewUrl = null;
  let pendingAi = {};
  let pendingReceiptUrl = '';

  modal(t('scanBuy'), `
    <div class="field">
      <label>1) ${t('pickSchein')}</label>
      <input id="purchaseFile" type="file" accept="image/*,application/pdf,.pdf" class="hidden">
      <div class="toolbar" style="margin-top:8px">
        <button type="button" class="btn" id="btnPickFile">${t('pickFile')}</button>
        ${waBtn("#purchaseFile")}
        <button type="button" class="btn" id="btnOpenCam">📷 ${t('openCam')}</button>
        <button type="button" class="btn primary" id="btnRead">⚡ ${t('readData')}</button>
        <button type="button" class="btn ghost" id="btnPreview">👁️ ${t('preview')}</button>
      </div>
      <div class="hint" id="purchaseFileName"></div>
      <img id="purchaseImg" class="ocr-preview hidden" style="margin-top:12px;max-height:280px;cursor:pointer">
      <div id="purchaseStatus" class="hint" style="margin-top:8px">${t('ocrHint')}</div>
    </div>

    <div id="purchaseFormBox" class="hidden" style="margin-top:16px;border-top:1px solid var(--line);padding-top:14px">
      <div class="muted" style="margin-bottom:10px">2) ${t('ocrHint')}</div>
      <div class="form-grid">
        <div class="field"><label>${t('supplier')}</label><input id="p_supplier"></div>
        <div class="field"><label>${t('invNum')}</label><input id="p_inv"></div>
        <div class="field"><label>${t('date')}</label><input id="p_date" class="latnum" lang="de" value="${todayISO()}" placeholder="2026-09-01"></div>
        <div class="field"><label>${t('total')}</label><input id="p_total" class="latnum" inputmode="decimal" lang="de" step="0.01" value="0"></div>
        <div class="field"><label>${t('netEuro')}</label><input id="p_sub" class="latnum" inputmode="decimal" lang="de" step="0.01" value="0"></div>
        <div class="field"><label>${t('taxEuro')}</label><input id="p_tax" class="latnum" inputmode="decimal" lang="de" step="0.01" value="0"></div>
        <div class="field"><label>${t('status')}</label>
          <select id="p_status">
            <option value="pending">${t('pending')}</option>
            <option value="paid">${t('paid')}</option>
          </select>
        </div>
        <div class="field span2"><label>${t('notesItems')}</label><textarea id="p_notes" rows="2"></textarea></div>
      </div>
    </div>
  `, async ()=>{
    // الحفظ النهائي فقط
    const supplier = ($('#p_supplier')?.value || '').trim();
    const total = Number($('#p_total')?.value) || 0;
    if(!pendingFile && !pendingReceiptUrl) return toast(t('pickScheinFirst'));
    if(!supplier) return toast(t('needName'));
    if(total <= 0) return toast(t('needQtyPrice'));

    try{
      $('#msave').disabled = true;
      $('#purchaseStatus').textContent = t('saving');

      // ارفع الملف الآن فقط عند التأكيد (أسرع في مرحلة القراءة)
      let receiptUrl = pendingReceiptUrl;
      if(!receiptUrl && pendingFile) receiptUrl = await uploadReceipt(pendingFile, 'purchase');

      const purchase = {
        id: id('p'),
        companyId: session.company.id,
        supplier,
        invoice_number: ($('#p_inv')?.value || '').trim(),
        receipt_url: receiptUrl || '',
        date: $('#p_date')?.value || todayISO(),
        subtotal: Number($('#p_sub')?.value) || 0,
        tax_amount: Number($('#p_tax')?.value) || 0,
        total_amount: total,
        payment_status: $('#p_status')?.value || 'pending',
        notes: ($('#p_notes')?.value || '').trim()
      };

      db.purchases.push(purchase);
      applyPurchaseToInventory(purchase);
      save();
      upsertPurchaseCloud(purchase);
      audit('purchase.create', purchase.invoice_number || purchase.supplier);
      if(pendingPreviewUrl) URL.revokeObjectURL(pendingPreviewUrl);
      closeModal();
      render();
      toast(t('saved'));
    }catch(e){
      console.error(e);
      $('#purchaseStatus').textContent = t('errorGeneric')+': '+(e.message||'');
      toast(e.message || t('saveFailed'));
      $('#msave').disabled = false;
    }
  }, t('save'));

  // تعطيل زر الحفظ في البداية
  setTimeout(()=>{
    const saveBtn = $('#msave');
    if(saveBtn) saveBtn.disabled = true;

    const fileInput = $('#purchaseFile');
    const btnRead = $('#btnRead');
    const btnPreview = $('#btnPreview');
    const btnCam = $('#btnOpenCam');
    const img = $('#purchaseImg');
    const status = $('#purchaseStatus');
    const formBox = $('#purchaseFormBox');

    function setPreviewFromFile(f){
      pendingFile = f;
      if(pendingPreviewUrl) URL.revokeObjectURL(pendingPreviewUrl);
      pendingPreviewUrl = null;
      pendingAi = {};
      pendingReceiptUrl = '';
      formBox.classList.add('hidden');
      if(saveBtn) saveBtn.disabled = true;

      if(f.type.startsWith('image/')){
        pendingPreviewUrl = URL.createObjectURL(f);
        img.src = pendingPreviewUrl;
        img.classList.remove('hidden');
      } else {
        img.classList.add('hidden');
      }
      btnRead.disabled = false;
      btnPreview.disabled = false;
      status.textContent = t('ocrHint');
    }

    fileInput.onchange = ()=>{
      const f = fileInput.files[0];
      if(f){
        setPreviewFromFile(f);
        const nm=$('#purchaseFileName'); if(nm) nm.textContent=f.name;
      }
    };
    const pick=$('#btnPickFile'); if(pick) pick.onclick=()=>fileInput.click();
    const pwa=$('#btnPickWa'); if(pwa) pwa.onclick=()=>pickWhatsApp('#purchaseFile');

    // عرض كامل قبل الحفظ
    function openFullPreview(){
      if(pendingPreviewUrl){
        window.open(pendingPreviewUrl, '_blank');
        return;
      }
      if(pendingFile){
        const url = URL.createObjectURL(pendingFile);
        window.open(url, '_blank');
        setTimeout(()=>URL.revokeObjectURL(url), 60000);
        return;
      }
      toast(t('pickScheinFirst'));
    }
    btnPreview.onclick = openFullPreview;
    img.onclick = openFullPreview;

    btnCam.onclick = ()=> openCameraForPurchase((file)=>{
      // وضع الملف في الـ input
      const dt = new DataTransfer();
      dt.items.add(file);
      fileInput.files = dt.files;
      setPreviewFromFile(file);
    });

    // قراءة سريعة: OCR فقط بدون رفع
    btnRead.onclick = async ()=>{
      const f = pendingFile || fileInput.files[0];
      if(!f) return toast(t('pickPhoto'));

      btnRead.disabled = true;
      status.textContent = t('readingInv2');
      const t0 = performance.now();

      try{
        // تصغير وضغط الصورة أولاً → أسرع في الإرسال والقراءة
        status.textContent = t('readingInv2');
        const imageData = await compressImageForOCR(f, 1280, 0.72);
        const approxKB = Math.round((imageData.length * 0.75) / 1024);
        status.textContent = t('readingInv2')+' (~'+approxKB+'KB)';

        let ai = {};
        try{
          const controller = new AbortController();
          const timeout = setTimeout(()=> controller.abort(), 15000); // أقصى 15 ثانية

          const response = await fetch(`${window.SUPABASE_URL}/functions/v1/purchase-ocr`, {
            method: 'POST',
            signal: controller.signal,
            headers: {
              'Content-Type': 'application/json',
              'apikey': window.SUPABASE_KEY,
              'Authorization': `Bearer ${window.SUPABASE_KEY}`
            },
            body: JSON.stringify({ image: imageData })
          });
          clearTimeout(timeout);

          if(response.ok){
            ai = await response.json();
          } else {
            console.warn('OCR failed', await response.text());
          }
        } catch(ocrErr){
          console.warn('OCR error/timeout', ocrErr);
        }

        pendingAi = ai || {};
        const parseNum = (v) => Number(String(v||'0').replace(',','.').replace(/[^\d.-]/g,'')) || 0;

        // املأ النموذج فوراً
        $('#p_supplier').value = ai.supplier_name || ai.supplier || '';
        $('#p_inv').value = ai.invoice_number || '';
        $('#p_date').value = (ai.purchase_date || ai.date || todayISO()).toString().slice(0,10);
        $('#p_sub').value = parseNum(ai.subtotal);
        $('#p_tax').value = parseNum(ai.tax_amount);
        const total = parseNum(ai.total_amount) || (parseNum(ai.subtotal) + parseNum(ai.tax_amount));
        $('#p_total').value = total;
        $('#p_notes').value = ai.notes || ai.item || '';
        if(ai.payment_status) $('#p_status').value = ai.payment_status;

        formBox.classList.remove('hidden');
        if(saveBtn) saveBtn.disabled = false;

        const ms = Math.round(performance.now() - t0);
        const hasData = !!(ai.supplier_name || ai.supplier || ai.invoice_number || total);
        status.textContent = hasData
          ? ('✓ '+t('ocrHint')+' ('+ms+' ms)')
          : ('⚠ '+t('ocrManual')+' ('+ms+' ms)');

      } catch(e){
        console.error(e);
        status.textContent = t('ocrFail')+' '+(e.message||'');
        // افتح النموذج يدوياً حتى لو فشل OCR
        formBox.classList.remove('hidden');
        if(saveBtn) saveBtn.disabled = false;
        $('#p_date').value = todayISO();
      } finally {
        btnRead.disabled = false;
      }
    };
  }, 30);
}


function inventory(){
 const rows=companyRows('inventory');
 const low=lowStock();
 $('#content').innerHTML=head(t('inventoryTitle'),`<button class="btn primary" id="add">${t('newPart')}</button>`)+
 listShareBar('inventory')+
 (low.length?`<div class="alert"><b>${t('underMin')}:</b> ${low.map(x=>esc(dLabel(x.name))+' ('+x.qty+' / '+t('limit')+' '+ (x.minQty||3)+')').join(' · ')}</div>`:'')+
 table([t('skuCol'),t('name'),t('qty'),t('minQty'),t('buy'),t('sell'),t('status'),t('action')],rows.map(x=>{
   const lowFlag=Number(x.qty||0)<=Number(x.minQty||3);
   return [esc(x.sku),esc(dLabel(x.name)),x.qty,x.minQty||3,money(x.buy),money(x.sell), lowFlag?`<span class="status warn">${t('shortStock')}</span>`:`<span class="status ok">${t('inStock')}</span>`,rowDeleteButton('inventory',x)];
 }), 'inventory');
 $('#add').onclick=()=>simpleModal(t('newPart'),[['sku',t('skuCol')],['name',t('colDesc')||'Bezeichnung'],['qty',t('qty'),'number'],['minQty',t('minQty'),'number'],['buy',t('buy'),'number'],['sell',t('sell'),'number']],o=>{o.companyId=session.company.id;o.id=id('i');o.qty=Number(o.qty||0);o.minQty=Number(o.minQty||3);db.inventory.push(o);save();upsertInventoryCloud(o);audit('inventory.create',o.name);render()});
}
function employees(){
 if(window.WP&&WP.Team) return WP.Team.page();   // cloud list and working hours (js/team.js)
 const rows=companyRows('employees');
 $('#content').innerHTML=head(t('employeesTitle'),`<button class="btn primary" id="add">${t('newEmployee')}</button>`)+
 ((window.WP&&WP.Staff)?WP.Staff.panel():'')+
 table([t('name'),t('roleJob'),t('phone'),t('salary')],rows.map(x=>[esc(x.name),esc(x.role),esc(x.phone||'-'),money(x.salary)]));
 $('#add').onclick=()=>simpleModal(t('newEmployee'),[['name',t('name')],['role',t('roleJob')],['phone',t('phone')],['salary',t('salary'),'number']],o=>{o.companyId=session.company.id;o.id=id('e');db.employees.push(o);save();audit('employee.create',o.name);render()});
}
// Expense categories as a tax advisor books them (owner 03.12.2026: expenses, purchase invoices and miscellaneous).
const EXPENSE_CATS=['Miete / Pacht','Strom, Wasser, Heizung','Versicherungen','Werkzeug & Geräte','Werkstattbedarf','Fahrzeugkosten','Telefon / Internet','Büro & Software','Werbung','Gebühren & Beiträge','Steuerberatung','Bewirtung','Entsorgung','Löhne / Fremdleistung','Sonstiges'];
function expenses(){
 const rows=companyRows('expenses').slice().sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));
 const sum=k=>rows.reduce((a,x)=>a+expenseAmounts(x)[k],0);
 const ar=db.settings.uiLang==='ar', T=(de,a)=>ar?a:de;
$('#content').innerHTML=head(t('expensesTitle'),`<button class="btn primary" id="scanExpense">📷 ${t('scanBill')}</button> <button class="btn primary" id="add">${t('newExpense')}</button>`)+
 `<div class="grid" style="margin-bottom:14px">
   <div class="card"><div class="muted">${T('Netto','الصافي')}</div><div class="metric">${money(sum('net'))}</div></div>
   <div class="card"><div class="muted">${T('Vorsteuer','ضريبة المشتريات')}</div><div class="metric">${money(sum('tax'))}</div></div>
   <div class="card"><div class="muted">${T('Brutto','الإجمالي')}</div><div class="metric">${money(sum('total'))}</div></div>
 </div>`+
 table([t('date'),T('Empfänger','المستلم'),t('statement'),t('category'),T('Netto','الصافي'),T('USt','الضريبة'),T('Brutto','الإجمالي'),t('action')],rows.map(x=>{ const a=expenseAmounts(x); return [esc(x.date),esc(x.supplier_name||'—'),esc(x.note)+(x.receipt_number?' · '+esc(x.receipt_number):'')+originalButton(x,'expenses')+(x.receipt_url?` <button class="btn small" onclick="viewReceipt('${esc(x.receipt_url)}')">📄</button>`:''),esc(x.category),money(a.net),(x.taxRate===undefined&&!a.tax)?'<span class="badge warn">?</span>':money(a.tax),money(a.total),
   canEditBooks()?`<button class="btn small" onclick="editExpense('${x.id}')">${t('edit')}</button> <button class="btn small bad" onclick="deleteExpense('${x.id}')">${t('deleteBtn')}</button>`:'']; }),'expenses');
 $('#add').onclick=()=>expenseModal();
$('#scanExpense').onclick=scanExpenseDocument;
}
// "1.234,50", "1234,5" and "1234.50" all mean the same amount.
function parseAmount(v){ v=String(v==null?'':v).trim().replace(/[^\d.,-]/g,''); if(v.includes(',')) v=v.replace(/\./g,'').replace(',','.'); return Math.round((Number(v)||0)*100)/100; }
function editExpense(xid){ const x=db.expenses.find(e=>e.id===xid); if(x) expenseModal(x); }
function deleteExpense(xid){
  const x=companyRows('expenses').find(e=>e.id===xid); if(!x || !canEditBooks()) return;
  askConfirm(t('deleteBtn')+': '+(x.note||''), money(expenseAmounts(x).total), ()=>{
    if(session?.company?.id!==x.companyId || !canEditBooks()) return;
    deleteExpenseCloud(x);
    audit('expense.delete',(x.date||'')+' '+(x.note||'')+' '+expenseAmounts(x).total); save(); render(); toast(t('deleted'));
  });
}
window.editExpense=editExpense; window.deleteExpense=deleteExpense;
// One expense with everything the bookkeeping needs: date, who was paid, receipt number, text, category,
// gross amount with VAT rate (net and VAT are calculated) and how it was paid.
function expenseModal(existing){
  const x=existing||{}, ar=db.settings.uiLang==='ar', T=(de,a)=>ar?a:de;
  const rate=x.taxRate===undefined?19:Number(x.taxRate), tot=existing?expenseAmounts(x).total:'';
  const cats=EXPENSE_CATS.includes(x.category||'')||!x.category?EXPENSE_CATS:[x.category].concat(EXPENSE_CATS);
  modal(existing?t('edit'):t('newExpense'),`<div class="form-grid">
    <div class="field"><label>${t('date')}</label><input id="xDate" class="latnum" lang="de" inputmode="numeric" value="${esc(x.date||todayISO())}" placeholder="2026-09-01"></div>
    <div class="field"><label>${T('Empfänger / Lieferant','المستلم / المورّد')}</label><input id="xSupp" value="${esc(x.supplier_name||'')}"></div>
    <div class="field"><label>${T('Belegnummer','رقم الإيصال')}</label><input id="xNo" dir="ltr" value="${esc(x.receipt_number||'')}"></div>
    <div class="field"><label>${t('category')}</label><select id="xCat">${cats.map(c=>`<option ${c===(x.category||'Sonstiges')?'selected':''}>${esc(c)}</option>`).join('')}</select></div>
    <div class="field span2"><label>${t('statement')}</label><input id="xNote" value="${esc(x.note||'')}"></div>
    <div class="field"><label>${T('Betrag brutto','المبلغ الإجمالي')}</label><input id="xTotal" class="latnum" inputmode="decimal" lang="de" value="${esc(String(tot).replace('.',','))}"></div>
    <div class="field"><label>${T('Umsatzsteuer','ضريبة القيمة المضافة')}</label><select id="xRate"><option value="19" ${rate===19?'selected':''}>19 %</option><option value="7" ${rate===7?'selected':''}>7 %</option><option value="0" ${rate===0?'selected':''}>0 % / ${T('keine','بدون')}</option></select></div>
    <div class="field"><label>${T('Zahlungsart','طريقة الدفع')}</label><select id="xPay">${[['bank',T('Überweisung / Lastschrift','تحويل بنكي')],['card',T('Karte','بطاقة')],['cash',T('Bar','نقداً')]].map(o=>`<option value="${o[0]}" ${(x.payment_method||'bank')===o[0]?'selected':''}>${o[1]}</option>`).join('')}</select></div>
    <div class="field"><label>${T('Netto / Vorsteuer','الصافي / الضريبة')}</label><div class="hint" id="xSplit" style="padding-top:10px">—</div></div>
    ${x.receipt_url?`<div class="field span2"><button type="button" class="btn small" onclick="viewReceipt('${esc(x.receipt_url)}')">📄 ${T('Beleg ansehen','عرض الإيصال')}</button></div>`:''}
    ${x.original?originalButton(x,'expenses'):originalField()}
    ${receiptField('xRc')}
  </div>`,async ()=>{
    const total=parseAmount($('#xTotal').value);
    const note=$('#xNote').value.trim()||$('#xSupp').value.trim();
    if(!note) return toast(t('needName'));
    if(!(total>0)) return toast(t('needQtyPrice'));
    const sp=splitGross(total, Number($('#xRate').value));
    const o=Object.assign({}, x, {id:x.id||id('x'), companyId:x.companyId||session.company.id, date:$('#xDate').value.trim()||todayISO(), note, category:$('#xCat').value,
      supplier_name:$('#xSupp').value.trim(), receipt_number:$('#xNo').value.trim(), taxRate:Number($('#xRate').value), amount:sp.total, total_amount:sp.total, net_amount:sp.net, tax_amount:sp.tax, payment_method:$('#xPay').value});
    await saveOriginal(o);
    if(o.original) touch(o);
    const rf=getExpReceipt&&getExpReceipt();
    if(rf){ try{ $('#msave').disabled=true; o.receipt_url=await uploadReceipt(rf,'expense'); }catch(e){ $('#msave').disabled=false; return toast((t('errorGeneric')||'Fehler')+': '+(e.message||'')); } }
    if(existing){ const i=db.expenses.findIndex(e=>e.id===x.id); if(i>=0) db.expenses[i]=o; audit('expense.update',o.note+' '+o.total_amount); }
    else { db.expenses.push(o); db.journal.push({id:id('j'),companyId:session.company.id,date:o.date,account:t('expenses'),debit:sp.total,credit:0,note:o.note}); audit('expense.create',o.note); }
    save(); if(typeof upsertExpenseCloud==='function') upsertExpenseCloud(o); closeModal(); render();
  });
  const getExpReceipt=bindReceiptField('xRc');
  const show=()=>{ const v=parseAmount($('#xTotal').value), sp=splitGross(v, Number($('#xRate').value)); if($('#xSplit')) $('#xSplit').textContent=money(sp.net)+' / '+money(sp.tax); };
  $('#xTotal').oninput=show; $('#xRate').onchange=show; show();
  const saveOriginal=bindOriginal('expense',existing);
}
   async function scanExpenseDocument(){
modal(t('scanExp'),`
<div class="field">
<label>${t('pickSchein')}</label>
<input id="doc" type="file" accept="image/*,application/pdf,.pdf" class="hidden">
<div class="toolbar">
<button type="button" class="btn" id="pickExp">${t('pickFile')}</button>
${waBtn("#doc")}
<button type="button" class="btn primary" onclick="openCamera()">📷 ${t('openCam')}</button>
</div>
<div class="hint">${t('ocrHint')}</div>
<img id="expenseImg" class="ocr-preview hidden">
<div id="expenseStatus" class="hint"></div>
</div>
`,async()=>{
let f=$('#doc').files[0];
if(!f)return toast(t('pickScheinFirst'));
try{ f=await WP.pdfToImage(f); }catch(e){ return toast(t('ocrFail')); }

try{
$('#msave').disabled=true;
$('#expenseStatus').textContent=t('readingInv2');

const imageData=await new Promise((resolve,reject)=>{
const reader=new FileReader();
reader.onload=()=>resolve(reader.result);
reader.onerror=reject;
reader.readAsDataURL(f);
});

$('#expenseImg').src=imageData;
$('#expenseImg').classList.remove('hidden');

const response=await fetch(
`${window.SUPABASE_URL}/functions/v1/expense-ocr`,
{
method:'POST',
headers:{
'Content-Type':'application/json',
'apikey':window.SUPABASE_KEY,
'Authorization':`Bearer ${window.SUPABASE_KEY}`
},
body:JSON.stringify({image:imageData})
}
);

const ai=await response.json();

if(!response.ok){
console.error(ai);
throw new Error(ai.error||t('ocrFail'));
}

const amount=Number(
String(ai.total_amount||ai.net_amount||'0')
.replace(',','.')
.replace(/[^\d.-]/g,'')
)||0;

const scanNum=v=>Number(String(v||'0').replace(',','.').replace(/[^\d.-]/g,''))||0;
const expense={
id:id('x'),
companyId:session.company.id,
date:ai.expense_date||todayISO(),
note:ai.description||ai.supplier_name||t('expenseDefault'),
amount:amount,
category:ai.category||t('expenseDefault'),
supplier_name:ai.supplier_name||'',
net_amount:scanNum(ai.net_amount)||(amount-scanNum(ai.tax_amount)),
tax_amount:scanNum(ai.tax_amount),
total_amount:amount,
payment_method:ai.payment_method||'',
receipt_number:ai.receipt_number||'',
notes:ai.notes||''
};

try{ expense.receipt_url=await uploadReceipt(f,'expense'); }catch(e){ console.warn('receipt',e); toast((db.settings.uiLang==='ar'?'لم يُحفظ الإيصال: ':'Beleg nicht gespeichert: ')+(e.message||'')); }
db.expenses.push(expense);
save();
if(typeof upsertExpenseCloud==='function')upsertExpenseCloud(expense);
audit('expense.create',expense.note);
closeModal();
render();
toast(t('expAdded'));

}catch(e){
console.error(e);
$('#expenseStatus').textContent=t('ocrFail');
toast(e.message||t('errorGeneric'));
$('#msave').disabled=false;
}
},t('readAdd2'));
if($('#pickExp')) $('#pickExp').onclick=()=>$('#doc').click();
if($('#pickExpWa')) $('#pickExpWa').onclick=()=>pickWhatsApp('#doc');
}

function journal(){
 const rows=companyRows('journal');
 $('#content').innerHTML=head(t('journalTitle'),`<button class="btn primary" id="add">${t('newEntry')}</button>`)+
 table([t('date'),t('account'),t('debit'),t('credit'),t('statement')],rows.map(x=>[esc(x.date),esc(x.account),money(x.debit),money(x.credit),esc(x.note)]));
 $('#add').onclick=()=>simpleModal(t('newEntry'),[['date',t('date'),'date'],['account',t('account')],['debit',t('debit'),'number'],['credit',t('credit'),'number'],['note',t('statement')]],o=>{o.companyId=session.company.id;o.id=id('j');db.journal.push(o);save();audit('journal.create',o.account);render()});
}
function reports(){
 const inv=issuedInvoices(),exp=companyRows('expenses'),pur=companyRows('purchases');
 const sales=inv.reduce((a,x)=>a+Number(x.total||0),0);
 const purCost=pur.reduce((a,x)=>a+Number(x.total_amount||(x.qty||0)*(x.price||0)||0),0);
 const costs=exp.reduce((a,x)=>a+Number(x.amount||0),0)+purCost;
 const unpaid=inv.filter(x=>x.lifecycle!=='draft' && x.lifecycle!=='void' && WP.Payments.balance(x).openAmount>0);
 const hours=companyRows('repairs').reduce((a,x)=>a+Number(x.hours||0),0);
 const topParts={};
 companyRows('repairs').forEach(r=>(r.parts||[]).forEach(p=>{topParts[p.name]=(topParts[p.name]||0)+Number(p.qty||0)}));
 const top=Object.entries(topParts).sort((a,b)=>b[1]-a[1]).slice(0,5);
 $('#content').innerHTML=head(t('reportsTitle'))+`<div class="grid">
 <div class="card tap" onclick="session.invoiceFilter='';goPage('invoices')"><div class="muted">${t('sales')}</div><div class="metric">${money(sales)}</div><div class="hint">${t('openBtn')}</div></div>
 <div class="card tap" onclick="goPage('expenses')"><div class="muted">${t('costsPurch')}</div><div class="metric">${money(costs)}</div><div class="hint">${t('openBtn')}</div></div>
 <div class="card tap" onclick="goPage('journal')"><div class="muted">${t('approxDiff')}</div><div class="metric">${money(sales-costs)}</div><div class="hint">${t('openBtn')}</div></div>
 <div class="card tap" onclick="session.invoiceFilter='unpaid';goPage('invoices')"><div class="muted">${t('unpaidInvoices')}</div><div class="metric">${unpaid.length}</div><div class="hint">${t('openBtn')}</div></div>
 <div class="card tap" onclick="goPage('repairs')"><div class="muted">${t('hoursLogged')}</div><div class="metric">${hours}</div><div class="hint">${t('openBtn')}</div></div>
 <div class="card tap" onclick="goPage('repairs')"><div class="muted">${t('openJobs')}</div><div class="metric">${openRepairs().length}</div><div class="hint">${t('openBtn')}</div></div>
 </div>
 <div class="card tap" style="margin-top:12px" onclick="goPage('inventory')"><b>${t('topParts')}</b>
 ${top.length?table([t('parts'),t('qty')],top.map(([n,q])=>[esc(dLabel(n)),q]),'top_parts'):`<p class="muted">${t('noData')}</p>`}
 </div>
 <div class="card" style="margin-top:12px"><b>${t('customerDebts')}</b>
 ${unpaid.length?table([t('invoiceNo'),t('vehicle'),t('total')],unpaid.map(x=>[`<button class="btn small" onclick="previewInvoice('${x.id}')">${esc(x.number||x.id)}</button>`,esc(vehicleName(x.vehicleId)),money(WP.Payments.balance(x).openAmount)]),'unpaid'):`<p class="muted">${t('noDebts')}</p>`}
 </div>`;
}
function integrations(){
 const cars=companyRows('vehicles');
 $('#content').innerHTML=head(t('integrationsTitle'))+`<div class="grid">
 <div class="card"><b>PartsLink24</b><p class="muted">${t('plHint')}</p>
  <select id="plCar">${cars.map(v=>`<option value="${v.id}">${esc(v.plate||'')} · ${esc(v.vin||'')}</option>`).join('')}</select>
  <button class="btn primary" style="margin-top:8px" id="plOpen">${t('plOpen')}</button>
 </div>
 <div class="card"><b>${t('waTitle')}</b><p class="muted">${t('waHint')}</p></div>
 <div class="card"><b>TSE / Kasse</b><p class="muted">${t('tseHint')}</p></div>
 <div class="card"><b>OpenAI / Schlüssel-Server</b>
  <p class="muted">Der Schlüssel liegt auf dem Supabase-Server (Funktion schein-ocr). Das Handy schickt nur das Bild, nicht den Schlüssel. Notfall-Schlüssel nur für den Entwickler:</p>
  <div class="field"><label>Notfall-Schlüssel (Gerät)</label><input id="oaKey" type="password" autocomplete="off" value="${esc((typeof readOpenAI==='function'?readOpenAI():'')||db.settings.openaiKey||'')}" placeholder="sk-… nur falls Server fehlt"></div>
  <p class="hint" id="oaState">${(function(){ const k=typeof readOpenAI==='function'?readOpenAI():(db.settings.openaiKey||''); return k?('Gerät · …'+k.slice(-4)):'Server zuerst — Gerät leer'; })()}</p>
  <button type="button" class="btn primary full" id="oaSave">Notfall-Schlüssel speichern</button>
 </div>
 <div class="card"><b>Autosiastik Fahrzeugschein-Scanner</b>
  <p class="muted">Primäre Dokumenten-Erkennung für Fahrzeugschein-Scans (<a href="https://api.fahrzeugschein-scanner.de/redoc" target="_blank" rel="noopener">api.fahrzeugschein-scanner.de</a>). Der Zugangsschlüssel liegt ausschließlich als Supabase-Secret <code>AUTOSIASTIK_ACCESS_KEY</code> auf dem Server (Funktion <code>autosiastik-scan</code>) — er wird nie im Browser, im Code oder in Git gespeichert. Kein Schlüsselfeld hier, bewusst.</p>
  <p class="hint">Ohne konfigurierten Server-Schlüssel wird automatisch mit der bisherigen OpenAI-Erkennung weitergearbeitet (Fallback). KBA-Anreicherung (<code>get_kba_data</code>) bleibt deaktiviert, solange sie nicht ausdrücklich über das Secret <code>AUTOSIASTIK_ALLOW_KBA=true</code> freigegeben ist.</p>
 </div>
 <div class="card"><b>Matthies Katy</b>
  <p class="muted">${t('katyHintInt')}</p>
  <div class="field"><label>Vincario API Key</label><input id="vinKey" value="${esc(db.settings.vincarioKey||'')}"></div>
  <div class="field"><label>Vincario Secret</label><input id="vinSec" value="${esc(db.settings.vincarioSecret||'')}" type="password"></div>
  <div class="field"><label>${t('katyUser')}</label><input id="katyU" value="${esc(db.settings.katyUser||'')}"></div>
  <div class="field"><label>${t('katyPass')}</label><input id="katyP" type="password" value="${esc(db.settings.katyPass||'')}"></div>
  <div class="toolbar"><button type="button" class="btn primary" id="katySave">${t('saveLogin')}</button>
  <button type="button" class="btn" id="katyGo">${t('openKaty')}</button>
  <button type="button" class="btn" id="teiltoolGo">🛒 Teiltool</button>
  <button type="button" class="btn" id="ttCustomer">${t('ttCustBtn')}</button></div>
  <p class="hint" id="ttCustomerOut">${(typeof workshop==='function'&&workshop().teiltoolCustomerId)||db.settings.teiltoolCustomerId?t('ttCustOld'):t('ttCustHint')}</p>
  <p class="hint">${t('henryImportHint')}</p>
  <input id="henryFile" type="file" accept=".csv,.txt,.tsv" class="hidden">
  <button type="button" class="btn" id="henryPick">${t('pickFile')}</button>
  ${waBtn("#henryFile")}
 </div>
 </div>`;
 const btn=$('#plOpen');
 if(btn) btn.onclick=()=>openPartsLink($('#plCar').value);
 function persistIntegrations(){
   try{
     db.settings=db.settings||{};
     if($('#oaKey')){
       const typed=$('#oaKey').value.trim();
       if(typed) writeOpenAI(typed);
       else restoreOpenAI(db);
     }
     if($('#vinKey')) db.settings.vincarioKey=$('#vinKey').value.trim();
     if($('#vinSec')) db.settings.vincarioSecret=$('#vinSec').value.trim();
     if($('#katyU')) db.settings.katyUser=$('#katyU').value.trim();
     if($('#katyP')) db.settings.katyPass=$('#katyP').value;
     db.settings.katyLogged=true;
     save(true);
     const now=typeof readOpenAI==='function'?readOpenAI():(db.settings.openaiKey||'');
     if($('#oaState')) $('#oaState').textContent=now?('Dauerhaft gespeichert · …'+now.slice(-4)):'Kein Schlüssel';
     toast(now?'OpenAI dauerhaft gespeichert':(t('katySaved')||'Gespeichert'));
     return true;
   }catch(e){
     console.error(e);
     toast(t('saveFail')||'Speichern fehlgeschlagen');
     return false;
   }
 }
 if($('#oaSave')) $('#oaSave').onclick=e=>{ e.preventDefault(); persistIntegrations(); };
 if($('#oaKey')){
   const keep=()=>{ const v=$('#oaKey').value.trim(); if(v.indexOf('sk-')===0){ writeOpenAI(v); if($('#oaState')) $('#oaState').textContent='Dauerhaft gespeichert · …'+v.slice(-4); } };
   $('#oaKey').addEventListener('change', keep);
   $('#oaKey').addEventListener('blur', keep);
   $('#oaKey').addEventListener('paste', ()=>setTimeout(keep, 80));
 }
 if($('#katySave')) $('#katySave').onclick=e=>{ e.preventDefault(); persistIntegrations(); };
 if($('#katyGo')) $('#katyGo').onclick=()=>{
   db.settings.katyLogged=true; save();
   openKatySearch('');
 };
 if($('#teiltoolGo')) $('#teiltoolGo').onclick=()=>openTeiltool('');
 if($('#henryPick')) $('#henryPick').onclick=()=>$('#henryFile').click();
 if($('#henryWa')) $('#henryWa').onclick=()=>pickWhatsApp('#henryFile');
 if($('#henryFile')) $('#henryFile').onchange=e=>{
   const f=e.target.files[0]; if(!f) return;
   const r=new FileReader();
   r.onload=()=>{ const n=importHenryArticles(r.result); toast(t('imported')+' '+n); };
   r.readAsText(f);
 };
}
function auditPage(){
 if(window.WP&&WP.Activity&&typeof isWorkshopOwner==='function'&&isWorkshopOwner()) return WP.Activity.page();   // every employee, from the cloud (js/activity.js)
 const rows=db.audit.filter(a=>!session.company||a.company===session.company.id||!a.company).slice(0,200);
 const act=s=>({login:t('login'),logout:t('logout'),'invoice.create':t('invoices'),'invoice.update':t('editInvoice'),'invoice.storno':t('del')}[s]||s);
 $('#content').innerHTML=head(t('auditTitle'))+table([t('when'),t('userCol'),t('actionCol'),t('detailCol')],rows.map(a=>[fmtWhen(a.ts),esc(typeof dLabel==='function'?dLabel(a.user):a.user),esc(act(a.action)),esc(a.detail)]));
}
function newWorkshopModal(){
  modal(t('newWorkshop'), `<div class="form-grid">
    <div class="field"><label>${t('wsTrade')}</label><input id="nwBrand" placeholder="TABAH AUTO"></div>
    <div class="field"><label>${t('wsLegal')}</label><input id="nwName" placeholder="Firma UG"></div>
    <div class="field"><label>${t('country')}</label><select id="nwCountry"><option value="DE">Deutschland</option><option value="AT">Österreich</option><option value="CH">Schweiz</option><option value="ES">España</option><option value="NL">Nederland</option></select></div>
    <div class="field"><label>${t('currency')}</label><input id="nwCur" value="EUR"></div>
    <div class="field span2"><label>${t('address')}</label><input id="nwAddr"></div>
    <div class="field span2"><label>${t('wsEmail')}</label><input id="nwEmail" type="email" dir="ltr" autocomplete="off" placeholder="werkstatt@example.de"><div class="hint">${t('wsEmailHint')}</div></div>
  </div>`, async ()=>{
    const brand=$('#nwBrand').value.trim(), name=$('#nwName').value.trim();
    if(!brand && !name) return toast(t('enterWsName'));
    const email=$('#nwEmail').value.trim();
    if(email){
      // Real workshop: registered in the cloud with its own login.
      if(!/^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/.test(email)) return toast(t('wsEmailBad'));
      const btn=$('#msave'); if(btn) btn.disabled=true;
      let res=null, err='';
      try{
        const r=await window.supabaseClient.functions.invoke('workshop-admin',{body:{name:brand||name,email,country:$('#nwCountry').value,currency:$('#nwCur').value.trim()||'EUR'}});
        res=r.data; if(r.error){ err='offline'; try{ const j=await r.error.context.json(); err=j.error||err; }catch(e){} }
      }catch(e){ err='offline'; }
      if(btn) btn.disabled=false;
      if(!res || !res.companyId) return toast(t(err==='email_in_use'?'wsEmailUsed':err==='forbidden'?'wsNotAllowed':'wsCloudFail'));
      audit('workshop.create', brand||name);
      closeModal(); toast(t(res.mailed?'wsInvited':'wsCreatedNoMail'));
      return;
    }
    const co={id:id('ws'), name:brand||name, country:$('#nwCountry').value, currency:$('#nwCur').value.trim()||'EUR', docLang:$('#nwCountry').value==='DE'?'de':'de'};
    co.profile=defaultWorkshopProfile(co, db.settings);
    co.profile.workshopBrand=brand||name;
    co.profile.workshopName=name||brand;
    co.profile.workshopAccountHolder=name||brand;
    co.profile.workshopAddress=$('#nwAddr').value.trim();
    co.profile.invoiceSeq=0; co.profile.auftragSeq=0;
    db.companies.push(co); db.settings.lastCompanyId=co.id; save();
    session.company=co; closeModal(); render(); toast(t('wsAdded'));
  });
}
window.newWorkshopModal=newWorkshopModal;
// Everything of one workshop as a file on this device (also taken automatically before a restore).
function downloadWorkshopFile(cid, tag){
  const pack=workshopPack(cid);
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(pack,null,2)],{type:'application/json'}));
  a.download='werkpilot-werkstatt-'+cid+'-'+(tag?tag+'-':'')+new Date().toISOString().slice(0,10)+'.json';
  a.click();
}
// Settings > "Cloud-Sicherungen": the daily snapshots of this workshop, save now, restore one.
async function cloudBackupsModal(){
  const ar=db.settings.uiLang==='ar', T=(de,a)=>ar?a:de;
  const cid=session.company.id;
  modal(T('Cloud-Sicherungen','النسخ الاحتياطية السحابية'),`<p class="hint">${T('Jeden Tag wird die ganze Werkstatt (Kunden, Fahrzeuge, Aufträge, Rechnungen, Einstellungen) automatisch in der Cloud gesichert. 30 Tage bleiben erhalten.','كل يوم تُحفظ الورشة كاملة (الزبائن، السيارات، الطلبات، الفواتير، الإعدادات) تلقائياً في السحابة. تبقى 30 يوماً.')}</p>
    <div class="toolbar"><button type="button" class="btn primary small" id="cbNow">${T('Jetzt sichern','احفظ الآن')}</button></div>
    <div id="cbList" class="muted" style="margin-top:10px">${T('Lädt …','جارٍ التحميل …')}</div>`,()=>closeModal(),t('closeBtn'));
  const fill=async()=>{
    const list=await listWorkshopBackups(cid), box=$('#cbList'); if(!box) return;
    if(!list){ box.textContent=T('Die Sicherungen konnten nicht geladen werden.','تعذّر تحميل النسخ.'); return; }
    if(!list.length){ box.textContent=T('Noch keine Sicherung.','لا توجد نسخة بعد.'); return; }
    box.classList.remove('muted');
    box.innerHTML='<table class="wsa-t">'+list.map(b=>`<tr><td>${esc(new Date(b.taken_at).toLocaleString('de-DE',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}))}</td>
      <td class="muted">${backupCountsTotal(b.counts)} ${T('Datensätze','سجلات')}</td>
      <td><button type="button" class="btn small" data-cb="${b.id}">${T('Wiederherstellen','استرجاع')}</button></td></tr>`).join('')+'</table>';
    box.querySelectorAll('[data-cb]').forEach(btn=>btn.onclick=()=>{
      const b=list.find(x=>String(x.id)===btn.dataset.cb);
      modal(T('Sicherung wiederherstellen','استرجاع النسخة'),`<div class="alert">${T('Alle Daten dieser Werkstatt auf diesem Gerät werden durch den Stand der Sicherung ersetzt. Der jetzige Stand wird vorher als Datei heruntergeladen.','كل بيانات هذه الورشة على هذا الجهاز ستُستبدل بحالة النسخة. الحالة الحالية تُنزَّل كملف قبل ذلك.')}</div>
        <p><b>${esc(new Date(b.taken_at).toLocaleString('de-DE'))}</b> · ${backupCountsTotal(b.counts)} ${T('Datensätze','سجلات')}</p>`,async()=>{
        const ok=await restoreWorkshopBackup(cid,b.id); closeModal();
        toast(ok&&ok.partial?T('Daten wiederhergestellt, aber '+ok.problems.length+' Dokument(e)/Bild(er) konnten nicht zurückgeholt werden.','تم استرجاع البيانات، لكن تعذر استرجاع '+ok.problems.length+' مستند/صورة.'):ok?T('Wiederhergestellt.','تم الاسترجاع.'):T('Die Wiederherstellung hat nicht geklappt. Es wurde nichts geändert.','فشل الاسترجاع. لم يتغير شيء.'));
        if(ok) render();
      },T('Wiederherstellen','استرجاع'));
    });
  };
  if($('#cbNow')) $('#cbNow').onclick=async()=>{ const b=$('#cbNow'); b.disabled=true; const ok=await backupWorkshopToCloud(true); b.disabled=false; toast(ok?t('saved'):T('Die Sicherung hat nicht geklappt.','فشل الحفظ.')); fill(); };
  fill();
}
// Logo files are scaled down in the browser (never uploaded anywhere): at most 900 x 360 px,
// PNG keeps its transparent background, everything else becomes JPEG.
function logoFit(w,h,maxW,maxH){ const k=Math.min(1,maxW/w,maxH/h); return {w:Math.max(1,Math.round(w*k)),h:Math.max(1,Math.round(h*k))}; }
function shrinkLogo(file){
  return new Promise((res,rej)=>{
    if(!file||!/^image\/(png|jpeg|webp)$/.test(file.type)||file.size>8*1024*1024) return rej(new Error('type'));
    const img=new Image(), u=URL.createObjectURL(file);
    img.onload=()=>{ try{
      let out='', max=900;
      for(let i=0;i<4;i++){
        const d=logoFit(img.naturalWidth,img.naturalHeight,max,max*0.4), c=document.createElement('canvas'); c.width=d.w; c.height=d.h;
        const g=c.getContext('2d'); if(file.type!=='image/png'){ g.fillStyle='#fff'; g.fillRect(0,0,d.w,d.h); }
        g.drawImage(img,0,0,d.w,d.h);
        out=file.type==='image/png'?c.toDataURL('image/png'):c.toDataURL('image/jpeg',0.9);
        if(out.length<400000) break; max=Math.round(max*0.7);
      }
      URL.revokeObjectURL(u); out.length<400000?res(out):rej(new Error('size'));
    }catch(e){ URL.revokeObjectURL(u); rej(e); } };
    img.onerror=()=>{ URL.revokeObjectURL(u); rej(new Error('image')); };
    img.src=u;
  });
}
function settings(){
 const w=workshop();
 const conf=(db.conflicts||[]).slice(0,8).map(c=>`${esc(c.ts)} · ${esc(c.key)} · ${esc(c.winner)}`).join('<br>')||'—';
 const arch=(db.archive||[]).slice(0,8).map(a=>`${esc(a.number||'')} · ${money(a.total)}`).join('<br>')||'—';
 $('#content').innerHTML=head(t('settings'))+`<div class="grid"><div class="card"><b>${t('archive')}</b><div class="muted">${arch}</div></div><div class="card"><b>${t('conflicts')}</b><div class="muted">${conf}</div></div></div><div class="card"><div class="form-grid">
 <div class="field span2"><div class="alert">${t('activeWs')}: <b>${esc(session.company.name)}</b> · ${esc(session.company.country)}. ${t('wsOnly')}</div></div>
 <div class="field span2"><label>${t('language')}</label><select id="lang" class="lang-sel" data-lang="${esc(db.settings.uiLang||'de')}">${langOptions(db.settings.uiLang||'de')}</select>
 <div class="hint">${t('langHint')}</div></div>
 <div class="field"><label>${t('font')}</label><input id="font" class="latnum" inputmode="decimal" lang="de" min="13" max="22" value="${db.settings.font}"></div>
 <div class="field"><label>${t('hourly')}</label><input id="hrate" class="latnum" inputmode="decimal" lang="de" step="0.01" value="${w.hourlyRate||85}"></div>
 <div class="field span2"><label>${t('laborTextLbl')}</label><input id="wlabortext" maxlength="200" placeholder="Arbeitswert: Aus- und Einbau, Funktionsprüfung" value="${esc(w.laborText||'')}"><div class="hint">${t('laborTextHint')}</div></div>
 <div class="field"><label>${t('phone')}</label><input id="wphone" value="${esc(w.workshopPhone||'')}"></div>
 <div class="field span2"><label>${t('invAddr')}</label><input id="waddr" value="${esc(w.workshopAddress||'')}"></div>
 <div class="field span2"><label>${t('invTpl')}</label><select id="itpl">
  <option value="werkstatt" ${(w.invoiceTpl||'modern')==='werkstatt'?'selected':''}>${t('tplShop')}</option>
  <option value="modern" ${w.invoiceTpl==='modern'?'selected':''}>${t('tplModern')}</option>
  <option value="classic" ${w.invoiceTpl==='classic'?'selected':''}>${t('tplClassic')}</option>
  <option value="atelier" ${w.invoiceTpl==='atelier'?'selected':''}>${t('tplAtelier')}</option>
 </select></div>
 <div class="field span2"><label>${t('wsLogo')}</label>
  <div class="ws-logo-row">
   <div class="ws-logo-prev" id="wlogoPrev">${w.workshopLogo?`<img src="${w.workshopLogo}" alt="Logo">`:`<span class="muted">${t('wsLogoNone')}</span>`}</div>
   <div class="ws-logo-btns">
    <button type="button" class="btn small" id="wlogoPick">${t('wsLogoPick')}</button>
    ${w.workshopLogo?`<button type="button" class="btn small bad" id="wlogoDel">${t('wsLogoDel')}</button>`:''}
    <input type="file" id="wlogoFile" accept="image/*,application/pdf,.pdf" hidden>
   </div>
  </div>
  <div class="hint">${t('wsLogoHint')}</div></div>
 <div class="field span2"><label>${t('brandName')}</label><input id="wbrand" value="${esc(w.workshopBrand||'TABAH AUTO')}"></div>
 <div class="field span2"><label>Shop-URL (Handwerkzeuge)</label><input id="wshop" placeholder="https://…" value="${esc(w.shopUrl||'')}"></div>
 <div class="field span2"><label>${t('legalName')}</label><input id="wname" value="${esc(w.workshopName||'')}"></div>
 <div class="field"><label>USt-IdNr.</label><input id="wtax" value="${esc(w.workshopTaxId||'')}"></div>
 <div class="field"><label>Steuernummer</label><input id="wstnr" value="${esc(w.workshopSteuerNr||'')}"></div>
 <div class="field"><label>IBAN</label><input id="wiban" value="${esc(w.workshopIban||'')}"></div>
 <div class="field"><label>BIC</label><input id="wbic" value="${esc(w.workshopBic||'')}" placeholder="GENODEF1RLB"></div>
 <div class="field"><label>HRB</label><input id="whrb" value="${esc(w.workshopHrb||'')}" placeholder="25248 HL"></div>
 <div class="field"><label>Sitz</label><input id="wsitz" value="${esc(w.workshopSitz||'')}"></div>
 <div class="field"><label>${t('payDays')}</label><input id="pdays" class="latnum" inputmode="decimal" lang="de" value="${w.paymentDays||0}"></div>
 <div class="field"><label>${t('paper')}</label><select id="ppaper">
  <option value="A4" ${(w.printPaper||'A4')==='A4'?'selected':''}>A4</option>
  <option value="A5" ${w.printPaper==='A5'?'selected':''}>A5</option>
 </select></div>
 <div class="field"><label>${t('margins')}</label><select id="pmargin">
  <option value="6mm" ${w.printMargin==='6mm'?'selected':''}>${t('marginTight')}</option>
  <option value="8mm" ${(w.printMargin||'8mm')==='8mm'?'selected':''}>${t('marginDef')}</option>
  <option value="12mm" ${w.printMargin==='12mm'?'selected':''}>${t('marginNorm')}</option>
 </select></div>
 <div class="field"><label>${t('printColors')}</label><select id="pcolor">
  <option value="1" ${w.printColor!==false?'selected':''}>${t('colorYes')}</option>
  <option value="0" ${w.printColor===false?'selected':''}>${t('colorNo')}</option>
 </select></div>
 <div class="field"><label>${t('bank')}</label><input id="wbank" value="${esc(w.workshopBank||'')}"></div>
 <div class="field"><label>${t('invEmail')}</label><input id="wmail" value="${esc(w.workshopEmail||'')}"></div>
 <div class="field"><label>Amtsgericht</label><input id="wcourt" value="${esc(w.workshopCourt||'')}"></div>
 <div class="field"><label>${t('ownerGf')}</label><input id="wowner" value="${esc(w.workshopOwner||'')}"></div>
 <div class="field"><label>${t('newPass')}</label><input id="newpass" type="password" autocomplete="new-password" placeholder="${t('passUnchanged')}"></div>
 </div>
 <p class="okbox">${t('invoiceNote')}</p>
 <div class="toolbar" style="margin-top:12px">
  <button class="btn primary" id="saveset">${t('save')}</button>
  <button class="btn" id="addWsSet">＋ ${t('newWorkshop')}</button>
  <button class="btn" id="exportData">${t('backup')}</button>
  <button class="btn" id="exportCo">${t('exportWs')||t('backup')}</button>
  <button class="btn" id="syncCloud">${t('sync')}</button>
  ${canEdit()?`<button class="btn" id="cloudBackups">${(db.settings.uiLang==='ar')?'النسخ الاحتياطية السحابية':'Cloud-Sicherungen'}</button>`:''}
  <button class="btn bad" id="reset">${t('reset')}</button>
 </div>
 </div>`;
 if($('#lang')) $('#lang').onchange=()=>{db.settings.uiLang=$('#lang').value;save();applyUiLang();render();};
 // Own logo of the workshop (owner 03.12.2026): stored with the workshop's profile, shown in the menu and on its invoices.
 if($('#wlogoPick')) $('#wlogoPick').onclick=()=>$('#wlogoFile').click();
 if($('#wlogoFile')) $('#wlogoFile').onchange=async e=>{
   let f=e.target.files&&e.target.files[0]; if(!f) return;
   try{ f=await WP.pdfToImage(f); const url=await shrinkLogo(f); patchWorkshop({workshopLogo:url}); audit('workshop.logo','set'); toast(t('saved')); render(); }
   catch(x){ toast(t('wsLogoBad')); }
 };
 if($('#wlogoDel')) $('#wlogoDel').onclick=()=>{ patchWorkshop({workshopLogo:''}); audit('workshop.logo','removed'); toast(t('saved')); render(); };
 $('#saveset').onclick=()=>{
  try{
   db.settings.font=+$('#font').value||16;
   db.settings.uiLang=$('#lang').value;
   if(typeof restoreOpenAI==='function') restoreOpenAI(db);
   patchWorkshop({
     hourlyRate:(()=>{ const n=latNum($('#hrate').value); return Number.isFinite(n)&&n>0?Math.round(n*100)/100:85; })(),   // 92,50 as typed in German (was read as 85)
     laborText:$('#wlabortext')?$('#wlabortext').value.trim().slice(0,200):'',
     workshopPhone:$('#wphone').value,
     workshopAddress:$('#waddr').value,
     workshopTaxId:$('#wtax').value,
     workshopIban:$('#wiban').value,
     invoiceTpl:$('#itpl')?$('#itpl').value:'modern',
     workshopBrand:$('#wbrand')?$('#wbrand').value:'',
     shopUrl:$('#wshop')?$('#wshop').value.trim():'',
     workshopName:$('#wname')?$('#wname').value:'',
     workshopSteuerNr:$('#wstnr')?$('#wstnr').value:'',
     workshopBank:$('#wbank')?$('#wbank').value:'',
     workshopEmail:$('#wmail')?$('#wmail').value:'',
     workshopCourt:$('#wcourt')?$('#wcourt').value:'',
     workshopOwner:$('#wowner')?$('#wowner').value:'',
     workshopBic:$('#wbic')?$('#wbic').value:'',
     workshopHrb:$('#whrb')?$('#whrb').value:'',
     workshopSitz:$('#wsitz')?$('#wsitz').value:'',
     workshopAccountHolder:($('#wname')?$('#wname').value:'')||workshop().workshopAccountHolder,
     paymentDays:$('#pdays')?+$('#pdays').value||0:0,
     printPaper:$('#ppaper')?$('#ppaper').value:'A4',
     printMargin:$('#pmargin')?$('#pmargin').value:'8mm',
     printColor:$('#pcolor')?$('#pcolor').value!=='0':true
   });
   const np=$('#newpass')&&$('#newpass').value;
   if(np){
     // Login-unification (2026-11-13): there is no local password left
     // to hash -- the account IS the cloud account, so "change password"
     // changes it there directly, the one real place it's checked.
     if(np.length<6){ toast(t('setPasswordTooShort')); return render(); }
     (async()=>{
       const r=await WP.CloudAuth.changeCloudPassword(np);
       if(r.ok) toast(t('saved')); else toast(t('linkCloudFailed'));
     })();
     return render();
   }
   save(true);
   if(typeof restoreOpenAI==='function') restoreOpenAI(db);
   applyUiLang();toast(t('saved'));render();
  }catch(e){ console.error(e); toast((e&&e.message)||t('saveFail')||'Save failed'); }
 };
 if($('#addWsSet')) $('#addWsSet').onclick=newWorkshopModal;
 if($('#cloudBackups')) $('#cloudBackups').onclick=()=>cloudBackupsModal();
 if($('#exportCo')) $('#exportCo').onclick=()=>{ downloadWorkshopFile(session.company.id); toast(t('exported')+' '+session.company.id); };
 $('#exportData').onclick=()=>{
  const blob=new Blob([JSON.stringify(db,null,2)],{type:'application/json'});
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);
  db.settings.lastBackup=new Date().toISOString(); save();
  a.download='werkpilot-backup-'+new Date().toISOString().slice(0,10)+'.json';
  a.click();
  toast(t('exported'));
 };
 $('#syncCloud').onclick=async()=>{
  toast(t('syncing'));
  await syncAllCloud(true); // explicit user action -- also retries anything stuck on a company/auth error
  render();
  toast(t('synced'));
 };
 $('#reset').onclick=()=>{askConfirm(t('resetConfirm'),'',()=>{db=clone(seed);save();toast(t('resetDone'));render()});};
}

function studio(){
  if(!isDev()){ toast(t('ownerOnly')); session.page='dashboard'; return render(); }
  const reqs=db.settings.devRequests||[];
  $('#content').innerHTML=head(t('devStudio'))+`
  <div class="alert">${t('ownerOnly')}</div>
  <div class="card">
    <p class="muted">${t('devHint')}</p>
    <p>${reqs.length?reqs.slice().reverse().map(r=>`<div class="muted">${esc(r.ts)} — ${esc(r.text)}</div>`).join(''):t('noReqs')}</p>
    <div class="toolbar">
      <button class="btn" id="expRaw">${t('exportFull')}</button>
      <button class="btn" id="impRaw">${t('importJson')}</button>
      <button class="btn primary" id="seedAgain">${t('reseed')}</button>
    </div>
    <div class="field" style="margin-top:12px"><label>${t('devNotesLbl')}</label><textarea id="devNotes">${esc(db.settings.devNotes||'')}</textarea></div>
    <button class="btn primary" id="saveNotes">${t('save')}</button>
    <input id="jsonFile" type="file" accept="application/json" class="hidden">
  </div>`;
  $('#saveNotes').onclick=()=>{db.settings.devNotes=$('#devNotes').value;save();toast(t('notesSaved'))};
  $('#expRaw').onclick=()=>{
    const blob=new Blob([JSON.stringify(db,null,2)],{type:'application/json'});
    const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download='baymeister-full.json'; a.click();
  };
  $('#seedAgain').onclick=()=>{askConfirm(t('resetConfirm'),'',()=>{db=clone(seed);save();render();});};
  $('#impRaw').onclick=()=>$('#jsonFile').click();
  $('#jsonFile').onchange=e=>{
    const f=e.target.files[0]; if(!f) return;
    const r=new FileReader();
    r.onload=()=>{try{db=JSON.parse(r.result);save();toast(t('imported'));render()}catch{toast(t('invalidFile'))}};
    r.readAsText(f);
  };
}

function simpleModal(title,fields,onSave){
 modal(title,`<div class="form-grid">${fields.map(([k,l,typ='text'])=>{
   const num=typ==='number';
   const dat=typ==='date';
   const extra=(num||dat)?'class="latnum" lang="de" inputmode="'+(dat?'numeric':'decimal')+'"':'';
   const val=dat?` value="${new Date().toISOString().slice(0,10)}" placeholder="2026-09-01"`:'';
   return `<div class="field"><label>${l}</label><input id="f_${k}" type="${(num||dat)?'text':typ}" ${extra}${val}></div>`;
 }).join('')}</div>`,()=>{
  const o={};fields.forEach(([k])=>o[k]=$('#f_'+k).value);closeModal();onSave(o);
 });
}

  try{
    if(window.supabase && window.SUPABASE_URL && window.SUPABASE_KEY){
      window._wpInviteHash = /type=invite/.test(location.hash||'');
      window.supabaseClient = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_KEY);
      // Cloud identity fix (2026-11-08): the SDK fires this event only
      // after it has itself validated a recovery link's token against
      // the server (signature + expiry) -- never for an ordinary
      // sign-in. js/auth.js's completePasswordReset checks this flag so
      // an invalid/expired/tampered recovery link can never "succeed"
      // just because this browser happens to already have an unrelated
      // valid session open in another tab.
      window.supabaseClient.auth.onAuthStateChange((event)=>{
        if(event==='PASSWORD_RECOVERY') window._wpRecoveryConfirmed=true;
        // An old-style invitation link (#...type=invite): the SDK signs in only after the server accepted the token.
        if(event==='SIGNED_IN' && window._wpInviteHash){ window._wpRecoveryConfirmed=true; window._wpInviteHash=false; }
      });
    }
  }catch(e){ console.warn('supabase init', e); }

  // تعريض الدوال المستخدمة من onclick
  window.viewReceipt = typeof viewReceipt !== 'undefined' ? viewReceipt : null;
  window.viewReceiptPDF = typeof viewReceiptPDF !== 'undefined' ? viewReceiptPDF : null;
  window.deletePurchase = typeof deletePurchase !== 'undefined' ? deletePurchase : null;
  window.openCameraForPurchase = typeof openCameraForPurchase !== 'undefined' ? openCameraForPurchase : null;
  window.convertRepairToInvoice = convertRepairToInvoice;
  window.whatsappReady = whatsappReady;
  window.openRepair = function(rid){ openRepairDesk(rid); };
  window.openPartsLink = openPartsLink;


window.storageReady.then(ready=>{ if(ready) boot(); });
