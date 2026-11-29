import { Link } from "atomic-router-react";
import { useUnit } from "effector-react";
import { Camera, ImageOff } from "lucide-react";
import { useTranslation } from "react-i18next";
import { $meta } from "@/entities/meta";
import { OwnerBadge, pricePerSqm, PropertyTitle, StatusPill, type PropertyRow } from "@/entities/property";
import { kindKey, propertyTypeKey } from "@/shared/i18n";
import { cn, formatDate, formatMoney, formatUsdFromMinor } from "@/shared/lib";
import { routes } from "@/shared/router";

/** Small bold status-style pill — mirrors `StatusPill`'s own recipe (that component only
 * accepts a `PropertyStatus`, so the recheck/removed flags here get a local copy). */
const pill = (className: string) => cn("inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-bold leading-none", className);

/**
 * The OLX-style card grid — photo-top cards from `sm:` up, a compact photo-left row on phones
 * (~4–5 per screen); the sole rendering of the properties list now, at every width
 * (see `pages/properties`; `PropertyTable`'s dense columns are retired). `className` lets a
 * caller override the responsive column count — used by the map view's narrower cards column,
 * which stays single-column regardless of viewport width. `showType` names each card's type on
 * its photo — for the mixed "Hammasi" list. With `onToggle`, each card gets a tick box (outside
 * its link, over the photo's corner) for putting several properties in the call queue at once —
 * not on one gone from its source, which the queue skips.
 */
export function PropertyCardList({ rows, className, showType = false, selected = [], onToggle }: {
  rows: PropertyRow[];
  className?: string;
  showType?: boolean;
  selected?: string[];
  onToggle?: (id: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const fx = useUnit($meta)?.fx ?? null;
  return (
    <div className={cn("grid gap-4", className ?? "grid-cols-1 sm:grid-cols-2 xl:grid-cols-3")}>
      {rows.map((row) => {
        const source = row.source_kinds[0];
        const approxUzs = fx && row.price_usd_min_minor !== null
          ? t("call.approxSum", { amount: formatMoney(row.price_usd_min_minor * Number(fx.usd_uzs), "UZS", i18n.language) })
          : null;
        const perSqm = pricePerSqm(row, row.price_usd_min_minor, t);
        return (
          <div key={row.id} className="relative">
          {onToggle && !row.source_removed && (
            // phones: the compact row's free bottom-right corner (its top-right holds the title);
            // from sm: the photo's top-right corner
            <label className="absolute bottom-2 right-2 z-10 flex size-9 cursor-pointer items-center justify-center rounded-full border border-line bg-surface/90 shadow-sm sm:bottom-auto sm:top-2">
              <input type="checkbox" checked={selected.includes(row.id)} onChange={() => onToggle(row.id)} aria-label={t("queue.select")} className="size-[18px] accent-primary" />
            </label>
          )}
          <Link
            to={routes.property}
            params={{ id: row.id }}
            className="flex flex-row gap-3 overflow-hidden rounded-card border border-line bg-surface p-2 text-ink transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-lg sm:flex-col sm:gap-0 sm:p-0"
          >
            <div className="relative h-24 w-28 shrink-0 overflow-hidden rounded-lg bg-surface-soft sm:aspect-[4/3] sm:h-auto sm:w-full sm:rounded-none">
              {row.photo_url
                ? <img src={row.photo_url} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />
                : <div className="absolute inset-0 flex items-center justify-center text-muted-foreground"><ImageOff className="size-8" aria-hidden="true" /></div>}
              {/* purely decorative legibility gradient for the overlaid chips below */}
              <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/15 via-transparent to-black/15" />
              {showType && <span className="absolute left-2 top-2 rounded bg-surface/90 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-ink">{t(propertyTypeKey(row.property_type))}</span>}
              {source && <span className="absolute bottom-2 left-2 rounded bg-surface/90 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-ink">{t(kindKey(source))}</span>}
              {/* decorative "has a photo" affordance — real photo *counts* aren't in PropertyRow, so
                  this is presence-only, unlike the mockup's fake per-card number */}
              {row.photo_url && <span aria-hidden="true" className="absolute bottom-2 right-2 rounded-full bg-ink/70 p-1.5 text-white"><Camera className="size-3.5" /></span>}
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-1 sm:gap-1.5 sm:p-3">
              <div className="flex flex-wrap items-baseline gap-x-1.5">
                <span className="num text-lg font-extrabold tracking-tight text-price sm:text-xl">{formatUsdFromMinor(row.price_usd_min_minor)}</span>
                {row.deal_type === "sale"
                  ? perSqm && <span className="num text-xs font-semibold text-muted-foreground">{perSqm}</span>
                  : <span className="text-xs font-semibold text-muted-foreground">{t("property.perMonth")}</span>}
                {approxUzs && <span className="num ml-auto hidden text-xs font-medium text-muted-foreground sm:inline">{approxUzs}</span>}
              </div>
              <PropertyTitle row={row} />
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                {/* district is already the PropertyTitle heading above; only show this line's
                    location half when there is a *more specific* label, rather than repeating it */}
                {row.location_label ? <span className="min-w-0 truncate">{row.location_label}</span> : <span />}
                <span className="num flex-none">{formatDate(row.last_seen_at, i18n.language, "datetime")}</span>
              </div>
              <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-1">
                <StatusPill status={row.status} deal={row.deal_type} />
                {row.queued_at && <span className={pill("bg-accent text-accent-foreground")}>{t("queue.inQueue")}</span>}
                {row.needs_recheck && <span className={pill("bg-bg text-muted-foreground")}>{t("properties.needsRecheck")}</span>}
                {row.source_removed && <span className={pill("bg-status-new-bg text-status-new")}>{t("properties.removedBadge")}</span>}
              </div>
              <OwnerBadge owner={row.probable_owner} />
            </div>
          </Link>
          </div>
        );
      })}
    </div>
  );
}
