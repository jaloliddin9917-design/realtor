import { createEffect, createEvent, createStore, sample } from "effector";
import { toast } from "sonner";
import { fetchSiteSettings, fetchUsers, type SettingUser, type SiteSettings } from "./api";
import { isApiProblem } from "@/shared/api";
import { i18n, problemKey } from "@/shared/i18n";

/** Load the users list — wired to run on `settings.opened` in app/router.ts, and again after a
 * successful add-user (features/settings/add-user) so the new row appears. */
export const fetchUsersFx = createEffect(fetchUsers);
export const $usersPending = fetchUsersFx.pending;

export const $users = createStore<SettingUser[]>([])
  .on(fetchUsersFx.doneData, (_, users) => users);

const toastErrorFx = createEffect((e: unknown) => {
  toast.error(i18n.t(isApiProblem(e) ? problemKey(e.code) : "errors.network"));
});
sample({ clock: fetchUsersFx.failData, target: toastErrorFx });

/** The public site's settings — loaded with the Settings screen (app/router.ts). */
export const fetchSiteSettingsFx = createEffect(fetchSiteSettings);
export const $siteSettings = createStore<SiteSettings | null>(null).on(fetchSiteSettingsFx.doneData, (_, s) => s);
/** A section's save landed (features/settings/*): show the stored values. */
export const siteSettingsSaved = createEvent<SiteSettings>();
$siteSettings.on(siteSettingsSaved, (_, s) => s);
/** A user row changed (features/settings/edit-user): replace it in place. */
export const userUpdated = createEvent<SettingUser>();
$users.on(userUpdated, (users, u) => users.map((x) => (x.id === u.id ? u : x)));
/** A user was deleted (features/settings/edit-user): drop the row. */
export const userRemoved = createEvent<string>();
$users.on(userRemoved, (users, id) => users.filter((x) => x.id !== id));
sample({ clock: fetchSiteSettingsFx.failData, target: toastErrorFx });
