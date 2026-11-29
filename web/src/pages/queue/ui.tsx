import { Link } from "atomic-router-react";
import { useUnit } from "effector-react";
import { useTranslation } from "react-i18next";
import { $counts, $dealFilter, $items, $queuePending, $scope, $typeFilter, dealFilterChanged, fetchMoreFx, moreRequested, scopeChanged, typeFilterChanged, type QueueDealFilter, type QueueScope, type QueueTypeFilter } from "@/entities/queue";
import { $user } from "@/entities/session";
import { dealKey, propertyTypeKey } from "@/shared/i18n";
import { cn, formatDayHeading } from "@/shared/lib";
import { routes } from "@/shared/router";
import { Button, buttonVariants } from "@/shared/ui/button";
import { Skeleton } from "@/shared/ui/skeleton";
import { AppLayout } from "@/widgets/app-layout";
import { QueueCard } from "./ui/QueueCard";

const TAB_KEYS: Record<QueueScope, string> = { today: "queue.tabs.today", retry: "queue.tabs.retry", all: "queue.tabs.all" };
const DEALS: QueueDealFilter[] = ["all", "rent", "sale"];
const TYPES: QueueTypeFilter[] = ["all", "apartment", "house", "commercial"];

/**
 * The agent's board: a tab and a segment, both applied by the server (the queue holds tens of
 * thousands of items), one page at a time with "Yana ko'rsatish" for the next.
 */
export function QueuePage() {
  const { t, i18n } = useTranslation();
  const [items, counts, scope, deal, type, user, pending, morePending] = useUnit([$items, $counts, $scope, $dealFilter, $typeFilter, $user, $queuePending, fetchMoreFx.pending]);
  const [onScope, onDeal, onType, onMore] = useUnit([scopeChanged, dealFilterChanged, typeFilterChanged, moreRequested]);

  return (
    <AppLayout title={t("nav.queue")}>
      <div className="flex flex-col gap-0.5">
        <h2 className="text-xl font-extrabold tracking-tight">{t("queue.heading")}</h2>
        <p className="text-sm text-muted-foreground">{t("queue.dateAgent", { date: formatDayHeading(new Date(), i18n.language), agent: user?.name ?? "" })}</p>
      </div>

      <div className="flex flex-wrap gap-2" role="tablist">
        {(Object.keys(TAB_KEYS) as QueueScope[]).map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={scope === key}
            aria-label={`${t(TAB_KEYS[key])} · ${counts[key]}`}
            onClick={() => onScope(key)}
            className={cn(
              "inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-full border px-4 text-sm font-semibold transition-colors",
              scope === key ? "border-primary bg-primary text-primary-foreground" : "border-line bg-surface text-muted-foreground hover:bg-surface-soft",
            )}
          >
            {t(TAB_KEYS[key])}
            <span className={cn("num rounded-full px-2 py-0.5 text-[11px]", scope === key ? "bg-primary-foreground/20 text-primary-foreground" : "bg-surface-soft text-muted-foreground")}>{counts[key]}</span>
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div role="group" aria-label={t("properties.filters.deal")} className="grid grid-cols-3 gap-1 rounded-xl border border-line bg-surface p-1 sm:w-80">
          {DEALS.map((d) => (
            <button key={d} type="button" aria-pressed={deal === d} onClick={() => onDeal(d)} className={cn("h-9 rounded-lg text-sm", deal === d ? "bg-accent font-bold text-accent-foreground" : "font-semibold text-muted-foreground")}>
              {t(dealKey(d))}
            </button>
          ))}
        </div>
        <div role="group" aria-label={t("properties.filters.type")} className="flex flex-wrap gap-2">
          {TYPES.map((k) => (
            <button key={k} type="button" aria-pressed={type === k} onClick={() => onType(k)} className={cn("inline-flex h-9 items-center rounded-full border px-3.5 text-sm", type === k ? "border-primary bg-accent font-bold text-accent-foreground" : "border-line bg-surface font-medium")}>
              {t(propertyTypeKey(k))}
            </button>
          ))}
        </div>
      </div>

      {pending && items.length === 0 ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-40 rounded-card" />)}
        </div>
      ) : items.length === 0 ? (
        counts.all === 0
          // nothing is queued at all: the queue is filled by hand, so say where from
          ? (
            <div className="flex flex-col items-center gap-3 p-6 text-center">
              <p className="max-w-md text-muted-foreground">{t("queue.empty")}</p>
              <Link to={routes.properties} className={cn(buttonVariants({ variant: "outline" }), "h-10")}>{t("queue.emptyLink")}</Link>
            </div>
          )
          : <p className="p-6 text-center text-muted-foreground">{t("app.empty")}</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((item) => <QueueCard key={item.id} item={item} />)}
        </div>
      )}

      {items.length > 0 && items.length < counts[scope] && (
        <Button type="button" variant="outline" className="self-center" disabled={morePending} onClick={() => onMore()}>{t("properties.loadMore")}</Button>
      )}
    </AppLayout>
  );
}
