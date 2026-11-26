import uz from "./uz.json";

/**
 * Keys for enumerated API values — one place, so the i18n check and the UI agree.
 * A property status is in the words of its deal: a rental is Faol/Nofaol, a sale Sotuvda/Sotilgan.
 */
export const statusKey = (s: string, deal: string = "rent") => (deal === "sale" ? `statusSale.${s}` : `status.${s}`);
export const kindKey = (k: string) => `kind.${k}`;
export const classificationKey = (c: string) => `classification.${c}`;
export const districtKey = (d: string) => `district.${d}`;
export const buildingTypeKey = (v: string) => `buildingType.${v}`;
export const renovationKey = (v: string) => `renovation.${v}`;
export const bathroomTypeKey = (v: string) => `bathroomType.${v}`;
export const actorKey = (a: string) => `actor.${a}`;
export const sourceStatusKey = (s: string) => `sources.status.${s}`;
export const dealKey = (d: string) => `deal.${d}`;
export const propertyTypeKey = (p: string) => `propertyType.${p}`;
export const subtypeKey = (s: string) => `subtype.${s}`;
export const marketKey = (m: string) => `market.${m}`;
/** The results count in the words of the selected type ("12 ta uy"); "" or "all" is every type. */
export const countKey = (type: string) => (type && type !== "all" ? `properties.countBy.${type}` : "properties.count");

function hasKey(path: string): boolean {
  let node: unknown = uz;
  for (const part of path.split(".")) {
    if (!node || typeof node !== "object" || !(part in node)) return false;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === "string";
}

/** `errors.<code>` when the catalogue knows the code, else `errors.unknown`. */
export function problemKey(code: string): string {
  const key = `errors.${code}`;
  return hasKey(key) ? key : "errors.unknown";
}
