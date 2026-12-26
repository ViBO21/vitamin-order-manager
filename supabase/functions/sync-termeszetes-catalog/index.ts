import { createClient } from "npm:@supabase/supabase-js@2";

const DOMAIN = "https://www.termeszetes.com";
const HOST = "www.termeszetes.com";
const MAX_XML = 5_000_000;
const MAX_HTML = 1_500_000;
const MAX_LIMIT = 30;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}
function allowedUrl(value: string) {
  try {
    const u = new URL(value);
    return u.protocol === "https:" && u.hostname === HOST && !u.username && !u.password;
  } catch { return false; }
}
function decodeXml(value: string) {
  return value.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'");
}
function locs(xml: string) {
  return [...xml.matchAll(/<loc>\s*([\s\S]*?)\s*<\/loc>/gi)]
    .map(m => decodeXml(m[1].trim())).filter(allowedUrl);
}
async function limitedText(url: string, max: number, accept: string) {
  if (!allowedUrl(url)) throw new Error("Blocked external URL");
  const res = await fetch(url, {
    headers: { "User-Agent": "VOM-Catalog-Sync/1.0", Accept: accept },
    redirect: "error", signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error("HTTP " + res.status + " for " + url);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength > max) throw new Error("Source exceeded size limit");
  const gz = url.endsWith(".gz") || /application\/(x-)?gzip/i.test(res.headers.get("content-type") || "");
  if (!gz) return new TextDecoder().decode(bytes);
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  const out = await new Response(stream).arrayBuffer();
  if (out.byteLength > max) throw new Error("Decompressed source exceeded size limit");
  return new TextDecoder().decode(out);
}
async function getAllUrls(): Promise<string[]> {
  const robots = await limitedText(DOMAIN + "/robots.txt", 1_000_000, "text/plain,*/*").catch(() => "");
  const sources = [...robots.matchAll(/^\s*Sitemap:\s*(https:\/\/[^\s]+)\s*$/gim)]
    .map(m => m[1]).filter(allowedUrl);
  if (!sources.length) sources.push(DOMAIN + "/sitemap.xml", DOMAIN + "/sitemap_index.xml", DOMAIN + "/sitemap-index.xml");
  const found: string[] = [];
  const seenMaps = new Set<string>();
  const queue = sources.slice(0, 10);
  while (queue.length && seenMaps.size < 30) {
    const url = queue.shift()!;
    if (seenMaps.has(url)) continue;
    seenMaps.add(url);
    const xml = await limitedText(url, MAX_XML, "application/xml,text/xml,*/*");
    if (/<urlset\b/i.test(xml)) found.push(...locs(xml));
    else if (/<sitemapindex\b/i.test(xml)) {
      for (const child of locs(xml)) if (!seenMaps.has(child) && queue.length < 30) queue.push(child);
    }
  }
  const unique=[...new Set(found)].filter(allowedUrl);
  const seedCategories=[...new Set([...unique.filter(url=>/\/(?:sct|spl)\//i.test(new URL(url).pathname)),DOMAIN+"/en/sct/0/",DOMAIN+"/sct/0/",DOMAIN+"/"])];

  // Pretty-URL categories are exposed by the site's top-level navigation.
  // Read only the homepage navigation-like text links; never recursively crawl
  // arbitrary internal links from product/category pages.
  const categorySet=new Set(seedCategories);
  const home=await limitedText(DOMAIN+"/",MAX_HTML,"text/html");
  const homeImageHrefs=new Set<string>();
  for(const match of home.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)){if(/<img\b/i.test(match[2])){try{homeImageHrefs.add(new URL(match[1].replace(/&amp;/g,"&"),DOMAIN).href)}catch{}}}
  const homeAnchors=[...home.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)];
  for(const match of homeAnchors){
    const href=match[1].replace(/&amp;/g,"&");
    const inner=match[2];
    if(/<img\b/i.test(inner))continue;
  try{if(homeImageHrefs.has(new URL(href,DOMAIN).href))continue}catch{}
    const label=inner.replace(/<[^>]*>/g," ").replace(/&nbsp;|&#160;/gi," ").replace(/\s+/g," ").trim();
    if(!label)continue;
    try{
      const u=new URL(href,DOMAIN);
      if(!allowedUrl(u.href)||u.pathname==="/"||/\.(?:jpg|jpeg|png|gif|webp|svg|pdf|zip|xml)$/i.test(u.pathname))continue;
      if(/\/(?:cart|login|register|account|checkout|search|blog|news)(?:\/|$)/i.test(u.pathname))continue;
      categorySet.add(u.href);
    }catch{}
  }
  const queue=[...categorySet],seen=new Set<string>(),listed=new Set<string>();
  let failed=0,truncated=false;
  while(queue.length&&seen.size<1000){
    const batch=queue.splice(0,8);
    const pages=await Promise.all(batch.map(async url=>{
      if(seen.has(url))return null;
      seen.add(url);
      try{return {url,html:await limitedText(url,MAX_HTML,"text/html")}}
      catch{return {url,html:null}}
    }));
    for(const page of pages){
      if(!page)continue;
      if(!page.html){failed++;continue}
      const anchors=[...page.html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)]
        .map(match=>({raw:match[1].replace(/&amp;/g,"&"),inner:match[2]}));
      const counts=new Map<string,number>();
      for(const a of anchors){try{const u=new URL(a.raw,page.url);if(allowedUrl(u.href))counts.set(u.href,(counts.get(u.href)||0)+1)}catch{}}
      // A product image must have a matching second textual link on the same
      // listing page, or use the supplier's explicit /spd/ product route.
      for(const a of anchors){
        if(!/<img\b/i.test(a.inner))continue;
        try{
          const u=new URL(a.raw,page.url);
          if(!allowedUrl(u.href))continue;
          if(/\/spd\//i.test(u.pathname)||(counts.get(u.href)||0)>=2)listed.add(u.href);
        }catch{}
      }
      // Only explicit category route formats are followed recursively.
      for(const a of anchors){
        try{
          const u=new URL(a.raw,page.url);
          if(!allowedUrl(u.href)||seen.has(u.href))continue;
          if(/\/(?:sct|spl)\//i.test(u.pathname)&&!listed.has(u.href)){
            if(queue.length<1000)queue.push(u.href);else truncated=true;
          }
        }catch{}
      }
    }
  }
  if(queue.length>0||truncated)throw new Error("Category traversal exceeded the 1000-page safety limit; refusing to import an incomplete public catalog.");
  if(failed)throw new Error("Could not verify "+failed+" Természetes.com category pages; refusing unverified product imports.");
  if(listed.size===0)throw new Error("No products were found in public category listings; refusing to treat an empty scan as a valid catalog.");
  return [...listed];
}
function productNodes(value: unknown, out: Record<string, unknown>[]) {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) { for (const x of value) productNodes(x, out); return; }
  const obj = value as Record<string, unknown>;
  const t = Array.isArray(obj["@type"]) ? obj["@type"] : [obj["@type"]];
  if (t.some(x => String(x).toLowerCase() === "product")) out.push(obj);
  for (const x of Object.values(obj)) productNodes(x, out);
}
function plain(v: unknown): string | null {
  if (typeof v === "string" && v.trim()) return v.trim();
  if (typeof v === "number") return String(v);
  return null;
}
function allImages(v: unknown): string[] {
  const values = Array.isArray(v) ? v : [v];
  const urls = values.map((entry) => {
    const value = typeof entry === "string" ? entry : entry && typeof entry === "object" ? (entry as Record<string, unknown>).url : null;
    if (typeof value !== "string") return null;
    try { const u = new URL(value, DOMAIN); return u.protocol === "https:" ? u.href : null; } catch { return null; }
  }).filter((value): value is string => !!value);
  return [...new Set(urls)].slice(0, 20);
}
function firstImage(v: unknown): string | null {
  const raw = Array.isArray(v) ? v[0] : v;
  const value = typeof raw === "string" ? raw : raw && typeof raw === "object" ? (raw as Record<string, unknown>).url : null;
  if (typeof value !== "string") return null;
  try { const u = new URL(value, DOMAIN); return u.protocol === "https:" ? u.href : null; } catch { return null; }
}
async function inspectPage(url: string) {
  try {
    const html = await limitedText(url, MAX_HTML, "text/html");
    const nodes: Record<string, unknown>[] = [];
    for (const m of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
      try { productNodes(JSON.parse(m[1].trim()), nodes); } catch { /* malformed structured data */ }
    }
    if (nodes.length === 0) throw new Error("No Product structured data found on the publicly listed product page; refusing an incomplete catalog scan.");
    const result = [];
    for (const p of nodes) {
      const offerValue = p.offers;
      const offers = Array.isArray(offerValue) ? offerValue[0] : offerValue;
      const offer = offers && typeof offers === "object" ? offers as Record<string, unknown> : {};
      const brandValue = p.brand;
      const brand = brandValue && typeof brandValue === "object" ? plain((brandValue as Record<string, unknown>).name) : plain(brandValue);
      const price = Number(offer.price ?? offer.lowPrice ?? NaN);
      const currency = String(offer.priceCurrency ?? "").toUpperCase();
      const sku = plain(p.sku) ?? plain(p.productID) ?? plain(p.mpn);
      const name = plain(p.name);
      if (!name || !sku) throw new Error("A publicly listed product has no valid SKU/productID/MPN; refusing an incomplete catalog scan.");
      const source = plain(offer.url) ?? url;
      result.push({
        supplier: "termeszetes",
        supplier_product_id: sku,
        source_url: allowedUrl(new URL(source, DOMAIN).href) ? new URL(source, DOMAIN).href : url,
        name, brand, description: plain(p.description),
        image_url: firstImage(p.image), image_urls: allImages(p.image),
        category: plain(offer.category) ?? plain(p.category),
        variant: "",
        supplier_price: Number.isFinite(price) && price > 0 && currency === "HUF" ? price : null,
        supplier_currency: "HUF",
        customer_price: Number.isFinite(price) && price > 0 && currency === "HUF" ? Math.round(price * 0.9 * 100) / 100 : null,
        customer_currency: "HUF",
        settlement_type: "commission",
        catalog_status: Number.isFinite(price) && price > 0 && currency === "HUF" ? "ready" : "needs_review",
        catalog_issue: Number.isFinite(price) && price > 0 && currency === "HUF" ? null : "Hiányzó, nulla vagy nem HUF pénznemű forrásár",
      });
    }
    if (result.length === 0) throw new Error("No importable product records were extracted from the publicly listed product page; refusing an incomplete catalog scan.");
    return { url, products: result, error: null };
  } catch (e) {
    return { url, products: [], error: e instanceof Error ? e.message : "Page fetch failed" };
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const authHeader = req.headers.get("Authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "");
  if (!token || token === authHeader) return json({ error: "Authentication required" }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
  const { data: userData, error: userError } = await userClient.auth.getUser(token);
  if (userError || !userData.user) return json({ error: "Invalid session" }, 401);
  const { data: ownerRows, error: ownerError } = await userClient.from("vom_products").select("id").limit(1);
  if (ownerError || !ownerRows?.length) return json({ error: "VOM owner access required" }, 403);

  try {
    const body = await req.json();
    const offset = Math.max(0, Math.floor(Number(body.offset) || 0));
    const limit = Math.min(MAX_LIMIT, Math.max(1, Math.floor(Number(body.limit) || 20)));
    const urls = await getAllUrls();
    const slice = urls.slice(offset, offset + limit);
    const results: Awaited<ReturnType<typeof inspectPage>>[] = [];
    let cursor = 0;
    const workers = Array.from({ length: Math.min(4, slice.length) }, async () => {
      while (cursor < slice.length) {
        const index = cursor++;
        results[index] = await inspectPage(slice[index]);
      }
    });
    await Promise.all(workers);
    const products = results.flatMap(r => r.products);
    const priced = products.filter(p => p.supplier_price !== null);
    const unpriced = products.filter(p => p.supplier_price === null);
    return json({
      ok: true, offset, nextOffset: offset + slice.length, totalUrls: urls.length,
      done: offset + slice.length >= urls.length,
      scannedPages: slice.length, productRecords: products.length,
      pricedProductCount: priced.length, unpricedProductCount: unpriced.length,
      pageErrorCount: results.filter(r => r.error).length,
      products, unpricedProducts: unpriced.map(p => ({ name: p.name, supplier_product_id: p.supplier_product_id, source_url: p.source_url })),
      pageErrors: results.filter(r => r.error).map(r => ({ url: r.url, error: r.error })),
    });
  } catch (e) {
    return json({ ok: false, error: e instanceof Error ? e.message : "Catalog scan failed" }, 500);
  }
});
