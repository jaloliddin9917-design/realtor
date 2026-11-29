export const APP_NAME = "Realtor CRM";
/** Same origin: Caddy proxies /api in production, Vite proxies it in dev. */
// "" = same origin (Vite/Caddy proxy `/api`); a hosted split deploy (SPA on Cloudflare
// Pages, API on Render) sets VITE_API_BASE at build time to the API's absolute URL.
export const API_BASE = import.meta.env.VITE_API_BASE ?? "";
export const LANG_STORAGE_KEY = "lang";
export const TOKEN_STORAGE_KEY = "tokens";
/** Every language the app has strings for. Chinese covers only the public site. */
export const SUPPORTED_LANGS = ["uz", "ru", "zh"] as const;
export type Lang = (typeof SUPPORTED_LANGS)[number];
/** The languages the CRM offers (its screens exist in Uzbek and Russian only). */
export const CRM_LANGS: readonly Lang[] = ["uz", "ru"];
/** The languages the public site offers. */
export const SITE_LANGS: readonly Lang[] = SUPPORTED_LANGS;

/** Tashkent's districts, as the API and the i18n `district.*` keys spell them. */
export const DISTRICTS = ["bektemir", "chilonzor", "mirobod", "mirzo_ulugbek", "olmazor", "sergeli", "shayxontohur", "uchtepa", "yakkasaroy", "yangihayot", "yashnobod", "yunusobod"] as const;
