/**
 * Putting properties into the team's call queue by hand — nothing enters it on its own. From the
 * list: tick properties, then "Navbatga qo'shish"; from a property's page: one button, which turns
 * into "Navbatda · Navbatdan olish" once it is queued. Taking one out is the queue's own call
 * (`entities/queue` `removed`); this only keeps the list and the open property in step with it.
 */
import { createEffect, createEvent, createStore, sample } from "effector";
import { toast } from "sonner";
import { queuedChanged } from "@/entities/property";
import { addToQueue, removeFx } from "@/entities/queue";
import { isApiProblem } from "@/shared/api";
import { i18n, problemKey } from "@/shared/i18n";

export const selectionToggled = createEvent<string>();
export const selectionCleared = createEvent();
/** The list's bulk bar: queue every ticked property. */
export const addSelectedClicked = createEvent();
/** One property, from its page. */
export const addClicked = createEvent<string>();

/** Answers the ids the server actually queued, stamped with when. */
export const addFx = createEffect(async (ids: string[]) => ({ added: await addToQueue(ids), at: new Date().toISOString() }));

/** The ticked properties, in the order they were ticked; cleared once they are queued. */
export const $selected = createStore<string[]>([])
  .on(selectionToggled, (ids, id) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]))
  .reset(selectionCleared, addFx.done);
export const $adding = addFx.pending;
export const $removing = removeFx.pending;

sample({ clock: addSelectedClicked, source: $selected, filter: (ids) => ids.length > 0, target: addFx });
sample({ clock: addClicked, fn: (id) => [id], target: addFx });
sample({ clock: addFx.doneData, filter: ({ added }) => added.length > 0, fn: ({ added, at }) => ({ ids: added, queuedAt: at }), target: queuedChanged });
sample({ clock: removeFx.done, fn: ({ params }) => ({ ids: [params], queuedAt: null }), target: queuedChanged });

const toastAddedFx = createEffect((count: number) => {
  if (count > 0) toast.success(i18n.t("queue.toast.added", { count }));
  else toast.info(i18n.t("queue.toast.already"));
});
const toastErrorFx = createEffect((e: unknown) => { toast.error(i18n.t(isApiProblem(e) ? problemKey(e.code) : "errors.network")); });
sample({ clock: addFx.doneData, fn: ({ added }) => added.length, target: toastAddedFx });
sample({ clock: addFx.failData, target: toastErrorFx });
