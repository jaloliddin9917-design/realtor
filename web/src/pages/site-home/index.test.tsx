import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RouterProvider } from "atomic-router-react";
import { allSettled, fork } from "effector";
import { Provider } from "effector-react";
import { createMemoryHistory } from "history";
import { $listingsPage, $site, type PublicCard, type PublicListingsPage } from "@/entities/site";
import { sendRequestFx } from "@/features/site/request-form";
import { i18n, i18nReady } from "@/shared/i18n";
import { router } from "@/shared/router";
import { SiteHomePage } from ".";

const card = (over: Partial<PublicCard>): PublicCard => ({
  slug: "yakkasaroy-a1b2c3", title: "2 xonali kvartira, Yakkasaroy", cover_url: "https://cdn.example/a.jpg", cover_layout: { fit: "contain", zoom: 1, x: 50, y: 50 }, photo_count: 8,
  deal_type: "rent", property_type: "apartment", district: "yakkasaroy", rooms: 2, area_sqm: 60, floor: 5, total_floors: 6,
  land_area_sotix: null, subtypes: [], price_usd_minor: 50000, checked_at: "2026-11-27T06:20:00Z", published_at: "2026-11-27T05:00:00Z", ...over,
});
const PAGE: PublicListingsPage = {
  items: [card({}), card({ slug: "mirobod-x1y2z3", title: "Hovli uy, Mirobod", property_type: "house", district: "mirobod", rooms: 6, area_sqm: 180, land_area_sotix: 6, floor: null, total_floors: 2, price_usd_minor: null, checked_at: null })],
  total: 2, page: 1, page_size: 12,
  counts: [{ property_type: "apartment", count: 1 }, { property_type: "house", count: 1 }],
};
const SITE = { agency_name: "Uy agentligi", phone: "+998712000000", telegram: "uyagent", address: "Toshkent", usd_uzs: "11795" };

async function mount(path = "/") {
  const history = createMemoryHistory({ initialEntries: [path] });
  const scope = fork({ values: [[$listingsPage, PAGE], [$site, SITE]], handlers: [[sendRequestFx, async () => undefined]] });
  await allSettled(router.setHistory, { scope, params: history });
  render(<Provider value={scope}><RouterProvider router={router}><SiteHomePage /></RouterProvider></Provider>);
  return { history, scope };
}

describe("SiteHomePage", () => {
  beforeAll(() => i18nReady);

  it("shows the agency, the published cards and each type's count", async () => {
    await mount();
    expect(screen.getAllByText("Uy agentligi").length).toBeGreaterThan(0);
    const flat = screen.getByRole("link", { name: /2 xonali kvartira, Yakkasaroy/ });
    expect(flat).toHaveAttribute("href", "/elon/yakkasaroy-a1b2c3");
    expect(within(flat).getByText("$500")).toBeInTheDocument();
    expect(within(flat).getByText("/ oy")).toBeInTheDocument();
    expect(within(flat).getByText(/Bo'sh · .* tekshirildi/)).toBeInTheDocument();
    const house = screen.getByRole("link", { name: /Hovli uy, Mirobod/ });
    expect(within(house).getByText("Narxi kelishiladi")).toBeInTheDocument();
    const types = screen.getByRole("navigation", { name: "Toifa" });
    expect(within(types).getByRole("link", { name: /Hammasi\s*2/ })).toHaveAttribute("aria-current", "page");
    expect(within(types).getByRole("link", { name: /Uy\s*1/ })).toHaveAttribute("href", "/?type=house");
  });

  it("switches to sales from the search and keeps the other filters in the address", async () => {
    const { history } = await mount("/?type=house&district=mirobod&page=3");
    await userEvent.click(within(screen.getByRole("group", { name: "Bitim turi" })).getByRole("button", { name: "Sotuv" }));
    expect(new URLSearchParams(history.location.search).get("deal")).toBe("sale");
    expect(new URLSearchParams(history.location.search).get("type")).toBe("house");
    expect(new URLSearchParams(history.location.search).get("page")).toBeNull(); // a new search starts at page 1
  });

  it("searches by district and price on Qidirish", async () => {
    const { history } = await mount();
    await userEvent.selectOptions(screen.getByLabelText("Tuman"), "chilonzor");
    await userEvent.type(screen.getByLabelText("Narx, $ gacha"), "600");
    await userEvent.click(screen.getByRole("button", { name: "Qidirish" }));
    const q = new URLSearchParams(history.location.search);
    expect(q.get("district")).toBe("chilonzor");
    expect(q.get("price_max")).toBe("600");
  });

  it("takes a general request from the bottom form", async () => {
    await mount();
    const form = screen.getByRole("form", { name: "Sizga qo'ng'iroq qilaylikmi?" });
    await userEvent.type(within(form).getByLabelText("Ismingiz"), "Bekzod");
    await userEvent.type(within(form).getByLabelText("Telefon raqamingiz"), "93 000 45 17");
    await userEvent.type(within(form).getByLabelText("Nima qidiryapsiz?"), "3 xonali, Chilonzor");
    await userEvent.click(within(form).getByRole("button", { name: "So'rov yuborish" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Rahmat! So'rovingiz yuborildi.");
  });

  it("reads in Chinese once a visitor picks 中文", async () => {
    await mount();
    await userEvent.click(screen.getByRole("button", { name: "中文" }));
    expect(await screen.findByRole("heading", { level: 1, name: "公寓、独栋住宅和商业地产：经纪人核实过的房源" })).toBeInTheDocument();
    const types = screen.getByRole("navigation", { name: "类别" });
    expect(within(types).getByRole("link", { name: /公寓\s*1/ })).toBeInTheDocument();
    expect(screen.getAllByText("价格面议").length).toBeGreaterThan(0);
    await i18n.changeLanguage("uz");
  });
});
