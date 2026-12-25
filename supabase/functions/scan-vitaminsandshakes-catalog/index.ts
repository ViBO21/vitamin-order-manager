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
  // The supplier renders its tabs with generic tab controls, not heading tags.
  // Match the visible tab labels in the raw HTML instead of assuming h1-h6.
  const markers = [
    { key: "Product Details", pattern: /Product\s+Details/i },
    { key: "Ingredients & Allergens", pattern: /Ingredients\s*(?:&amp;|&)\s*Allergens/i },
    { key: "How to use", pattern: /How\s+to\s+use/i },
  ];
  const found: { index: number; end: number; title: string }[] = [];
  for (const marker of markers) {
    const matches = [...html.matchAll(new RegExp(marker.pattern.source, marker.pattern.flags + (marker.pattern.flags.includes("g") ? "" : "g")))];
    // The product tab labels occur in the product information area. Prefer the
    // occurrence after the product form, avoiding navigation or recommendations.
    const match = matches.find((entry) => (entry.index ?? 0) > html.indexOf("</form>")) || matches[0];
    if (match?.index !== undefined) found.push({ index: match.index, end: match.index + match[0].length, title: marker.key });
  }
  found.sort((x, y) => x.index - y.index);
  if (!found.length) return null;
  const sections: string[] = [];
  for (let i = 0; i < found.length; i++) {
    const current = found[i];
    const next = found[i + 1];
    let body = html.slice(current.end, next?.index ?? html.length);
    // Drop the remainder of the tab label/control and unrelated purchase controls.
    body = body.replace(/^(?:\s|<[^>]+>)*?(?:<\/(?:button|summary|a|span|div|h[1-6])>\s*)+/i, "");
    body = body.replace(/<(script|style|iframe|form)\b[\s\S]*?<\/\1>/gi, "")
      .replace(/<button\b[\s\S]*?<\/button>/gi, "")
      .replace(/<input\b[^>]*>/gi, "")
      .replace(/<button\b[^>]*>\s*(?:Shipping\s*(?:&amp;|&)\s*Returns|Get insured)\s*<\/button>[\s\S]*$/i, "")
      .replace(/<h[1-6]\b[^>]*>\s*(?:Shipping\s*(?:&amp;|&)\s*Returns|Product information|Brand story)[\s\S]*$/i, "")
      .trim();
    // Stop before shipping, returns, brand stories or other unrelated page sections.
    body = body.replace(/<(h[1-6])\b[^>]*>[\s\S]*$/i, (tail) => {
      const title = htmlText(tail).toLowerCase();
      return /shipping|returns|product information|brand story/.test(title) ? "" : tail;
    });
    if (htmlText(body).length > 0) sections.push("<h2>" + current.title + "</h2>" + body);
  }
  return sections.length ? sections.join("\n") : null;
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
      const detailErrors: string[] = [];
      const workers = Array.from({ length: Math.min(8, handles.length) }, async () => {
        while (cursor < handles.length) {
          const handle = handles[cursor++];
          try {
            const details = await fetchSupplierDetails(handle);
            if (!details) throw new Error("No supplier product detail sections found");
            for (const item of byHandle.get(handle) || []) item.description = details;
          } catch (error) {
            detailErrors.push(handle + ": " + (error instanceof Error ? error.message : String(error)));
          }
        }
      });
      await Promise.all(workers);
      if (detailErrors.length) {
        throw new Error("Product detail verification failed for " + detailErrors.length + " supplier pages: " + detailErrors.slice(0, 10).join("; "));
      }
      products.push(...normalized);
      if (source.length < PAGE_SIZE) { done = true; page++; break; }
    }
    return json({ ok: true, products, nextPage: page, done, scannedPages: page - startPage });
  } catch (e) {
    return json({ ok: false, error: e instanceof Error ? e.message : "Catalog scan failed" }, 502);
  }
});
