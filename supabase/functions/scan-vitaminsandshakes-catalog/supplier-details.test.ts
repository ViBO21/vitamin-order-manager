import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { extractSupplierSections } from "./supplier-details.ts";

Deno.test("extracts linked supplier tabs with nested lists and tables", () => {
  const html = `<button aria-controls="details">Product Details</button>
    <button aria-controls="ingredients">Ingredients &amp; Allergens</button>
    <button aria-controls="usage">How to use</button>
    <div id="details"><div><p>30 day kit</p><ul><li>Vitamin C</li></ul></div></div>
    <div id="ingredients"><table><tr><td>Vitamin C</td></tr></table></div>
    <div id="usage"><p>Follow doctor instructions.</p></div>
    <footer><h2>Shipping &amp; Returns</h2><p>Not product data</p></footer>`;
  const result = extractSupplierSections(html) ?? "";
  assertEquals(result.includes("<h2>Product Details</h2>"), true);
  assertEquals(result.includes("<h2>Ingredients & Allergens</h2>"), true);
  assertEquals(result.includes("<h2>How to use</h2>"), true);
  assertEquals(result.includes("Shipping"), false);
  assertEquals(result.includes("<table>"), true);
});
Deno.test("accepts a product with only one available tab", () => {
  const html = `<button aria-controls="details">Product Details</button><section id="details"><p>Only details</p></section>`;
  assertEquals(extractSupplierSections(html), '<h2>Product Details</h2><section id="details"><p>Only details</p></section>');
});
Deno.test("does not guess boundaries for unlinked controls", () => {
  const html = `<button>Product Details</button><p>Ambiguous content</p><footer>Shipping</footer>`;
  assertEquals(extractSupplierSections(html), null);
});
