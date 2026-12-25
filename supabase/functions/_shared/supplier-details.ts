const EXCLUDED_LABEL = /^(?:shipping(?:\s*(?:&|and)\s*returns)?|returns?(?:\s+policy)?|product information|reviews?|you may also like|recommended products?|related products?|brand story|description)$/i;
const KNOWN_LABELS: Array<[RegExp, string]> = [
  [/^product\s+details$/i, "Product Details"],
  [/^ingredients\s*(?:&|and)\s*allergens$/i, "Ingredients & Allergens"],
  [/^how\s+to\s+use$/i, "How to use"],
];

function decode(value: string): string {
  return value.replace(/&amp;/gi, "&").replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<").replace(/&gt;/gi, ">");
}
function textOnly(value: string): string {
  return decode(value.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}
function attr(tag: string, name: string): string | null {
  const doubleQuoted = tag.match(new RegExp("\\b" + name + "\\s*=\\s*\"([^\"]*)\"", "i"));
  const singleQuoted = tag.match(new RegExp("\\b" + name + "\\s*=\\s*'([^']*)'", "i"));
  return doubleQuoted?.[1] ?? singleQuoted?.[1] ?? null;
}
function elementAt(html: string, id: string): string | null {
  if (!/^[\w:-]+$/.test(id)) return null;
  const escaped = id.replace(/[.*+?^\${}()|[\]\\]/g, "\\$&");
  const open = new RegExp(String.raw`<([a-z][\w:-]*)\b(?=[^>]*\bid\s*=\s*["']${escaped}["'])[^>]*>`, "i");
  const match = open.exec(html);
  if (!match || match.index === undefined) return null;
  const tagName = match[1], start = match.index;
  const token = new RegExp("<\\/?"+tagName+"\\b[^>]*>", "gi");
  token.lastIndex = start;
  let depth = 0, tokenMatch: RegExpExecArray | null;
  while ((tokenMatch = token.exec(html))) {
    if (/^<\//.test(tokenMatch[0])) depth--;
    else if (!/\/>$/.test(tokenMatch[0])) depth++;
    if (depth === 0) return html.slice(start, token.lastIndex);
  }
  return null;
}
function cleanPanel(value: string): string {
  return value
    // Remove active/embedded content together with its descendants.
    .replace(/<(script|style|iframe|object|embed|form|noscript|template|svg|math|canvas|video|audio)\\b[\\s\\S]*?<\\/\\1>/gi, "")
    .replace(/<(button|input|select|textarea)\\b[^>]*>[\\s\\S]*?<\\/\\1>/gi, "")
    .replace(/<(button|input|select|textarea)\\b[^>]*\\/?\\s*>/gi, "")
    // Supplier markup is untrusted: retain semantic HTML, but no attributes
    // (including event handlers, javascript: URLs, srcdoc, or CSS).
    .replace(/<!--([\\s\\S]*?)-->/g, "")
    .replace(/<([a-z][\\w:-]*)\\b[^>]*>/gi, "<$1>")
    .trim();
}
function canonicalTitle(label: string): string {
  const known = KNOWN_LABELS.find(([pattern]) => pattern.test(label));
  return known?.[1] ?? label;
}
/**
 * Shopify product templates on Vitamins & Shakes use <collapsible-row>
 * wrappers with a <details><summary>label</summary> and a separate
 * .accordion__content.rte panel. Extract those panels directly so the
 * accordion's unrelated side panels, recommendations and footer never leak in.
 */
function extractShopifyAccordionSections(html: string): string[] {
  const sections: string[] = [];
  const seen = new Set<string>();
  for (const match of html.matchAll(/<collapsible-row\b[^>]*>([\s\S]*?)<\/collapsible-row>/gi)) {
    const block = match[1];
    const summary = block.match(/<summary\b[^>]*>([\s\S]*?)<\/summary>/i)?.[1];
    const panelOpening = block.match(/<div\b(?=[^>]*\bclass\s*=\s*["'][^"']*(?:accordion__content|collapsible__content)[^"']*["'])[^>]*>/i)?.[0];
    if (!summary || !panelOpening) continue;
    const label = textOnly(summary);
    if (!label || EXCLUDED_LABEL.test(label) || label.length > 90) continue;
    const panelId = attr(panelOpening, "id");
    if (!panelId || seen.has(panelId)) continue;
    const panel = elementAt(html, panelId);
    if (!panel) continue;
    const cleaned = cleanPanel(panel);
    if (!textOnly(cleaned)) continue;
    seen.add(panelId);
    sections.push("<h2>" + canonicalTitle(label).replace(/</g, "&lt;").replace(/>/g, "&gt;") + "</h2>" + cleaned);
  }
  return sections;
}

/**
 * Extracts product information from Shopify accordion panels first, then
 * falls back to explicitly linked tab implementations used by other themes.
 * It deliberately refuses to guess when a label has no corresponding panel.
 */
export function extractSupplierSections(html: string): string | null {
  const shopifySections = extractShopifyAccordionSections(html);
  if (shopifySections.length) return shopifySections.join("\n");

  const controls: string[] = [];
  for (const match of html.matchAll(/<(button|a|div|li|span)\b[^>]*>/gi)) {
    const opening = match[0];
    const tagName = match[1];
    const start = match.index ?? 0;
    const closing = new RegExp("</" + tagName + "\\s*>", "ig");
    closing.lastIndex = start + opening.length;
    const end = closing.exec(html);
    if (end) controls.push(html.slice(start, closing.lastIndex));
  }
  const sections: string[] = [];
  const seen = new Set<string>();
  for (const control of controls) {
    const opening = control.match(/^<[^>]+>/)?.[0] ?? "";
    const role = attr(opening, "role");
    const targetRaw = attr(opening, "aria-controls")
      ?? attr(opening, "data-target")
      ?? attr(opening, "data-bs-target")
      ?? attr(opening, "data-tab-target")
      ?? attr(opening, "href");
    if (!targetRaw) continue;
    if (role !== "tab" && !/^(?:#|[\w:-]+$)/.test(targetRaw.trim())) continue;
    const label = textOnly(control);
    if (!label || EXCLUDED_LABEL.test(label) || label.length > 90) continue;
    const target = targetRaw.trim().replace(/^#/, "");
    const panel = elementAt(html, target);
    if (!panel) continue;
    const cleaned = cleanPanel(panel);
    if (!textOnly(cleaned) || seen.has(target)) continue;
    seen.add(target);
    sections.push("<h2>" + canonicalTitle(label).replace(/</g, "&lt;").replace(/>/g, "&gt;") + "</h2>" + cleaned);
  }
  return sections.length ? sections.join("\n") : null;
}
