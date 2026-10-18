# Mobile (phone) UX Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the web app genuinely usable one-handed on a phone (bottom tab bar, filter sheet, compact cards, sticky call/save/decision bars) without changing the desktop.

**Architecture:** Every change is gated below Tailwind's `lg` (1024 px) — or `sm` for the card layout — so desktop markup renders exactly as today. Each element exists once in the DOM and only its layout changes per breakpoint (no duplicated desktop/phone copies), so existing tests keep their meaning. One new shared primitive (`shared/ui/sheet.tsx`, a radix Dialog bottom sheet) carries the menu and filter sheets; sticky bars use CSS `position: sticky` inside AppLayout's scrolling section.

**Tech Stack:** React 19 + TypeScript, FSD layers, Effector, atomic-router, radix-ui (shadcn), Tailwind v4, i18next (uz/ru), Vitest + Testing Library. Run everything from `web/`.

**Spec:** `docs/superpowers/specs/2026-10-16-mobile-phone-ux-design.md` · **Mockup:** https://claude.ai/artifact/9RjLgzDSnNJDrvT5FXii6E

## Global Constraints

- Phone-only changes: below `lg` (< 1024 px); the compact property card applies below `sm` (< 640 px). Desktop (`lg:` and up) must render as today.
- No new product features; same data and actions, rearranged/resized.
- FSD layers (`pnpm lint:fsd` must stay at its current warnings, no new errors); shadcn/radix primitives in `shared/ui`; no workarounds.
- Every user-visible string through i18next with **both** `uz.json` and `ru.json` updated (`pnpm i18n:check`).
- Touch targets ≥ 44 px (`h-11`/`size-11`) on phones; inputs keep ≥ 16 px text.
- Bottom bars respect `env(safe-area-inset-bottom)`; requires `viewport-fit=cover`.
- Each element exists once in the DOM (no hidden duplicate copies for phone vs desktop).
- Commits only with the user's go-ahead (Task 8).

---

### Task 1: Bottom-sheet primitive + safe-area viewport

**Files:**
- Create: `web/src/shared/ui/sheet.tsx`
- Create: `web/src/shared/ui/sheet.test.tsx`
- Modify: `web/index.html:5`

**Interfaces:**
- Produces: `Sheet`, `SheetTrigger`, `SheetClose`, `SheetContent`, `SheetHeader`, `SheetTitle` from `@/shared/ui/sheet`. `SheetContent` is always a bottom sheet (max 85 dvh, rounded top, grab handle, safe-area bottom padding); pass `aria-describedby={undefined}` when the sheet has no description.

- [ ] **Step 1: Write the failing test** — `web/src/shared/ui/sheet.test.tsx`

```tsx
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "./sheet";

test("opens from its trigger as a named dialog and closes from SheetClose", async () => {
  render(
    <Sheet>
      <SheetTrigger>open</SheetTrigger>
      <SheetContent aria-describedby={undefined}>
        <SheetHeader><SheetTitle>Filtrlar</SheetTitle></SheetHeader>
        <SheetClose>done</SheetClose>
      </SheetContent>
    </Sheet>,
  );
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "open" }));
  expect(screen.getByRole("dialog", { name: "Filtrlar" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "done" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
```

- [ ] **Step 2: Run it — expect FAIL** (`Failed to resolve import "./sheet"`)

Run: `pnpm vitest run src/shared/ui/sheet.test.tsx`

- [ ] **Step 3: Implement** — `web/src/shared/ui/sheet.tsx`

```tsx
import * as React from "react"
import { Dialog as SheetPrimitive } from "radix-ui"

import { cn } from "@/shared/lib/utils"

/**
 * shadcn's Sheet (a radix Dialog docked to a screen edge), trimmed to the one variant the app
 * uses: a bottom sheet for phones. No built-in close button — every sheet renders its own
 * localized header with `SheetClose`. The bottom padding clears the iPhone home indicator
 * (`env(safe-area-inset-bottom)`, non-zero thanks to `viewport-fit=cover` in index.html).
 */
function Sheet({ ...props }: React.ComponentProps<typeof SheetPrimitive.Root>) {
  return <SheetPrimitive.Root data-slot="sheet" {...props} />
}

function SheetTrigger({ ...props }: React.ComponentProps<typeof SheetPrimitive.Trigger>) {
  return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />
}

function SheetClose({ ...props }: React.ComponentProps<typeof SheetPrimitive.Close>) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />
}

function SheetContent({ className, children, ...props }: React.ComponentProps<typeof SheetPrimitive.Content>) {
  return (
    <SheetPrimitive.Portal data-slot="sheet-portal">
      <SheetPrimitive.Overlay data-slot="sheet-overlay" className="fixed inset-0 z-50 bg-black/50" />
      <SheetPrimitive.Content
        data-slot="sheet-content"
        className={cn(
          "fixed inset-x-0 bottom-0 z-50 flex max-h-[85dvh] flex-col rounded-t-2xl bg-surface pb-[env(safe-area-inset-bottom)] text-ink shadow-lg outline-none",
          className
        )}
        {...props}
      >
        <div aria-hidden="true" className="mx-auto mt-2 h-1 w-10 flex-none rounded-full bg-line" />
        {children}
      </SheetPrimitive.Content>
    </SheetPrimitive.Portal>
  )
}

function SheetHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-header"
      className={cn("flex min-h-13 flex-none items-center gap-2 border-b border-line-soft pr-1.5 pl-4", className)}
      {...props}
    />
  )
}

function SheetTitle({ className, ...props }: React.ComponentProps<typeof SheetPrimitive.Title>) {
  return <SheetPrimitive.Title data-slot="sheet-title" className={cn("flex-1 text-lg font-bold", className)} {...props} />
}

export { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle, SheetTrigger }
```

- [ ] **Step 4: Safe-area viewport** — `web/index.html` line 5 becomes:

```html
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
```

- [ ] **Step 5: Run it — expect PASS**

Run: `pnpm vitest run src/shared/ui/sheet.test.tsx` → 1 passed.

---

### Task 2: App frame — phone tab bar, Menyu sheet, language switch moves into the frame

**Files:**
- Modify: `web/src/features/i18n/switch-language/ui.tsx`
- Create: `web/src/widgets/app-layout/ui/MobileMenu.tsx`
- Create: `web/src/widgets/app-layout/ui/BottomNav.tsx`
- Modify: `web/src/widgets/app-layout/ui/AppLayout.tsx`
- Modify: `web/src/widgets/app-layout/ui/Topbar.tsx`
- Modify (drop `LanguageSwitch` from `actions` + its import): `web/src/pages/{properties,duplicates,property,admin-sources,dashboard,call,settings,queue,bot-monitor}/ui.tsx`
- Modify: `web/src/shared/i18n/uz.json`, `web/src/shared/i18n/ru.json`
- Test: `web/src/widgets/app-layout/ui/AppLayout.test.tsx`

**Interfaces:**
- Consumes: Task 1's sheet.
- Produces: `AppLayout({ title, actions?, bottomNav?: boolean = true, children })` — `bottomNav={false}` drops the phone tab bar (task pages, Tasks 5–6). `LanguageSwitch({ size?: "sm" | "lg" })`. i18n keys `nav.sections`, `app.language`.

- [ ] **Step 1: Write the failing tests** — replace `web/src/widgets/app-layout/ui/AppLayout.test.tsx` with:

```tsx
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RouterProvider } from "atomic-router-react";
import { allSettled, fork } from "effector";
import { Provider } from "effector-react";
import { createMemoryHistory } from "history";
import { sessionRestored, type User } from "@/entities/session";
import { i18nReady } from "@/shared/i18n";
import { router } from "@/shared/router";
import { AppLayout } from "./AppLayout";

const admin: User = { id: "u1", phone: "+998900000001", name: "Aziz", role: "admin", locale: "uz" };
const agent: User = { ...admin, id: "u2", name: "Bekzod", role: "agent" };

async function mount(user: User, { bottomNav }: { bottomNav?: boolean } = {}) {
  const scope = fork();
  await allSettled(sessionRestored, { scope, params: user });
  await allSettled(router.setHistory, { scope, params: createMemoryHistory({ initialEntries: ["/properties"] }) });
  render(
    <Provider value={scope}>
      <RouterProvider router={router}>
        <AppLayout title="Uylar" actions={<button type="button">action</button>} bottomNav={bottomNav}>{null}</AppLayout>
      </RouterProvider>
    </Provider>,
  );
}

const sidebar = () => screen.getByRole("navigation", { name: "main" });
const tabBar = () => screen.getByRole("navigation", { name: "Bo'limlar" });

describe("AppLayout", () => {
  beforeAll(() => i18nReady);

  it("shows the title, the actions a page passes and the signed-in user", async () => {
    await mount(admin);
    expect(screen.getByRole("heading", { name: "Uylar" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "action" })).toBeInTheDocument();
    expect(screen.getByText("Aziz")).toBeInTheDocument();
    expect(screen.getByText("admin")).toBeInTheDocument();
    expect(screen.getByLabelText("Chiqish")).toBeInTheDocument();
    expect(within(sidebar()).getByRole("link", { name: "Manbalar" })).toHaveAttribute("href", "/admin/sources");
  });

  it("hides the admin-only sources link from an agent", async () => {
    await mount(agent);
    expect(within(sidebar()).getByRole("link", { name: "Uylar" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Manbalar" })).not.toBeInTheDocument();
  });

  it("carries the language switch itself, so pages no longer pass one", async () => {
    await mount(agent);
    expect(screen.getByRole("group", { name: "language" })).toBeInTheDocument();
  });

  it("puts the four daily screens and Menyu in the phone tab bar, lighting the open one", async () => {
    await mount(agent);
    const tabs = tabBar();
    expect(within(tabs).getByRole("link", { name: "Asosiy" })).toHaveAttribute("href", "/dashboard");
    expect(within(tabs).getByRole("link", { name: "Uylar" })).toHaveAttribute("href", "/properties");
    expect(within(tabs).getByRole("link", { name: "Navbat" })).toHaveAttribute("href", "/queue");
    expect(within(tabs).getByRole("link", { name: "Dublikatlar" })).toHaveAttribute("href", "/duplicates");
    expect(within(tabs).getByRole("link", { name: "Uylar" })).toHaveAttribute("aria-current", "page");
    expect(within(tabs).getByRole("link", { name: "Navbat" })).not.toHaveAttribute("aria-current");
    expect(within(tabs).getByRole("button", { name: "Menyu" })).toBeInTheDocument();
  });

  it("opens the Menyu sheet with the other sections, the language switch and logout", async () => {
    await mount(admin);
    await userEvent.click(within(tabBar()).getByRole("button", { name: "Menyu" }));
    const menu = screen.getByRole("dialog", { name: "Menyu" });
    expect(within(menu).getByText("Aziz")).toBeInTheDocument();
    expect(within(menu).getByRole("link", { name: "Xabarlar" })).toHaveAttribute("href", "/bot");
    expect(within(menu).getByRole("link", { name: "Manbalar" })).toHaveAttribute("href", "/admin/sources");
    expect(within(menu).getByRole("link", { name: "Sozlamalar" })).toHaveAttribute("href", "/settings");
    expect(within(menu).getByRole("group", { name: "language" })).toBeInTheDocument();
    expect(within(menu).getByRole("button", { name: "Chiqish" })).toBeInTheDocument();
  });

  it("keeps admin-only sections out of an agent's Menyu sheet", async () => {
    await mount(agent);
    await userEvent.click(within(tabBar()).getByRole("button", { name: "Menyu" }));
    const menu = screen.getByRole("dialog", { name: "Menyu" });
    expect(within(menu).getByRole("link", { name: "Xabarlar" })).toBeInTheDocument();
    expect(within(menu).queryByRole("link", { name: "Manbalar" })).not.toBeInTheDocument();
    expect(within(menu).queryByRole("link", { name: "Sozlamalar" })).not.toBeInTheDocument();
  });

  it("drops the tab bar on task pages that bring their own action bar", async () => {
    await mount(admin, { bottomNav: false });
    expect(screen.queryByRole("navigation", { name: "Bo'limlar" })).not.toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run — expect FAIL** (no `Bo'limlar` navigation, no language group in the frame)

Run: `pnpm vitest run src/widgets/app-layout`

- [ ] **Step 3: i18n keys** — add to `web/src/shared/i18n/uz.json`: in `"app"` add `"language": "Til"`; in `"nav"` add `"sections": "Bo'limlar"`. Add to `web/src/shared/i18n/ru.json`: in `"app"` add `"language": "Язык"`; in `"nav"` add `"sections": "Разделы"`.

- [ ] **Step 4: Language switch size** — replace the component in `web/src/features/i18n/switch-language/ui.tsx`:

```tsx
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
```

- [ ] **Step 5: Menyu sheet content** — `web/src/widgets/app-layout/ui/MobileMenu.tsx`

```tsx
import { Link } from "atomic-router-react";
import { useUnit } from "effector-react";
import { ChevronRight, LogOut, MessageSquare, Settings2, Sliders, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { $isAdmin, $user, logout } from "@/entities/session";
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
  const [user, isAdmin, doLogout] = useUnit([$user, $isAdmin, logout]);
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
```

- [ ] **Step 6: Tab bar** — `web/src/widgets/app-layout/ui/BottomNav.tsx`

```tsx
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
```

- [ ] **Step 7: Frame** — replace `web/src/widgets/app-layout/ui/AppLayout.tsx`:

```tsx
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
```

- [ ] **Step 8: Top bar** — replace `web/src/widgets/app-layout/ui/Topbar.tsx`:

```tsx
export function Topbar({ title, actions }: { title: string; actions?: React.ReactNode }) {
  return (
    <header className="flex min-h-14 flex-none items-center gap-4 border-b border-line bg-surface px-4 pt-[env(safe-area-inset-top)] lg:px-6">
      <h1 className="min-w-0 truncate text-lg font-semibold tracking-tight lg:text-xl">{title}</h1>
      <div className="flex-1" />
      {actions}
    </header>
  );
}
```

- [ ] **Step 9: Pages stop passing the switch** — in each page delete `import { LanguageSwitch } from "@/features/i18n/switch-language";` and change the `AppLayout` line:
  - `pages/properties/ui.tsx`: `actions={<><AddManualDialog /><LanguageSwitch /></>}` → `actions={<AddManualDialog />}`
  - `pages/admin-sources/ui.tsx`: `actions={<><AddTelegramDialog /><LanguageSwitch /></>}` → `actions={<AddTelegramDialog />}`
  - `pages/{duplicates,property,dashboard,call,settings,queue,bot-monitor}/ui.tsx`: remove ` actions={<LanguageSwitch />}`
  - (`pages/login/ui.tsx` keeps its own switch — it has no AppLayout.)

- [ ] **Step 10: Run — expect PASS**

Run: `pnpm vitest run src/widgets/app-layout src/pages` → all pass.

---

### Task 3: Uylar filters in a phone sheet

**Files:**
- Modify: `web/src/features/property/filters/model.ts` (after `$advancedCount`)
- Modify: `web/src/features/property/filters/ui.tsx`
- Modify: `web/src/pages/properties/ui.tsx`
- Modify: `web/src/shared/i18n/uz.json`, `web/src/shared/i18n/ru.json`
- Test: `web/src/features/property/filters/model.test.ts`, `web/src/features/property/filters/ui.test.tsx` (new)

**Interfaces:**
- Consumes: Task 1's sheet.
- Produces: `$activeFilterCount: Store<number>` (model); `FilterBar({ className?, onShowResults? })`; `FilterSheet` (internal to `ui.tsx`, rendered by `ResultsBar`). i18n key `properties.filters.title`.

- [ ] **Step 1: Failing model test** — append to `web/src/features/property/filters/model.test.ts` (add `$activeFilterCount, ownerOnlyToggled, priceChanged` to the `./model` import):

```ts
describe("$activeFilterCount", () => {
  it("counts every filter that is set — a price range once, the dialog's own filters included", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [], total: 0, page: 1, page_size: 20 }), { status: 200, headers: { "content-type": "application/json" } })));
    const scope = fork();
    expect(scope.getState($activeFilterCount)).toBe(0);
    await allSettled(districtToggled, { scope, params: "chilonzor" });
    await allSettled(roomsToggled, { scope, params: "2" });
    await allSettled(priceChanged, { scope, params: { min: "300", max: "800" } });
    await allSettled(ownerOnlyToggled, { scope });
    await allSettled(areaChanged, { scope, params: { min: "40", max: "" } });
    expect(scope.getState($activeFilterCount)).toBe(5);
  });
});
```

- [ ] **Step 2: Failing UI test** — `web/src/features/property/filters/ui.test.tsx`

```tsx
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { fork } from "effector";
import { Provider } from "effector-react";
import { $meta } from "@/entities/meta";
import { i18nReady } from "@/shared/i18n";
import { $district, $rooms } from "./model";
import { ResultsBar } from "./ui";

const META = { districts: ["chilonzor", "sergeli"], statuses: ["new", "active", "inactive"], source_kinds: ["olx", "telegram", "manual"], contact_classifications: ["owner", "agent", "unknown"] };

describe("phone filter sheet", () => {
  beforeAll(() => i18nReady);

  it("opens the filter rail from a Filtrlar button that counts active filters, and its results button closes it", async () => {
    const scope = fork({ values: [[$meta, META], [$district, "chilonzor"], [$rooms, "2"]] });
    render(<Provider value={scope}><ResultsBar /></Provider>);
    const open = screen.getByRole("button", { name: /Filtrlar/ });
    expect(open).toHaveTextContent("2");
    await userEvent.click(open);
    const sheet = screen.getByRole("dialog", { name: "Filtrlar" });
    expect(within(sheet).getByRole("checkbox", { name: "Sergeli" })).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole("button", { name: /ta uy/ }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
```

- [ ] **Step 3: Run both — expect FAIL**

Run: `pnpm vitest run src/features/property/filters` (`$activeFilterCount` not exported; no Filtrlar button)

- [ ] **Step 4: i18n** — `uz.json` `properties.filters` add `"title": "Filtrlar"`; `ru.json` `properties.filters` add `"title": "Фильтры"`.

- [ ] **Step 5: Model** — in `web/src/features/property/filters/model.ts`, directly after the `$advancedCount` declaration:

```ts
/** The phone "Filtrlar" button's badge: every filter that is set — each rail filter (a price
 * range counts once) plus the "More filters" dialog's own (`$advancedCount`). */
export const $activeFilterCount = combine(
  {
    district: $district, rooms: $rooms, status: $status, source: $source, ownerOnly: $ownerOnly, removed: $removed, q: $q,
    buildingType: $buildingType, notFirstFloor: $notFirstFloor, notTopFloor: $notTopFloor, hasPhotos: $hasPhotos,
    priceMin: $priceMin, priceMax: $priceMax, advanced: $advancedCount,
  },
  ({ priceMin, priceMax, advanced, ...rest }) =>
    Object.values(rest).filter((v) => v !== "").length + (priceMin !== "" || priceMax !== "" ? 1 : 0) + advanced,
);
```

- [ ] **Step 6: UI** — in `web/src/features/property/filters/ui.tsx`:
  - imports: add `import { useState } from "react";`, add `X` to the lucide import, add `import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/shared/ui/sheet";`, add `$activeFilterCount` to the `./model` import.
  - `FilterBar` signature and root:

```tsx
export function FilterBar({ className, onShowResults }: { className?: string; onShowResults?: () => void } = {}) {
```
```tsx
    <div className={cn("rounded-card border border-line bg-surface", className)}>
```
  - the rail's last button (replace the comment + button):

```tsx
        {/* Filters already apply live (debounced in ./model), so this isn't a real submit: on
            desktop it jumps to the results column; inside the phone sheet (`FilterSheet`) it
            closes the sheet. Reuses `properties.count` for its label. */}
        <Button type="button" className="w-full" onClick={() => (onShowResults ? onShowResults() : document.getElementById("properties-results")?.scrollIntoView({ behavior: "smooth", block: "start" }))}>
          {t("properties.count", { count: total })}
        </Button>
```
  - new component, placed right before `export function ResultsBar()`:

```tsx
/** Phones only (`lg:hidden`): the filter rail moves into a bottom sheet behind a "Filtrlar"
 * button whose badge counts the active filters; the rail's own results button closes it. */
function FilterSheet() {
  const { t } = useTranslation();
  const count = useUnit($activeFilterCount);
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button type="button" variant="outline" className="h-11 gap-2 lg:hidden">
          <SlidersHorizontal className="size-4" aria-hidden="true" />
          {t("properties.filters.title")}
          {count > 0 && <span className="num inline-flex min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-bold text-white">{count}</span>}
        </Button>
      </SheetTrigger>
      <SheetContent aria-describedby={undefined}>
        <SheetHeader>
          <SheetTitle>{t("properties.filters.title")}</SheetTitle>
          <SheetClose asChild>
            <Button variant="ghost" size="icon-lg" className="size-11" aria-label={t("app.close")}><X className="size-5" /></Button>
          </SheetClose>
        </SheetHeader>
        <div className="overflow-y-auto">
          <FilterBar className="rounded-none border-0" onShowResults={() => setOpen(false)} />
        </div>
      </SheetContent>
    </Sheet>
  );
}
```
  - `ResultsBar` body becomes:

```tsx
  return (
    <div className="flex flex-wrap items-center gap-3">
      <b className="text-lg font-extrabold tracking-tight">{t("properties.count", { count: total })}</b>
      <div className="flex w-full items-center gap-2 sm:ml-auto sm:w-auto">
        <FilterSheet />
        <Select value={sort || "last_seen"} onValueChange={onSort}>
          <SelectTrigger className="h-11 min-w-0 flex-1 sm:w-44 sm:flex-none lg:h-9" aria-label={t("properties.filters.sort")}><SelectValue /></SelectTrigger>
          <SelectContent>{(["last_seen", "first_seen", "price_asc", "price_desc"] as const).map((s) => <SelectItem key={s} value={s}>{t(`properties.sort.${s}`)}</SelectItem>)}</SelectContent>
        </Select>
        {/* no group-level aria-label: there is no dedicated "view mode" i18n key, and each
            button's own aria-label ("List"/"Map") is already a clear accessible name on its own */}
        <div className="flex items-center gap-0.5 rounded-md border border-line bg-surface p-0.5" role="group">
          <button type="button" aria-label={t("properties.map.list")} aria-pressed={view === "list"} className={cn("inline-flex size-10 items-center justify-center rounded text-muted-foreground lg:size-8", view === "list" ? "bg-accent text-accent-foreground" : "hover:bg-accent/50")} onClick={() => onViewChanged("list")}><LayoutGrid className="size-4" /></button>
          <button type="button" aria-label={t("properties.map.map")} aria-pressed={view === "map"} className={cn("inline-flex size-10 items-center justify-center rounded text-muted-foreground lg:size-8", view === "map" ? "bg-accent text-accent-foreground" : "hover:bg-accent/50")} onClick={() => onViewChanged("map")}><MapIcon className="size-4" /></button>
        </div>
      </div>
    </div>
  );
```

- [ ] **Step 7: Page** — in `web/src/pages/properties/ui.tsx` replace the layout comment block, `<aside …>` and results `<div …>` opening with:

```tsx
      {/* OLX mockup's `.list-layout` from `lg:` up: a sticky ~264px filter rail + the results
          column. Phones get the same rail inside `ResultsBar`'s Filtrlar sheet instead. */}
      <div className="grid gap-4 lg:grid-cols-[264px_1fr] lg:items-start">
        {/* The rail is taller than the viewport, so on lg+ it sticks and scrolls *within itself*
            (max-height = viewport minus the topbar + top offset), keeping its scroll from chaining
            to the results column. */}
        <aside className="hidden lg:sticky lg:top-6 lg:block lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto lg:overscroll-contain"><FilterBar /></aside>
        <div id={RESULTS_ANCHOR_ID} className="flex min-w-0 flex-col gap-3">
```
  and the map container line becomes:

```tsx
            ? <div className="h-[calc(100dvh-17rem)] min-h-80 lg:h-[calc(100vh-11rem)] lg:min-h-[440px]"><PropertyMap /></div>
```
  and the loading skeleton's `className="h-72 rounded-card"` becomes `className="h-28 rounded-card sm:h-72"`.

- [ ] **Step 8: Run — expect PASS**

Run: `pnpm vitest run src/features/property/filters src/pages/properties` → all pass.

---

### Task 4: Compact property cards on phones

**Files:**
- Modify: `web/src/widgets/property-card-list/ui/PropertyCardList.tsx`
- Test: existing `web/src/widgets/property-card-list/ui/PropertyCardList.test.tsx` (layout-only change: same DOM, so the existing assertions are the regression guard; jsdom has no layout to assert on).

- [ ] **Step 1: Restyle below `sm`** — in `PropertyCardList.tsx`:
  - the `<Link …>` className → `"flex flex-row gap-3 overflow-hidden rounded-card border border-line bg-surface p-2 text-ink transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-lg sm:flex-col sm:gap-0 sm:p-0"`
  - the photo box className → `"relative h-24 w-28 shrink-0 overflow-hidden rounded-lg bg-surface-soft sm:aspect-[4/3] sm:h-auto sm:w-full sm:rounded-none"`
  - the text column className `"flex flex-1 flex-col gap-1.5 p-3"` → `"flex min-w-0 flex-1 flex-col gap-1 sm:gap-1.5 sm:p-3"`
  - the price span `text-xl` → `text-lg sm:text-xl`
  - the so'm span className → `"num ml-auto hidden text-xs font-medium text-muted-foreground sm:inline"`
  - update the component doc comment's first sentence to: "The OLX-style card grid — photo-top cards from `sm:` up, a compact photo-left row on phones (~4–5 per screen); the sole rendering of the properties list."

- [ ] **Step 2: Run — expect PASS**

Run: `pnpm vitest run src/widgets/property-card-list src/pages/properties` → all pass.

---

### Task 5: Apartment page — phone order + sticky call bar

**Files:**
- Create: `web/src/widgets/property-header/lib/phone.ts`
- Modify: `web/src/widgets/property-header/ui/PropertySidebar.tsx` (use the shared helpers)
- Create: `web/src/widgets/property-header/ui/CallBar.tsx`, `web/src/widgets/property-header/ui/CallBar.test.tsx`
- Modify: `web/src/widgets/property-header/index.ts`
- Modify: `web/src/pages/property/ui.tsx`

**Interfaces:**
- Consumes: Task 2's `AppLayout bottomNav`.
- Produces: `maskPhone(identifier: string): string`, `resolvePhone(detail: PropertyDetail): string | null` (`widgets/property-header/lib/phone`); `CallBar({ detail }: { detail: PropertyDetail })` exported from `@/widgets/property-header`.

- [ ] **Step 1: Failing test** — `web/src/widgets/property-header/ui/CallBar.test.tsx`

```tsx
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PropertyDetail } from "@/entities/property";
import { i18nReady } from "@/shared/i18n";
import { CallBar } from "./CallBar";

const base = {
  id: "p1", status: "active", district: "chilonzor", rooms: 2, floor: 3, total_floors: 9, area_sqm: 54,
  price_usd_min_minor: 45000, source_removed: false, needs_recheck: false,
  first_seen_at: "2026-08-12T09:00:00Z", last_seen_at: "2026-08-29T12:40:00Z", listing_count: 2, source_kinds: ["olx", "telegram"],
  probable_owner: { contact_id: "c1", kind: "phone", identifier: "+998908112437", display_name: null, classification: "owner", agency_score: 0.1, confidence: 0.8 },
  photo_url: null, last_status_event: null,
  latitude: null, longitude: null, location_label: null, location_radius_m: null,
  building_type: null, is_furnished: null, renovation: null, year_built: null,
  listings: [], status_events: [], duplicates: [],
} as PropertyDetail;

describe("CallBar", () => {
  beforeAll(() => i18nReady);

  it("shows the price and the owner's classification, and reveals the number before calling", async () => {
    render(<CallBar detail={base} />);
    expect(screen.getByText("$450")).toBeInTheDocument();
    expect(screen.getByText("Egasi")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Telefonni ko'rsatish" }));
    expect(screen.getByRole("link", { name: "Hozir qo'ng'iroq qilish" })).toHaveAttribute("href", "tel:+998908112437");
  });

  it("disables the reveal when the property has no number to call", () => {
    render(<CallBar detail={{ ...base, probable_owner: null }} />);
    expect(screen.getByRole("button", { name: "Telefonni ko'rsatish" })).toBeDisabled();
  });
});
```

- [ ] **Step 2: Run — expect FAIL** (`./CallBar` missing)

Run: `pnpm vitest run src/widgets/property-header`

- [ ] **Step 3: Shared helpers** — `web/src/widgets/property-header/lib/phone.ts` (moved verbatim from `PropertySidebar.tsx`):

```ts
import type { PropertyDetail } from "@/entities/property";

/** "+998908112437" -> "+998 90 ••• •• 37". Display-only theatre: the API already hands us the
 * real number (there is no partially-redacted wire format) — "reveal" is a click, not a fetch. */
export function maskPhone(identifier: string): string {
  const m = /^\+998(\d{2})(\d{3})(\d{2})(\d{2})$/.exec(identifier);
  return m ? `+998 ${m[1]} ••• •• ${m[4]}` : identifier;
}

/** The probable owner's number, or — failing that — the first contact off any listing. Null
 * when the property has neither, which keeps the contact row masked forever (nothing to reveal). */
export function resolvePhone(detail: PropertyDetail): string | null {
  return detail.probable_owner?.identifier ?? detail.listings.flatMap((l) => l.contacts)[0]?.identifier ?? null;
}
```
  In `PropertySidebar.tsx` delete the local `maskPhone` and `resolvePhone` (with their doc comments) and add `import { maskPhone, resolvePhone } from "../lib/phone";`.

- [ ] **Step 4: Call bar** — `web/src/widgets/property-header/ui/CallBar.tsx`

```tsx
import { useState } from "react";
import { Phone } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { PropertyDetail } from "@/entities/property";
import { classificationKey } from "@/shared/i18n";
import { cn, formatUsdFromMinor } from "@/shared/lib";
import { Button } from "@/shared/ui/button";
import { resolvePhone } from "../lib/phone";

const CLASSIFICATION_STYLES: Record<"owner" | "agent" | "unknown", string> = {
  owner: "bg-owner-bg text-owner",
  agent: "bg-agent-bg text-agent",
  unknown: "bg-status-new-bg text-status-new",
};

/**
 * Phones only (`lg:hidden`): the apartment page's sticky bottom bar — price, the probable
 * owner's classification and the call action, always under the thumb. Same reveal-then-call
 * flow as `PropertySidebar` (the reveal is display-only). It sticks to the bottom of AppLayout's
 * scrolling section, which this page renders without the tab bar (`bottomNav={false}`); the
 * negative margins cancel that section's padding so the bar spans edge to edge.
 */
export function CallBar({ detail }: { detail: PropertyDetail }) {
  const { t } = useTranslation();
  const [revealed, setRevealed] = useState(false);
  const phone = resolvePhone(detail);
  const owner = detail.probable_owner;
  return (
    <div className="sticky bottom-0 z-10 -mx-4 -mb-4 mt-auto flex items-center gap-3 border-t border-line bg-surface px-4 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] shadow-[0_-4px_14px_rgba(21,33,30,0.08)] lg:hidden">
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="flex items-baseline gap-1">
          <span className="num text-xl font-extrabold tracking-tight text-price">{formatUsdFromMinor(detail.price_usd_min_minor)}</span>
          <span className="text-xs font-semibold text-muted-foreground">{t("property.perMonth")}</span>
        </span>
        {owner && <span className={cn("w-fit rounded-md px-2 py-0.5 text-[11px] font-bold", CLASSIFICATION_STYLES[owner.classification])}>{t(classificationKey(owner.classification))}</span>}
      </div>
      {revealed && phone ? (
        <Button asChild className="h-12 px-5 text-base">
          <a href={`tel:${phone}`}><Phone className="size-4" />{t("properties.callNow")}</a>
        </Button>
      ) : (
        <Button type="button" className="h-12 px-5 text-base" disabled={!phone} onClick={() => setRevealed(true)}>
          <Phone className="size-4" />{t("properties.showPhone")}
        </Button>
      )}
    </div>
  );
}
```
  `web/src/widgets/property-header/index.ts` adds `export { CallBar } from "./ui/CallBar";`.

- [ ] **Step 5: Page** — `web/src/pages/property/ui.tsx`: import `CallBar` alongside `PropertyHeader, PropertySidebar`; the return becomes:

```tsx
  return (
    <AppLayout title={title} bottomNav={false}>
      <Link to={routes.properties} className="inline-flex min-h-11 items-center gap-1 text-sm text-primary lg:min-h-0"><ArrowLeft className="size-4" />{t("property.back")}</Link>
      {!detail
        ? (pending ? <Skeleton className="h-64 w-full" /> : <p className="text-muted-foreground">{t("property.notFound")}</p>)
        : (
          <>
            {/* The OLX two-column detail layout from `lg:` up: a main column plus a sticky
                price/contact/CRM sidebar. On phones the main column dissolves (`contents`) so its
                parts and the sidebar form one stack — photos → price/owner → listings →
                contacts/history — and `CallBar` keeps price + call under the thumb. */}
            <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
              <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-3">
                <div className="order-1 min-w-0 lg:order-none"><PropertyHeader detail={detail} /></div>
                <div className="order-3 min-w-0 lg:order-none"><ListingsList listings={detail.listings} duplicates={detail.duplicates} /></div>
                <div className="order-4 grid gap-3 sm:grid-cols-2 lg:order-none">
                  <ContactsList detail={detail} />
                  <StatusTimeline events={detail.status_events} />
                </div>
              </div>
              <PropertySidebar detail={detail} className="order-2 lg:order-none lg:sticky lg:top-0" />
            </div>
            <CallBar detail={detail} />
          </>
        )}
    </AppLayout>
  );
```

- [ ] **Step 6: Run — expect PASS**

Run: `pnpm vitest run src/widgets/property-header src/pages/property` → all pass.

---

### Task 6: Navbat buttons + call-result page

**Files:**
- Modify: `web/src/pages/queue/ui/QueueCard.tsx`
- Modify: `web/src/pages/call/ui.tsx`, `web/src/pages/call/ui/CallHeader.tsx`
- Modify: `web/src/features/call/log-result/ui.tsx`
- Test: `web/src/pages/call/index.test.tsx`

**Interfaces:** Consumes Task 2's `AppLayout bottomNav`.

- [ ] **Step 1: Failing test** — add inside the `describe` of `web/src/pages/call/index.test.tsx`:

```tsx
  it("makes the owner's number tappable to call again, and drops the tab bar for its own save bar", async () => {
    await mount("/queue/1042");
    expect(screen.getByRole("link", { name: "+998 90 811 24 37" })).toHaveAttribute("href", "tel:+998908112437");
    expect(screen.queryByRole("navigation", { name: "Bo'limlar" })).not.toBeInTheDocument();
  });
```

- [ ] **Step 2: Run — expect FAIL** (phone is plain text; tab bar present)

Run: `pnpm vitest run src/pages/call`

- [ ] **Step 3: Call page** — in `web/src/pages/call/ui.tsx`: add `Phone` to the lucide import; `<AppLayout title={title}>` → `<AppLayout title={title} bottomNav={false}>`; the back link gets `className="inline-flex min-h-11 items-center gap-1 text-sm text-primary lg:min-h-0"`; the phone span becomes:

```tsx
                {item.owner.phone
                  ? <a href={`tel:${item.owner.phone}`} className="num inline-flex min-h-11 items-center gap-2 font-mono text-primary lg:min-h-0"><Phone className="size-4" aria-hidden="true" />{formatPhone(item.owner.phone)}</a>
                  : <span className="num font-mono">—</span>}
```

- [ ] **Step 4: Hide the placeholder photo grid on phones** — in `CallHeader.tsx` the grid's className `"grid grid-cols-[2fr_1fr] grid-rows-[96px_96px] gap-1.5 lg:grid-rows-[160px_160px]"` → `"hidden grid-cols-[2fr_1fr] gap-1.5 lg:grid lg:grid-rows-[160px_160px]"`.

- [ ] **Step 5: Sticky save on phones** — in `web/src/features/call/log-result/ui.tsx` the last block becomes:

```tsx
      {/* Phones: stuck to the bottom of AppLayout's scrolling section (this page has no tab bar),
          edge to edge via negative margins; from `lg:` up it flows in the form as before. */}
      <div className="sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-col gap-1.5 border-t border-line bg-surface px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] lg:static lg:m-0 lg:border-0 lg:bg-transparent lg:p-0">
        <Button size="lg" className="h-12 lg:h-10" disabled={!outcome || pending} onClick={() => submit({ queueItemId })}>
          {t("call.save", { status: statusLabel })}
        </Button>
        <p className="text-center text-xs text-muted-foreground">{t("call.saveFootnote")}</p>
      </div>
```

- [ ] **Step 6: Queue card buttons** — in `QueueCard.tsx`:
  - call link: `cn(buttonVariants({ size: "sm" }), "flex-1")` → `cn(buttonVariants({ size: "sm" }), "h-11 flex-1 lg:h-8")`
  - result link: `cn(buttonVariants({ size: "sm", variant: "secondary" }), "flex-1")` → `cn(buttonVariants({ size: "sm", variant: "secondary" }), "h-11 flex-1 lg:h-8")`
  - `<TakeButton id={item.id} variant="new" />` → `<TakeButton id={item.id} variant="new" className="h-11 flex-1 lg:h-8 lg:flex-none" />` (same for `variant="retry"`)
  - locked button `className="flex-1"` → `className="h-11 flex-1 lg:h-8"`

- [ ] **Step 7: Run — expect PASS**

Run: `pnpm vitest run src/pages/call src/pages/queue src/features/call` → all pass.

---

### Task 7: Dublikatlar — comparison first, folded list, sticky decisions

**Files:**
- Modify: `web/src/pages/duplicates/ui.tsx`, `web/src/pages/duplicates/ui/QueuePanel.tsx`, `web/src/pages/duplicates/ui/ComparePanel.tsx`
- Modify: `web/src/features/duplicate/decide/ui.tsx`
- Test: `web/src/pages/duplicates/index.test.tsx`

- [ ] **Step 1: Failing test** — add inside the `describe` of `web/src/pages/duplicates/index.test.tsx`:

```tsx
  it("reads the comparison before the review list, and folds the list behind a toggle on phones", async () => {
    mount();
    const comparison = screen.getByRole("heading", { name: "Bu ikki e'lon bitta uymi?" });
    const list = screen.getByRole("heading", { name: "Ko'rib chiqish navbati" });
    expect(comparison.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const toggle = screen.getByRole("button", { name: "Ko'rib chiqish navbati" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
  });
```

- [ ] **Step 2: Run — expect FAIL** (list renders first; no toggle)

Run: `pnpm vitest run src/pages/duplicates`

- [ ] **Step 3: Page order** — in `web/src/pages/duplicates/ui.tsx` the grid becomes:

```tsx
      {/* Phones read the comparison first (DOM order) with the review list folded under it;
          from `lg:` up the list moves back to the left column. */}
      <div className="grid gap-3 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
        {pending && pairs.length === 0 ? (
          <>
            <Skeleton className="h-[520px] rounded-card" />
            <Skeleton className="h-[520px] rounded-card lg:order-first" />
          </>
        ) : (
          <>
            <ComparePanel />
            <div className="lg:order-first"><QueuePanel /></div>
          </>
        )}
      </div>
```

- [ ] **Step 4: Folding list** — in `QueuePanel.tsx`: add `import { useState } from "react";` and `import { ChevronDown } from "lucide-react";`; the component body becomes:

```tsx
export function QueuePanel() {
  const { t } = useTranslation();
  const [pairs, index, thresholds, decidedRecent, select] = useUnit([$pairs, $index, $thresholds, $decidedRecent, pairSelected]);
  // Phones fold the list (it sits under the comparison there); from `lg:` up it is always open.
  const [open, setOpen] = useState(false);
  const visible = pairs.slice(0, VISIBLE);
  const hidden = pairs.length - visible.length;
  const pick = (i: number) => {
    select(i);
    // bring the newly loaded pair into view — on phones it sits above this list
    document.getElementById("duplicates-compare")?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  };
  return (
    <div className="flex h-fit flex-col gap-3 rounded-card border border-line bg-surface p-3.5">
      <div className="flex items-center gap-2">
        <h2 className="text-sm font-semibold">{t("duplicates.queue.title")}</h2>
        <Badge variant="secondary">{pairs.length}</Badge>
        <button type="button" aria-expanded={open} aria-label={t("duplicates.queue.title")} onClick={() => setOpen((v) => !v)} className="ml-auto flex size-11 items-center justify-center rounded-lg text-muted-foreground lg:hidden">
          <ChevronDown className={cn("size-5 transition-transform", open && "rotate-180")} aria-hidden="true" />
        </button>
      </div>
      <div className={cn("flex-col gap-3", open ? "flex" : "hidden lg:flex")}>
        <div className="flex flex-col gap-2">
          {visible.map((pair, i) => (
            <QueueRow key={pair.id} pair={pair} active={i === index} onSelect={() => pick(i)} />
          ))}
        </div>
        {hidden > 0 && <span className="text-xs text-muted-foreground">{t("duplicates.queue.more", { count: hidden })}</span>}
        <Separator />
        <div className="flex flex-col gap-1 text-xs text-muted-foreground">
          <span>{t("duplicates.queue.recent", { days: decidedRecent.days, count: decidedRecent.count, pct: decidedRecent.mergedPct })}</span>
          <span>{t("duplicates.queue.thresholds", { auto: thresholds.auto.toFixed(2), low: thresholds.low.toFixed(2), high: thresholds.high.toFixed(2) })}</span>
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 5: Compare anchor + sticky decisions** — in `ComparePanel.tsx` the root `<div className="flex flex-col gap-3">` → `<div id="duplicates-compare" className="flex scroll-mt-4 flex-col gap-3">`, and `<DecisionButtons />` becomes:

```tsx
      {/* Phones: stuck above the tab bar while the pair is reviewed; flows normally from `lg:` up. */}
      <div className="sticky bottom-0 z-10 -mx-4 border-t border-line bg-surface px-4 py-3 lg:static lg:mx-0 lg:border-0 lg:bg-transparent lg:p-0">
        <DecisionButtons />
      </div>
```
  In `web/src/features/duplicate/decide/ui.tsx` both buttons get `className="h-12 flex-1 lg:h-10 lg:flex-none"`.

- [ ] **Step 6: Run — expect PASS**

Run: `pnpm vitest run src/pages/duplicates src/features/duplicate` → all pass.

---

### Task 8: Full check, deploy, commit

- [ ] **Step 1: Full suite** — Run: `pnpm check` → typecheck clean, steiger with only the pre-existing warnings, all tests pass, `i18n ok`, api check ok, build ok.
- [ ] **Step 2: Deploy** — copy the changed `web/` files and `docs/` to `/srv/realtor-app` on the server (or push + pull once commits are approved), then `docker compose -f deploy/docker-compose.yml --env-file .env build caddy && docker compose -f deploy/docker-compose.yml --env-file .env up -d caddy`; confirm the live bundle contains `Bo'limlar`.
- [ ] **Step 3: Phone check** — the user opens the app on a phone (Ctrl+Shift+R / reload) and walks: tab bar → Uylar → Filtrlar → card → Qo'ng'iroq → Navbat → Natija → Dublikatlar → Menyu.
- [ ] **Step 4: Commit (only with the user's go-ahead)** — one commit per task, e.g. `git add web/src/shared/ui/sheet.tsx web/src/shared/ui/sheet.test.tsx web/index.html && git commit -m "feat(web): bottom-sheet primitive + safe-area viewport"`, then app frame, filters, cards, apartment page, queue/call, duplicates, plus the spec/plan docs.
