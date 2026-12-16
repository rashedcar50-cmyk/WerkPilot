// Server-side proxy for the Autosiastik Fahrzeugschein-Scanner API
// (https://api.fahrzeugschein-scanner.de/redoc). The phone/browser sends only
// the document image to this function; AUTOSIASTIK_ACCESS_KEY never leaves
// the Supabase server and is never logged or committed.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

// Only a signed-in Tabah Werkstatt user may use this function (review 14.12.2026, H24). The app sends the user's
// session token in the request body (userToken); the public key alone is not enough.
// Trial limit (owner 16.12.2026): a self-registered workshop in its trial gets 5 scanned images; after the trial or
// when locked nothing is read. The count lives in the database (migration 0019, function consume_ocr).
async function gate(req: Request, body: any, cors: Record<string, string>): Promise<Response | null> {
  const url = Deno.env.get("SUPABASE_URL") || "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const out = (status: number, error: string) =>
    new Response(JSON.stringify({ error }), { status, headers: { ...cors, "Content-Type": "application/json" } });
  const header = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const tokens = [body && body.userToken, header];
  let uid = "";
  for (const token of tokens) {
    if (typeof token !== "string" || token.length < 20 || token === anon) continue;
    try {
      const r = await fetch(url + "/auth/v1/user", {
        headers: { apikey: anon, Authorization: "Bearer " + token },
      });
      if (r.ok) {
        const user = await r.json();
        if (user && user.id) { uid = String(user.id); break; }
      }
    } catch (_e) {
      // not reachable: treated as not signed in
    }
  }
  if (!uid) return out(401, "auth");
  if (!service) return out(503, "not_configured");
  try {
    const img = String((body && body.image) || "");
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(img));
    const hash = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
    const r = await fetch(url + "/rest/v1/rpc/consume_ocr", {
      method: "POST",
      headers: { apikey: service, Authorization: "Bearer " + service, "Content-Type": "application/json" },
      body: JSON.stringify({ p_user: uid, p_hash: hash }),
    });
    if (!r.ok) return out(503, "gate");
    const verdict = String(await r.json());
    if (verdict === "ok") return null;
    return out(verdict === "denied" ? 401 : 403, verdict === "denied" ? "auth" : verdict);
  } catch (_e) {
    return out(503, "gate");
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);

  const key = Deno.env.get('AUTOSIASTIK_ACCESS_KEY') || '';
  if (!key) return json({ error: 'no-server-key' }, 503);

  let body: { image?: string; showCuts?: boolean; getKbaData?: boolean } = {};
  try { body = await req.json(); } catch { return json({ error: 'bad-json' }, 400); }
  { const blocked = await gate(req, body, CORS); if (blocked) return blocked; }

  const image = String(body.image || '');
  if (!image.startsWith('data:')) return json({ error: 'no-image' }, 400);

  const comma = image.indexOf(',');
  if (comma < 0) return json({ error: 'bad-image' }, 400);
  const header = image.slice(5, comma); // e.g. "image/jpeg;base64"
  const mime = (header.split(';')[0] || 'image/jpeg').trim() || 'image/jpeg';
  let bytes: Uint8Array;
  try { bytes = base64ToBytes(image.slice(comma + 1)); } catch { return json({ error: 'bad-image' }, 400); }

  const ext = mime.includes('png') ? 'png' : (mime.includes('heic') || mime.includes('heif')) ? 'heic' : 'jpg';
  const form = new FormData();
  form.append('file', new Blob([bytes], { type: mime }), `fahrzeugschein.${ext}`);
  form.append('access_key', key);
  form.append('show_cuts', body.showCuts === false ? 'false' : 'true');

  // get_kba_data stays OFF unless the deployment opted in (secret) AND the
  // caller explicitly asked for it -- KBA enrichment can consume additional
  // scan credits, so it must never be a silent default.
  const kbaAllowed = (Deno.env.get('AUTOSIASTIK_ALLOW_KBA') || '').toLowerCase() === 'true';
  if (kbaAllowed && body.getKbaData === true) form.append('get_kba_data', 'true');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 28000);
  let upstream: Response;
  try {
    // Single attempt -- no automatic retry. A failed upstream call may still
    // have consumed a scan credit, so retrying here would risk doing that
    // twice for one user action.
    upstream = await fetch('https://api.fahrzeugschein-scanner.de/', {
      method: 'POST',
      body: form,
      signal: controller.signal
    });
  } catch (e) {
    clearTimeout(timeout);
    return json({ ok: false, error: 'network', detail: String(e) }, 502);
  }
  clearTimeout(timeout);

  const text = await upstream.text();
  let payload: unknown = {};
  try { payload = text ? JSON.parse(text) : {}; } catch { payload = { message: text }; }

  if (!upstream.ok) {
    const detail = (payload as Record<string, unknown>)?.message
      || (payload as Record<string, unknown>)?.detail
      || 'autosiastik-error';
    return json({ ok: false, status: upstream.status, error: detail }, upstream.status);
  }

  return json({ ok: true, source: 'autosiastik', data: payload });
});

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function json(obj: unknown, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' }
  });
}
