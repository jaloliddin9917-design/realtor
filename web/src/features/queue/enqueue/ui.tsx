import { useUnit } from "effector-react";
import { ListChecks, ListPlus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { removed } from "@/entities/queue";
import { cn } from "@/shared/lib";
import { Button } from "@/shared/ui/button";
import { $adding, $removing, $selected, addClicked, addSelectedClicked, selectionCleared } from "./model";

/** A property page's queue button: "Navbatga qo'shish", or — once queued — "Navbatda" with a way
 * to take it out again. Nothing for a listing gone from its source: the queue skips those. */
export function QueueToggle({ property, className }: { property: { id: string; queued_at: string | null; source_removed: boolean }; className?: string }) {
  const { t } = useTranslation();
  const [adding, removing, onAdd, onRemove] = useUnit([$adding, $removing, addClicked, removed]);
  if (property.source_removed && !property.queued_at) return null;
  if (property.queued_at) {
    return (
      <div className={cn("flex flex-wrap items-center gap-2", className)}>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-accent px-2.5 py-1 text-xs font-bold text-accent-foreground"><ListChecks className="size-3.5" aria-hidden="true" />{t("queue.inQueue")}</span>
        <Button type="button" variant="ghost" size="sm" disabled={removing} onClick={() => onRemove(property.id)}>{t("queue.remove")}</Button>
      </div>
    );
  }
  return (
    <Button type="button" variant="outline" className={cn("h-10", className)} disabled={adding} onClick={() => onAdd(property.id)}>
      <ListPlus className="size-4" aria-hidden="true" />{t("queue.add")}
    </Button>
  );
}

/** The list's bulk bar, while properties are ticked: queue them all, or drop the selection. */
export function SelectionBar() {
  const { t } = useTranslation();
  const [selected, adding, onAdd, onClear] = useUnit([$selected, $adding, addSelectedClicked, selectionCleared]);
  if (selected.length === 0) return null;
  return (
    <div role="region" aria-label={t("queue.selected", { count: selected.length })} className="sticky bottom-3 z-30 mx-auto flex w-full max-w-xl flex-wrap items-center gap-2 rounded-xl border border-line bg-surface px-4 py-3 shadow-lg">
      <b className="flex-1 text-sm">{t("queue.selected", { count: selected.length })}</b>
      <Button type="button" variant="ghost" onClick={() => onClear()}>{t("queue.clearSelection")}</Button>
      <Button type="button" disabled={adding} onClick={() => onAdd()}><ListPlus className="size-4" aria-hidden="true" />{t("queue.addSelected", { count: selected.length })}</Button>
    </div>
  );
}
