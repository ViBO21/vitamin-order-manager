import { extractSupplierSections } from "./supplier-details.ts";

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

Deno.test("extracts linked supplier tabs with nested lists and tables", () => {
  const html = \`<button aria-controls="details">Product Details</button>
    <button aria-controls="ingredients">Ingredients &amp; Allergens</button>
    <button aria-controls="usage">How to use</button>
    <div id="details"><div><p>30 day kit</p><ul><li>Vitamin C</li></ul></div></div>
    <div id="ingredients"><table><tr><td>Vitamin C</td></tr></table></div>
    <div id="usage"><p>Follow doctor instructions.</p></div>
    <footer><h2>Shipping &amp; Returns</h2><p>Not product data</p></footer>\`;
  const result = extractSupplierSections(html) ?? "";
  assert(result.includes("<h2>Product Details</h2>"), "missing Product Details");
  assert(result.includes("<h2>Ingredients & Allergens</h2>"), "missing ingredients");
  assert(result.includes("<h2>How to use</h2>"), "missing usage");
  assert(!result.includes("Shipping"), "shipping content leaked into product data");
  assert(result.includes("<table>"), "table markup was lost");
});
Deno.test("accepts a product with only one available tab", () => {
  const html = \`<button aria-controls="details">Product Details</button><section id="details"><p>Only details</p></section>\`;
  assert(extractSupplierSections(html) === '<h2>Product Details</h2><section id="details"><p>Only details</p></section>', "single panel mismatch");
});
Deno.test("does not guess boundaries for unlinked controls", () => {
  const html = \`<button>Product Details</button><p>Ambiguous content</p><footer>Shipping</footer>\`;
  assert(extractSupplierSections(html) === null, "unlinked panel should not be guessed");
});
