import { assertEquals, assertThrows } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { parseFrankfurterRate } from "../_shared/exchange-rate.ts";

Deno.test("parses a valid blended EUR/HUF reference rate", () => {
  const result = parseFrankfurterRate({ date: "2026-12-24", base: "EUR", quote: "HUF", rate: 389.42 });
  assertEquals(result, {
    date: "2026-12-24",
    base: "EUR",
    quote: "HUF",
    rate: 389.42,
    provider: "Frankfurter",
  });
});

Deno.test("rejects a wrong currency pair", () => {
  assertThrows(() => parseFrankfurterRate({ date: "2026-12-24", base: "USD", quote: "HUF", rate: 350 }));
});

Deno.test("rejects invalid rate dates and out-of-range values", () => {
  assertThrows(() => parseFrankfurterRate({ date: "yesterday", base: "EUR", quote: "HUF", rate: 389 }));
  assertThrows(() => parseFrankfurterRate({ date: "2026-12-24", base: "EUR", quote: "HUF", rate: 0 }));
  assertThrows(() => parseFrankfurterRate({ date: "2026-12-24", base: "EUR", quote: "HUF", rate: 1500 }));
});
