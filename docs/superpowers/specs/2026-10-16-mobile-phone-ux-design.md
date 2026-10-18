# Mobile (phone) UX for the web app — design

**Date:** 2026-10-16 · **Status:** approved by the user (mockup reviewed)
**Mockup (clickable):** https://claude.ai/artifact/9RjLgzDSnNJDrvT5FXii6E

## Goal

Agents work from their phones. Today every screen *fits* a phone (grids collapse, tables
scroll) but the key actions sit in the wrong place: filters render under all results, the
apartment page's price/owner/"call" block is at the very bottom, the menu button is top-right,
and buttons are ~32 px. Make the existing app genuinely usable one-handed on a phone.

## Scope and rules

- Only below the `lg` breakpoint (< 1024 px). **Desktop stays exactly as it is.**
- No new product features: same data, same actions, rearranged and resized for phones.
- Existing stack and conventions: React + TS, FSD layers, Effector, shadcn/radix, Tailwind v4,
  i18next with uz/ru parity (`pnpm i18n:check`), no workarounds.
- Touch targets ≥ 44 px; inputs ≥ 16 px font (no iOS zoom); `dvh` heights and safe-area
  insets so mobile browser bars and the iPhone home indicator never hide content.

## Design

### App frame (all authenticated screens)
- **Bottom tab bar** (phones only): Asosiy · Uylar · Navbat · Dublikatlar · Menyu
  (dashboard, properties, queue, duplicates, menu). Active tab highlighted; `aria-current`.
- **Menyu** opens a bottom sheet: user card, Xabarlar, Manbalar/Sozlamalar (admin only, same
  rule as the sidebar), language switch, Chiqish. The top-right ☰ button goes away; the
  desktop sidebar is unchanged.
- **Top bar** on phones: title + the page's own action only; the per-page language switch
  moves into the Menyu sheet.
- **Task pages** (apartment page, call-result page) replace the tab bar with their own sticky
  action bar; the back arrow returns.
- Layout height `h-dvh`; content area padded so the tab bar / action bar never covers it;
  bottom bars respect `env(safe-area-inset-bottom)`.

### Uylar (properties)
- Phones: a **Filtrlar** button (with active-filter count) next to sort and list/map; it opens
  the existing filter rail inside a bottom sheet whose primary button ("Natijalarni
  ko'rsatish") closes it. The in-page rail is desktop-only.
- **Compact cards** on phones: photo left (~112 px), price, rooms·floor·area, district, status
  and owner/realtor badge right — ~4–5 apartments per screen. Desktop keeps the photo cards.
- Map view fills the available height; the cluster list / pin popup fit the phone width.

### Uy (apartment page)
- Phones: price/owner summary right after the photos; sticky bottom bar with price + owner
  badge + **Qo'ng'iroq qilish** (`tel:`; "Telefonni ko'rsatish" first when the number is still
  hidden — same reveal flow as the sidebar).

### Navbat (queue) and call result
- Queue card buttons 44 px+ on phones.
- Call page: the owner phone becomes a `tel:` link; the placeholder photo grid is hidden on
  phones; the save button sits in a sticky bottom bar.

### Dublikatlar
- Phones: the comparison (pair heading, pager, A/B, breakdown) comes first; the review list
  is a collapsible section below it; the decision buttons sit in a sticky bar above the tab
  bar.

### Other screens
Asosiy, Xabarlar, Manbalar, Sozlamalar, login: already stack; only the frame changes
(tab bar, `dvh`, top bar).

## Components (new / changed)
- `shared/ui/sheet.tsx` — shadcn Sheet (radix Dialog), bottom side.
- `widgets/app-layout`: `BottomNav` (tab bar), `MobileMenu` (Menyu sheet content), `AppLayout`
  gains an optional `mobileBar` slot (task pages) and loses the ☰ button.
- `features/property/filters`: `FilterSheet` (button + count + sheet wrapping `FilterBar`).
- `widgets/property-card-list`: compact phone layout of the same card.
- `widgets/property-header`: `CallBar` (sticky phone bar) sharing the reveal/call logic with
  `PropertySidebar`.
- Page edits: properties, property, queue card, call, duplicates.

## Testing
- Vitest + Testing Library for every new component and changed behaviour (tab bar items +
  admin rule + active state; Menyu sheet; filter sheet open/close/count; call bar reveal → call
  link; call page `tel:` link; duplicates order).
- `pnpm check` (typecheck, FSD lint, all tests, i18n parity, API client check, build).
- After deploy, the user checks on a real phone.
