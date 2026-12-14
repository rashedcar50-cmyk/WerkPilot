// Tabah Werkstatt: staff logins of a workshop (owner 09.12.2026).
//
// Only the owner of a workshop may call this: an ACTIVE member of that workshop with role
// "manager" (the workshop's own login) or "developer" (platform owner, for his own workshop).
// Actions:
//   list        the workshop's logins: name, e-mail, role, active, invited / last sign-in
//   invite      new staff login: invitation mail, the person sets the password; role office/mechanic/...
//   set_role    change the role of a staff login
//   set_active  switch a staff login off (it can no longer read or write anything) or on again
//   rename      change the shown name
//   resend      new "set your password" mail
// The owner logins (manager / developer) and the caller's own login can never be changed here, and no
// one can be given the owner role through this function. Nobody but the person ever knows a password.
// Logins are never deleted: invoices and bookings keep pointing to who made them (GoBD).
// The service-role key stays on the server. Nothing personal is logged.
import { createClient } from 'npm:@supabase/supabase-js@2';

const APP_ORIGIN = 'https://werkstatt.teiltool24.de';
const APP_URL = APP_ORIGIN + '/';
const ORIGINS = [APP_ORIGIN, 'https://rashedcar50-cmyk.github.io', 'https://werkpilot.teiltool24.de'];   // the earlier address until it is switched off
const OWNER_ROLES = ['manager', 'developer'];
const STAFF_ROLES = ['office', 'mechanic', 'accountant', 'warehouse'];
const MAX_STAFF = 50;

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
const EMAIL = /^[^@\s<>"',;]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?\.[A-Za-z]{2,24}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  const headers = { ...cors(req.headers.get('origin')), 'Content-Type': 'application/json' };
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers });
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  if (req.method !== 'POST') return reply(405, { error: 'method' });

  const url = Deno.env.get('SUPABASE_URL') || '';
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const anon = Deno.env.get('SUPABASE_ANON_KEY') || '';
  if (!url || !service) return reply(503, { error: 'not_configured' });
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });

  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return reply(401, { error: 'auth' });
  const { data: who, error: whoErr } = await admin.auth.getUser(token);
  if (whoErr || !who?.user) return reply(401, { error: 'auth' });
  const me = who.user.id;

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { return reply(400, { error: 'input' }); }
  const action = String(body.action || '');
  const cid = clean(body.companyId, 80);
  if (!cid) return reply(400, { error: 'input' });

  // The caller must own this workshop.
  const { data: mine } = await admin.from('company_memberships').select('role')
    .eq('company_id', cid).eq('user_id', me).eq('active', true).in('role', OWNER_ROLES).limit(1);
  if (!mine || !mine.length) return reply(403, { error: 'forbidden' });

  const { data: members, error: memErr } = await admin.from('company_memberships')
    .select('user_id,role,active,display_name,created_at,updated_at').eq('company_id', cid);
  if (memErr) return reply(502, { error: 'list' });

  // A staff login of THIS workshop that may be changed: not an owner login, not the caller.
  const target = () => {
    const uid = clean(body.userId, 40);
    if (!UUID.test(uid) || uid === me) return null;
    const m = (members || []).find((r) => r.user_id === uid);
    if (!m || OWNER_ROLES.includes(m.role)) return null;
    return m;
  };
  const touch = (uid: string, fields: Record<string, unknown>) =>
    admin.from('company_memberships').update({ ...fields, updated_at: new Date().toISOString() })
      .eq('company_id', cid).eq('user_id', uid);

  if (action === 'list') {
    const out = [];
    for (const m of members || []) {
      const { data: u } = await admin.auth.admin.getUserById(m.user_id);
      const user = u?.user;
      out.push({
        userId: m.user_id, name: m.display_name || '', email: user?.email || '', role: m.role, active: !!m.active,
        owner: OWNER_ROLES.includes(m.role), self: m.user_id === me,
        invitedAt: m.created_at, lastSignInAt: user?.last_sign_in_at || '', pending: !user?.last_sign_in_at,
      });
    }
    out.sort((a, b) => Number(b.owner) - Number(a.owner) || Number(b.active) - Number(a.active) || String(a.name).localeCompare(String(b.name)));
    return reply(200, { staff: out, roles: STAFF_ROLES });
  }

  if (action === 'invite') {
    const name = clean(body.name, 80);
    const email = clean(body.email, 254).toLowerCase();
    const role = String(body.role || '');
    if (name.length < 2 || !EMAIL.test(email) || !STAFF_ROLES.includes(role)) return reply(400, { error: 'input' });
    if ((members || []).length >= MAX_STAFF) return reply(409, { error: 'limit' });
    // One login = one e-mail; an existing login is never silently given access to this workshop.
    const { data: list, error: listErr } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (listErr) return reply(502, { error: 'auth_list' });
    const existing = (list?.users || []).find((u) => (u.email || '').toLowerCase() === email);
    if (existing) {
      const already = (members || []).some((m) => m.user_id === existing.id);
      return reply(409, { error: already ? 'already_member' : 'email_in_use' });
    }
    const { data: prof } = await admin.from('workshop_profiles').select('profile').eq('company_id', cid).maybeSingle();
    const p = (prof?.profile || {}) as Record<string, unknown>;
    const workshopName = clean(p.workshopBrand || p.workshopName || cid, 100);
    const { data: made, error: userErr } = await admin.auth.admin.inviteUserByEmail(email, {
      redirectTo: APP_URL,
      data: { staffName: name, workshopName, workshops: { [cid]: { name: workshopName } } },
    });
    if (userErr || !made?.user) return reply(500, { error: 'user', detail: userErr?.message || '' });
    const { error: insErr } = await admin.from('company_memberships').insert({
      company_id: cid, user_id: made.user.id, role, active: true, display_name: name, invited_by: me,
    });
    if (insErr) {
      await admin.auth.admin.deleteUser(made.user.id);
      return reply(500, { error: 'membership', detail: insErr.message });
    }
    console.log('staff_invited', cid, role);
    return reply(200, { userId: made.user.id, mailed: true });
  }

  const m = target();
  if (!m) return reply(404, { error: 'not_found' });

  if (action === 'set_role') {
    const role = String(body.role || '');
    if (!STAFF_ROLES.includes(role)) return reply(400, { error: 'input' });
    const { error } = await touch(m.user_id, { role });
    if (error) return reply(500, { error: 'update' });
    console.log('staff_role', cid, role);
    return reply(200, { ok: true });
  }
  if (action === 'set_active') {
    const active = body.active === true;
    const { error } = await touch(m.user_id, { active });
    if (error) return reply(500, { error: 'update' });
    console.log('staff_active', cid, active);
    return reply(200, { ok: true });
  }
  if (action === 'rename') {
    const name = clean(body.name, 80);
    if (name.length < 2) return reply(400, { error: 'input' });
    const { error } = await touch(m.user_id, { display_name: name });
    if (error) return reply(500, { error: 'update' });
    return reply(200, { ok: true });
  }
  if (action === 'resend') {
    if (!m.active) return reply(409, { error: 'inactive' });
    const { data: u } = await admin.auth.admin.getUserById(m.user_id);
    const to = (u?.user?.email || '').toLowerCase();
    if (!to) return reply(404, { error: 'not_found' });
    let mailed = false;
    try {
      const pub = createClient(url, anon || service, { auth: { persistSession: false, autoRefreshToken: false } });
      const { error } = await pub.auth.resetPasswordForEmail(to, { redirectTo: APP_URL });
      mailed = !error;
    } catch { mailed = false; }
    return reply(200, { mailed });
  }
  return reply(400, { error: 'input' });
});
