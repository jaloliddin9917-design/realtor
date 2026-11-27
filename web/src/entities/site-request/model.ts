import { createEffect, createEvent, createStore, sample } from "effector";
import { toast } from "sonner";
import { isApiProblem } from "@/shared/api";
import { i18n, problemKey } from "@/shared/i18n";
import { fetchRequestCount, fetchRequests, markRequestCalled, takeRequest, type RequestTab, type SiteRequest } from "./api";

export const fetchRequestsFx = createEffect(fetchRequests);
export const fetchCountFx = createEffect(fetchRequestCount);
export const takeFx = createEffect(takeRequest);
export const calledFx = createEffect(markRequestCalled);

export const tabChanged = createEvent<RequestTab>();
/** Reload the open tab — wired to /requests opening in app/router.ts. */
export const requestsRequested = createEvent();

export const $tab = createStore<RequestTab>("new").on(tabChanged, (_, t) => t);
export const $requests = createStore<SiteRequest[]>([])
  .on(fetchRequestsFx.doneData, (_, rows) => rows)
  .on([takeFx.doneData, calledFx.doneData], (rows, changed) => rows.map((r) => (r.id === changed.id ? changed : r)));
export const $requestsPending = fetchRequestsFx.pending;
/** The sidebar badge: new requests this user can act on. */
export const $newRequests = createStore(0).on(fetchCountFx.doneData, (_, n) => n);

sample({ clock: [requestsRequested, tabChanged], source: $tab, target: fetchRequestsFx });
// an action changes what the badge counts
sample({ clock: [takeFx.done, calledFx.done], target: fetchCountFx });

const toastErrorFx = createEffect((e: unknown) => {
  toast.error(i18n.t(isApiProblem(e) ? problemKey(e.code) : "errors.network"));
});
sample({ clock: [takeFx.failData, calledFx.failData], target: toastErrorFx });
// a request someone else took a moment ago: show the inbox as it is now
sample({ clock: takeFx.fail, source: $tab, target: fetchRequestsFx });
