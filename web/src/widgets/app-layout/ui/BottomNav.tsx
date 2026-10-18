import { useState } from "react";
import { Link } from "atomic-router-react";
import { useUnit } from "effector-react";
import { Building2, Copy, LayoutDashboard, ListChecks, Menu } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/shared/lib";
import { routes } from "@/shared/router";
import { Sheet, SheetContent, SheetTrigger } from "@/shared/ui/sheet";
import { MobileMenu } from "./MobileMenu";

const tab = (active: boolean) =>
  cn("flex min-h-11 flex-1 flex-col items-center justify-center gap-0.5 text-[11px]", active ? "font-bold text-primary" : "font-medium text-muted-foreground");
const pill = (active: boolean) => cn("flex h-7 w-12 items-center justify-center rounded-full", active && "bg-accent");

/**
 * The phone tab bar — hidden from `lg:` up, where the sidebar takes over. The four daily screens
 * sit one tap away; "Menyu" opens a bottom sheet with everything else (`MobileMenu`). A detail
 * route lights its section's tab (an apartment → Uylar, a call → Navbat).
 */
export function BottomNav() {
  const { t } = useTranslation();
  const [dashboard, properties, property, queue, call, duplicates] = useUnit([
    routes.dashboard.$isOpened, routes.properties.$isOpened, routes.property.$isOpened,
    routes.queue.$isOpened, routes.call.$isOpened, routes.duplicates.$isOpened,
  ]);
  const [menuOpen, setMenuOpen] = useState(false);
  const items = [
    { route: routes.dashboard, active: dashboard, Icon: LayoutDashboard, label: t("nav.dashboard") },
    { route: routes.properties, active: properties || property, Icon: Building2, label: t("nav.properties") },
    { route: routes.queue, active: queue || call, Icon: ListChecks, label: t("nav.queue") },
    { route: routes.duplicates, active: duplicates, Icon: Copy, label: t("nav.duplicates") },
  ];
  return (
    <nav aria-label={t("nav.sections")} className="flex flex-none border-t border-line bg-surface px-1 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] lg:hidden">
      {items.map(({ route, active, Icon, label }) => (
        <Link key={label} to={route} aria-current={active ? "page" : undefined} className={tab(active)}>
          <span className={pill(active)}><Icon className="size-5" aria-hidden="true" /></span>
          {label}
        </Link>
      ))}
      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetTrigger asChild>
          <button type="button" className={tab(menuOpen)}>
            <span className={pill(menuOpen)}><Menu className="size-5" aria-hidden="true" /></span>
            {t("app.menu")}
          </button>
        </SheetTrigger>
        <SheetContent aria-describedby={undefined}><MobileMenu /></SheetContent>
      </Sheet>
    </nav>
  );
}
