const SHOP_DOMAIN = "https://www.termeszetes.com";
const SHOP_HOST = "www.termeszetes.com";
const MAX_SITEMAP_BYTES = 5_000_000;
const MAX_ROBOTS_BYTES = 1_000_000;
const MAX_HTML_BYTES = 2_000_000;
const MAX_CHILD_SITEMAPS = 10;
const MAX_PAGE_ATTEMPTS = 20;
const MAX_REPORTED_PAGES = 10;

function decodeXml(value: string) {
  return value.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'");
}

function isAllowedUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" && parsed.hostname === SHOP_HOST && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

function extractLocs(xml: string): string[] {
  return [...xml.matchAll(/<loc>\s*([\s\S]*?)\s*<\/loc>/gi)]
    .map((match) => decodeXml(match[1].trim()))
    .filter(isAllowedUrl);
}

function extractRobotsSitemaps(text: string): string[] {
  return text.split(/\r?\n/)
    .map((line) => line.replace(/#.*$/, "").trim())
    .filter((line) => /^sitemap\s*:/i.test(line))
    .map((line) => line.replace(/^sitemap\s*:\s*/i, "").trim())
    .filter(isAllowedUrl);
}

async function readLimitedBytes(response: Response, maxBytes: number): Promise<Uint8Array> {
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (declared > maxBytes) throw new Error("A forrás mérete meghaladja a biztonsági korlátot.");
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error("A forrás mérete meghaladja a biztonsági korlátot.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function decompressGzip(bytes: Uint8Array, maxBytes: number): Promise<string> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error("A kicsomagolt sitemap mérete meghaladja a biztonsági korlátot.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const output = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(output);
}

async function fetchText(url: string, accept: string, maxBytes: number, timeoutMs = 10000) {
  if (!isAllowedUrl(url)) throw new Error("Nem engedélyezett forrás URL.");
  const response = await fetch(url, {
    headers: { "User-Agent": "VOM-Catalog-Inspector/1.0", Accept: accept },
    signal: AbortSignal.timeout(timeoutMs),
    redirect: "error",
  });
  let text = "";
  if (response.ok) {
    const bytes = await readLimitedBytes(response, maxBytes);
    const isGzip = url.toLowerCase().endsWith(".gz") ||
      (response.headers.get("content-type") ?? "").toLowerCase().includes("application/gzip") ||
      (response.headers.get("content-type") ?? "").toLowerCase().includes("application/x-gzip");
    text = isGzip ? await decompressGzip(bytes, maxBytes) : new TextDecoder().decode(bytes);
  }
  return { response, text };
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
    const robots = await fetchText(`${SHOP_DOMAIN}/robots.txt`, "text/plain,*/*", MAX_ROBOTS_BYTES, 8000);
    const robotsSitemaps = robots.response.ok ? extractRobotsSitemaps(robots.text) : [];
    const sitemapFallbacks = [
      `${SHOP_DOMAIN}/sitemap.xml`,
      `${SHOP_DOMAIN}/sitemap_index.xml`,
      `${SHOP_DOMAIN}/sitemap-index.xml`,
    ];
    const sitemapSources = robotsSitemaps.length ? robotsSitemaps : sitemapFallbacks;
    const sitemapUrls: string[] = [];
    const sitemapErrors: { url: string; status: number | null; error?: string }[] = [];
    let sitemapType = "unknown";
    let sitemapStatus: number | null = null;
    const productCandidates: string[] = [];
    let validSitemapFound = false;

    for (const sitemapUrl of sitemapSources.slice(0, MAX_CHILD_SITEMAPS)) {
      try {
        const { response, text } = await fetchText(sitemapUrl, "application/xml,text/xml,*/*", MAX_SITEMAP_BYTES, 12000);
        sitemapStatus ??= response.status;
        if (!response.ok) {
          sitemapErrors.push({ url: sitemapUrl, status: response.status });
          continue;
        }
        const isIndex = /<sitemapindex\b/i.test(text);
        const isUrlset = /<urlset\b/i.test(text);
        if (!isIndex && !isUrlset) {
          sitemapErrors.push({ url: sitemapUrl, status: response.status, error: "A válasz nem XML sitemap index vagy urlset." });
          continue;
        }
        validSitemapFound = true;
        const locs = extractLocs(text);
        sitemapUrls.push(...locs);
        if (isIndex) {
          sitemapType = "index";
          for (const childUrl of locs.slice(0, MAX_CHILD_SITEMAPS)) {
            try {
              const child = await fetchText(childUrl, "application/xml,text/xml,*/*", MAX_SITEMAP_BYTES, 10000);
              if (!child.response.ok) {
                sitemapErrors.push({ url: childUrl, status: child.response.status });
                continue;
              }
              if (/<urlset\b/i.test(child.text)) {
                productCandidates.push(...extractLocs(child.text));
                continue;
              }
              if (/<sitemapindex\b/i.test(child.text)) {
                const nestedUrls = extractLocs(child.text).slice(0, MAX_CHILD_SITEMAPS);
                let nestedUrlsetFound = false;
                for (const nestedUrl of nestedUrls) {
                  try {
                    const nested = await fetchText(nestedUrl, "application/xml,text/xml,*/*", MAX_SITEMAP_BYTES, 10000);
                    if (!nested.response.ok) {
                      sitemapErrors.push({ url: nestedUrl, status: nested.response.status });
                      continue;
                    }
                    if (/<urlset\b/i.test(nested.text)) {
                      nestedUrlsetFound = true;
                      productCandidates.push(...extractLocs(nested.text));
                    } else {
                      sitemapErrors.push({ url: nestedUrl, status: nested.response.status, error: "A beágyazott sitemap nem urlset." });
                    }
                  } catch (error) {
                    sitemapErrors.push({ url: nestedUrl, status: null, error: error instanceof Error ? error.message : "Nested sitemap fetch failed" });
                  }
                }
                if (!nestedUrlsetFound) sitemapErrors.push({ url: childUrl, status: child.response.status, error: "A gyermek sitemap index, de nem tartalmazott feldolgozható urlsetet." });
                continue;
              }
              const rootTag = child.text.match(/<\s*([A-Za-z_][\w:.-]*)\b/)?.[1] ?? null;
              sitemapErrors.push({
                url: childUrl,
                status: child.response.status,
                error: "A gyermek sitemap nem urlset vagy sitemap index.",
                contentType: child.response.headers.get("content-type"),
                contentEncoding: child.response.headers.get("content-encoding"),
                rootTag,
                responsePreview: child.text.slice(0, 1200),
              });
            } catch (error) {
              sitemapErrors.push({ url: childUrl, status: null, error: error instanceof Error ? error.message : "Sitemap fetch failed" });
            }
          }
        } else {
          sitemapType = "urlset";
          productCandidates.push(...locs);
        }
        if (!robotsSitemaps.length && validSitemapFound) break;
      } catch (error) {
        sitemapErrors.push({ url: sitemapUrl, status: null, error: error instanceof Error ? error.message : "Sitemap fetch failed" });
      }
    }

    const uniqueCandidates = [...new Set(productCandidates)].filter(isAllowedUrl);
    const nonProductPath = /(?:shop_contact|shop_info|shop_cart|shop_search|shop_order|shop_login|shop_register|privacy|adatvedelem|aszf|impresszum|\/$)/i;
    const preferredCandidates = uniqueCandidates.filter((url) => !nonProductPath.test(new URL(url).pathname));
    const fallbackCandidates = uniqueCandidates.filter((url) => nonProductPath.test(new URL(url).pathname));
    // UNAS SEF URLs are merchant-configurable, so product URLs have no reliable fixed path pattern.
    // Sample evenly across the sitemap instead of inspecting only its alphabetically early entries.
    const sourceCandidates = preferredCandidates.length ? preferredCandidates : fallbackCandidates;
    const prioritizedCandidates = Array.from({ length: Math.min(MAX_PAGE_ATTEMPTS, sourceCandidates.length) }, (_, index) => {
      const sampleIndex = Math.floor(index * sourceCandidates.length / Math.min(MAX_PAGE_ATTEMPTS, sourceCandidates.length));
      return sourceCandidates[sampleIndex];
    });
    const pageResults: Record<string, unknown>[] = [];
    let attemptedPages = 0;

    for (const url of prioritizedCandidates) {
      if (attemptedPages >= MAX_PAGE_ATTEMPTS || pageResults.length >= MAX_REPORTED_PAGES) break;
      attemptedPages++;
      try {
        const { response, text: html } = await fetchText(url, "text/html", MAX_HTML_BYTES, 10000);
        const jsonLdProducts: Record<string, unknown>[] = [];
        for (const match of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
          try {
            collectProductNodes(JSON.parse(match[1].trim()), jsonLdProducts);
          } catch {
            // Ignore malformed JSON-LD blocks.
          }
        }
        const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/<[^>]+>/g, "").trim() ?? null;
        const h1 = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1]?.replace(/<[^>]+>/g, "").trim() ?? null;
        const meta = (property: string) => {
          for (const tag of html.matchAll(/<meta\b[^>]*>/gi)) {
            const tagText = tag[0];
            const key = tagText.match(/(?:property|name)=["']([^"']+)["']/i)?.[1];
            if (key?.toLowerCase() !== property.toLowerCase()) continue;
            return tagText.match(/content=["']([^"']*)["']/i)?.[1] ?? null;
          }
          return null;
        };
        const canonical = html.match(/<link\b[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)/i)?.[1] ?? null;
        const priceMatch = html.match(/(?:itemprop=["']price["'][^>]*content=["']|property=["']product:price:amount["'][^>]*content=["'])([0-9.,]+)/i);
        const skuMatch = html.match(/(?:itemprop=["']sku["'][^>]*content=["']|(?:Cikkszám|Termékkód|SKU)\s*[:#]?\s*<[^>]*>\s*)([A-Za-z0-9._/-]+)/i);
        const isProduct = jsonLdProducts.length > 0 || /product/i.test(meta("og:type") ?? "") || !!priceMatch;
        pageResults.push({
          url,
          status: response.status,
          isProduct,
          title,
          h1,
          canonical,
          ogTitle: meta("og:title"),
          ogType: meta("og:type"),
          price: priceMatch?.[1] ?? null,
          sku: skuMatch?.[1] ?? null,
          jsonLdProductCount: jsonLdProducts.length,
          products: jsonLdProducts.slice(0, 2).map((product) => ({
            name: product.name ?? null,
            sku: product.sku ?? null,
            image: product.image ?? null,
            offers: product.offers ?? null,
            brand: product.brand ?? null,
          })),
        });
      } catch (error) {
        pageResults.push({ url, error: error instanceof Error ? error.message : "Page fetch failed" });
      }
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
    return Response.json({
      ok: true,
      domain: SHOP_DOMAIN,
      robotsStatus: robots.response.status,
      robotsSitemapCount: robotsSitemaps.length,
      sitemapSourceCount: Math.min(sitemapSources.length, MAX_CHILD_SITEMAPS),
      sitemapStatus,
      sitemapErrors,
      sitemapType,
      sitemapUrlCount: sitemapUrls.length,
      productCandidateCount: uniqueCandidates.length,
      attemptedPageCount: attemptedPages,
      sampledPageCount: pageResults.length,
      pages: pageResults,
      note: "Diagnosztikai próba: nem ír az adatbázisba és nem módosít terméket.",
    });
  } catch (error) {
    console.error("inspect-termeszetes-catalog:", error);
    return Response.json({ ok: false, error: error instanceof Error ? error.message : "Unexpected error" }, { status: 500 });
  }
});
