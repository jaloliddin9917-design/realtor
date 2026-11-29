import { Link } from "atomic-router-react";
import { useUnit } from "effector-react";
import { Check, ExternalLink, ImageOff, Phone, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { propertyFacts } from "@/entities/property";
import { factsOf, formatTime, type OwnerClassification, type QueueItem, type QueueStateKind, relativeLabel, removed } from "@/entities/queue";
import { TakeButton } from "@/features/queue/take";
import { classificationKey, dealKey, districtKey, kindKey, propertyTypeKey } from "@/shared/i18n";
import { cn, formatPhone, formatUsdFromMinor } from "@/shared/lib";
import { routes } from "@/shared/router";
import { Button, buttonVariants } from "@/shared/ui/button";

const STRIPE: Record<QueueStateKind, string> = {
  mine: "bg-status-active", new: "bg-status-new", locked: "bg-warn", retry: "bg-status-inactive",
};
const STATE_CHIP: Record<QueueStateKind, string> = {
  mine: "bg-status-active-bg text-status-active",
  new: "bg-status-new-bg text-status-new",
  locked: "bg-warn-bg text-warn",
  retry: "bg-status-inactive-bg text-status-inactive",
};
const OWNER_CHIP: Record<OwnerClassification, string> = {
  owner: "bg-owner-bg text-owner",
  agent: "bg-agent-bg text-agent",
  unknown: "bg-status-new-bg text-status-new",
};

/** One queue card. A left severity stripe + matching chip encode the state (mine / new /
 * locked / retry) at a glance; "mine" cards get a faint ring. The photo and the title open the
 * property's own page. Local to pages/queue. */
export function QueueCard({ item }: { item: QueueItem }) {
  const { t, i18n } = useTranslation();
  const onRemove = useUnit(removed);
  const lang = i18n.language;
  const { state } = item;

  const stateLabel =
    state.kind === "mine" ? t("queue.state.mine", { until: formatTime(state.until!, lang) })
    : state.kind === "locked" ? t("queue.state.locked", { agent: state.agentName, until: formatTime(state.until!, lang) })
    : state.kind === "retry" ? t("queue.state.retry", { time: relativeLabel(item.lastActivity.at, lang, t), source: t(kindKey(item.source)) })
    : t("queue.state.new", { time: relativeLabel(item.lastActivity.at, lang, t), source: t(kindKey(item.source)) });
  // the ad often names no micro-district: then the district stands alone
  const place = [item.district ? t(districtKey(item.district)) : "", item.subArea].filter(Boolean).join(", ");

  return (
    <div className={cn("relative flex flex-col gap-2.5 overflow-hidden rounded-card border border-line bg-surface p-3.5 pl-4 shadow-sm", state.kind === "mine" && "ring-1 ring-status-active/25")}>
      <span className={cn("absolute inset-y-0 left-0 w-1", STRIPE[state.kind])} aria-hidden />

      <div className="flex items-start gap-2">
        <span className={cn("inline-flex min-h-6 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold leading-tight", STATE_CHIP[state.kind])}>
          {state.kind === "mine" && <Check className="size-3 flex-none" />}{stateLabel}
        </span>
        {/* the queue is filled by hand, so a card can be taken out by hand too — not while
            someone else is working it */}
        {state.kind !== "locked" && (
          <Button type="button" size="icon-sm" variant="ghost" className="-mr-2 -mt-1.5 ml-auto size-10 flex-none text-muted-foreground lg:size-8" aria-label={t("queue.remove")} title={t("queue.remove")} onClick={() => onRemove(item.id)}>
            <X className="size-4" aria-hidden="true" />
          </Button>
        )}
      </div>

      <Link to={routes.property} params={{ id: item.propertyId }} className="group flex gap-3 text-ink no-underline">
        <div className="relative size-20 flex-none overflow-hidden rounded-lg bg-surface-soft">
          {item.photoUrl
            ? <img src={item.photoUrl} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />
            : <div className="absolute inset-0 flex items-center justify-center text-muted-foreground"><ImageOff className="size-6" aria-hidden="true" /></div>}
        </div>
        <div className="flex min-w-0 flex-col gap-0.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{t(propertyTypeKey(item.propertyType))} · {t(dealKey(item.dealType))}</div>
          <div className="truncate font-semibold tracking-tight group-hover:text-primary">{place}</div>
          <div className="text-xs text-muted-foreground">{propertyFacts(factsOf(item), t, lang).join(" · ")}</div>
          <div className="flex items-baseline gap-1.5">
            <span className="num text-lg font-extrabold text-price">{formatUsdFromMinor(item.priceUsd * 100)}</span>
            {item.dealType !== "sale" && <span className="text-xs text-muted-foreground">{t("queue.perMonth")}</span>}
          </div>
        </div>
      </Link>

      {state.kind === "mine" && item.availability.status === "vacant" && (
        <span className="inline-flex h-6 w-fit items-center gap-1.5 rounded-full bg-status-active-bg px-2.5 text-xs font-semibold text-status-active">
          <span className="size-[7px] rounded-full bg-current" />{t(item.dealType === "sale" ? "queue.availabilityOnSale" : "queue.availabilityVacant", { time: relativeLabel(item.availability.at, lang, t) })}
        </span>
      )}

      <div className="flex items-center gap-2 border-t border-line-soft pt-2.5">
        {item.owner.phone
          ? <span className="num font-mono text-sm">{formatPhone(item.owner.phone)}</span>
          : item.sourceUrl
            // no number (the owner is often only an OLX account): the ad, where the number is
            ? <a href={item.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-semibold text-primary"><ExternalLink className="size-3.5" aria-hidden="true" />{t("property.openSource")}</a>
            : <span className="text-sm text-muted-foreground">{t("property.noPhone")}</span>}
        <span className={cn("ml-auto inline-flex h-5 items-center whitespace-nowrap rounded-full px-2 text-[11px] font-semibold", OWNER_CHIP[item.owner.classification])}>
          {t(classificationKey(item.owner.classification))}
          {item.owner.homeCount !== undefined && <> · {t("duplicates.contact.homesCount", { count: item.owner.homeCount })}</>}
        </span>
      </div>

      {state.kind === "locked" && (
        <div className="text-xs text-muted-foreground">{t("queue.lockedNote", { until: formatTime(state.until!, lang) })}</div>
      )}
      {(state.kind === "new" || state.kind === "retry") && (
        <div className="text-xs text-muted-foreground">{item.lastActivity.text}</div>
      )}

      <div className="mt-0.5 flex gap-2">
        {state.kind === "mine" && (
          <>
            {item.owner.phone && (
              <a href={`tel:${item.owner.phone}`} className={cn(buttonVariants({ size: "sm" }), "h-11 flex-1 lg:h-8")}>
                <Phone className="size-4" />{t("queue.callButton")}
              </a>
            )}
            <Link to={routes.call} params={{ id: item.id }} className={cn(buttonVariants({ size: "sm", variant: "secondary" }), "h-11 flex-1 lg:h-8")}>
              {t("queue.resultButton")}
            </Link>
          </>
        )}
        {state.kind === "new" && <TakeButton id={item.id} variant="new" className="h-11 flex-1 lg:h-8 lg:flex-none" />}
        {state.kind === "retry" && <TakeButton id={item.id} variant="retry" className="h-11 flex-1 lg:h-8 lg:flex-none" />}
        {state.kind === "locked" && <Button size="sm" variant="secondary" disabled className="h-11 flex-1 lg:h-8">{t("queue.lockedButton")}</Button>}
      </div>
    </div>
  );
}
