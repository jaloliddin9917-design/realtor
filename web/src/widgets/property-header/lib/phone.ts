import type { PropertyDetail } from "@/entities/property";
import { phoneOf } from "@/shared/lib";

/** "+998908112437" -> "+998 90 ••• •• 37". Display-only theatre: the API already hands us the
 * real number (there is no partially-redacted wire format) — "reveal" is a click, not a fetch. */
export function maskPhone(identifier: string): string {
  const m = /^\+998(\d{2})(\d{3})(\d{2})(\d{2})$/.exec(identifier);
  return m ? `+998 ${m[1]} ••• •• ${m[4]}` : identifier;
}

/** The number to call: the probable owner's when that contact is a phone, else the first phone
 * among the listings' contacts. Null when there is none — the owner is often only an OLX account
 * (OLX rarely reveals phones to the crawler), whose id must never be dialled. */
export function resolvePhone(detail: PropertyDetail): string | null {
  const owner = detail.probable_owner ? phoneOf(detail.probable_owner) : null;
  return owner ?? detail.listings.flatMap((l) => l.contacts).map(phoneOf).find((p) => p !== null) ?? null;
}

/** The ad at its source (a live listing first) — where an agent can see the number themselves
 * when we have none. */
export function sourceUrl(detail: PropertyDetail): string | null {
  const live = detail.listings.find((l) => l.url && !l.source_removed);
  return (live ?? detail.listings.find((l) => l.url))?.url ?? null;
}
