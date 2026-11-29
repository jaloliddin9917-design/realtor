/**
 * The call screen's data: the whole property behind the queue item (`/queue/:id` — the id is the
 * property's), so the agent sees its real photos, characteristics, description and location
 * while calling. Loaded by id on its own, so the screen works whichever board or page the item
 * sits on. app/router fires `callOpened` / `callClosed` with the route.
 */
import { createEffect, createEvent, createStore, sample } from "effector";
import { fetchProperty, type PropertyDetail } from "@/entities/property";
import { routes } from "@/shared/router";

export const callOpened = createEvent<string>();
export const callClosed = createEvent();

export const fetchCallDetailFx = createEffect(fetchProperty);

// only the answer for the property still under the URL — a late one for a property the agent
// already left must not land on the next one
const detailForOpenCall = sample({
  clock: fetchCallDetailFx.doneData,
  source: routes.call.$params,
  filter: (params, detail) => params.id === detail.id,
  fn: (_params, detail) => detail,
});

export const $callDetail = createStore<PropertyDetail | null>(null)
  .on(detailForOpenCall, (_, d) => d)
  .reset(callOpened, callClosed);
export const $callDetailPending = fetchCallDetailFx.pending;

sample({ clock: callOpened, target: fetchCallDetailFx });
