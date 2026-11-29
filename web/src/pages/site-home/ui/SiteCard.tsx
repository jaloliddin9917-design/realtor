import { Link } from "atomic-router-react";
import { Camera, ImageOff, ShieldCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { pricePerSqm, propertyFacts } from "@/entities/property";
import type { PublicCard } from "@/entities/site";
import { dealKey, districtKey } from "@/shared/i18n";
import { cn, formatDate, formatUsdFromMinor } from "@/shared/lib";
import { routes } from "@/shared/router";
import { PhotoFrame } from "@/shared/ui/photo-frame";

/** One published listing: cover, deal, price (or "Narxi kelishiladi"), the realtor's title, the
 * district and facts, and when it was last checked as available. */
export function SiteCard({ card }: { card: PublicCard }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const facts = [card.district ? t(districtKey(card.district)) : null, ...propertyFacts({ ...card, market: null }, t, lang)].filter(Boolean).join(" · ");
  const unit = card.deal_type === "rent" ? t("site.card.perMonth") : pricePerSqm(card, card.price_usd_minor, t);
  const status = t(card.deal_type === "sale" ? "site.card.onSale" : "site.card.vacant");
  return (
    <Link to={routes.siteListing} params={{ slug: card.slug }} className="flex flex-col overflow-hidden rounded-[14px] border border-line bg-surface text-ink no-underline transition-shadow hover:shadow-md">
      <div className="relative aspect-[4/3] bg-surface-soft">
        {card.cover_url
          ? <PhotoFrame src={card.cover_url} alt="" loading="lazy" layout={card.cover_layout} className="absolute inset-0" />
          : <div className="absolute inset-0 flex items-center justify-center text-muted-foreground"><ImageOff className="size-8" aria-hidden="true" /></div>}
        <span className={cn("absolute left-3 top-3 rounded-full px-2.5 py-1 text-[13px] font-bold", card.deal_type === "rent" ? "bg-accent text-accent-foreground" : "bg-agent-bg text-agent")}>{t(dealKey(card.deal_type))}</span>
        {card.photo_count > 0 && (
          <span className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-ink/70 px-2 py-1 text-xs font-semibold text-white">
            <Camera className="size-3.5" aria-hidden="true" />{t("site.card.photos", { count: card.photo_count })}
          </span>
        )}
      </div>
      <div className="flex flex-col gap-1.5 px-4 pb-4 pt-3.5">
        {card.price_usd_minor != null
          ? <div className="flex items-baseline gap-1.5"><b className="num text-[22px] tracking-tight text-price">{formatUsdFromMinor(card.price_usd_minor)}</b>{unit && <span className="num text-sm text-muted-foreground">{unit}</span>}</div>
          : <b className="text-lg text-price">{t("site.card.priceOnRequest")}</b>}
        <div className="text-base font-semibold">{card.title}</div>
        <div className="text-sm text-muted-foreground">{facts}</div>
        {card.checked_at && (
          <span className="mt-1 inline-flex items-center gap-1.5 self-start rounded-md bg-status-active-bg px-2 py-1 text-[13px] font-semibold text-status-active">
            <ShieldCheck className="size-3.5" aria-hidden="true" />{t("site.card.checked", { status, date: formatDate(card.checked_at, lang) })}
          </span>
        )}
      </div>
    </Link>
  );
}
