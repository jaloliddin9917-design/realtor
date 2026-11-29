import { Link } from "atomic-router-react";
import { useUnit } from "effector-react";
import { ExternalLink, Phone } from "lucide-react";
import { useTranslation } from "react-i18next";
import { $meta } from "@/entities/meta";
import { pricePerSqm, type PropertyDetail } from "@/entities/property";
import type { OwnerClassification } from "@/entities/queue";
import { classificationKey } from "@/shared/i18n";
import { cn, formatMoney, formatPhone, formatUsdFromMinor } from "@/shared/lib";
import { routes } from "@/shared/router";
import { Button, buttonVariants } from "@/shared/ui/button";
import { resolvePhone, sourceUrl } from "@/widgets/property-header";

const CLASSIFICATION_STYLES: Record<OwnerClassification, string> = {
  owner: "bg-owner-bg text-owner",
  agent: "bg-agent-bg text-agent",
  unknown: "bg-status-new-bg text-status-new",
};

/** Price and whom to call: the owner's number (tap to call), else the ad at its source — OLX
 * hides most numbers from the crawler, the agent sees it there — and the way to the property's
 * full page. Local to pages/call. */
export function CallContact({ detail, className }: { detail: PropertyDetail; className?: string }) {
  const { t, i18n } = useTranslation();
  const fx = useUnit($meta)?.fx ?? null;
  const phone = resolvePhone(detail);
  const url = sourceUrl(detail);
  const price = detail.price_usd_min_minor;
  const perSqm = pricePerSqm(detail, price, t);
  const classification = (detail.probable_owner?.classification ?? "unknown") as OwnerClassification;

  return (
    <div className={cn("flex flex-col gap-3 rounded-card border border-line bg-surface p-4 shadow-sm", className)}>
      <div className="flex flex-col gap-0.5">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="num text-[26px] font-extrabold tracking-tight text-price">{formatUsdFromMinor(price)}</span>
          {detail.deal_type === "sale"
            ? perSqm && <span className="num text-sm font-semibold text-muted-foreground">{perSqm}</span>
            : <span className="text-sm font-semibold text-muted-foreground">{t("call.perMonth")}</span>}
        </div>
        {fx && price != null && (
          <span className="num text-sm text-muted-foreground">{t("call.approxSum", { amount: formatMoney(price * Number(fx.usd_uzs), "UZS", i18n.language) })}</span>
        )}
      </div>

      <div className="flex items-center gap-2 border-t border-line-soft pt-3">
        <span className="text-xs font-semibold text-muted-foreground">{t("property.owner")}</span>
        <span className={cn("ml-auto inline-flex h-5 items-center rounded-full px-2 text-xs font-semibold", CLASSIFICATION_STYLES[classification])}>
          {t(classificationKey(classification))}
        </span>
      </div>

      {phone ? (
        <Button asChild size="lg">
          <a href={`tel:${phone}`}><Phone className="size-4" aria-hidden="true" /><span className="num">{formatPhone(phone)}</span></a>
        </Button>
      ) : url ? (
        <Button asChild size="lg">
          <a href={url} target="_blank" rel="noopener noreferrer"><ExternalLink className="size-4" aria-hidden="true" />{t("property.openSource")}</a>
        </Button>
      ) : (
        <p className="text-sm text-muted-foreground">{t("property.noPhone")}</p>
      )}
      {/* with a number in hand the ad is still worth a look */}
      {phone && url && (
        <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 self-start text-sm font-semibold text-primary">
          <ExternalLink className="size-3.5" aria-hidden="true" />{t("property.openSource")}
        </a>
      )}

      <Link to={routes.property} params={{ id: detail.id }} className={cn(buttonVariants({ variant: "outline" }), "h-10")}>{t("call.openProperty")}</Link>
    </div>
  );
}
