import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RouterProvider } from "atomic-router-react";
import { fork } from "effector";
import { Provider } from "effector-react";
import { $detail, type PropertyDetail } from "@/entities/property";
import { i18nReady } from "@/shared/i18n";
import { router } from "@/shared/router";
import { PropertyPage } from "./index";

const detail = {
  id: "p1", status: "active", district: "chilonzor", rooms: 2, floor: 3, total_floors: 9, area_sqm: 54, price_usd_min_minor: 45000, source_removed: false, needs_recheck: false, queued_at: null, property_type: "apartment", deal_type: "rent", land_area_sotix: null, subtypes: [] as string[], market: null,
  first_seen_at: "2026-08-12T09:00:00Z", last_seen_at: "2026-08-29T12:40:00Z", listing_count: 2, source_kinds: ["olx", "telegram"],
  probable_owner: { contact_id: "c1", kind: "phone", identifier: "+998908112437", display_name: null, classification: "owner", agency_score: 0.1, confidence: 0.8 },
  photo_url: "/api/v1/photos/l1/0.jpg", last_status_event: null,
  listings: [
    { id: "l1", source: { id: "s1", kind: "olx", name: "olx-tashkent" }, external_id: "77", url: "https://www.olx.uz/d/x-ID77.html", title: "2-комн", description: "", price: { amount_minor: 45000, currency: "USD", usd_minor: 45000 }, rooms: 2, area_sqm: 54, floor: 3, total_floors: 9, district: "chilonzor", address_text: null, posted_at: "2026-08-12T09:00:00Z", first_seen_at: "2026-08-12T09:00:00Z", last_seen_at: "2026-08-29T12:40:00Z", source_removed: false, owner_marker: true, agent_marker: false, parse_confidence: 0.9, photos: [{ position: 0, url: "/api/v1/photos/l1/0.jpg", width: 300, height: 200 }, { position: 1, url: "/api/v1/photos/l1/1.jpg", width: 300, height: 200 }], contacts: [{ id: "c1", kind: "phone", identifier: "+998908112437", display_name: null, classification: "owner", agency_score: 0.1 }] },
    { id: "l2", source: { id: "s2", kind: "telegram", name: "@chan" }, external_id: "5", url: "https://t.me/chan/5", title: "", description: "", price: { amount_minor: 48000, currency: "USD", usd_minor: 48000 }, rooms: 2, area_sqm: null, floor: null, total_floors: null, district: "chilonzor", address_text: null, posted_at: "2026-08-14T09:00:00Z", first_seen_at: "2026-08-14T09:00:00Z", last_seen_at: "2026-08-20T09:00:00Z", source_removed: true, owner_marker: false, agent_marker: false, parse_confidence: 0.7, photos: [], contacts: [{ id: "c2", kind: "phone", identifier: "+998934021855", display_name: null, classification: "agent", agency_score: 0.8 }] },
  ],
  status_events: [{ id: 2, from_status: "new", to_status: "active", actor_type: "agent", actor_id: "u1", note: "6 oy", created_at: "2026-08-29T12:40:00Z" }, { id: 1, from_status: null, to_status: "new", actor_type: "crawler", actor_id: null, note: null, created_at: "2026-08-12T09:00:00Z" }],
  duplicates: [{ property_id: "p9", score: 0.62 }],
} as PropertyDetail;

/** AppLayout's Sidebar and the page's back link render atomic-router <Link>s, which need a RouterProvider. */
function mount(value: PropertyDetail | null) {
  return render(
    <Provider value={fork({ values: [[$detail, value]] })}>
      <RouterProvider router={router}><PropertyPage /></RouterProvider>
    </Provider>,
  );
}

describe("PropertyPage", () => {
  beforeAll(() => i18nReady);

  it("renders header, owner, listings, duplicate note and timeline", () => {
    const { container } = mount(detail);
    // the sidebar price card, listing l1's own price and the phone-only CallBar all show $450
    expect(screen.getAllByText("$450")).toHaveLength(3);
    // the sidebar's OwnerBadge and ContactsList's owner card both show the real, unmasked number
    expect(screen.getAllByText("+998 90 811 24 37")).toHaveLength(2);
    expect(screen.getByText("ishonch 0.8")).toBeInTheDocument();
    expect(screen.getByText("+998 93 402 18 55")).toBeInTheDocument();
    expect(screen.getAllByText("OLX").length).toBeGreaterThan(0);
    expect(screen.getByText("manbadan o'chirilgan")).toBeInTheDocument();
    expect(screen.getByText(/Ehtimoliy dublikat/)).toBeInTheDocument();
    expect(screen.getByText("6 oy")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Faol" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Nofaol" })).toBeEnabled();
    // the main photo carries the meaningful alt; the thumbnail strip (one per photo) is decorative
    expect(screen.getAllByRole("img")[0]).toHaveAttribute("src", "/api/v1/photos/l1/0.jpg");
    const imgs = container.querySelectorAll("img");
    expect(imgs).toHaveLength(3);
    expect(imgs[0]).toHaveAttribute("alt", "Obyekt rasmi");
    expect(imgs[1]).toHaveAttribute("alt", "");
    expect(imgs[2]).toHaveAttribute("alt", "");
  });

  it("lists the status events newest first, with the actor", () => {
    mount(detail);
    const entries = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(entries[0]).toContain("Agent");
    expect(entries[0]).toContain("Faol");
    expect(entries[1]).toContain("Tizim");
    expect(entries[1]).toContain("Yangi");
  });

  it("says so when the property is not there", () => {
    mount(null);
    expect(screen.getByText("Obyekt topilmadi")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Nofaol" })).not.toBeInTheDocument();
  });

  it("opens a lightbox to browse every photo, navigable from the thumbnail strip", async () => {
    const l0 = detail.listings[0]!;
    const four = { ...detail, listings: [{ ...l0, photos: [0, 1, 2, 3].map((n) => ({ position: n, url: `/api/v1/photos/l1/${n}.jpg`, width: 300, height: 200 })) }, detail.listings[1]!] } as PropertyDetail;
    mount(four);
    // picking the third thumbnail makes it the main photo...
    await userEvent.click(screen.getByRole("button", { name: "Obyekt rasmi 3" }));
    // ...and clicking the main photo opens the lightbox at that same position. (The corner
    // expand button shares the "open gallery" label, so target the main image by its alt text.)
    await userEvent.click(screen.getByAltText("Obyekt rasmi"));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText("3 / 4")).toBeInTheDocument();
    await userEvent.click(dialog.getByRole("button", { name: "Keyingi rasm" }));
    expect(dialog.getByText("4 / 4")).toBeInTheDocument();
  });

  it("leads back to the list of the property's own segment", () => {
    mount({ ...detail, property_type: "house", deal_type: "sale" } as PropertyDetail);
    // the sidebar's nav link is called "Obyektlar" too — the back link is the one with a query
    const hrefs = screen.getAllByRole("link", { name: "Obyektlar" }).map((a) => a.getAttribute("href"));
    expect(hrefs).toContain("/properties?deal=sale&type=house");
  });
});
