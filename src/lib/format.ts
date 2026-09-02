import { country, type CountryCode } from "./countries";
import type { Job } from "./types";

/** Money in the country's own convention — ₹8,00,000 for India, $80,000 for the US. */
export function formatMoney(amount: number, code: CountryCode): string {
  const c = country(code);
  try {
    return new Intl.NumberFormat(c.locale, {
      style: "currency",
      currency: c.currency,
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    return `${c.symbol}${Math.round(amount).toLocaleString()}`;
  }
}

/** The salary line for a job card, or null when there is nothing to show. */
export function formatSalary(job: Job): string | null {
  if (job.salaryBasis === "none") return null;
  const { salaryMin: min, salaryMax: max, country: code } = job;
  if (min !== null && max !== null && min !== max) {
    return `${formatMoney(min, code)} – ${formatMoney(max, code)}`;
  }
  const single = min ?? max;
  return single === null ? null : formatMoney(single, code);
}

export function formatPosted(iso: string | null): string | null {
  if (!iso) return null;
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return null;
  const days = Math.floor((Date.now() - then.getTime()) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 30) return `${days} days ago`;
  const months = Math.floor(days / 30);
  return months === 1 ? "a month ago" : `${months} months ago`;
}

/** "43 jobs" / "1 job" — used all over the summary lines. */
export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString()} ${count === 1 ? one : many}`;
}
