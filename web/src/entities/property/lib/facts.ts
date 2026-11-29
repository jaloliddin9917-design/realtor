import type { TFunction } from "i18next";
import { marketKey, subtypeKey } from "@/shared/i18n";
import { formatUsdFromMinor } from "@/shared/lib";
import type { DealType, PropertyType } from "../api";

/**
 * A property's segment and type-specific facts in the API's own (snake_case) shape — what a
 * `PropertyRow`, a `Pin`, a queue item or a duplicates side is mapped into before display.
 */
export interface PropertyFacts {
  property_type: PropertyType;
  deal_type: DealType;
  rooms: number | null;
  floor: number | null;
  total_floors: number | null;
  area_sqm: number | null;
  land_area_sotix: number | null;
  subtypes: string[];
  market: string | null;
}

const LOCALES: Record<string, string> = { uz: "uz-Latn-UZ", ru: "ru-RU", zh: "zh-CN" };

/** A plot in sotix — at most two decimals, with the locale's decimal mark ("4,5"). */
export function formatLand(sotix: number, lang: string): string {
  return new Intl.NumberFormat(LOCALES[lang] ?? "uz-Latn-UZ", { maximumFractionDigits: 2 }).format(sotix);
}

/**
 * The facts line under the district, per type (spec 2026-10-18-listing-types): apartment
 * `2-xonali · 4/9 qavat · 60 m²` (+ `yangi bino`/`ikkilamchi` on a sale), house
 * `6-xonali hovli · 180 m² · 2 sotix · 2 qavatli`, commercial `Ofis · 74 m² · 8/10 qavat`.
 * Missing values drop out; callers join the parts with " · ".
 */
export function propertyFacts(p: PropertyFacts, t: TFunction, lang: string): string[] {
  const rooms = p.rooms != null ? t("properties.rooms", { count: p.rooms }) : null;
  const area = p.area_sqm != null ? t("properties.area", { area: Math.round(p.area_sqm) }) : null;
  const floor = p.floor != null && p.total_floors != null
    ? t("properties.floor", { floor: p.floor, total: p.total_floors })
    : p.floor != null ? t("properties.floorOnly", { floor: p.floor }) : null;
  let parts: (string | null)[];
  if (p.property_type === "house") {
    const kind = p.subtypes[0] ? t(subtypeKey(p.subtypes[0])) : null;
    parts = [
      rooms && kind ? `${rooms} ${kind.toLocaleLowerCase()}` : rooms ?? kind,
      area,
      p.land_area_sotix != null ? t("properties.land", { value: formatLand(p.land_area_sotix, lang) }) : null,
      p.total_floors != null ? t("properties.floors", { count: p.total_floors }) : null,
    ];
  } else if (p.property_type === "commercial") {
    const kind = p.subtypes.find((s) => s !== "other");
    parts = [kind ? t(subtypeKey(kind)) : null, area, floor];
  } else {
    const market = p.deal_type === "sale" && p.market && p.market !== "other" ? t(marketKey(p.market)).toLocaleLowerCase() : null;
    // a room in a flat (Rentli's "room" listings): say so before the flat's own facts
    const room = p.subtypes.includes("room") ? t(subtypeKey("room")) : null;
    parts = [room, rooms, floor, area, market];
  }
  return parts.filter((x): x is string => x != null);
}

/**
 * "$2 203/m²" — a sale's price per square metre (apartments and commercial; a house's price is
 * mostly its land), or null when it is not a sale or a number is missing.
 */
export function pricePerSqm(
  p: Pick<PropertyFacts, "property_type" | "deal_type" | "area_sqm">,
  priceUsdMinor: number | null,
  t: TFunction,
): string | null {
  if (p.deal_type !== "sale" || p.property_type === "house" || !p.area_sqm || priceUsdMinor == null) return null;
  return t("properties.perSqm", { price: formatUsdFromMinor(Math.round(priceUsdMinor / p.area_sqm)) });
}
