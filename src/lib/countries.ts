/**
 * The countries Adzuna serves. Each one is a separate API endpoint, so every
 * country you tick costs one API call per page fetched.
 *
 * Currency is derived from the country rather than read from the response,
 * because Adzuna's country-scoped endpoints always report local currency and
 * the `currency` field is frequently absent.
 */

export type CountryCode =
  | "in" | "gb" | "us" | "au" | "ca" | "de" | "fr" | "nl"
  | "sg" | "za" | "nz" | "es" | "it" | "at" | "be" | "ch"
  | "pl" | "br" | "mx";

export interface Country {
  code: CountryCode;
  name: string;
  currency: string;
  /** Symbol shown next to the salary-floor input. */
  symbol: string;
  /** Indian numbering (lakh/crore) groups differently from the rest. */
  locale: string;
}

export const COUNTRIES: Country[] = [
  { code: "in", name: "India",          currency: "INR", symbol: "₹",  locale: "en-IN" },
  { code: "gb", name: "United Kingdom", currency: "GBP", symbol: "£",  locale: "en-GB" },
  { code: "us", name: "United States",  currency: "USD", symbol: "$",  locale: "en-US" },
  { code: "ca", name: "Canada",         currency: "CAD", symbol: "$",  locale: "en-CA" },
  { code: "au", name: "Australia",      currency: "AUD", symbol: "$",  locale: "en-AU" },
  { code: "nz", name: "New Zealand",    currency: "NZD", symbol: "$",  locale: "en-NZ" },
  { code: "sg", name: "Singapore",      currency: "SGD", symbol: "$",  locale: "en-SG" },
  { code: "de", name: "Germany",        currency: "EUR", symbol: "€",  locale: "de-DE" },
  { code: "nl", name: "Netherlands",    currency: "EUR", symbol: "€",  locale: "nl-NL" },
  { code: "fr", name: "France",         currency: "EUR", symbol: "€",  locale: "fr-FR" },
  { code: "es", name: "Spain",          currency: "EUR", symbol: "€",  locale: "es-ES" },
  { code: "it", name: "Italy",          currency: "EUR", symbol: "€",  locale: "it-IT" },
  { code: "at", name: "Austria",        currency: "EUR", symbol: "€",  locale: "de-AT" },
  { code: "be", name: "Belgium",        currency: "EUR", symbol: "€",  locale: "nl-BE" },
  { code: "ch", name: "Switzerland",    currency: "CHF", symbol: "Fr", locale: "de-CH" },
  { code: "pl", name: "Poland",         currency: "PLN", symbol: "zł", locale: "pl-PL" },
  { code: "za", name: "South Africa",   currency: "ZAR", symbol: "R",  locale: "en-ZA" },
  { code: "br", name: "Brazil",         currency: "BRL", symbol: "R$", locale: "pt-BR" },
  { code: "mx", name: "Mexico",         currency: "MXN", symbol: "$",  locale: "es-MX" },
];

const BY_CODE = new Map(COUNTRIES.map((c) => [c.code, c]));

export function country(code: CountryCode): Country {
  const found = BY_CODE.get(code);
  if (!found) throw new Error(`Unknown country code: ${code}`);
  return found;
}

export function isCountryCode(value: string): value is CountryCode {
  return BY_CODE.has(value as CountryCode);
}

/** India first, then the English-speaking markets most likely to hire remotely. */
export const DEFAULT_COUNTRIES: CountryCode[] = ["in"];
