import { useState } from "react";
import { Link } from "atomic-router-react";
import { useUnit } from "effector-react";
import { AlertTriangle, ExternalLink, Globe, Phone } from "lucide-react";
import { useTranslation } from "react-i18next";
import { $meta } from "@/entities/meta";
import { OwnerBadge, pricePerSqm, StatusPill, type PropertyDetail } from "@/entities/property";
import { StatusButtons } from "@/features/property/set-status";
import { QueueToggle } from "@/features/queue/enqueue";
import { kindKey } from "@/shared/i18n";
import { cn, formatDate, formatMoney, formatPhone, formatUsdFromMinor } from "@/shared/lib";
import { routes } from "@/shared/router";
import { Button, buttonVariants } from "@/shared/ui/button";
import { maskPhone, resolvePhone, sourceUrl } from "../lib/phone";

/** Whole days between an ISO timestamp and now — mirrors dashboard's RecheckCard, computed
 * locally since PropertyDetail carries no precomputed day count for its own last confirmation. */
function daysAgo(iso: string): number {
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));
}

/**
 * The sticky right column: price + status/owner, a probable-owner contact card with a
 * show-phone reveal, the CRM actions (status buttons + a take-and-call primary), a meta list,
 * and — when the property needs it — a recheck prompt pointing back at the queue.
 */
export function PropertySidebar({ detail, className }: { detail: PropertyDetail; className?: string }) {
  const { t, i18n } = useTranslation();
  const meta = useUnit($meta);
  const [revealed, setRevealed] = useState(false);
  const phone = resolvePhone(detail);
  const url = sourceUrl(detail);
  const fx = meta?.fx ?? null;
  const confirmedAt = detail.last_status_event?.created_at ?? detail.last_seen_at;
  const perSqm = pricePerSqm(detail, detail.price_usd_min_minor, t);

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <div className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4 shadow-sm">
        <div className="flex flex-col gap-0.5">
          <div className="flex items-baseline gap-2">
            <span className="num text-[28px] font-extrabold tracking-tight text-price">{formatUsdFromMinor(detail.price_usd_min_minor)}</span>
            {detail.deal_type === "sale"
              ? perSqm && <span className="num text-sm font-semibold text-muted-foreground">{perSqm}</span>
              : <span className="text-sm font-semibold text-muted-foreground">{t("property.perMonth")}</span>}
          </div>
          {fx && detail.price_usd_min_minor != null && (
            <span className="num text-sm text-muted-foreground">
              {t("call.approxSum", { amount: formatMoney(detail.price_usd_min_minor * Number(fx.usd_uzs), "UZS", i18n.language) })}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <StatusPill status={detail.status} deal={detail.deal_type} />
          <OwnerBadge owner={detail.probable_owner} />
        </div>

        <div className="flex items-center gap-3 border-y border-line-soft py-3">
          <div className="flex size-11 flex-none items-center justify-center rounded-full bg-owner-bg text-owner">
            {detail.probable_owner?.display_name?.trim()
              ? <span className="text-base font-extrabold">{detail.probable_owner.display_name.trim()[0]!.toUpperCase()}</span>
              : <Phone className="size-5" />}
          </div>
          <div className="flex min-w-0 flex-col">
            <span className="text-xs font-semibold text-muted-foreground">{t("property.owner")}</span>
            <span className="num truncate font-mono text-base font-extrabold">
              {phone ? (revealed ? formatPhone(phone) : maskPhone(phone)) : t(detail.probable_owner ? "property.noPhone" : "property.noOwner")}
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          {revealed && phone ? (
            <Button asChild size="lg">
              <a href={`tel:${phone}`}><Phone className="size-4" />{t("properties.callNow")}</a>
            </Button>
          ) : !phone && url ? (
            // no number to call (the owner is often only an OLX account): the ad at its source,
            // where the agent sees the number themselves
            <Button asChild size="lg">
              <a href={url} target="_blank" rel="noopener noreferrer"><ExternalLink className="size-4" />{t("property.openSource")}</a>
            </Button>
          ) : (
            <Button type="button" size="lg" disabled={!phone} onClick={() => setRevealed(true)}>
              <Phone className="size-4" />{t("properties.showPhone")}
            </Button>
          )}

          <StatusButtons property={detail} />

          {/* the team's call queue: realtors put a property there by hand */}
          <div className="flex flex-wrap items-center gap-2 border-t border-line-soft pt-3">
            <QueueToggle property={detail} className="flex-1" />
          </div>

          {/* the property's public version on the agency site */}
          <div className="flex flex-wrap items-center gap-2 border-t border-line-soft pt-3">
            <Link to={routes.publish} params={{ id: detail.id }} className={cn(buttonVariants({ variant: "outline" }), "h-10 flex-1")}>
              <Globe className="size-4" aria-hidden="true" />{t("publish.button")}
            </Link>
            {detail.publication?.visible && detail.publication.slug && (
              <Link to={routes.siteListing} params={{ slug: detail.publication.slug }} target="_blank" className="rounded-full bg-status-active-bg px-2.5 py-1 text-xs font-bold text-status-active no-underline">{t("publish.onSite")}</Link>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-1.5 border-t border-line-soft pt-3 text-[13px]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">{t("properties.filters.source")}</span>
            <span className="font-semibold">{detail.source_kinds.map((k) => t(kindKey(k))).join(" · ")}</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">{t("properties.sort.first_seen")}</span>
            <span className="num font-semibold">{formatDate(detail.first_seen_at, i18n.language)}</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">{t("properties.columns.listings")}</span>
            <span className="num font-semibold">{detail.listing_count} · {detail.source_kinds.map((k) => t(kindKey(k))).join(" · ")}</span>
          </div>
        </div>
      </div>

      {detail.needs_recheck && (
        <div className="flex flex-col gap-2.5 rounded-card border border-warn-line bg-warn-bg p-3.5">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 size-[18px] flex-none text-warn" />
            <p className="text-[13px] leading-snug text-warn">
              <b>{t("dashboard.recheck.title")}.</b> {t("dashboard.recheck.confirmedAgo", { days: daysAgo(confirmedAt) })}.
            </p>
          </div>
          <Link to={routes.queue} className={buttonVariants({ variant: "outline", size: "sm" })}>{t("dashboard.recheck.action")}</Link>
        </div>
      )}
    </div>
  );
}
