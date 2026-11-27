import { createEffect, createEvent, createStore, sample } from "effector";
import { i18n } from "@/shared/i18n";
import type { Lang } from "@/shared/config";

export const languageChanged = createEvent<Lang>();
const changeLanguageFx = createEffect(async (lang: Lang) => { await i18n.changeLanguage(lang); return lang; });
const detected = (lng: string | undefined): Lang => (lng?.startsWith("ru") ? "ru" : lng?.startsWith("zh") ? "zh" : "uz");
export const $lang = createStore<Lang>(detected(i18n.language)).on(changeLanguageFx.doneData, (_, l) => l);
sample({ clock: languageChanged, target: changeLanguageFx });
