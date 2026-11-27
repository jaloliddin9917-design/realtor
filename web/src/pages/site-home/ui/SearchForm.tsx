import { useUnit } from "effector-react";
import { Search } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { PublicDeal, PublicQuery, PublicType } from "@/entities/site";
import { dealKey, districtKey, propertyTypeKey } from "@/shared/i18n";
import { cn } from "@/shared/lib";
import { routes } from "@/shared/router";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { homeQuery } from "../lib";

/** Tashkent's districts, the keys the API files listings under. */
export const DISTRICTS = ["bektemir", "chilonzor", "mirobod", "mirzo_ulugbek", "olmazor", "sergeli", "shayxontohur", "uchtepa", "yakkasaroy", "yangihayot", "yashnobod", "yunusobod"] as const;
const TYPES: PublicType[] = ["apartment", "house", "commercial"];
const select = "h-12 w-full rounded-[10px] border border-line bg-surface px-3 text-[15px] text-ink";
const label = "flex min-w-0 flex-col gap-1.5 text-[13px] font-semibold text-muted-foreground";
const toNumber = (v: string) => (/^\d+$/.test(v.trim()) && Number(v) > 0 ? Number(v) : undefined);

/** The hero search. Ijara/Sotuv applies at once; the other fields apply on Qidirish. */
export function SearchForm({ q }: { q: PublicQuery }) {
  const { t } = useTranslation();
  const navigate = useUnit(routes.home.navigate);
  const [type, setType] = useState<string>(q.property_type ?? "all");
  const [district, setDistrict] = useState<string>(q.district ?? "all");
  const [min, setMin] = useState(q.price_min ? String(q.price_min) : "");
  const [max, setMax] = useState(q.price_max ? String(q.price_max) : "");
  // follow the address when it changes elsewhere (the type chips, the back button)
  useEffect(() => {
    setType(q.property_type ?? "all");
    setDistrict(q.district ?? "all");
    setMin(q.price_min ? String(q.price_min) : "");
    setMax(q.price_max ? String(q.price_max) : "");
  }, [q.property_type, q.district, q.price_min, q.price_max]);

  const go = (patch: Partial<PublicQuery>) => navigate({ params: {}, query: homeQuery(q, patch) });
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    go({
      property_type: type === "all" ? undefined : (type as PublicType),
      district: district === "all" ? undefined : district,
      price_min: toNumber(min),
      price_max: toNumber(max),
    });
    document.getElementById("listings")?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  };

  return (
    <form role="search" onSubmit={onSubmit} aria-label={t("site.search.label")} className="flex flex-wrap items-end gap-3 rounded-2xl border border-line bg-surface p-4 shadow-[0_16px_40px_-28px_rgba(16,40,36,0.45)]">
      <div role="group" aria-label={t("properties.filters.deal")} className="grid w-full grid-cols-2 gap-1 rounded-xl bg-surface-soft p-1 sm:w-56">
        {(["rent", "sale"] as PublicDeal[]).map((d) => (
          <button key={d} type="button" aria-pressed={q.deal === d} onClick={() => go({ deal: d })} className={cn("h-11 rounded-[9px] text-[15px] font-semibold", q.deal === d ? "bg-primary text-white" : "text-muted-foreground hover:bg-accent/60")}>
            {t(dealKey(d))}
          </button>
        ))}
      </div>
      <label className={cn(label, "flex-[1_1_150px]")}>
        {t("site.search.type")}
        <select value={type} onChange={(e) => setType(e.target.value)} className={select}>
          <option value="all">{t(propertyTypeKey("all"))}</option>
          {TYPES.map((k) => <option key={k} value={k}>{t(propertyTypeKey(k))}</option>)}
        </select>
      </label>
      <label className={cn(label, "flex-[1_1_170px]")}>
        {t("site.search.district")}
        <select value={district} onChange={(e) => setDistrict(e.target.value)} className={select}>
          <option value="all">{t("site.search.allDistricts")}</option>
          {DISTRICTS.map((d) => <option key={d} value={d}>{t(districtKey(d))}</option>)}
        </select>
      </label>
      <div className="flex min-w-0 flex-[1_1_210px] flex-col gap-1.5">
        <span className="text-[13px] font-semibold text-muted-foreground">{t("site.search.price")}</span>
        <div className="flex gap-2">
          <Input inputMode="numeric" value={min} onChange={(e) => setMin(e.target.value)} placeholder={t("site.search.from")} aria-label={`${t("site.search.price")} ${t("site.search.from")}`} className="h-12 text-[15px]" />
          <Input inputMode="numeric" value={max} onChange={(e) => setMax(e.target.value)} placeholder={t("site.search.to")} aria-label={`${t("site.search.price")} ${t("site.search.to")}`} className="h-12 text-[15px]" />
        </div>
      </div>
      <Button type="submit" size="lg" className="h-12 flex-none px-6 text-[15px]"><Search className="size-4" aria-hidden="true" />{t("site.search.submit")}</Button>
    </form>
  );
}
