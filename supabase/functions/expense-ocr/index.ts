const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

// Only a signed-in Tabah Werkstatt user may use this function (review 14.12.2026, H24). The app sends the user's
// session token in the request body (userToken); the public key alone is not enough.
async function signedIn(req: Request, body: any): Promise<boolean> {
  const url = Deno.env.get("SUPABASE_URL") || "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || "";
  const header = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const tokens = [body && body.userToken, header];
  for (const token of tokens) {
    if (typeof token !== "string" || token.length < 20 || token === anon) continue;
    try {
      const r = await fetch(url + "/auth/v1/user", {
        headers: { apikey: anon, Authorization: "Bearer " + token },
      });
      if (r.ok) {
        const user = await r.json();
        if (user && user.id) return true;
      }
    } catch (_e) {
      // not reachable: treated as not signed in
    }
  }
  return false;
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

    if (!(await signedIn(req, body))) {
      return new Response(JSON.stringify({ error: "auth" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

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
