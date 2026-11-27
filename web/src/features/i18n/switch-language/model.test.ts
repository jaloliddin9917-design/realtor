import { allSettled, fork } from "effector";
import { i18n, i18nReady } from "@/shared/i18n";
import { LANG_STORAGE_KEY } from "@/shared/config";
import { $lang, languageChanged } from "./model";

describe("language switch", () => {
  it("changes i18next's language and persists it", async () => {
    await i18nReady;
    const scope = fork();
    await allSettled(languageChanged, { scope, params: "ru" });
    expect(scope.getState($lang)).toBe("ru");
    expect(i18n.language).toBe("ru");
    expect(localStorage.getItem(LANG_STORAGE_KEY)).toBe("ru");
    expect(i18n.t("nav.properties")).toBe("Объекты");
    await allSettled(languageChanged, { scope, params: "uz" });
    expect(i18n.t("nav.properties")).toBe("Obyektlar");
  });
  it("switches to Chinese for the public site, with the page's lang for Chinese glyphs", async () => {
    await i18nReady;
    const scope = fork();
    await allSettled(languageChanged, { scope, params: "zh" });
    expect(scope.getState($lang)).toBe("zh");
    expect(i18n.t("site.hero.title")).toBe("公寓、独栋住宅和商业地产：经纪人核实过的房源");
    expect(i18n.t("district.yunusobod")).toBe("尤努萨巴德区（Yunusobod）");
    expect(document.documentElement.lang).toBe("zh-CN");
    // a CRM string Chinese doesn't cover falls back to Uzbek, never a raw key
    expect(i18n.t("nav.properties")).toBe("Obyektlar");
    await allSettled(languageChanged, { scope, params: "uz" });
    expect(document.documentElement.lang).toBe("uz");
  });
});
