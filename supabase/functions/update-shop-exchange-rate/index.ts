import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { parseFrankfurterRate } from "../_shared/exchange-rate.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405, headers: cors });

  const secret = Deno.env.get("PUSH_CRON_SECRET");
  if (!secret || req.headers.get("Authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401, headers: cors });
  }

  try {
    const response = await fetch("https://api.frankfurter.dev/v2/rate/eur/huf", {
      headers: { "Accept": "application/json" },
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error(`Frankfurter HTTP ${response.status}`);
    const rate = parseFrankfurterRate(await response.json());

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceKey) throw new Error("Missing Supabase environment.");
    const admin = createClient(supabaseUrl, serviceKey);

    const { error: rateError } = await admin.from("vom_shop_exchange_rates").upsert({
      base_currency: rate.base,
      quote_currency: rate.quote,
      rate_date: rate.date,
      mid_rate: rate.rate,
      provider: "Frankfurter blended reference",
    }, { onConflict: "base_currency,quote_currency,rate_date" });
    if (rateError) throw rateError;

    const { error: productError } = await admin.from("vom_shop_products")
      .update({ eur_huf_rate: rate.rate, updated_at: new Date().toISOString() })
      .eq("supplier", "vitaminsandshakes")
      .eq("customer_currency", "EUR")
      .eq("active", true);
    if (productError) throw productError;

    return Response.json({
      ok: true,
      provider: "Frankfurter blended reference",
      rate_date: rate.date,
      EUR_HUF: rate.rate,
    }, { headers: cors });
  } catch (error) {
    console.error("update-shop-exchange-rate:", error);
    return Response.json({
      error: error instanceof Error ? error.message : "Exchange rate update failed",
    }, { status: 500, headers: cors });
  }
});
