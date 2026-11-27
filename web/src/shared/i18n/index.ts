import i18n from "i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import { initReactI18next } from "react-i18next";
import { LANG_STORAGE_KEY, SUPPORTED_LANGS } from "@/shared/config";
import ru from "./ru.json";
import uz from "./uz.json";
import zh from "./zh.json";

export const i18nReady = i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    // zh.json holds only the public site's strings; anything else falls back to Uzbek
    resources: { uz: { translation: uz }, ru: { translation: ru }, zh: { translation: zh } },
    fallbackLng: "uz",
    supportedLngs: [...SUPPORTED_LANGS],
    detection: { order: ["localStorage", "navigator"], caches: ["localStorage"], lookupLocalStorage: LANG_STORAGE_KEY },
    interpolation: { escapeValue: false },
    returnNull: false,
  });

/** The page's `lang`: screen readers, hyphenation and — for Chinese — the right glyph forms. */
function syncDocumentLang(lng: string | undefined) {
  if (typeof document !== "undefined" && lng) document.documentElement.lang = lng.startsWith("zh") ? "zh-CN" : lng;
}
i18n.on("languageChanged", syncDocumentLang);
void i18nReady.then(() => syncDocumentLang(i18n.language));

export { i18n };
export * from "./keys";
