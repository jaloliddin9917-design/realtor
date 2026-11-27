import type { PublicQuery } from "@/entities/site";

/** The home page's query string for `q` with `patch` applied; any change but paging itself
 * starts again from page 1. Defaults (rent, page 1) stay out of the address. */
export function homeQuery(q: PublicQuery, patch: Partial<PublicQuery>): Record<string, string> {
  const next: PublicQuery = { ...q, page: undefined, ...patch };
  const out: Record<string, string> = {};
  if (next.deal === "sale") out.deal = "sale";
  if (next.property_type) out.type = next.property_type;
  if (next.district) out.district = next.district;
  if (next.price_min) out.price_min = String(next.price_min);
  if (next.price_max) out.price_max = String(next.price_max);
  if (next.page && next.page > 1) out.page = String(next.page);
  return out;
}
