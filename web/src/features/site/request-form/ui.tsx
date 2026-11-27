import { useUnit } from "effector-react";
import { Lock } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { isApiProblem } from "@/shared/api";
import { problemKey } from "@/shared/i18n";
import { cn } from "@/shared/lib";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { sendRequestFx } from "./model";

const field = "flex flex-col gap-1.5 text-[13px] font-semibold text-muted-foreground";

/**
 * A visitor's call-back request. On a listing (`slug`) it goes to that listing's realtor, with
 * an optional question; the general form ("couldn't find it?") asks what they are looking for.
 * A hidden `website` field catches bots: the API answers them like people and drops the request.
 */
export function RequestForm({ slug, realtorName, variant = "listing", className }: { slug?: string; realtorName?: string | null; variant?: "listing" | "general"; className?: string }) {
  const { t } = useTranslation();
  const [send, pending] = useUnit([sendRequestFx, sendRequestFx.pending]);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [text, setText] = useState("");
  const [website, setWebsite] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await send({ name, phone, slug, website, message: variant === "listing" ? text : "", wish: variant === "general" ? text : "" });
      setSent(true);
    } catch (err) {
      setError(t(isApiProblem(err) ? problemKey(err.code) : "errors.network"));
    }
  };

  if (sent) {
    return (
      <div role="status" className={cn("flex flex-col gap-1 rounded-xl bg-status-active-bg p-4 text-status-active", className)}>
        <b className="text-base">{t("site.form.sentTitle")}</b>
        <span className="text-[15px]">{realtorName ? t("site.form.sentTextNamed", { name: realtorName }) : t("site.form.sentText")}</span>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} aria-label={t("site.form.title")} className={cn("relative flex flex-col gap-3", className)}>
      {variant === "listing" && <b className="text-[17px]">{t("site.form.title")}</b>}
      <label className={field}>
        {t("site.form.name")}
        <Input required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder={t("site.form.namePlaceholder")} className="h-11 text-[15px]" />
      </label>
      <label className={field}>
        {t("site.form.phone")}
        <Input required maxLength={24} inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+998" className="h-11 text-[15px]" />
      </label>
      <label className={field}>
        {variant === "general" ? t("site.form.wish") : t("site.form.message")}
        {variant === "general"
          ? <Input maxLength={500} value={text} onChange={(e) => setText(e.target.value)} placeholder={t("site.form.wishPlaceholder")} className="h-11 text-[15px]" />
          // two lines in the narrow listing panel, so the example question shows whole
          : <textarea rows={2} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder={t("site.form.messagePlaceholder")} className="w-full min-w-0 resize-y rounded-md border border-input bg-transparent px-3 py-2.5 text-[15px] leading-snug text-ink shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50" />}
      </label>
      <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" value={website} onChange={(e) => setWebsite(e.target.value)} className="pointer-events-none absolute -left-[9999px] h-0 w-0 opacity-0" />
      {error && <p role="alert" className="m-0 text-sm font-medium text-destructive">{error}</p>}
      <Button type="submit" size="lg" disabled={pending} className="h-12 text-base">{pending ? t("site.form.sending") : t("site.form.submit")}</Button>
      <p className="m-0 flex items-center gap-1.5 text-[13px] text-muted-foreground"><Lock className="size-3.5" aria-hidden="true" />{t("site.form.privacy")}</p>
    </form>
  );
}
