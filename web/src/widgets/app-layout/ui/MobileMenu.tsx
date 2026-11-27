import { Link } from "atomic-router-react";
import { useUnit } from "effector-react";
import { ChevronRight, Inbox, LogOut, MessageSquare, Settings2, Sliders, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { $isAdmin, $user, logout } from "@/entities/session";
import { $newRequests } from "@/entities/site-request";
import { LanguageSwitch } from "@/features/i18n/switch-language";
import { cn } from "@/shared/lib";
import { routes } from "@/shared/router";
import { Button } from "@/shared/ui/button";
import { SheetClose, SheetHeader, SheetTitle } from "@/shared/ui/sheet";

const row = "flex min-h-12 items-center gap-3.5 rounded-lg px-3 text-base font-medium text-ink hover:bg-surface-soft";

/**
 * The phone "Menyu" sheet: what the desktop sidebar offers that the bottom tab bar doesn't — the
 * signed-in user, the secondary sections (admin-only ones gated exactly like `Sidebar`), the
 * language switch and logout. Links sit in `SheetClose` so the sheet closes as they navigate
 * (atomic-router's `Link` runs our onClick before its own preventDefault).
 */
export function MobileMenu() {
  const { t } = useTranslation();
  const [user, isAdmin, doLogout, newRequests] = useUnit([$user, $isAdmin, logout, $newRequests]);
  return (
    <>
      <SheetHeader>
        <SheetTitle>{t("app.menu")}</SheetTitle>
        <SheetClose asChild>
          <Button variant="ghost" size="icon-lg" className="size-11" aria-label={t("app.close")}><X className="size-5" /></Button>
        </SheetClose>
      </SheetHeader>
      <div className="flex flex-col gap-1 overflow-y-auto p-2">
        {user && (
          <div className="m-2 flex items-center gap-3 rounded-xl bg-surface-soft p-3">
            <span className="flex size-11 flex-none items-center justify-center rounded-full bg-primary text-base font-bold text-white">{user.name.slice(0, 1).toUpperCase()}</span>
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold">{user.name}</div>
              <div className="text-sm text-muted-foreground">{t(`nav.role.${user.role}`)}</div>
            </div>
          </div>
        )}
        <SheetClose asChild>
          <Link to={routes.requests} className={row}><Inbox className="size-5 text-muted-foreground" /><span className="flex-1">{t("nav.requests")}</span>{newRequests > 0 && <span className="num min-w-6 rounded-full bg-accent px-1.5 text-center text-xs font-bold text-accent-foreground">{newRequests}</span>}<ChevronRight className="size-4 text-muted-foreground" /></Link>
        </SheetClose>
        <SheetClose asChild>
          <Link to={routes.botMonitor} className={row}><MessageSquare className="size-5 text-muted-foreground" /><span className="flex-1">{t("nav.bot")}</span><ChevronRight className="size-4 text-muted-foreground" /></Link>
        </SheetClose>
        {isAdmin && (
          <SheetClose asChild>
            <Link to={routes.adminSources} className={row}><Sliders className="size-5 text-muted-foreground" /><span className="flex-1">{t("nav.sources")}</span><ChevronRight className="size-4 text-muted-foreground" /></Link>
          </SheetClose>
        )}
        {isAdmin && (
          <SheetClose asChild>
            <Link to={routes.settings} className={row}><Settings2 className="size-5 text-muted-foreground" /><span className="flex-1">{t("nav.settings")}</span><ChevronRight className="size-4 text-muted-foreground" /></Link>
          </SheetClose>
        )}
        <div className="mx-3 mt-1 flex items-center justify-between gap-3 border-t border-line-soft pt-3">
          <span className="text-base font-medium">{t("app.language")}</span>
          <LanguageSwitch size="lg" />
        </div>
        <button type="button" onClick={() => doLogout()} className={cn(row, "mt-1 font-semibold text-status-inactive")}>
          <LogOut className="size-5" />{t("nav.logout")}
        </button>
      </div>
    </>
  );
}
