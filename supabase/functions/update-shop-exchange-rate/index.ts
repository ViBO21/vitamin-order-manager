import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const MNB_URL = "https://www.mnb.hu/arfolyamok.asmx";
const SOAP_ACTION = "http://www.mnb.hu/webservices/MNBArfolyamServiceSoap/GetCurrentExchangeRates";

function decodeXml(value: string) {
  return value.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const secret = Deno.env.get("SHOP_FX_CRON_SECRET");
  if (!secret || req.headers.get("Authorization") !== `Bearer ${secret}`) {
    return new Response("Unauthorized", { status: 401 });
  }

  try {
    const soap = `<?xml version="1.0" encoding="utf-8"?>
      <soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
        <soap:Body><GetCurrentExchangeRates xmlns="http://www.mnb.hu/webservices/" /></soap:Body>
      </soap:Envelope>`;
    const response = await fetch(MNB_URL, {
      method: "POST",
      headers: { "Content-Type": "text/xml; charset=utf-8", "SOAPAction": SOAP_ACTION },
      body: soap,
      signal: AbortSignal.timeout(15000),
    });
    const responseText = await response.text();
    const faultMatch = responseText.match(/<faultstring>([\\s\\S]*?)<\\/faultstring>/i);
    if (faultMatch) throw new Error(`MNB SOAP hiba: ${decodeXml(faultMatch[1])}`);
    if (!response.ok) throw new Error(`MNB HTTP ${response.status}`);
    const resultMatch = responseText.match(/<GetCurrentExchangeRatesResult>([\\s\\S]*?)<\\/GetCurrentExchangeRatesResult>/i);
    if (!resultMatch) throw new Error("Az MNB válaszából hiányzik az árfolyam-adat.");
    let xml = decodeXml(resultMatch[1].trim());
    xml = xml.replace(/^<!\\[CDATA\\[/i, "").replace(/\\]\\]>$/i, "").trim();
    const dayMatch = xml.match(/<Day\\b[^>]*\\bdate=["'](\\d{4}-\\d{2}-\\d{2})["'][^>]*>/i);
    if (!dayMatch) throw new Error("Az MNB válaszából hiányzik a jegyzés dátuma.");
    const rateDate = dayMatch[1];
    const rateMatch = xml.match(/<Rate\\b[^>]*\\bcurr=["']EUR["'][^>]*>([\\d,\\.]+)<\\/Rate>/i);
    if (!rateMatch) throw new Error("Az MNB nem adott vissza EUR árfolyamot.");
    const rate = Number(rateMatch[1].replace(",", "."));
    if (!Number.isFinite(rate) || rate <= 0) throw new Error("Érvénytelen MNB EUR/HUF árfolyam.");

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceKey) throw new Error("Hiányzó Supabase környezeti változó.");
    const admin = createClient(supabaseUrl, serviceKey);
    const { error: rateError } = await admin.from("vom_shop_exchange_rates").upsert({
      base_currency: "EUR", quote_currency: "HUF", rate_date: rateDate,
      mid_rate: rate, provider: "MNB",
    }, { onConflict: "base_currency,quote_currency,rate_date" });
    if (rateError) throw rateError;

    const { error: productError } = await admin.from("vom_shop_products")
      .update({ eur_huf_rate: rate, updated_at: new Date().toISOString() })
      .eq("supplier", "vitaminsandshakes").eq("customer_currency", "EUR").eq("active", true);
    if (productError) throw productError;

    return Response.json({ ok: true, provider: "MNB", rate_date: rateDate, EUR_HUF: rate });
  } catch (error) {
    console.error("update-shop-exchange-rate:", error);
    return Response.json({ error: error instanceof Error ? error.message : "Unexpected error" }, { status: 500 });
  }
});
