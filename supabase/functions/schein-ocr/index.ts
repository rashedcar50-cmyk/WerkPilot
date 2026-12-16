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
  const key = Deno.env.get('OPENAI_API_KEY') || '';
  if (!key) return json({ error: 'no-server-key' }, 503);
  let body: { image?: string } = {};
  try { body = await req.json(); } catch { return json({ error: 'bad-json' }, 400); }
  { const blocked = await gate(req, body, CORS); if (blocked) return blocked; }
  const image = String(body.image || '');
  if (!image.startsWith('data:image/')) return json({ error: 'no-image' }, 400);

  const system = 'Du bist ein OCR-Gerät für deutsche Zulassungsbescheinigung Teil I/II. Transkribiere nur sichtbaren Text. Keine Beispiele, keine Mustermann-Werte.';
  const r1 = await openai(key, {
    model: 'gpt-4o-mini',
    temperature: 0,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: [
        { type: 'text', text: 'Transkription zeilenweise. Teil II: aktuelle rechte Haltersäule.' },
        { type: 'image_url', image_url: { url: image, detail: 'high' } }
      ]}
    ]
  });
  if (!r1.ok) return json({ error: 'openai', status: r1.status, detail: r1.err }, r1.status || 502);
  const raw = r1.text || '';
  const r2 = await openai(key, {
    model: 'gpt-4o-mini',
    temperature: 0,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: 'Extrahiere NUR aus dem Text. Leere Felder wenn unsicher. VERBOTEN: Mustermann, Musterstraße, AB-CD 123.' },
      { role: 'user', content: 'Text:\n' + raw.slice(0, 4000) + '\nJSON: owner_name,address,license_plate,vin,brand,model,year,hsn,tsn,first_registration' }
    ]
  });
  let fields: Record<string, string> = {};
  try { fields = JSON.parse(r2.text || '{}'); } catch { fields = {}; }
  return json({ ok: true, source: 'server', raw, fields });
});

async function openai(key: string, body: unknown) {
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
    body: JSON.stringify(body)
  });
  const js = await res.json().catch(() => ({}));
  const text = js?.choices?.[0]?.message?.content || '';
  const err = js?.error?.message || '';
  return { ok: res.ok, status: res.status, text, err };
}

function json(obj: unknown, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' }
  });
}
