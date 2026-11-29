import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RouterProvider } from "atomic-router-react";
import { allSettled, fork } from "effector";
import { Provider } from "effector-react";
import { createMemoryHistory } from "history";
import { sessionRestored } from "@/entities/session";
import { $newRequests, $requests, calledFx, fetchCountFx, fetchRequestsFx, takeFx, type RequestTab, type SiteRequest } from "@/entities/site-request";
import { i18nReady } from "@/shared/i18n";
import { router } from "@/shared/router";
import { RequestsPage } from ".";

const req = (over: Partial<SiteRequest>): SiteRequest => ({
  id: "r1", created_at: new Date(Date.now() - 12 * 60_000).toISOString(), name: "Dilnoza", phone: "+998901112241", message: "Ertaga ko'rsa bo'ladimi?", wish: "", status: "new",
  listing: { publication_id: "pub1", kind: "property", property_id: "p1", slug: "yakkasaroy-a1b2c3", title: "2 xonali kvartira, Yakkasaroy", cover_url: null, price_usd_minor: 50000, deal_type: "rent" },
  assigned_user_id: "u1", assigned_name: "Aziz", called_at: null, called_by_name: null, ...over,
});
const GENERAL = req({ id: "r2", name: "Bekzod", phone: "+998930004517", message: "", wish: "3 xonali, Chilonzor, $700 gacha", listing: null, assigned_user_id: null, assigned_name: null });

async function mount(tabs: RequestTab[] = []) {
  const scope = fork({
    values: [[$requests, [req({}), GENERAL]], [$newRequests, 2]],
    handlers: [
      [fetchRequestsFx, async (tab: RequestTab) => { tabs.push(tab); return []; }],
      [fetchCountFx, async () => 1],
      [takeFx, async (id: string) => ({ ...GENERAL, id, assigned_user_id: "u1", assigned_name: "Aziz" })],
      [calledFx, async (id: string) => ({ ...req({}), id, status: "called", called_at: new Date().toISOString(), called_by_name: "Aziz" })],
    ],
  });
  await allSettled(sessionRestored, { scope, params: { id: "u1", phone: "+998900000001", name: "Aziz", role: "agent", locale: "uz" } });
  await allSettled(router.setHistory, { scope, params: createMemoryHistory({ initialEntries: ["/requests"] }) });
  render(<Provider value={scope}><RouterProvider router={router}><RequestsPage /></RouterProvider></Provider>);
  return scope;
}

describe("RequestsPage", () => {
  beforeAll(() => i18nReady);

  it("shows a listing request: who, the listing, the question and how to call", async () => {
    await mount();
    const row = screen.getByText("Dilnoza").closest("article")!;
    expect(within(row).getByRole("link", { name: "2 xonali kvartira, Yakkasaroy" })).toHaveAttribute("href", "/elon/yakkasaroy-a1b2c3");
    expect(within(row).getByText("Ertaga ko'rsa bo'ladimi?")).toBeInTheDocument();
    expect(within(row).getByText("Rieltor: Aziz")).toBeInTheDocument();
    expect(within(row).getByRole("link", { name: "Qo'ng'iroq qilish" })).toHaveAttribute("href", "tel:+998901112241");
    expect(within(row).getByText("Saytdan · 12 daqiqa oldin")).toBeInTheDocument();
  });

  it("closes a request once called", async () => {
    await mount();
    const row = screen.getByText("Dilnoza").closest("article")!;
    await userEvent.click(within(row).getByRole("button", { name: "Qo'ng'iroq qildim" }));
    expect(await within(row).findByText(/Aziz qo'ng'iroq qildi/)).toBeInTheDocument();
  });

  it("lets a realtor take a general request", async () => {
    await mount();
    const row = screen.getByText("Bekzod").closest("article")!;
    expect(within(row).getByText("Umumiy so'rov")).toBeInTheDocument();
    expect(within(row).getByText("3 xonali, Chilonzor, $700 gacha")).toBeInTheDocument();
    await userEvent.click(within(row).getByRole("button", { name: "Men olaman" }));
    expect(await within(row).findByText("Rieltor: Aziz")).toBeInTheDocument();
  });

  it("loads the chosen tab and counts the new requests in the sidebar", async () => {
    const tabs: RequestTab[] = [];
    await mount(tabs);
    expect(screen.getByRole("link", { name: /So'rovlar\s*2/ })).toHaveAttribute("href", "/requests");
    await userEvent.click(screen.getByRole("button", { name: "Qo'ng'iroq qilindi" }));
    expect(tabs).toEqual(["called"]);
  });
});
