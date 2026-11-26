import { useState } from "react";
import type { TFunction } from "i18next";
import { useUnit } from "effector-react";
import { ChevronDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import { $decidedRecent, $index, $pairs, $thresholds, factsOf, pairSelected, type DuplicatePair } from "@/entities/duplicate";
import { propertyFacts } from "@/entities/property";
import { cn } from "@/shared/lib";
import { districtKey, kindKey } from "@/shared/i18n";
import { Badge } from "@/shared/ui/badge";
import { Separator } from "@/shared/ui/separator";

/** Only the first page of the queue is listed as rows; the rest are still reachable through the pager. */
const VISIBLE = 6;

/**
 * "N soat oldin" while under a day old, else a flat "kecha" catch-all. Unlike
 * `entities/queue`'s `relativeLabel` (minutes/hours/yesterday/days), a review pair is expected
 * to stay fresh, so this coarser two-bucket age is enough to tell what's newest.
 */
function ageLabel(createdAt: string, t: TFunction): string {
  const hours = Math.max(1, Math.round((Date.now() - new Date(createdAt).getTime()) / 3_600_000));
  return hours < 24 ? t("duplicates.pair.hoursAgo", { hours }) : t("duplicates.pair.yesterday");
}

function QueueRow({ pair, active, onSelect }: { pair: DuplicatePair; active: boolean; onSelect: () => void }) {
  const { t, i18n } = useTranslation();
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        "flex flex-col gap-0.5 rounded-lg border p-2.5 text-left transition-colors",
        active ? "border-primary bg-accent" : "border-line-soft bg-surface hover:bg-surface-soft",
      )}
    >
      <div className="text-sm font-semibold"><span className="num">{pair.score.toFixed(2)}</span></div>
      {/* The queue row summarizes side A (the newly seen listing that triggered this review) — the
          API has no pair-level district/rooms, only each side's own. */}
      <div className="text-sm">{pair.a.district ? t(districtKey(pair.a.district)) : "—"} · {propertyFacts(factsOf(pair.a), t, i18n.language)[0] ?? "—"}</div>
      <div className="text-xs text-muted-foreground">{t(kindKey(pair.a.sourceKind))} ↔ {t(kindKey(pair.b.sourceKind))} · {ageLabel(pair.createdAt, t)}</div>
    </button>
  );
}

export function QueuePanel() {
  const { t } = useTranslation();
  const [pairs, index, thresholds, decidedRecent, select] = useUnit([$pairs, $index, $thresholds, $decidedRecent, pairSelected]);
  // Phones fold the list (it sits under the comparison there); from `lg:` up it is always open.
  const [open, setOpen] = useState(false);
  const visible = pairs.slice(0, VISIBLE);
  const hidden = pairs.length - visible.length;
  const pick = (i: number) => {
    select(i);
    // bring the newly loaded pair into view — on phones it sits above this list
    document.getElementById("duplicates-compare")?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  };
  return (
    <div className="flex h-fit flex-col gap-3 rounded-card border border-line bg-surface p-3.5">
      <div className="flex items-center gap-2">
        <h2 className="text-sm font-semibold">{t("duplicates.queue.title")}</h2>
        <Badge variant="secondary">{pairs.length}</Badge>
        <button type="button" aria-expanded={open} aria-label={t("duplicates.queue.title")} onClick={() => setOpen((v) => !v)} className="ml-auto flex size-11 items-center justify-center rounded-lg text-muted-foreground lg:hidden">
          <ChevronDown className={cn("size-5 transition-transform", open && "rotate-180")} aria-hidden="true" />
        </button>
      </div>
      <div className={cn("flex-col gap-3", open ? "flex" : "hidden lg:flex")}>
        <div className="flex flex-col gap-2">
          {visible.map((pair, i) => (
            <QueueRow key={pair.id} pair={pair} active={i === index} onSelect={() => pick(i)} />
          ))}
        </div>
        {hidden > 0 && <span className="text-xs text-muted-foreground">{t("duplicates.queue.more", { count: hidden })}</span>}
        <Separator />
        <div className="flex flex-col gap-1 text-xs text-muted-foreground">
          <span>{t("duplicates.queue.recent", { days: decidedRecent.days, count: decidedRecent.count, pct: decidedRecent.mergedPct })}</span>
          <span>{t("duplicates.queue.thresholds", { auto: thresholds.auto.toFixed(2), low: thresholds.low.toFixed(2), high: thresholds.high.toFixed(2) })}</span>
        </div>
      </div>
    </div>
  );
}
