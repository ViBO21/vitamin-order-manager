import { extractSupplierSections, isValidSupplierDescription } from "./supplier-details.ts";

const TEST_TOKEN = "vom-live-parser-test-2026-12-26";
Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  if (req.headers.get("x-test-parser-secret") !== TEST_TOKEN) return new Response("Unauthorized", { status: 401 });
  try {
    const body = await req.json();
    const handle = typeof body?.handle === "string" ? body.handle : "daily-vites-30-individual-packets";
    if (!/^[a-z0-9-]{2,120}$/i.test(handle)) return Response.json({ error: "Invalid product handle" }, { status: 400 });
    const url = "https://vitaminsandshakes.com/products/" + encodeURIComponent(handle);
    const response = await fetch(url, {
      headers: { "Accept": "text/html", "User-Agent": "VOM-Catalog-Monitor/1.0" },
      redirect: "follow", signal: AbortSignal.timeout(18000)
    });
    if (!response.ok) return Response.json({ error: "Supplier page HTTP " + response.status }, { status: 502 });
    const finalUrl = new URL(response.url);
    if (finalUrl.protocol !== "https:" || !["vitaminsandshakes.com","www.vitaminsandshakes.com"].includes(finalUrl.hostname)) {
      return Response.json({ error: "Unexpected supplier redirect" }, { status: 502 });
    }
    const html = await response.text();
    const description = extractSupplierSections(html);
    return Response.json({
      ok: true, handle, finalUrl: finalUrl.href, htmlLength: html.length,
      parsed: !!description, valid: isValidSupplierDescription(description),
      descriptionLength: description?.length ?? 0, description
    });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Parser inspection failed" }, { status: 502 });
  }
});
