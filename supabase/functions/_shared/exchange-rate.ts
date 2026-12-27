export type ExchangeRate = {
  date: string;
  base: "EUR";
  quote: "HUF";
  rate: number;
  provider: "Frankfurter";
};

export function parseFrankfurterRate(payload: unknown): ExchangeRate {
  if (!payload || typeof payload !== "object") {
    throw new Error("Frankfurter response is not an object.");
  }
  const value = payload as Record<string, unknown>;
  const date = typeof value.date === "string" ? value.date : "";
  const base = value.base;
  const quote = value.quote;
  const rate = typeof value.rate === "number" ? value.rate : Number(value.rate);

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date + "T00:00:00Z"))) {
    throw new Error("Frankfurter returned an invalid rate date.");
  }
  if (base !== "EUR" || quote !== "HUF") {
    throw new Error("Frankfurter returned the wrong currency pair.");
  }
  if (!Number.isFinite(rate) || rate < 100 || rate > 1000) {
    throw new Error("Frankfurter returned an invalid EUR/HUF rate.");
  }

  return { date, base: "EUR", quote: "HUF", rate, provider: "Frankfurter" };
}
