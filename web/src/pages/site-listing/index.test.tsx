import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RouterProvider } from "atomic-router-react";
import { allSettled, fork } from "effector";
import { Provider } from "effector-react";
import { createMemoryHistory } from "history";
import { $listing, $listingMissing, $site, type PublicListing, type PublicRequestInput } from "@/entities/site";
import { sendRequestFx } from "@/features/site/request-form";
import { ApiProblem } from "@/shared/api";
import { i18nReady } from "@/shared/i18n";
import { router } from "@/shared/router";
import { SiteListingPage } from "./ui";

// the approximate-area map is OpenLayers (no canvas in jsdom)
vi.mock("@/shared/ui/map", () => ({ MapView: () => <div>Mock Map</div> }));

const LISTING: PublicListing = {
  slug: "yakkasaroy-a1b2c3", title: "Yakkasaroyda 2 xonali kvartira, evroremont", cover_url: "https://cdn.example/a.jpg", cover_layout: { fit: "contain", zoom: 1, x: 50, y: 50 }, photo_count: 2,
  deal_type: "rent", property_type: "apartment", district: "yakkasaroy", rooms: 2, area_sqm: 60, floor: 5, total_floors: 6,
  land_area_sotix: null, subtypes: [], price_usd_minor: 50000, checked_at: "2026-11-27T06:20:00Z", published_at: "2026-11-27T05:00:00Z",
  description: "Yorug' va shinam.\nUzoq muddatga.", photo_urls: ["https://cdn.example/a.jpg", "https://cdn.example/b.jpg"],
  photo_layout: {}, gallery_frame: "3:2",
  building_type: "brick", renovation: "euro", is_furnished: true, year_built: null, market: null,
  location: { latitude: 41.29, longitude: 69.26, radius_m: 2000 },
  contact: { name: "Aziz", phone: "+998901112233", telegram: "aziz_rieltor" },
};
const SITE = { agency_name: "Uy agentligi", phone: "+998712000000", telegram: "uyagent", address: "", usd_uzs: "11795" };

async function mount(values: Array<[unknown, unknown]>, send: (b: PublicRequestInput) => Promise<void> = async () => undefined) {
  const scope = fork({ values: [[$site, SITE], ...values] as never, handlers: [[sendRequestFx, send]] });
  await allSettled(router.setHistory, { scope, params: createMemoryHistory({ initialEntries: ["/elon/yakkasaroy-a1b2c3"] }) });
  render(<Provider value={scope}><RouterProvider router={router}><SiteListingPage /></RouterProvider></Provider>);
}

describe("SiteListingPage", () => {
  beforeAll(() => i18nReady);

  it("shows the realtor's listing with facts, price and the approximate area", async () => {
    await mount([[$listing, LISTING]]);
    expect(screen.getByRole("heading", { level: 1, name: "Yakkasaroyda 2 xonali kvartira, evroremont" })).toBeInTheDocument();
    const facts = screen.getByRole("region", { name: "Xususiyatlar" });
    expect(within(facts).getByText("G'ishtli")).toBeInTheDocument();
    expect(within(facts).getByText("5/6")).toBeInTheDocument();
    expect(screen.getAllByText("$500").length).toBeGreaterThan(0);
    expect(screen.getByText(/≈ 5\s?897\s?500/)).toBeInTheDocument();
    expect(await screen.findByText("Mock Map")).toBeInTheDocument();
  });

  it("calls or writes to the listing's realtor", async () => {
    await mount([[$listing, LISTING]]);
    const aside = screen.getByRole("complementary", { name: "Rieltor · shu e'lon bo'yicha" });
    expect(within(aside).getByRole("link", { name: /Qo'ng'iroq qilish/ })).toHaveAttribute("href", "tel:+998901112233");
    expect(within(aside).getByRole("link", { name: /Telegramda yozish/ })).toHaveAttribute("href", "https://t.me/aziz_rieltor");
  });

  it("sends a call-back request about this listing", async () => {
    const sent: PublicRequestInput[] = [];
    await mount([[$listing, LISTING]], async (b) => { sent.push(b); });
    const form = screen.getByRole("form", { name: "Sizga qo'ng'iroq qilaylikmi?" });
    await userEvent.type(within(form).getByLabelText("Ismingiz"), "Dilnoza");
    await userEvent.type(within(form).getByLabelText("Telefon raqamingiz"), "90 111 22 33");
    await userEvent.click(within(form).getByRole("button", { name: "So'rov yuborish" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Aziz tez orada sizga qo'ng'iroq qiladi.");
    expect(sent[0]).toMatchObject({ name: "Dilnoza", phone: "90 111 22 33", slug: "yakkasaroy-a1b2c3", website: "" });
  });

  it("explains a refused phone number", async () => {
    await mount([[$listing, LISTING]], async () => { throw new ApiProblem(422, "request.invalid_phone", "enter an Uzbek phone number"); });
    const form = screen.getByRole("form", { name: "Sizga qo'ng'iroq qilaylikmi?" });
    await userEvent.type(within(form).getByLabelText("Ismingiz"), "Dilnoza");
    await userEvent.type(within(form).getByLabelText("Telefon raqamingiz"), "12345");
    await userEvent.click(within(form).getByRole("button", { name: "So'rov yuborish" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("O'zbekiston telefon raqamini kiriting");
  });

  it("hides the price and the map when the realtor chose to", async () => {
    await mount([[$listing, { ...LISTING, price_usd_minor: null, location: null }]]);
    expect(screen.getByText("Narxi kelishiladi")).toBeInTheDocument();
    expect(screen.queryByText("Mock Map")).not.toBeInTheDocument();
    expect(screen.getByText("Yakkasaroy tumani")).toBeInTheDocument();
  });

  it("says when a listing is gone", async () => {
    await mount([[$listing, null], [$listingMissing, true]]);
    expect(screen.getByText("Bu e'lon endi saytda yo'q.")).toBeInTheDocument();
  });

  it("shows photos whole in the listing's frame unless the realtor framed one", async () => {
    const second = LISTING.photo_urls[1]!;
    await mount([[$listing, { ...LISTING, gallery_frame: "1:1", photo_layout: { [second]: { fit: "cover", zoom: 1.5, x: 30, y: 70 } } }]]);
    const first = screen.getByRole("img", { name: "Rasm 1" });
    expect(first).toHaveClass("object-contain"); // whole, never stretched or cut
    expect(first.closest(".aspect-square")).not.toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Keyingi rasm" }));
    const framed = screen.getByRole("img", { name: "Rasm 2" });
    expect(framed).toHaveClass("object-cover");
    expect(framed.style.transform).toBe("scale(1.5)");
  });
});
