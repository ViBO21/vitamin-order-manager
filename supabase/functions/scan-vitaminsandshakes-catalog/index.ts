import { createClient } from "npm:@supabase/supabase-js@2";

const DOMAIN = "https://vitaminsandshakes.com";
const HOST = "vitaminsandshakes.com";
const PAGE_SIZE = 250;
const PAGES_PER_CALL = 5;
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });
}
function safeImage(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try { const u = new URL(value); return u.protocol === "https:" ? u.href : null; } catch { return null; }
}
async function fetchPage(page: number) {
  const url = new URL("/products.json", DOMAIN);
  url.searchParams.set("limit", String(PAGE_SIZE));
  url.searchParams.set("page", String(page));
  const response = await fetch(url, {
    headers: { "Accept": "application/json", "User-Agent": "VOM-Catalog-Monitor/1.0" },
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error("Vitamins & Shakes feed HTTP " + response.status);
  const data = await response.json();
  if (!data || !Array.isArray(data.products)) throw new Error("A Vitamins & Shakes oldal nem adott Shopify products JSON feedet.");
  return data.products as Record<string, unknown>[];
}
function htmlText(value: string): string {
  return value.replace(/<[^>]*>/g, " ").replace(/&nbsp;|&#160;/gi, " ").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/\s+/g, " ").trim();
}
function extractSupplierSections(html: string): string | null {
  const headings = [...html.matchAll(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/gi)];
  const wanted = new Set(["product details", "ingredients & allergens", "how to use"]);
  const found: string[] = [];
  for (let i = 0; i < headings.length; i++) {
    const title = htmlText(headings[i][2]).toLocaleLowerCase("en").replace(/\s+/g, " ").trim();
    if (!wanted.has(title)) continue;
    const start = (headings[i].index ?? 0) + headings[i][0].length;
    let end = html.length;
    for (let j = i + 1; j < headings.length; j++) {
      const nextTitle = htmlText(headings[j][2]).toLocaleLowerCase("en").replace(/\s+/g, " ").trim();
      if (wanted.has(nextTitle) || /shipping|returns|product information/.test(nextTitle)) { end = headings[j].index ?? end; break; }
    }
    let body = html.slice(start, end);
    body = body.replace(/<(script|style|iframe|form)\b[\s\S]*?<\/\1>/gi, "").replace(/<button\b[\s\S]*?<\/button>/gi, "").trim();
    if (htmlText(body).length > 0) found.push("<h2>" + htmlText(headings[i][2]) + "</h2>" + body);
  }
  return found.length ? found.join("\n") : null;
}
async function fetchSupplierDetails(handle: string): Promise<string | null> {
  const url = DOMAIN + "/products/" + encodeURIComponent(handle);
  const response = await fetch(url, { headers: { "Accept": "text/html", "User-Agent": "VOM-Catalog-Monitor/1.0" }, redirect: "follow", signal: AbortSignal.timeout(18000) });
  if (!response.ok) throw new Error("Supplier product page HTTP " + response.status + " for " + handle);
  return extractSupplierSections(await response.text());
}
function normalize(product: Record<string, unknown>) {
  const variants = Array.isArray(product.variants) ? product.variants as Record<string, unknown>[] : [];
  const images = Array.isArray(product.images) ? product.images as Record<string, unknown>[] : [];
  const imageUrls = [...new Set(images.map((entry) => safeImage(typeof entry.src === "string" ? entry.src : null)).filter((value): value is string => !!value))].slice(0, 20);
  const image = imageUrls[0] ?? null;
  const handle = typeof product.handle === "string" ? product.handle : "";
  const title = typeof product.title === "string" ? product.title.trim() : "";
  const vendor = typeof product.vendor === "string" ? product.vendor.trim() : null;
  const type = typeof product.product_type === "string" ? product.product_type.trim() : null;
  // Preserve the supplier HTML: section headings, ingredient lists and nutrition tables are product facts.
  const description = typeof product.body_html === "string" ? product.body_html.trim() : null;
  if (!title || !handle) return [];
  return variants.map((v) => {
    const variantId = String(v.id ?? v.sku ?? "");
    const sku = typeof v.sku === "string" && v.sku.trim() ? v.sku.trim() : variantId;
    const price = Number(v.price);
    const valid = Number.isFinite(price) && price > 0;
    const optionValues = [v.option1, v.option2, v.option3].filter(x => typeof x === "string" && x.trim() && x !== "Default Title");
    const variant = optionValues.join(" / ");
    return {
      supplier: "vitaminsandshakes",
      supplier_product_id: sku || String(product.id ?? handle),
      source_url: DOMAIN + "/products/" + encodeURIComponent(handle),
      name: title,
      brand: vendor,
      description,
      image_url: image,
      image_urls: imageUrls,
      category: type,
      variant,
      supplier_price: valid ? price : 0,
      supplier_currency: "EUR",
      customer_price: valid ? price : 0,
      customer_currency: "EUR",
      eur_huf_rate: null,
      settlement_type: "purchase",
      active: valid,
      catalog_status: valid ? "ready" : "needs_review",
      catalog_issue: valid ? null : "Hiányzó vagy nulla EUR forrásár",
      last_synced_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
  });
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const authHeader = req.headers.get("Authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "");
  if (!token || token === authHeader) return json({ error: "Authentication required" }, 401);
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
  const { data: userData, error: userError } = await userClient.auth.getUser(token);
  if (userError || !userData.user) return json({ error: "Invalid session" }, 401);
  const { data: ownerRows, error: ownerError } = await userClient.from("vom_products").select("id").limit(1);
  if (ownerError || !ownerRows?.length) return json({ error: "VOM owner access required" }, 403);
  try {
    const body = await req.json();
    const startPage = Math.max(1, Math.floor(Number(body.page) || 1));
    const products: Record<string, unknown>[] = [];
    let page = startPage;
    let done = false;
    for (let i = 0; i < PAGES_PER_CALL; i++, page++) {
      const source = await fetchPage(page);
      if (source.length === 0) { done = true; break; }
      const normalized = source.flatMap((p) => normalize(p));
      const byHandle = new Map<string, Record<string, unknown>[]>();
      for (const item of normalized) {
        const handle = String(item.source_url || "").split("/products/")[1] || "";
        const list = byHandle.get(handle) || []; list.push(item); byHandle.set(handle, list);
      }
      const handles = [...byHandle.keys()].filter(Boolean);
      let cursor = 0;
      const workers = Array.from({ length: Math.min(8, handles.length) }, async () => {
        while (cursor < handles.length) {
          const handle = handles[cursor++];
          try {
            const details = await fetchSupplierDetails(handle);
            if (details) for (const item of byHandle.get(handle) || []) item.description = details;
          } catch (error) { console.warn("Could not enrich supplier details for", handle, error); }
        }
      });
      await Promise.all(workers);
      products.push(...normalized);
      if (source.length < PAGE_SIZE) { done = true; page++; break; }
    }
    return json({ ok: true, products, nextPage: page, done, scannedPages: page - startPage });
  } catch (e) {
    return json({ ok: false, error: e instanceof Error ? e.message : "Catalog scan failed" }, 502);
  }
});
