import { useUnit } from "effector-react";
import { useTranslation } from "react-i18next";
import { CRM_LANGS, type Lang } from "@/shared/config";
import { cn } from "@/shared/lib";
import { $lang, languageChanged } from "./model";

/** `size="lg"` is the thumb-sized variant for the phone Menyu sheet (44 px segments); `langs`
 * is what this place offers — the CRM's two by default, the public site adds Chinese. */
export function LanguageSwitch({ size = "sm", langs = CRM_LANGS }: { size?: "sm" | "lg"; langs?: readonly Lang[] }) {
  const { t } = useTranslation();
  const [lang, change] = useUnit([$lang, languageChanged]);
  return (
    <div className={cn("inline-flex overflow-hidden rounded-md border border-input font-semibold", size === "lg" ? "text-sm" : "text-xs")} role="group" aria-label="language">
      {langs.map((l) => (
        <button key={l} type="button" onClick={() => change(l)} aria-pressed={lang === l}
          className={cn(size === "lg" ? "min-h-11 min-w-14 px-4" : "px-2 py-1", lang === l ? "bg-ink text-white" : "bg-surface text-muted-foreground")}>
          {t(`lang.${l}`)}
        </button>
      ))}
    </div>
  );
}
