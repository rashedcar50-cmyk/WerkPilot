// Tabah Werkstatt: company data of a self-registered workshop and its automatic checks (owner 16.12.2026).
//
// Callers (always signed in):
//   submit  -- the MANAGER of a workshop sends legal name, address, register number, tax numbers, uploaded papers.
//              The server checks what an official source can answer and stores the result per item:
//                vatId   : EU VIES (valid / invalid / unavailable; name compared where the country publishes it)
//                taxNo   : no public check exists                      -> "not_checkable"
//                register: no free official API                         -> "not_checked"
//                docs    : uploaded, nobody has read them yet           -> "not_checked"
//              The owner gets an alert listing every item that is still NOT verified.
//   list    -- platform owner only: all submissions with checks, trial end and signed links to the papers.
//   decide  -- platform owner only: mark a company verified / rejected (with a note).
//   setplan -- platform owner only: trial / active / locked, optional new trial end.
// Nothing here is decided automatically for the owner: "verified" is only ever set by the owner.
// Alert e-mail: sent through SMTP when the secrets ALERT_SMTP_HOST, _PORT, _USER, _PASS, _FROM, _TO exist
// (entered by the owner in Supabase, never in this repository); without them the alert is the owner list in the app.
import { createClient } from 'npm:@supabase/supabase-js@2';

const APP_ORIGIN = 'https://werkstatt.teiltool24.de';
const ORIGINS = [APP_ORIGIN, 'https://rashedcar50-cmyk.github.io', 'https://werkpilot.teiltool24.de'];
const HOME_COMPANY = 'de';

function cors(origin: string | null) {
  return {
    'Access-Control-Allow-Origin': origin && ORIGINS.includes(origin) ? origin : 'null',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}
const clean = (v: unknown, max: number) =>
  String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

const norm = (s: string) => s.toLowerCase().replace(/gmbh|ug|haftungsbeschr[aä]nkt|e\.?\s?k\.?|&|co\.?|kg|ohg|[^a-z0-9äöüß]/g, '');

type Check = { state: string; detail?: string };

// EU VIES (official REST service of the EU Commission). Germany publishes no name, so there only the number is checked.
async function viesCheck(vatId: string, legalName: string): Promise<Check> {
  const m = /^([A-Z]{2})([0-9A-Z]{2,12})$/.exec(vatId);
  if (!m) return { state: 'invalid_format' };
  const cc = m[1] === 'GR' ? 'EL' : m[1];
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 9000);
    const r = await fetch(`https://ec.europa.eu/taxation_customs/vies/rest-api/ms/${cc}/vat/${m[2]}`,
      { signal: ctl.signal, headers: { accept: 'application/json' } });
    clearTimeout(timer);
    if (!r.ok) return { state: 'unavailable', detail: 'http ' + r.status };
    const j = await r.json();
    if (j.userError && j.userError !== 'VALID' && j.userError !== 'INVALID') return { state: 'unavailable', detail: String(j.userError) };
    if (j.isValid !== true && j.valid !== true) return { state: 'invalid' };
    const name = String(j.name || '').trim();
    if (!name || name === '---') return { state: 'valid_name_not_published' };
    return norm(name) && (norm(name).includes(norm(legalName)) || norm(legalName).includes(norm(name)))
      ? { state: 'valid_name_match' } : { state: 'valid_name_differs', detail: name.slice(0, 120) };
  } catch {
    return { state: 'unavailable', detail: 'timeout' };
  }
}

async function sendAlert(subject: string, text: string) {
  const host = Deno.env.get('ALERT_SMTP_HOST'), user = Deno.env.get('ALERT_SMTP_USER'), pass = Deno.env.get('ALERT_SMTP_PASS');
  const from = Deno.env.get('ALERT_SMTP_FROM'), to = Deno.env.get('ALERT_SMTP_TO');
  if (!host || !user || !pass || !from || !to) return false;
  try {
    const { SMTPClient } = await import('https://deno.land/x/denomailer@1.6.0/mod.ts');
    const client = new SMTPClient({
      connection: { hostname: host, port: Number(Deno.env.get('ALERT_SMTP_PORT') || '465'), tls: true, auth: { username: user, password: pass } },
    });
    await client.send({ from, to, subject, content: text });
    await client.close();
    return true;
  } catch { return false; }
}

const LABEL: Record<string, string> = {
  vatId: 'USt-IdNr.', taxNo: 'Steuernummer', register: 'Handelsregister / Gewerbeanmeldung', docs: 'Hochgeladene Dokumente',
};
const OK_STATES = ['valid_name_match', 'valid_name_not_published'];

Deno.serve(async (req) => {
  const headers = { ...cors(req.headers.get('origin')), 'Content-Type': 'application/json' };
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers });
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  if (req.method !== 'POST') return reply(405, { error: 'method' });

  const url = Deno.env.get('SUPABASE_URL') || '';
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  if (!url || !service) return reply(503, { error: 'not_configured' });
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });

  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return reply(401, { error: 'auth' });
  const { data: who, error: whoErr } = await admin.auth.getUser(token);
  if (whoErr || !who?.user) return reply(401, { error: 'auth' });
  const uid = who.user.id;

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { return reply(400, { error: 'input' }); }
  const action = String(body.action || '');

  const isOwner = async () => {
    const { data } = await admin.from('company_memberships').select('role')
      .eq('user_id', uid).eq('company_id', HOME_COMPANY).eq('active', true).eq('role', 'developer').limit(1);
    return !!(data && data.length);
  };

  // ---------------- submit (manager of the workshop) ----------------
  if (action === 'submit') {
    const companyId = clean(body.companyId, 60);
    const { data: mem } = await admin.from('company_memberships').select('role')
      .eq('user_id', uid).eq('company_id', companyId).eq('active', true).eq('role', 'manager').limit(1);
    if (!mem || !mem.length) return reply(403, { error: 'forbidden' });
    const { data: acc } = await admin.from('workshop_access').select('company_id').eq('company_id', companyId).limit(1);
    if (!acc || !acc.length) return reply(400, { error: 'not_self_registered' });

    const f = (body.fields || {}) as Record<string, unknown>;
    const row = {
      legal_name: clean(f.legalName, 160), legal_form: clean(f.legalForm, 40), register_no: clean(f.registerNo, 60),
      tax_no: clean(f.taxNo, 40), vat_id: clean(f.vatId, 20).toUpperCase().replace(/[\s.-]/g, ''),
      street: clean(f.street, 120), zip: clean(f.zip, 12), city: clean(f.city, 80),
      country: /^[A-Z]{2}$/.test(String(f.country || '')) ? String(f.country) : 'DE',
    };
    if (row.legal_name.length < 2 || row.street.length < 3 || row.zip.length < 3 || row.city.length < 2) return reply(400, { error: 'input' });
    if (!row.register_no && !row.tax_no && !row.vat_id) return reply(400, { error: 'ids' });
    const docs = (Array.isArray(body.docs) ? body.docs : []).slice(0, 6)
      .map((d) => clean(d, 200)).filter((p) => p.startsWith(companyId + '/'));

    const { data: prev } = await admin.from('workshop_verifications').select('checked_at,status').eq('company_id', companyId).limit(1);
    if (prev && prev[0]?.checked_at && Date.now() - new Date(prev[0].checked_at).getTime() < 15000) return reply(429, { error: 'rate' });

    const checks: Record<string, Check> = {
      vatId: row.vat_id ? await viesCheck(row.vat_id, row.legal_name) : { state: 'not_given' },
      taxNo: row.tax_no ? { state: 'not_checkable' } : { state: 'not_given' },
      register: row.register_no ? { state: 'not_checked' } : { state: 'not_given' },
      docs: docs.length ? { state: 'not_checked' } : { state: 'not_given' },
    };
    const { error: upErr } = await admin.from('workshop_verifications').upsert({
      company_id: companyId, ...row, docs, status: 'needs_review', checks,
      submitted_at: new Date().toISOString(), checked_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    });
    if (upErr) return reply(500, { error: 'store' });

    const open = Object.entries(checks).filter(([, c]) => !OK_STATES.includes(c.state) && c.state !== 'not_given')
      .map(([k, c]) => `- ${LABEL[k] || k}: NICHT VERIFIZIERT (${c.state}${c.detail ? ', ' + c.detail : ''})`);
    const okLines = Object.entries(checks).filter(([, c]) => OK_STATES.includes(c.state))
      .map(([k, c]) => `- ${LABEL[k] || k}: automatisch geprüft (${c.state})`);
    const mailed = await sendAlert(`Tabah Werkstatt: neue Firmendaten – ${row.legal_name}`,
      `Eine Werkstatt hat ihre Firmendaten gesendet.\n\n${row.legal_name} (${row.legal_form})\n${row.street}, ${row.zip} ${row.city}\n\n` +
      `Automatisch geprüft:\n${okLines.join('\n') || '- nichts'}\n\nNOCH NICHT VERIFIZIERT:\n${open.join('\n') || '- alles geprüft'}\n\n` +
      `Bitte in der App unter „Werkstätten“ prüfen und freigeben.`);
    console.log('company_submit', companyId, mailed ? 'mailed' : 'not_mailed');
    return reply(200, { ok: true, checks, mailed });
  }

  // ---------------- owner only ----------------
  if (!(await isOwner())) return reply(403, { error: 'forbidden' });

  if (action === 'list') {
    const [{ data: ver }, { data: acc }, { data: comp }] = await Promise.all([
      admin.from('workshop_verifications').select('*').order('submitted_at', { ascending: false, nullsFirst: false }),
      admin.from('workshop_access').select('*'),
      admin.from('workshop_profiles').select('company_id,profile'),
    ]);
    const accBy = new Map((acc || []).map((a) => [a.company_id, a]));
    const nameBy = new Map((comp || []).map((c) => [c.company_id, String((c.profile || {}).workshopName || '')]));
    const rows = [];
    for (const v of ver || []) {
      const links: { path: string; url: string }[] = [];
      for (const p of (v.docs || []).slice(0, 6)) {
        const { data: s } = await admin.storage.from('company-verification').createSignedUrl(p, 600);
        if (s?.signedUrl) links.push({ path: String(p).split('/').pop() || '', url: s.signedUrl });
      }
      rows.push({ ...v, access: accBy.get(v.company_id) || null, profileName: nameBy.get(v.company_id) || '', links });
    }
    // Self-registered workshops that have not sent any company data yet.
    const noData = (acc || []).filter((a) => !(ver || []).some((v) => v.company_id === a.company_id))
      .map((a) => ({ company_id: a.company_id, access: a, profileName: nameBy.get(a.company_id) || '' }));
    // Completeness of the details every workshop enters for its invoices (same rule as the app banner).
    const profiles = (comp || []).filter((c) => c.company_id !== HOME_COMPANY).map((c) => {
      const p = (c.profile || {}) as Record<string, unknown>;
      const has = (k: string) => String(p[k] ?? '').trim().length > 0;
      const missing: string[] = [];
      if (!has('workshopName')) missing.push('name');
      if (!has('workshopAddress')) missing.push('address');
      if (!has('workshopPhone') && !has('workshopEmail')) missing.push('contact');
      if (!has('workshopTaxId') && !has('workshopSteuerNr')) missing.push('tax');
      if (!has('workshopIban')) missing.push('iban');
      return { company_id: c.company_id, name: String(p.workshopName || p.workshopBrand || ''), missing };
    });
    return reply(200, { verifications: rows, withoutData: noData, profiles });
  }

  if (action === 'decide') {
    const companyId = clean(body.companyId, 60);
    const decision = String(body.decision || '');
    if (!['verified', 'rejected'].includes(decision)) return reply(400, { error: 'input' });
    const { error } = await admin.from('workshop_verifications').update({
      status: decision, review_note: clean(body.note, 400), reviewed_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    }).eq('company_id', companyId);
    return error ? reply(500, { error: 'store' }) : reply(200, { ok: true });
  }

  if (action === 'setplan') {
    const companyId = clean(body.companyId, 60);
    const plan = String(body.plan || '');
    if (!['trial', 'active', 'locked'].includes(plan)) return reply(400, { error: 'input' });
    const patch: Record<string, unknown> = { plan, updated_at: new Date().toISOString() };
    const days = Number(body.extendDays || 0);
    if (days > 0 && days <= 60) patch.trial_ends_at = new Date(Date.now() + days * 86400000).toISOString();
    const { error } = await admin.from('workshop_access').update(patch).eq('company_id', companyId);
    return error ? reply(500, { error: 'store' }) : reply(200, { ok: true });
  }

  return reply(400, { error: 'action' });
});
