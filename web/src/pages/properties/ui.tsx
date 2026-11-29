import { useUnit } from "effector-react";
import { useTranslation } from "react-i18next";
import { $listPending, $rows } from "@/entities/property";
import { AddManualDialog } from "@/features/listing/add-manual";
import { $type, $view, FilterBar, FilterTitle, Pagination, ResultsControls, ResultsCount } from "@/features/property/filters";
import { $selected, SelectionBar, selectionToggled } from "@/features/queue/enqueue";
import { Skeleton } from "@/shared/ui/skeleton";
import { AppLayout } from "@/widgets/app-layout";
import { PropertyCardList } from "@/widgets/property-card-list";
import { PropertyMap } from "@/widgets/property-map";

/** Anchor the filter rail's primary CTA scrolls to (see `FilterBar`) — filters already apply
 * live, so that button is a "jump to the results" affordance rather than a real submit. */
const RESULTS_ANCHOR_ID = "properties-results";

export function PropertiesPage() {
  const { t } = useTranslation();
  const [rows, pending, view, type, selected, onToggle] = useUnit([$rows, $listPending, $view, $type, $selected, selectionToggled]);
  const emptyNote = <p className="p-6 text-center text-muted-foreground">{t("app.empty")}</p>;
  return (
    <AppLayout title={t("properties.title")} actions={<AddManualDialog />}>
      {/* The toolbar. From `lg` up it is one sticky 60px band across both columns: the filter
          rail's title over the rail, the count and the controls over the results, so none of them
          scrolls away. The negative margins and `top` cancel the scroll area's 24px padding (a
          sticky offset counts from inside that padding), so the band sits flush under the top bar
          with no strip for the cards to show through. `shrink-0` keeps the 60px: the scroll area is
          a flex column whose content overflows, so the band would otherwise shrink to its ~38px of
          content and the rail, placed for 60px, would sit 20px below the cards. On phones the
          wrapper dissolves (`contents`): the count scrolls with the list and only the controls row
          sticks. */}
      <div className="contents lg:sticky lg:-top-6 lg:z-20 lg:-mx-6 lg:-mt-6 lg:grid lg:h-15 lg:shrink-0 lg:grid-cols-[264px_auto_1fr] lg:items-center lg:gap-x-4 lg:border-b lg:border-line lg:bg-bg lg:px-6">
        <FilterTitle className="hidden lg:flex" />
        <ResultsCount />
        <ResultsControls className="sticky -top-4 z-20 -mx-4 border-b border-line-soft bg-bg px-4 py-2 lg:static lg:z-auto lg:mx-0 lg:justify-self-end lg:border-0 lg:bg-transparent lg:p-0" />
      </div>
      {/* OLX mockup's `.list-layout` from `lg:` up: a 264px filter rail + the results column.
          Phones get the same rail inside the Filtrlar sheet instead. */}
      <div className="grid gap-4 lg:grid-cols-[264px_1fr] lg:items-start">
        {/* The rail sticks right under the toolbar, level with the first row of cards: 60px band +
            12px gap = 72px from the top of the scroll area, i.e. `top-12` counted from inside its
            24px padding. The card is taller than the viewport, so it scrolls within itself
            (max-height = viewport minus the 56px top bar, those 72px and 24px at the bottom) with a
            thin scrollbar inside its own border, and its scroll never chains to the results. */}
        <aside className="hidden lg:sticky lg:top-12 lg:block">
          <FilterBar header={false} className="lg:max-h-[calc(100dvh-9.5rem)] lg:overflow-y-auto lg:overscroll-contain lg:[scrollbar-color:var(--color-line)_transparent] lg:[scrollbar-width:thin]" />
        </aside>
        {/* scroll-mt keeps "N ta obyekt" (the rail's jump-to-results button) from landing the first
            cards under the sticky toolbar */}
        <div id={RESULTS_ANCHOR_ID} className="flex min-w-0 flex-col gap-3 lg:scroll-mt-18">
          {view === "map"
            // Map mode shows the map full-width alongside the filter rail — no card column.
            // The map owns its own loading/empty state (see `PropertyMap`), and its pins are
            // unpaged, so there's no pagination in this mode.
            ? <div className="h-[calc(100dvh-17rem)] min-h-80 lg:h-[calc(100dvh-9.5rem)] lg:min-h-[440px]"><PropertyMap /></div>
            : pending && rows.length === 0
              ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-28 rounded-card sm:h-72" />)}
                </div>
              )
              : rows.length === 0
                ? emptyNote
                : <PropertyCardList rows={rows} showType={type === ""} selected={selected} onToggle={onToggle} />}
          {view !== "map" && <Pagination />}
          {/* while properties are ticked: put them all in the call queue */}
          {view !== "map" && <SelectionBar />}
        </div>
      </div>
    </AppLayout>
  );
}
