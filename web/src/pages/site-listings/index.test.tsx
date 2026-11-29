import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RouterProvider } from "atomic-router-react";
import { allSettled, fork } from "effector";
import { Provider } from "effector-react";
import { createMemoryHistory } from "history";
import type { SitePublication } from "@/entities/publication";
import { sessionRestored } from "@/entities/session";
import { i18nReady } from "@/shared/i18n";
import { router } from "@/shared/router";
import { fetchListFx, listOpened, SiteListingsPage } from ".";

const WHOLE = { fit: "contain", zoom: 1, x: 50, y: 50 } as const;
const ROWS: SitePublication[] = [
  {
    id: "pub-1", kind: "property", property_id: "p1", status: "published", slug: "yakkasaroy-a1b2c3", title: "2 xonali kvartira, Yakkasaroy", cover_url: null,
    cover_layout: WHOLE, deal_type: "rent", property_type: "apartment", district: "yakkasaroy", price_usd_minor: 50000, show_price: true, visible: true,
    hidden_reason: null, request_count: 2, contact_name: "Aziz", updated_at: "2026-11-28T08:00:00Z", published_at: "2026-11-27T09:00:00Z",
  },
  {
    id: "m1", kind: "manual", property_id: null, status: "draft", slug: null, title: "", cover_url: null, cover_layout: WHOLE, deal_type: "sale",
    property_type: "house", district: null, price_usd_minor: null, show_price: false, visible: false, hidden_reason: null, request_count: 0,
    contact_name: null, updated_at: "2026-11-28T09:00:00Z", published_at: null,
  },
];

async function mount(tabs: string[] = []) {
  const scope = fork({ handlers: [[fetchListFx, async (tab: string) => { tabs.push(tab); return ROWS; }]] });
  await allSettled(sessionRestored, { scope, params: { id: "u1", phone: "+998900000001", name: "Aziz", role: "agent", locale: "uz" } });
  await allSettled(router.setHistory, { scope, params: createMemoryHistory({ initialEntries: ["/site/listings"] }) });
  await allSettled(listOpened, { scope });
  render(<Provider value={scope}><RouterProvider router={router}><SiteListingsPage /></RouterProvider></Provider>);
}

describe("SiteListingsPage", () => {
  beforeAll(() => i18nReady);

  it("lists both kinds with their status, source and edit links", async () => {
    await mount();
    const [published, draft] = screen.getAllByRole("article");
    expect(within(published!).getByText("Obyektdan")).toBeInTheDocument();
    expect(within(published!).getByText("Saytda")).toBeInTheDocument();
    expect(within(published!).getByText("2 ta so'rov")).toBeInTheDocument();
    expect(within(published!).getByRole("link", { name: "Tahrirlash" })).toHaveAttribute("href", "/properties/p1/publish");
    expect(within(published!).getByRole("link", { name: "Saytda ochish" })).toHaveAttribute("href", "/elon/yakkasaroy-a1b2c3");
    expect(within(draft!).getByText("Qo'lda")).toBeInTheDocument();
    expect(within(draft!).getByText("Nomsiz qoralama")).toBeInTheDocument();
    expect(within(draft!).getByText("narx saytda yashirin")).toBeInTheDocument();
    expect(within(draft!).getByRole("link", { name: "Tahrirlash" })).toHaveAttribute("href", "/site/listings/m1");
    expect(within(draft!).queryByRole("link", { name: "Saytda ochish" })).not.toBeInTheDocument();
  });

  it("filters by status and opens a blank hand-made listing", async () => {
    const tabs: string[] = [];
    await mount(tabs);
    await userEvent.click(screen.getByRole("tab", { name: "Qoralama" }));
    expect(tabs).toEqual(["all", "draft"]);
    // only a blank editor: no draft until its first photo, save or publish
    expect(screen.getByRole("link", { name: "Qo'lda e'lon" })).toHaveAttribute("href", "/site/listings/new");
  });
});
