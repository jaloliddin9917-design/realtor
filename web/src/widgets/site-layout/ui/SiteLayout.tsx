import { Link } from "atomic-router-react";
import { useUnit } from "effector-react";
import { House, Phone, Send } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { $site } from "@/entities/site";
import { LanguageSwitch } from "@/features/i18n/switch-language";
import { SITE_LANGS } from "@/shared/config";
import { formatPhone } from "@/shared/lib";
import { routes } from "@/shared/router";

/** The agency's name, or a neutral label until an admin sets it (Sozlamalar › Sayt). */
export function useBrand(): string {
  const { t } = useTranslation();
  const site = useUnit($site);
  return site?.agency_name || t("site.brandFallback");
}

/**
 * The public site's frame: a header with the agency's name, Ijara / Sotuv, the language and
 * its phone, and a footer with its contacts and the realtors' way into the CRM.
 */
export function SiteLayout({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const site = useUnit($site);
  const brand = useBrand();
  return (
    <div className="flex min-h-dvh flex-col bg-surface font-sans text-ink">
      <header className="border-b border-line bg-surface pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-7 gap-y-3 px-4 py-3 lg:px-6">
          <Link to={routes.home} className="flex items-center gap-2.5 text-ink no-underline">
            <span className="flex size-9 items-center justify-center rounded-[10px] bg-primary text-white"><House className="size-5" aria-hidden="true" /></span>
            <span className="text-lg font-bold tracking-tight">{brand}</span>
          </Link>
          <nav aria-label={t("site.search.label")} className="flex gap-5 text-[15px] font-medium">
            <Link to={routes.home} className="text-ink no-underline hover:text-primary">{t("deal.rent")}</Link>
            <Link to={routes.home} query={{ deal: "sale" }} className="text-ink no-underline hover:text-primary">{t("deal.sale")}</Link>
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <LanguageSwitch langs={SITE_LANGS} />
            {site?.phone && (
              <a href={`tel:${site.phone}`} className="inline-flex h-11 items-center gap-2 rounded-[10px] bg-primary px-4 text-[15px] font-semibold text-white no-underline hover:bg-primary-dark">
                <Phone className="size-4" aria-hidden="true" />
                <span className="num">{formatPhone(site.phone)}</span>
              </a>
            )}
          </div>
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <footer className="bg-sidebar text-sidebar-ink">
        <div className="mx-auto flex max-w-6xl flex-wrap justify-between gap-x-12 gap-y-6 px-4 py-9 text-sm leading-relaxed lg:px-6">
          <div className="flex flex-col gap-1.5">
            <b className="text-base text-white">{brand}</b>
            <span>{t("site.footer.about")}</span>
          </div>
          <div className="flex flex-col gap-1">
            {site?.phone && <a href={`tel:${site.phone}`} className="num text-sidebar-ink no-underline hover:text-white">{formatPhone(site.phone)}</a>}
            {site?.telegram && <a href={`https://t.me/${site.telegram}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-sidebar-ink no-underline hover:text-white"><Send className="size-3.5" aria-hidden="true" />@{site.telegram}</a>}
            {site?.address && <span>{site.address}</span>}
          </div>
          <Link to={routes.login} className="self-start text-sidebar-ink underline-offset-4 hover:text-white hover:underline">{t("site.footer.staffLogin")}</Link>
        </div>
      </footer>
    </div>
  );
}
