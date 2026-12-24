const SHOP_DOMAIN = "https://termeszetes.com";
const MAX_SITEMAP_BYTES = 5_000_000;
const MAX_SAMPLE_PAGES = 5;

function decodeXml(value: string) {
  return value.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'");
}

function extractLocs(xml: string): string[] {
  return [...xml.matchAll(/<loc>\s*([\s\S]*?)\s*<\/loc>/gi)]
    .map((match) => decodeXml(match[1].trim()))
    .filter((url) => {
      try {
        const parsed = new URL(url);
        return parsed.protocol === "https:" && parsed.hostname === "termeszetes.com";
      } catch {
        return false;
      }
    });
}

function collectProductNodes(value: unknown, found: Record<string, unknown>[]) {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) collectProductNodes(item, found);
    return;
  }
  const object = value as Record<string, unknown>;
  const type = object["@type"];
  const types = Array.isArray(type) ? type : [type];
  if (types.some((item) => String(item).toLowerCase() === "product")) found.push(object);
  for (const child of Object.values(object)) collectProductNodes(child, found);
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const secret = Deno.env.get("SHOP_FX_CRON_SECRET");
  if (!secret || req.headers.get("Authorization") !== `Bearer ${secret}`) {
    return new Response("Unauthorized", { status: 401 });
  }

  try {
    const sitemapResponse = await fetch(`${SHOP_DOMAIN}/sitemap.xml`, {
      headers: { "User-Agent": "VOM-Catalog-Inspector/1.0 (+catalog sync contact)", "Accept": "application/xml,text/xml,*/*" },
      signal: AbortSignal.timeout(12000),
    });
    if (!sitemapResponse.ok) {
      return Response.json({ ok: false, stage: "sitemap", status: sitemapResponse.status, message: "A nyilvános sitemap nem érhető el." }, { status: 200 });
    }
    const sitemapText = await sitemapResponse.text();
    if (sitemapText.length > MAX_SITEMAP_BYTES) throw new Error("A sitemap mérete meghaladja az 5 MB-os biztonsági korlátot.");
    const sitemapUrls = extractLocs(sitemapText);
    const isIndex = /<sitemapindex\b/i.test(sitemapText);
    let productCandidates = sitemapUrls;
    if (isIndex) {
      productCandidates = [];
      for (const childUrl of sitemapUrls.slice(0, 10)) {
        const childResponse = await fetch(childUrl, {
          headers: { "User-Agent": "VOM-Catalog-Inspector/1.0 (+catalog sync contact)", "Accept": "application/xml,text/xml,*/*" },
          signal: AbortSignal.timeout(10000),
        });
        if (!childResponse.ok) continue;
        const childText = await childResponse.text();
        if (childText.length > MAX_SITEMAP_BYTES) continue;
        productCandidates.push(...extractLocs(childText));
      }
    }
    const samples = productCandidates.slice(0, 50);
    const pageResults = [];

    for (const url of samples) {
      const pageResponse = await fetch(url, {
        headers: { "User-Agent": "VOM-Catalog-Inspector/1.0 (+catalog sync contact)", "Accept": "text/html" },
        signal: AbortSignal.timeout(10000),
      });
      const html = await pageResponse.text();
      const jsonLdProducts: Record<string, unknown>[] = [];
      for (const match of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
        try {
          collectProductNodes(JSON.parse(match[1].trim()), jsonLdProducts);
        } catch {
          // Ignore malformed or non-JSON-LD script blocks.
        }
      }
      const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/<[^>]+>/g, "").trim() ?? null;
      const canonical = html.match(/<link\b[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)/i)?.[1] ?? null;
      if (jsonLdProducts.length || pageResults.length < 2) pageResults.push({
        url,
        status: pageResponse.status,
        title,
        canonical,
        jsonLdProductCount: jsonLdProducts.length,
        products: jsonLdProducts.slice(0, 2).map((product) => ({
          name: product.name ?? null,
          sku: product.sku ?? null,
          image: product.image ?? null,
          offers: product.offers ?? null,
          brand: product.brand ?? null,
        })),
      });
      if (pageResults.length >= MAX_SAMPLE_PAGES) break;
      await new Promise((resolve) => setTimeout(resolve, 350));
    }

    return Response.json({
      ok: true,
      domain: SHOP_DOMAIN,
      sitemapStatus: sitemapResponse.status,
      sitemapType: isIndex ? "index" : "urlset",
      sitemapUrlCount: sitemapUrls.length,
      productCandidateCount: productCandidates.length,
      sampledPageCount: pageResults.length,
      pages: pageResults,
      note: "Diagnosztikai próba: nem ír az adatbázisba és nem módosít terméket.",
    });
  } catch (error) {
    console.error("inspect-termeszetes-catalog:", error);
    return Response.json({ ok: false, error: error instanceof Error ? error.message : "Unexpected error" }, { status: 500 });
  }
});
