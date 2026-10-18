import { LanguageSwitch } from "@/features/i18n/switch-language";
import { BottomNav } from "./BottomNav";
import { Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";

/**
 * The authenticated frame. From `lg:` up: the sidebar plus a top bar carrying the page's actions
 * and the language switch. Below `lg:` (phones): the top bar keeps only the page's own actions
 * and the bottom tab bar (`BottomNav`) replaces the sidebar — its "Menyu" sheet holds the rest,
 * language switch included. Task pages (an apartment, a call result) pass `bottomNav={false}` and
 * render their own sticky action bar at the end of the scrolling section instead.
 */
export function AppLayout({ title, actions, bottomNav = true, children }: { title: string; actions?: React.ReactNode; bottomNav?: boolean; children: React.ReactNode }) {
  return (
    <div className="flex h-dvh overflow-hidden bg-bg">
      <Sidebar className="hidden lg:flex" />
      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <Topbar title={title} actions={<>{actions}<div className="hidden lg:flex"><LanguageSwitch /></div></>} />
        <section className="flex flex-1 flex-col gap-3 overflow-y-auto p-4 lg:p-6">{children}</section>
        {bottomNav && <BottomNav />}
      </main>
    </div>
  );
}
