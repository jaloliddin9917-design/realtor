import { useUnit } from "effector-react";
import { Building2, House, LayoutGrid, Store, type LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { $segments, type PropertyType } from "@/entities/property";
import { dealKey, propertyTypeKey } from "@/shared/i18n";
import { cn } from "@/shared/lib";
import { $deal, $type, dealChanged, typeChanged } from "../model";

const TYPES: { key: PropertyType | "all"; icon: LucideIcon }[] = [
  { key: "all", icon: LayoutGrid },
  { key: "apartment", icon: Building2 },
  { key: "house", icon: House },
  { key: "commercial", icon: Store },
];

/** "13 028" — the thin-space grouping the rest of the app's numbers use. */
const formatCount = (n: number) => n.toLocaleString("en-US").replace(/,/g, " ");

/** Ijara | Sotuv — the top of the filter rail. */
export function DealSwitch({ className }: { className?: string } = {}) {
  const { t } = useTranslation();
  const [deal, onDeal] = useUnit([$deal, dealChanged]);
  const current = deal === "sale" ? "sale" : "rent";
  return (
    <div role="group" aria-label={t("properties.filters.deal")} className={cn("grid grid-cols-2 gap-1 rounded-xl border border-line bg-surface-soft p-1", className)}>
      {(["rent", "sale"] as const).map((d) => (
        <button
          key={d}
          type="button"
          aria-pressed={current === d}
          onClick={() => onDeal(d)}
          className={cn("h-11 rounded-lg text-sm lg:h-9", current === d ? "bg-primary font-bold text-white" : "font-semibold text-muted-foreground hover:bg-accent/50")}
        >
          {t(dealKey(d))}
        </button>
      ))}
    </div>
  );
}

/** Hammasi / Kvartira / Uy / Tijorat as a 2 × 2 grid of tiles, each with how many properties it
 * has under the other filters — half the height of one row per type. */
export function TypeList({ className }: { className?: string } = {}) {
  const { t } = useTranslation();
  const [type, segments, onType] = useUnit([$type, $segments, typeChanged]);
  const count = (key: PropertyType | "all") =>
    key === "all" ? segments.reduce((n, s) => n + s.count, 0) : segments.find((s) => s.property_type === key)?.count ?? 0;
  const current = type || "all";
  return (
    <div role="group" aria-label={t("properties.filters.type")} className={cn("grid grid-cols-2 gap-1.5", className)}>
      {TYPES.map(({ key, icon: Icon }) => {
        const on = current === key;
        const n = count(key);
        return (
          <button
            key={key}
            type="button"
            aria-pressed={on}
            onClick={() => onType(key)}
            className={cn(
              "flex min-w-0 flex-col items-start gap-0.5 rounded-lg border px-2.5 py-1.5 text-left",
              on ? "border-primary bg-accent text-accent-foreground" : "border-line bg-surface hover:bg-surface-soft",
            )}
          >
            <span className={cn("flex min-w-0 items-center gap-1.5 text-[13px]", on ? "font-bold" : "font-semibold")}>
              <Icon className={cn("size-3.5 flex-none", on ? "text-primary" : "text-muted-foreground")} aria-hidden="true" />
              <span className="truncate">{t(propertyTypeKey(key))}</span>
            </span>
            <span className={cn("num pl-5 text-xs text-muted-foreground", n === 0 && "opacity-70")}>{formatCount(n)}</span>
          </button>
        );
      })}
    </div>
  );
}
