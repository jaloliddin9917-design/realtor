import { useTranslation } from "react-i18next";
import { formatLand, type PropertyDetail } from "@/entities/property";
import { bathroomTypeKey, buildingTypeKey, dealKey, marketKey, propertyTypeKey, renovationKey, subtypeKey } from "@/shared/i18n";

/** `attributes` is a loose `{[key: string]: unknown}` bag — narrow the one field we read. */
function bathroomTypeOf(listing: PropertyDetail["listings"][number] | undefined): string | null {
  const value = listing?.attributes?.["bathroom_type"];
  return typeof value === "string" ? value : null;
}

/**
 * The OLX-style characteristics grid. The segment (Bitim, Toifa with the kinds) is always known;
 * every other cell — Комнаты/Этаж/Площадь/Участок/Тип дома/Ремонт/Год/Мебель/Санузел — is
 * omitted when its value is null, and a house shows its storeys instead of a floor.
 */
export function SpecGrid({ detail }: { detail: PropertyDetail }) {
  const { t, i18n } = useTranslation();
  const bathroomType = bathroomTypeOf(detail.listings[0]);
  const kinds = detail.subtypes.filter((s) => s !== "other").map((s) => t(subtypeKey(s)));

  const cells: { key: string; label: string; value: string }[] = [
    { key: "deal", label: t("property.spec.deal"), value: t(dealKey(detail.deal_type)) },
    { key: "type", label: t("property.spec.type"), value: [t(propertyTypeKey(detail.property_type)), ...kinds].join(" · ") },
  ];
  if (detail.rooms != null) cells.push({ key: "rooms", label: t("property.attrs.rooms"), value: t("properties.rooms", { count: detail.rooms }) });
  if (detail.property_type === "house") {
    if (detail.total_floors != null) cells.push({ key: "floors", label: t("property.spec.floors"), value: String(detail.total_floors) });
  } else if (detail.floor != null && detail.total_floors != null) {
    cells.push({ key: "floor", label: t("property.attrs.floor"), value: `${detail.floor}/${detail.total_floors}` });
  }
  if (detail.area_sqm != null) cells.push({ key: "area", label: t("property.attrs.area"), value: t("properties.area", { area: Math.round(detail.area_sqm) }) });
  if (detail.land_area_sotix != null) cells.push({ key: "land", label: t("property.spec.land"), value: t("properties.land", { value: formatLand(detail.land_area_sotix, i18n.language) }) });
  if (detail.market != null && detail.market !== "other") cells.push({ key: "market", label: t("property.spec.market"), value: t(marketKey(detail.market)) });
  if (detail.building_type != null) cells.push({ key: "buildingType", label: t("property.spec.buildingType"), value: t(buildingTypeKey(detail.building_type)) });
  if (detail.renovation != null) cells.push({ key: "renovation", label: t("property.spec.renovation"), value: t(renovationKey(detail.renovation)) });
  if (detail.year_built != null) cells.push({ key: "yearBuilt", label: t("property.spec.yearBuilt"), value: String(detail.year_built) });
  if (detail.is_furnished != null) cells.push({ key: "furnished", label: t("property.spec.furnished"), value: t(detail.is_furnished ? "property.yes" : "property.no") });
  if (bathroomType != null) cells.push({ key: "bathroom", label: t("property.spec.bathroom"), value: t(bathroomTypeKey(bathroomType)) });

  return (
    <div className="flex flex-col gap-2.5 rounded-card border border-line bg-surface p-3.5">
      <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{t("property.specs")}</span>
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line-soft bg-line-soft">
        {cells.map((c) => (
          <div key={c.key} className="flex flex-col gap-0.5 bg-surface p-3">
            <span className="text-[11px] text-muted-foreground">{c.label}</span>
            <span className="num text-sm font-semibold">{c.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
