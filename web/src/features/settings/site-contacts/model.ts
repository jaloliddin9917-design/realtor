import { createEffect, sample } from "effector";
import { toast } from "sonner";
import { saveSiteSettings, siteSettingsSaved } from "@/entities/setting";
import { i18n } from "@/shared/i18n";

/** PUT /site/settings — the form awaits it, so a refused phone or Telegram shows by its field. */
export const saveSiteFx = createEffect(saveSiteSettings);

const toastFx = createEffect(() => { toast.success(i18n.t("settingsPage.site.saved")); });
sample({ clock: saveSiteFx.doneData, target: [siteSettingsSaved, toastFx] });
