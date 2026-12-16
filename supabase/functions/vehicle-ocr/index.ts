const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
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
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY");

    if (!OPENAI_API_KEY) {
      throw new Error("OPENAI_API_KEY is missing");
    }

    const body = await req.json();

    const blocked = await gate(req, body, corsHeaders);
    if (blocked) return blocked;

    const image = body.image;

    if (!image) {
      throw new Error("No image received");
    }

    const prompt = `
اقرأ صورة رخصة/ورقة سيارة ألمانية
Zulassungsbescheinigung Teil I / Fahrzeugschein.

الصورة قد تكون:
- إضاءتها ضعيفة
- الكتابة باهتة
- مائلة قليلاً
- فيها انعكاس أو ظل

افحص الصورة بدقة ولا تخمّن قيمة غير واضحة.

استخرج القيم التالية:

license_plate
vin
brand
model
year
first_registration
fuel_type
engine_displacement_cm3
engine_power_kw
color
engine_code
type_code
hsn
tsn

إذا لم تكن قيمة معينة واضحة أرجعها كسلسلة فارغة "".

انتبه خصوصاً إلى:
E = VIN
B = Erstzulassung
D.1 = Marke
D.2 = Typ / Variante / Version
D.3 = Handelsbezeichnung
P.1 = Hubraum
p.2= Leistung in kw
P.3 = Kraftstoffart
R = Farbe

أرجع JSON فقط.
`;

    const aiResponse = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-5.6",
        input: [
          {
            role: "user",
            content: [
              {
                type: "input_text",
                text: prompt,
              },
              {
                type: "input_image",
                image_url: image,
                detail: "auto",
              },
            ],
          },
        ],
        text: {
          format: {
            type: "json_schema",
            name: "vehicle_document",
            strict: true,
            schema: {
              type: "object",
              properties: {
              license_plate: { type: "string" },
              vin: { type: "string" },
              brand: { type: "string" },
              model: { type: "string" },
              year: { type: "string" },
              first_registration: { type: "string" },
              fuel_type: { type: "string" },
              engine_displacement_cm3: { type: "string" },
              engine_power_kw: { type: "string" },
              color: { type: "string" },
              engine_code: { type: "string" },
              type_code: { type: "string" },
              hsn: { type: "string" },
              tsn: { type: "string" },
              },
              required: [
            "license_plate",
            "vin",
            "brand",
            "model",
            "year",
            "first_registration",
            "fuel_type",
            "engine_displacement_cm3",
            "engine_power_kw",
            "color",
            "engine_code",
            "type_code",
            "hsn",
            "tsn",
              ],
              additionalProperties: false,
            },
          },
        },
      }),
    });

    const data = await aiResponse.json();

    if (!aiResponse.ok) {
      console.error(data);
      throw new Error(data?.error?.message || "AI request failed");
    }

    const text =
      data.output
        ?.flatMap((item: any) => item.content || [])
        ?.find((item: any) => item.type === "output_text")
        ?.text || "{}";

    const vehicle = JSON.parse(text);

    return new Response(JSON.stringify(vehicle), {
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json",
      },
    });
  } catch (error) {
    console.error(error);

    return new Response(
      JSON.stringify({
        error: error instanceof Error ? error.message : String(error),
      }),
      {
        status: 500,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json",
        },
      },
    );
  }
});
