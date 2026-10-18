import { useUnit } from "effector-react";
import { useTranslation } from "react-i18next";
import { SUPPORTED_LANGS } from "@/shared/config";
import { cn } from "@/shared/lib";
import { $lang, languageChanged } from "./model";

/** `size="lg"` is the thumb-sized variant for the phone Menyu sheet (44 px segments). */
export function LanguageSwitch({ size = "sm" }: { size?: "sm" | "lg" }) {
  const { t } = useTranslation();
  const [lang, change] = useUnit([$lang, languageChanged]);
  return (
    <div className={cn("inline-flex overflow-hidden rounded-md border border-input font-semibold", size === "lg" ? "text-sm" : "text-xs")} role="group" aria-label="language">
      {SUPPORTED_LANGS.map((l) => (
        <button key={l} type="button" onClick={() => change(l)} aria-pressed={lang === l}
          className={cn(size === "lg" ? "min-h-11 min-w-14 px-4" : "px-2 py-1", lang === l ? "bg-ink text-white" : "bg-surface text-muted-foreground")}>
          {t(`lang.${l}`)}
        </button>
      ))}
    </div>
  );
}
