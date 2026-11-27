import { Link } from "atomic-router-react";
import { useUnit } from "effector-react";
import { ExternalLink } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { $siteSettings } from "@/entities/setting";
import { isApiProblem } from "@/shared/api";
import { problemKey } from "@/shared/i18n";
import { routes } from "@/shared/router";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { saveSiteFx } from "./model";

const field = "flex flex-col gap-1.5 text-[13px] font-semibold text-muted-foreground";

/** Settings › Sayt: the agency's name and contacts the public site shows in its header and footer. */
export function SiteContactsForm() {
  const { t } = useTranslation();
  const [stored, save, pending] = useUnit([$siteSettings, saveSiteFx, saveSiteFx.pending]);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [telegram, setTelegram] = useState("");
  const [address, setAddress] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setName(stored?.agency_name ?? "");
    setPhone(stored?.phone ?? "");
    setTelegram(stored?.telegram ?? "");
    setAddress(stored?.address ?? "");
  }, [stored]);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await save({ agency_name: name, phone, telegram, address });
    } catch (err) {
      setError(t(isApiProblem(err) ? problemKey(err.code) : "errors.network"));
    }
  };

  return (
    <form onSubmit={onSubmit} aria-labelledby="site-settings-title" className="flex flex-col gap-3 rounded-card border border-line bg-surface p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="site-settings-title" className="m-0 text-base font-semibold">{t("settingsPage.site.title")}</h2>
        <Link to={routes.home} target="_blank" className="inline-flex items-center gap-1 text-sm font-semibold">{t("settingsPage.site.open")}<ExternalLink className="size-3.5" aria-hidden="true" /></Link>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={field}>{t("settingsPage.site.agencyName")}<Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className="h-10 text-sm text-ink" /></label>
        <label className={field}>{t("settingsPage.site.phone")}<Input value={phone} maxLength={24} inputMode="tel" placeholder="+998" onChange={(e) => setPhone(e.target.value)} className="h-10 text-sm text-ink" /></label>
        <label className={field}>{t("settingsPage.site.telegram")}<Input value={telegram} maxLength={64} placeholder={t("settingsPage.site.telegramPlaceholder")} onChange={(e) => setTelegram(e.target.value)} className="h-10 text-sm text-ink" /></label>
        <label className={field}>{t("settingsPage.site.address")}<Input value={address} maxLength={200} onChange={(e) => setAddress(e.target.value)} className="h-10 text-sm text-ink" /></label>
      </div>
      {error && <p role="alert" className="m-0 text-sm font-medium text-destructive">{error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="m-0 text-xs text-muted-foreground">{t("settingsPage.site.note")}</p>
        <Button type="submit" disabled={pending}>{t("settingsPage.site.save")}</Button>
      </div>
    </form>
  );
}
