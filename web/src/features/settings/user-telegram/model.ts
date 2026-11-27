import { createEffect, sample } from "effector";
import { toast } from "sonner";
import { updateUserTelegram, userUpdated } from "@/entities/setting";
import { i18n } from "@/shared/i18n";

/** PATCH /users/{id} `{telegram}` — the dialog awaits it and shows a refused value itself. */
export const saveTelegramFx = createEffect(({ id, telegram }: { id: string; telegram: string }) => updateUserTelegram(id, telegram));

const toastFx = createEffect(() => { toast.success(i18n.t("settingsPage.users.telegramSaved")); });
sample({ clock: saveTelegramFx.doneData, target: [userUpdated, toastFx] });
