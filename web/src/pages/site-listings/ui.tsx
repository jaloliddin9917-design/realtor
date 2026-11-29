import { Link } from "atomic-router-react";
import { useUnit } from "effector-react";
import { ExternalLink, ImageOff, Pencil, Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { SitePublication } from "@/entities/publication";
import { NEW_ID } from "@/features/publication/manual-edit";
import { dealKey, districtKey, propertyTypeKey } from "@/shared/i18n";
import { cn, formatDate, formatUsdFromMinor } from "@/shared/lib";
import { routes } from "@/shared/router";
import { buttonVariants } from "@/shared/ui/button";
import { PhotoFrame } from "@/shared/ui/photo-frame";
import { Skeleton } from "@/shared/ui/skeleton";
import { AppLayout } from "@/widgets/app-layout";
import { $pending, $rows, $tab, tabChanged, type ListingsTab } from "./model";

const TABS: ListingsTab[] = ["all", "published", "draft", "unpublished"];
const action = cn(buttonVariants({ variant: "outline", size: "sm" }), "h-9");

function StatusBadge({ row }: { row: SitePublication }) {
  const { t } = useTranslation();
  if (row.visible) return <span className="rounded-full bg-status-active-bg px-2.5 py-0.5 text-[13px] font-bold text-status-active">{t("publish.status.published")}</span>;
  if (row.hidden_reason) return <span className="rounded-full bg-warn-bg px-2.5 py-0.5 text-[13px] font-bold text-warn">{t(`siteListings.hidden.${row.hidden_reason}`)}</span>;
  return <span className="rounded-full bg-status-new-bg px-2.5 py-0.5 text-[13px] font-bold text-status-new">{t(`publish.status.${row.status}`)}</span>;
}

function ListingRow({ row }: { row: SitePublication }) {
  const { t, i18n } = useTranslation();
  const facts = [t(dealKey(row.deal_type)), t(propertyTypeKey(row.property_type)), row.district ? t(districtKey(row.district)) : null].filter(Boolean).join(" · ");
  return (
    <article className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-card border border-line bg-surface p-3 lg:p-4">
      <div className="relative h-[72px] w-24 flex-none overflow-hidden rounded-lg bg-surface-soft">
        {row.cover_url
          ? <PhotoFrame src={row.cover_url} alt="" loading="lazy" layout={row.cover_layout} className="absolute inset-0" />
          : <div className="absolute inset-0 flex items-center justify-center text-muted-foreground"><ImageOff className="size-6" aria-hidden="true" /></div>}
      </div>
      <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn("rounded-md px-2 py-0.5 text-xs font-bold", row.kind === "manual" ? "bg-agent-bg text-agent" : "bg-accent text-accent-foreground")}>{t(`siteListings.source.${row.kind}`)}</span>
          <StatusBadge row={row} />
        </div>
        <b className="truncate text-[15px]">{row.title || t("siteListings.untitled")}</b>
        <span className="text-sm text-muted-foreground">{facts}</span>
      </div>
      <div className="flex min-w-[140px] flex-col gap-0.5 text-sm">
        <b className="num text-base">{row.price_usd_minor != null ? formatUsdFromMinor(row.price_usd_minor) : "—"}</b>
        {!row.show_price && <span className="text-[13px] text-muted-foreground">{t("siteListings.hiddenPrice")}</span>}
        <span className="text-[13px] text-muted-foreground">{t("siteListings.requests", { count: row.request_count })}</span>
      </div>
      <div className="flex min-w-[150px] flex-col gap-0.5 text-[13px] text-muted-foreground">
        {row.contact_name && <span>{t("siteListings.contact", { name: row.contact_name })}</span>}
        <span>{t("siteListings.updated", { date: formatDate(row.updated_at, i18n.language) })}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {row.kind === "manual"
          ? <Link to={routes.manualListing} params={{ id: row.id }} className={action}><Pencil className="size-4" aria-hidden="true" />{t("siteListings.edit")}</Link>
          : row.property_id && <Link to={routes.publish} params={{ id: row.property_id }} className={action}><Pencil className="size-4" aria-hidden="true" />{t("siteListings.edit")}</Link>}
        {row.visible && row.slug && <Link to={routes.siteListing} params={{ slug: row.slug }} target="_blank" className={action}><ExternalLink className="size-4" aria-hidden="true" />{t("siteListings.open")}</Link>}
      </div>
    </article>
  );
}

/** `/site/listings` — everything on the agency site, and "+ Qo'lda e'lon" for a listing found
 * on another site. */
export function SiteListingsPage() {
  const { t } = useTranslation();
  const [rows, pending, tab, onTab] = useUnit([$rows, $pending, $tab, tabChanged]);
  return (
    <AppLayout title={t("siteListings.title")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="m-0 max-w-[640px] text-sm text-muted-foreground">{t("siteListings.subtitle")}</p>
        {/* only a blank editor: the draft is made on its first photo, save or publish */}
        <Link to={routes.manualListing} params={{ id: NEW_ID }} className={buttonVariants()}><Plus className="size-4" aria-hidden="true" />{t("siteListings.new")}</Link>
      </div>
      <div role="tablist" aria-label={t("siteListings.title")} className="flex flex-wrap gap-1 border-b border-line">
        {TABS.map((key) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => onTab(key)} className={cn("h-10 border-b-2 px-3 text-sm font-semibold", tab === key ? "border-primary text-accent-foreground" : "border-transparent text-muted-foreground hover:text-ink")}>
            {t(`siteListings.tabs.${key}`)}
          </button>
        ))}
      </div>
      {pending && rows.length === 0
        ? <Skeleton className="h-40 w-full rounded-card" />
        : rows.length === 0
          ? <p className="m-0 rounded-card border border-dashed border-line p-6 text-center text-sm text-muted-foreground">{t("siteListings.empty")}</p>
          : <div className="flex flex-col gap-2.5">{rows.map((row) => <ListingRow key={row.id} row={row} />)}</div>}
    </AppLayout>
  );
}
