const EXCLUDED_LABEL = /^(?:shipping(?:\s*(?:&|and)\s*returns)?|returns?(?:\s+policy)?|product information|reviews?|you may also like|recommended products?|related products?|brand story|description)$/i;
const KNOWN_LABELS: Array<[RegExp, string]> = [
  [/^product\s+details$/i, "Product Details"],
  [/^ingredients\s*(?:&|and)\s*allergens$/i, "Ingredients & Allergens"],
  [/^how\s+to\s+use$/i, "How to use"],
];

function decode(value: string): string {
  return value
    .replace(/&#(x[0-9a-f]+|[0-9]+);/gi, (_match, code: string) => {
      const numeric = code[0].toLowerCase() === "x"
        ? Number.parseInt(code.slice(1), 16)
        : Number.parseInt(code, 10);
      return Number.isFinite(numeric) && numeric > 0 && numeric <= 0x10ffff
        ? String.fromCodePoint(numeric)
        : " ";
    })
    .replace(/&amp;/gi, "&").replace(/&nbsp;/gi, " ")
    .replace(/&quot;/gi, '"').replace(/&apos;/gi, "'")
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
function balancedElementAt(html: string, start: number, tagName: string): string | null {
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
function elementAt(html: string, id: string): string | null {
  if (!/^[\w:-]+$/.test(id)) return null;
  const escaped = id.replace(/[.*+?^\${}()|[\]\\]/g, "\\$&");
  const open = new RegExp("<([a-z][\\w:-]*)\\b(?=[^>]*\\bid\\s*=\\s*[\"']" + escaped + "[\"'])[^>]*>", "i");
  const match = open.exec(html);
  if (!match || match.index === undefined) return null;
  return balancedElementAt(html, match.index, match[1]);
}
const INVALID_CONTENT = /(?:this content is protected|please log in with your customer account|log in with your customer account to continue|password protected|customer login required)/i;
const PAGE_CHROME_CONTENT = /(?:skip to content|shop by goal|subscribe\s*&\s*save|join our newsletter|country.{0,12}region|sign up now)/i;
/** Reject Shopify theme/page-shell HTML mistakenly returned as a product body. */
export function isPageChromeDescription(value: string | null | undefined): boolean {
  return !!value && PAGE_CHROME_CONTENT.test(textOnly(value));
}
export function isRejectedSupplierContent(value: string | null | undefined): boolean {
  if (!value) return false;
  const text = textOnly(value);
  return /(?:this content is protected|please log in with your customer account|log in with your customer account to continue|password protected|customer login required)/i.test(text);
}
function hasInvalidContent(value: string): boolean {
  return isRejectedSupplierContent(value);
}
export function isValidSupplierDescription(value: string | null | undefined): boolean {
  if (!value || !/<h2\b/i.test(value) || hasInvalidContent(value)) return false;
  const bodyText = textOnly(value.replace(/<h2\b[^>]*>[\s\S]*?<\/h2>/gi, " "));
  return bodyText.length >= 20;
}
function cleanPanel(value: string): string {
  if (hasInvalidContent(value)) return "";
  return value
    // Remove active/embedded content through its closing tag, or through EOF
    // when the supplier returns malformed/unclosed markup.
    .replace(/<(script|style|iframe|object|embed|form|noscript|template|svg|math|canvas|video|audio)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, "")
    .replace(/<(button|input|select|textarea)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<(button|input|select|textarea)\b[^>]*\/?\s*>/gi, "")
    // Supplier markup is untrusted: retain semantic HTML, but no attributes
    // (including event handlers, javascript: URLs, srcdoc, or CSS).
    .replace(/<!--([\s\S]*?)-->/g, "")
    .replace(/<([a-z][\w:-]*)\b[^>]*>/gi, "<$1>")
    .trim();
}
function canonicalTitle(label: string): string {
  const known = KNOWN_LABELS.find(([pattern]) => pattern.test(label));
  return known?.[1] ?? label;
}

function dedupeSections(sections: string[]): string[] {
  const seen = new Set<string>();
  return sections.filter((section) => {
    const key = textOnly(section).replace(/\s+/g, " ").trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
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
  for (const match of html.matchAll(/<collapsible-row\b(?=[^>]*\bclass\s*=\s*["'][^"']*\bproduct__accordion\b[^"']*["'])[^>]*>([\s\S]*?)<\/collapsible-row>/gi)) {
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
    if (hasInvalidContent(panel)) continue;
    const cleaned = cleanPanel(panel);
    if (!textOnly(cleaned) || textOnly(cleaned).length < 8) continue;
    seen.add(panelId);
    sections.push("<h2>" + canonicalTitle(label).replace(/</g, "&lt;").replace(/>/g, "&gt;") + "</h2>" + cleaned);
  }
  return sections;
}

/**
 * Some Shopify themes render the product accordion directly as a
 * .product__accordion/details pair instead of wrapping it in <collapsible-row>.
 * Restrict extraction to that product-specific container so footer accordions
 * and shipping widgets cannot be mistaken for product information.
 */
function extractShopifyDetailsSections(html: string): string[] {
  const sections: string[] = [];
  const seen = new Set<string>();
  const detailBlocks: string[] = [];
  // Shopify themes may put product__accordion on a wrapper containing nested
  // elements. Use balanced tag matching rather than a non-greedy wrapper regex.
  for (const wrapper of html.matchAll(/<(div|section|collapsible-row)\b(?=[^>]*\bclass\s*=\s*["'][^"']*\bproduct__accordion\b[^"']*["'])[^>]*>/gi)) {
    const balanced = balancedElementAt(html, wrapper.index ?? 0, wrapper[1]);
    if (!balanced) continue;
    const openingLength = wrapper[0].length;
    const inner = balanced.slice(openingLength, balanced.length - (wrapper[1].length + 3));
    for (const details of inner.matchAll(/<details\b[^>]*>([\s\S]*?)<\/details>/gi)) detailBlocks.push(details[1]);
  }
  // Also accept themes that put product__accordion directly on <details>.
  for (const details of html.matchAll(/<details\b(?=[^>]*\bclass\s*=\s*["'][^"']*\bproduct__accordion\b[^"']*["'])[^>]*>([\s\S]*?)<\/details>/gi)) detailBlocks.push(details[1]);

  for (const block of detailBlocks) {
    const summary = block.match(/<summary\b[^>]*>([\s\S]*?)<\/summary>/i)?.[1];
    const panelOpening = block.match(/<([a-z][\w:-]*)\b(?=[^>]*\bclass\s*=\s*["'][^"']*(?:accordion__content|collapsible__content|rte)[^"']*["'])[^>]*>/i)?.[0];
    if (!summary || !panelOpening) continue;
    const label = textOnly(summary);
    if (!label || EXCLUDED_LABEL.test(label) || label.length > 90) continue;
    const panelId = attr(panelOpening, "id");
    const panel = panelId ? elementAt(html, panelId) : null;
    const rawPanel = panel ?? block.slice(block.indexOf(panelOpening));
    if (hasInvalidContent(rawPanel)) continue;
    const cleaned = cleanPanel(rawPanel);
    if (!textOnly(cleaned) || textOnly(cleaned).length < 8) continue;
    const key = panelId || label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    sections.push("<h2>" + canonicalTitle(label).replace(/</g, "&lt;").replace(/>/g, "&gt;") + "</h2>" + cleaned);
  }
  return sections;
}

function extractTabContentPanels(html: string): string[] {
  const sections: string[] = [];
  const seen = new Set<string>();
  const panels = /<([a-z][\w:-]*)\b(?=[^>]*\bclass\s*=\s*["'][^"']*\btab-content-panel\b[^"']*["'])[^>]*>/gi;
  for (const match of html.matchAll(panels)) {
    const start = match.index ?? 0;
    const opening = match[0];
    const panel = balancedElementAt(html, start, match[1]);
    if (!panel) continue;
    const panelId = attr(opening, "id");
    const labelledBy = attr(opening, "aria-labelledby");
    let label = attr(opening, "aria-label") ?? attr(opening, "data-title") ?? attr(opening, "title");
    if (!label && panelId) {
      for (const control of html.matchAll(/<(button|a|div|li|span)\b[^>]*>/gi)) {
        const controlOpening = control[0];
        const target = attr(controlOpening, "aria-controls")
          ?? attr(controlOpening, "data-target")
          ?? attr(controlOpening, "data-bs-target")
          ?? attr(controlOpening, "data-tab-target")
          ?? attr(controlOpening, "href");
        if (target?.trim().replace(/^#/, "") === panelId) {
          const controlStart = control.index ?? 0;
          const controlClosing = new RegExp("</" + control[1] + "\\s*>", "ig");
          controlClosing.lastIndex = controlStart + controlOpening.length;
          const end = controlClosing.exec(html);
          if (end) label = textOnly(html.slice(controlStart, controlClosing.lastIndex));
          if (label) break;
        }
      }
    }
    if (!label && labelledBy) {
      const labelElement = elementAt(html, labelledBy);
      if (labelElement) label = textOnly(labelElement);
    }
    if (!label) {
      const heading = panel.match(/<(h[1-6]|summary)\b[^>]*>([\s\S]*?)<\/\1>/i);
      if (heading) label = textOnly(heading[2]);
    }
    if (!label) continue;
    label = label.trim();
    if (EXCLUDED_LABEL.test(label) || label.length > 90) continue;
    if (hasInvalidContent(panel)) continue;
    const cleaned = cleanPanel(panel);
    const body = textOnly(cleaned);
    if (body.length < 8) continue;
    const key = panelId || label.toLowerCase() + ":" + body.slice(0, 100).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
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
  // Supplier pages contain unrelated account/login widgets and scripts. Only
  // reject protected content inside the selected product panels, not the page shell.
  const shopifySections = dedupeSections([...extractShopifyAccordionSections(html), ...extractShopifyDetailsSections(html), ...extractTabContentPanels(html)]);
  if (shopifySections.length) {
    const result = shopifySections.join("\n");
    return !isPageChromeDescription(result) && isValidSupplierDescription(result) ? result : null;
  }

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
  const result = sections.length ? sections.join("\n") : null;
  return !isPageChromeDescription(result) && isValidSupplierDescription(result) ? result : null;
}
