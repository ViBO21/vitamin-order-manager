import { assert, assertStringIncludes, assertStringExcludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { extractSupplierSections } from "./supplier-details.ts";

Deno.test("extracts linked product information panels and excludes page chrome", () => {
  const html = `
    <nav><a href="/collections/all">Shop</a></nav>
    <div class="tabs">
      <button aria-controls="details">Product Details</button>
      <button aria-controls="ingredients">Ingredients &amp; Allergens</button>
      <button aria-controls="usage">How to use</button>
    </div>
    <section id="details"><div><p>30 day supply</p><ul><li>Vitamin C 1000 mg</li></ul></div></section>
    <section id="ingredients"><p>Vitamin C, cellulose</p></section>
    <section id="usage"><p>Take under doctor's instructions.</p></section>
    <section id="shipping"><h2>Shipping &amp; Returns</h2><p>Delivery in 2-4 days.</p></section>
    <footer><p>Brand story and recommendations</p></footer>
  `;
  const result = extractSupplierSections(html);
  assert(result);
  assertStringIncludes(result, "<h2>Product Details</h2>");
  assertStringIncludes(result, "Vitamin C 1000 mg");
  assertStringIncludes(result, "<h2>Ingredients & Allergens</h2>");
  assertStringIncludes(result, "<h2>How to use</h2>");
  assertStringExcludes(result, "Shipping");
  assertStringExcludes(result, "Delivery in 2-4 days");
  assertStringExcludes(result, "Brand story");
});

Deno.test("does not fail when an optional product tab is absent", () => {
  const html = `
    <button aria-controls="details">Product Details</button>
    <div id="details"><p>Only available product information.</p></div>
  `;
  const result = extractSupplierSections(html);
  assert(result);
  assertStringIncludes(result, "Only available product information.");
  assertStringExcludes(result, "Ingredients & Allergens");
});
