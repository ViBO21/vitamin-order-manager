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

Deno.test("extracts product accordions without collapsible-row wrapper", () => {
  const html = `<div class="product__accordion">
    <details><summary>Product Details</summary><div class="accordion__content rte" id="details"><ul><li>Vitamin C</li></ul></div></details>
    <details><summary>Ingredients &amp; Allergens</summary><div class="accordion__content rte" id="ingredients"><p>Ascorbic acid.</p></div></details>
    </div>
    <div class="footer"><details><summary>Shipping &amp; Returns</summary><div class="accordion__content"><p>Not product information.</p></div></details></div>`;
  const result = extractSupplierSections(html) ?? "";
  assert(result.includes("<h2>Product Details</h2>"), "missing product details");
  assert(result.includes("<h2>Ingredients & Allergens</h2>"), "missing ingredients");
  assert(!result.includes("Shipping"), "footer accordion leaked into product data");
});
Deno.test("extracts linked Bootstrap tabs while preserving semantic lists", () => {
  const html = `<ul class="nav nav-tabs">
    <li><a role="tab" data-bs-toggle="tab" href="#details">Product Details</a></li>
    <li><a role="tab" data-bs-toggle="tab" href="#ingredients">Ingredients &amp; Allergens</a></li>
    <li><a role="tab" data-bs-toggle="tab" href="#usage">How to use</a></li>
    </ul>
    <div class="tabs-content"><div class="tab-content-panel" id="details"><ul><li>Vitamin C</li></ul></div>
    <div class="tab-content-panel" id="ingredients"><p>Ascorbic acid.</p></div>
    <div class="tab-content-panel" id="usage"><p>Take with food.</p></div></div>`;
  const result = extractSupplierSections(html) ?? "";
  assert(result.includes("<h2>Product Details</h2>"), "missing details tab");
  assert(result.includes("<h2>Ingredients & Allergens</h2>"), "missing ingredients tab");
  assert(result.includes("<h2>How to use</h2>"), "missing usage tab");
  assert(result.includes("<ul>"), "list markup was lost");
});
