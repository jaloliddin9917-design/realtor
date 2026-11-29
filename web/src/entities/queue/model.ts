import { combine, createEffect, createEvent, createStore, sample } from "effector";
import { toast } from "sonner";
import { fetchQueue, releaseItem, takeItem, type QueueCounts, type QueueDealFilter, type QueueItem, type QueueScope, type QueueTypeFilter, removeFromQueue } from "./api";
import { isApiProblem } from "@/shared/api";
import { i18n, problemKey } from "@/shared/i18n";

/** Load one page of a board. */
export const fetchQueueFx = createEffect(fetchQueue);
export const fetchMoreFx = createEffect(fetchQueue);
export const $queuePending = fetchQueueFx.pending;
/** Claim an item (POST take); the effect rejects with a 409 `queue.locked` problem if another
 * agent already holds it. */
export const takeFx = createEffect(takeItem);
/** Release my claim (POST release); also invoked after a call is logged. */
export const releaseFx = createEffect(releaseItem);
/** A property taken out of the queue by hand ("Navbatdan olish") — from its queue card or its
 * page. */
export const removeFx = createEffect(removeFromQueue);

/** "Olish va qo'ng'iroq" / "Qayta urinish" — claim the item (features/queue/take then navigates). */
export const take = createEvent<string>();
/** A call was logged for an item (features/call/log-result) — release its lock. */
export const released = createEvent<string>();
/** "Navbatdan olish" was pressed for a property. */
export const removed = createEvent<string>();

/** The board the agent is looking at. The server filters and pages it, so these stores are
 * requests, not view state: any change reloads the first page. */
export const scopeChanged = createEvent<QueueScope>();
export const dealFilterChanged = createEvent<QueueDealFilter>();
export const typeFilterChanged = createEvent<QueueTypeFilter>();
/** Reload the current board — wired to /queue opening in app/router.ts. */
export const queueRequested = createEvent();
/** "Yana ko'rsatish": the next page of the current board. */
export const moreRequested = createEvent();

export const $scope = createStore<QueueScope>("today").on(scopeChanged, (_, s) => s);
export const $dealFilter = createStore<QueueDealFilter>("all").on(dealFilterChanged, (_, d) => d);
export const $typeFilter = createStore<QueueTypeFilter>("all").on(typeFilterChanged, (_, t) => t);
const $board = combine({ scope: $scope, deal: $dealFilter, type: $typeFilter });

export const $counts = createStore<QueueCounts>({ today: 0, retry: 0, all: 0 })
  .on([fetchQueueFx.doneData, fetchMoreFx.doneData], (_, page) => page.counts);

export const $items = createStore<QueueItem[]>([])
  .on(fetchQueueFx.doneData, (_, page) => page.items)
  // the queue moves while the agent reads, so a next page can repeat an item already shown
  .on(fetchMoreFx.doneData, (items, page) => [...items, ...page.items.filter((i) => !items.some((x) => x.id === i.id))])
  .on(takeFx.doneData, (items, taken) => items.map((i) => (i.id === taken.id ? taken : i)))
  .on(removeFx.done, (items, { params }) => items.filter((i) => i.id !== params));

sample({ clock: take, target: takeFx });
sample({ clock: released, target: releaseFx });
sample({ clock: removed, target: removeFx });
// re-sync from the server after a release, or after a take that lost the race (409)
sample({
  clock: [queueRequested, scopeChanged, dealFilterChanged, typeFilterChanged, releaseFx.done, removeFx.done, takeFx.fail],
  source: $board,
  fn: (board) => ({ ...board, offset: 0 }),
  target: fetchQueueFx,
});
sample({
  clock: moreRequested,
  source: { board: $board, items: $items },
  fn: ({ board, items }) => ({ ...board, offset: items.length }),
  target: fetchMoreFx,
});

const toastErrorFx = createEffect((e: unknown) => {
  toast.error(i18n.t(isApiProblem(e) ? problemKey(e.code) : "errors.network"));
});
sample({ clock: [fetchQueueFx.failData, fetchMoreFx.failData, takeFx.failData, releaseFx.failData, removeFx.failData], target: toastErrorFx });
const toastRemovedFx = createEffect(() => { toast.success(i18n.t("queue.toast.removed")); });
sample({ clock: removeFx.done, target: toastRemovedFx });
