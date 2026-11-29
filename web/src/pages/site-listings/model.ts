/** "Sayt e'lonlari": every listing on the agency site — published from a property or added by
 * hand from another site — by status. */
import { createEffect, createEvent, createStore, sample } from "effector";
import { fetchSitePublications, type PublicationStatus, type SitePublication } from "@/entities/publication";

export type ListingsTab = "all" | PublicationStatus;

/** The page opened — wired in app/router.ts. */
export const listOpened = createEvent();
export const tabChanged = createEvent<ListingsTab>();
export const fetchListFx = createEffect((tab: ListingsTab) => fetchSitePublications(tab === "all" ? undefined : tab));

export const $tab = createStore<ListingsTab>("all").on(tabChanged, (_, tab) => tab);
export const $rows = createStore<SitePublication[]>([]).on(fetchListFx.doneData, (_, rows) => rows);
export const $pending = fetchListFx.pending;

sample({ clock: listOpened, source: $tab, target: fetchListFx });
sample({ clock: tabChanged, target: fetchListFx });
