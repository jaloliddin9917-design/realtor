import { Link } from "atomic-router-react";
import { useUnit } from "effector-react";
import { Check, Phone, Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { relativeLabel } from "@/entities/queue";
import { $newRequests, $requests, $requestsPending, $tab, calledFx, tabChanged, takeFx, type RequestTab, type SiteRequest } from "@/entities/site-request";
import { cn, formatPhone, formatUsdFromMinor } from "@/shared/lib";
import { routes } from "@/shared/router";
import { Button } from "@/shared/ui/button";
import { Skeleton } from "@/shared/ui/skeleton";
import { AppLayout } from "@/widgets/app-layout";

const TABS: RequestTab[] = ["new", "called", "all"];

function RequestRow({ req }: { req: SiteRequest }) {
  const { t, i18n } = useTranslation();
  const [take, called] = useUnit([takeFx, calledFx]);
  const when = relativeLabel(req.created_at, i18n.language, t);
  return (
    <article className="flex flex-wrap items-center gap-x-5 gap-y-4 rounded-card border border-line bg-surface px-4 py-4 lg:px-5">
      <div className="flex min-w-0 flex-[1_1_220px] items-center gap-3">
        <span className="flex size-11 flex-none items-center justify-center rounded-full bg-accent text-base font-bold text-accent-foreground">{req.name.slice(0, 1).toUpperCase()}</span>
        <div className="flex min-w-0 flex-col">
          <b className="truncate text-base">{req.name}</b>
          <span className="num text-sm">{formatPhone(req.phone)}</span>
          <span className="text-[13px] text-muted-foreground">{t("requests.fromSite", { when })}</span>
        </div>
      </div>
      <div className="flex min-w-0 flex-[2_1_300px] flex-col gap-2">
        {req.listing
          ? (
            <div className="flex items-center gap-3">
              <span className="relative h-12 w-16 flex-none overflow-hidden rounded-lg bg-surface-soft">{req.listing.cover_url && <img src={req.listing.cover_url} alt="" className="absolute inset-0 size-full object-cover" />}</span>
              <div className="flex min-w-0 flex-col">
                {req.listing.slug
                  ? <Link to={routes.siteListing} params={{ slug: req.listing.slug }} target="_blank" className="truncate text-[15px] font-semibold">{req.listing.title}</Link>
                  : <span className="truncate text-[15px] font-semibold">{req.listing.title}</span>}
                {req.listing.price_usd_minor != null && <span className="num text-sm text-muted-foreground">{formatUsdFromMinor(req.listing.price_usd_minor)}{req.listing.deal_type === "rent" ? ` ${t("site.card.perMonth")}` : ""}</span>}
              </div>
            </div>
          )
          : (
            <div className="flex items-center gap-3">
              <span className="flex h-12 w-16 flex-none items-center justify-center rounded-lg bg-surface-soft text-muted-foreground"><Search className="size-5" aria-hidden="true" /></span>
              <div className="flex min-w-0 flex-col"><b className="text-[15px]">{t("requests.general")}</b><span className="text-sm text-muted-foreground">{req.wish || "—"}</span></div>
            </div>
          )}
        {req.message && <q className="text-sm text-ink">{req.message}</q>}
      </div>
      <div className="flex flex-[1_1_260px] flex-wrap items-center justify-end gap-2">
        {req.assigned_name
          ? <span className="text-[13px] text-muted-foreground">{t("requests.realtor", { name: req.assigned_name })}</span>
          : <Button type="button" variant="outline" className="h-10" onClick={() => take(req.id)}>{t("requests.take")}</Button>}
        {req.status === "new"
          ? (
            <>
              <a href={`tel:${req.phone}`} className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-sm font-semibold text-white no-underline hover:bg-primary-dark"><Phone className="size-4" aria-hidden="true" />{t("requests.call")}</a>
              <Button type="button" variant="outline" className="h-10" onClick={() => called(req.id)}>{t("requests.markCalled")}</Button>
            </>
          )
          : (
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-status-active-bg px-2.5 py-1.5 text-[13px] font-bold text-status-active">
              <Check className="size-3.5" strokeWidth={3} aria-hidden="true" />
              {req.called_by_name && req.called_at ? t("requests.calledBy", { name: req.called_by_name, when: relativeLabel(req.called_at, i18n.language, t) }) : t("requests.tabs.called")}
            </span>
          )}
      </div>
    </article>
  );
}

/** `/requests` (mockup board Requests): call-back requests from the public site. */
export function RequestsPage() {
  const { t } = useTranslation();
  const [tab, requests, pending, newCount, onTab] = useUnit([$tab, $requests, $requestsPending, $newRequests, tabChanged]);
  return (
    <AppLayout title={t("requests.title")}>
      <p className="m-0 text-sm text-muted-foreground">{t("requests.subtitle")}</p>
      <div role="group" aria-label={t("requests.title")} className="flex flex-wrap gap-2">
        {TABS.map((k) => (
          <button key={k} type="button" aria-pressed={tab === k} onClick={() => onTab(k)} className={cn("inline-flex h-9 items-center gap-2 rounded-full border px-4 text-sm font-semibold", tab === k ? "border-primary bg-primary text-primary-foreground" : "border-line bg-surface text-muted-foreground hover:bg-surface-soft")}>
            {t(`requests.tabs.${k}`)}
            {k === "new" && newCount > 0 && <span className={cn("num rounded-full px-2 py-0.5 text-[11px]", tab === k ? "bg-primary-foreground/20" : "bg-surface-soft")}>{newCount}</span>}
          </button>
        ))}
      </div>
      {pending && requests.length === 0
        ? <div className="flex flex-col gap-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-24 rounded-card" />)}</div>
        : requests.length === 0
          ? <p className="m-0 p-8 text-center text-muted-foreground">{t("requests.empty")}</p>
          : <div className="flex flex-col gap-3">{requests.map((r) => <RequestRow key={r.id} req={r} />)}</div>}
    </AppLayout>
  );
}
