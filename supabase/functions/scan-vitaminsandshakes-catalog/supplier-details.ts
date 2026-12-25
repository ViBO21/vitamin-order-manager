const LABELS = [
  { title: "Product Details", pattern: /^product\\s+details$/i },
  { title: "Ingredients & Allergens", pattern: /^ingredients\\s*(?:&|and)\\s*allergens$/i },
  { title: "How to use", pattern: /^how\\s+to\\s+use$/i },
];

function decode(value: string): string {
  return value.replace(/&amp;/gi, "&").replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<").replace(/&gt;/gi, ">");
}
function textOnly(value: string): string {
  return decode(value.replace(/<[^>]*>/g, " ")).replace(/\\s+/g, " ").trim();
}
function attr(tag: string, name: string): string | null {
  const match = tag.match(new RegExp("\\b" + name + "\\s*=\\s*(['\\"])(.*?)\\1", "i"));
  return match?.[2] ?? null;
}
function elementAt(html: string, id: string): string | null {
  if (!/^[\\w:-]+$/.test(id)) return null;
  const open = new RegExp("<([a-z][\\w:-]*)\\b(?=[^>]*\\bid\\s*=\\s*['\\"]" + id + "['\\"])[^>]*>", "i");
  const match = open.exec(html);
  if (!match || match.index === undefined) return null;
  const tagName = match[1], start = match.index;
  const token = new RegExp("<\\/?"+tagName+"\\b[^>]*>", "gi");
  token.lastIndex = start;
  let depth = 0, tokenMatch: RegExpExecArray | null;
  while ((tokenMatch = token.exec(html))) {
    if (/^<\\//.test(tokenMatch[0])) depth--;
    else if (!/\\/>$/.test(tokenMatch[0])) depth++;
    if (depth === 0) return html.slice(start, token.lastIndex);
  }
  return null;
}
function cleanPanel(value: string): string {
  return value
    .replace(/<(script|style|iframe|object|embed|form|noscript)\\b[\\s\\S]*?<\\/\\1>/gi, "")
    .replace(/<(button|input|select|textarea)\\b[\\s\\S]*?(?:<\\/\\1>)?/gi, "")
    .replace(/\\s(?:on\\w+|style)\\s*=\\s*(['"]).*?\\1/gi, "")
    .trim();
}
/** Only extracts panels explicitly linked to tab controls; ambiguous layouts are not guessed. */
export function extractSupplierSections(html: string): string | null {
  const sections: string[] = [];
  for (const label of LABELS) {
    const tags = html.match(/<(?:button|a)[^>]*>[\\s\\S]*?<\\/(?:button|a)>/gi) ?? [];
    let panel: string | null = null;
    for (const tag of tags) {
      if (!label.pattern.test(textOnly(tag))) continue;
      const opening = tag.match(/^<[^>]+>/)?.[0] ?? "";
      const target = attr(opening, "aria-controls")
        ?? attr(opening, "data-target")
        ?? attr(opening, "data-bs-target")?.replace(/^#/, "")
        ?? attr(opening, "href")?.replace(/^#/, "");
      if (target) { panel = elementAt(html, target); if (panel) break; }
    }
    if (!panel) continue;
    const cleaned = cleanPanel(panel);
    if (textOnly(cleaned).length) sections.push("<h2>" + label.title + "</h2>" + cleaned);
  }
  return sections.length ? sections.join("\\n") : null;
}
