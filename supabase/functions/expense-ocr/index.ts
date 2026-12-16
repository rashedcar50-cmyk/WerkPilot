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

    const prompt = `
اقرأ صورة فاتورة أو إيصال مصروفات بدقة.
أرجع JSON فقط بهذه الحقول:

supplier_name
category
description
expense_date
net_amount
tax_amount
total_amount
payment_method
receipt_number
notes

القواعد:
- expense_date بصيغة YYYY-MM-DD إن أمكن.
- المبالغ أرقام فقط بدون رمز العملة.
- إذا لم تجد قيمة واضحة أرجعها كسلسلة فارغة.
- supplier_name هو اسم المتجر أو المورد.
- receipt_number هو رقم الفاتورة أو الإيصال.
- category اختر وصفاً قصيراً مناسباً للمصروف.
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
            name: "expense_document",
            strict: true,
            schema: {
              type: "object",
              properties: {
              supplier_name: { type: "string" },
              category: { type: "string" },
              description: { type: "string" },
              expense_date: { type: "string" },
              net_amount: { type: "string" },
              tax_amount: { type: "string" },
              total_amount: { type: "string" },
              payment_method: { type: "string" },
              receipt_number: { type: "string" },
              notes: { type: "string" },
              },
              required: [
            "supplier_name",
            "category",
            "description",
            "expense_date",
            "net_amount",
            "tax_amount",
            "total_amount",
            "payment_method",
            "receipt_number",
            "notes",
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
      throw new Error(data?.error?.message || "OpenAI request failed");
    }

    const text =
      data.output_text ||
      data.output
        ?.flatMap(item => item.content || [])
        .find(item => item.type === "output_text")
        ?.text ||
      "";

    if (!text) {
      console.error("OpenAI response:", data);
      throw new Error("OpenAI returned no text");
    }

    const parsed = JSON.parse(text);

    return new Response(JSON.stringify(parsed), {
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json",
      },
    });
  } catch (e) {
    console.error(e);

    return new Response(
      JSON.stringify({ error: e.message || "Unknown error" }),
      {
        status: 500,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json",
        },
      }
    );
  }
});
