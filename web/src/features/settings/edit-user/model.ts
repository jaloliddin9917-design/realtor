/**
 * An admin's actions on one user (Sozlamalar → Foydalanuvchilar → Tahrirlash): change the
 * details, set a new password, block or unblock, delete. The dialog awaits each effect and shows
 * a refused request in the part that was used; a success updates the users list and says so.
 */
import { createEffect, sample } from "effector";
import { toast } from "sonner";
import { deleteUser, setUserPassword, updateUser, userRemoved, userUpdated, type UserPatch } from "@/entities/setting";
import { i18n } from "@/shared/i18n";

export const saveDetailsFx = createEffect(({ id, patch }: { id: string; patch: UserPatch }) => updateUser(id, patch));
export const setPasswordFx = createEffect(({ id, password }: { id: string; password: string }) => setUserPassword(id, password));
export const setActiveFx = createEffect(({ id, active }: { id: string; active: boolean }) => updateUser(id, { active }));
export const deleteUserFx = createEffect(async (id: string) => {
  await deleteUser(id);
  return id;
});

const toastFx = createEffect((key: string) => { toast.success(i18n.t(key)); });

sample({ clock: [saveDetailsFx.doneData, setActiveFx.doneData], target: userUpdated });
sample({ clock: deleteUserFx.doneData, target: userRemoved });
sample({ clock: saveDetailsFx.done, fn: () => "settingsPage.users.edit.saved", target: toastFx });
sample({ clock: setPasswordFx.done, fn: () => "settingsPage.users.edit.passwordSet", target: toastFx });
sample({ clock: setActiveFx.doneData, fn: (u) => (u.active ? "settingsPage.users.edit.unblocked" : "settingsPage.users.edit.blocked"), target: toastFx });
sample({ clock: deleteUserFx.done, fn: () => "settingsPage.users.edit.deleted", target: toastFx });
