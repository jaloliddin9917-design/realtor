import { useTranslation } from "react-i18next";
import { districtKey } from "@/shared/i18n";
import type { PropertyRow } from "../api";
import { propertyFacts } from "../lib/facts";

type TitleRow = Pick<PropertyRow, "district" | "rooms" | "floor" | "total_floors" | "area_sqm" | "property_type" | "deal_type" | "land_area_sotix" | "subtypes" | "market">;

export function PropertyTitle({ row }: { row: TitleRow }) {
  const { t, i18n } = useTranslation();
  return (
    <div>
      <div className="font-semibold">{row.district ? t(districtKey(row.district)) : "—"}</div>
      <div className="text-xs text-muted-foreground">{propertyFacts(row, t, i18n.language).join(" · ")}</div>
    </div>
  );
}
