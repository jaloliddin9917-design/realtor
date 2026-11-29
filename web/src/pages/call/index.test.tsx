import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RouterProvider } from "atomic-router-react";
import { allSettled, fork } from "effector";
import { Provider } from "effector-react";
import { createMemoryHistory } from "history";
import { resultingStatus, type CallLogInput, type CallLogResult } from "@/entities/call";
import { $meta, type Meta } from "@/entities/meta";
import type { PropertyDetail } from "@/entities/property";
import { releaseFx } from "@/entities/queue";
import { sessionRestored, type User } from "@/entities/session";
import { submitFx } from "@/features/call/log-result";
import { i18nReady } from "@/shared/i18n";
import { router, routes } from "@/shared/router";
import { $callDetail, CallPage } from "./index";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const agent: User = { id: "u1", phone: "+998900000001", name: "Aziz", role: "agent", locale: "uz" };

// A real GET /meta shape with a live fx snapshot — same rate app/router's loadMetaFx would load
// for this screen (see the `authorized.call.opened` wiring).
const META_WITH_FX: Meta = {
  districts: [], statuses: ["new", "active", "inactive"], source_kinds: ["olx", "telegram", "manual"], contact_classifications: ["owner", "agent", "unknown"],
  fx: { date: "2026-09-04", usd_uzs: "12500.00", fetched_at: "2026-09-04T03:00:00Z", stale: false },
  rules: { lock_hours: 4, recheck_days: 3, new_listing_check_days: 2, duplicate_merge_threshold: 0.75, telegram_per_hour: 12, telegram_per_day: 100, sms_per_day: 100 },
};

const AD_URL = "https://www.olx.uz/d/obyavlenie/kvartira-ID77.html";
const listing = {
  id: "l1", source: { id: "s1", kind: "olx", name: "olx-tashkent" }, external_id: "77", url: AD_URL, title: "2-комн",
  description: "Oilaga beriladi, mebel bor", price: { amount_minor: 45000, currency: "USD", usd_minor: 45000 }, rooms: 2, area_sqm: 54, floor: 3, total_floors: 9,
  district: "chilonzor", address_text: null, posted_at: "2026-08-12T09:00:00Z", first_seen_at: "2026-08-12T09:00:00Z", last_seen_at: "2026-08-29T12:40:00Z",
  source_removed: false, owner_marker: true, agent_marker: false, parse_confidence: 0.9,
  photos: [{ position: 0, url: "/api/v1/photos/l1/0.jpg", width: 300, height: 200 }, { position: 1, url: "/api/v1/photos/l1/1.jpg", width: 300, height: 200 }],
  contacts: [{ id: "c1", kind: "phone", identifier: "+998908112437", display_name: null, classification: "owner", agency_score: 0.1 }],
};
const detail = {
  id: "p1", status: "active", district: "chilonzor", rooms: 2, floor: 3, total_floors: 9, area_sqm: 54, price_usd_min_minor: 45000, source_removed: false, needs_recheck: false, queued_at: "2026-11-29T08:00:00Z",
  property_type: "apartment", deal_type: "rent", land_area_sotix: null, subtypes: [] as string[], market: null,
  first_seen_at: "2026-08-12T09:00:00Z", last_seen_at: "2026-08-29T12:40:00Z", listing_count: 1, source_kinds: ["olx"],
  probable_owner: { contact_id: "c1", kind: "phone", identifier: "+998908112437", display_name: null, classification: "owner", agency_score: 0.1, confidence: 0.8 },
  photo_url: "/api/v1/photos/l1/0.jpg", last_status_event: null,
  latitude: null, longitude: null, location_radius_m: null, location_label: null, building_type: null, is_furnished: null, renovation: null, year_built: null,
  listings: [listing], status_events: [], duplicates: [], publication: null,
} as unknown as PropertyDetail;

/** Stands in for the real POST /properties/{id}/call-log — echoes a receipt the way the server would. */
async function fakeLogCall(input: CallLogInput): Promise<CallLogResult> {
  return { id: "cl-1", queueItemId: input.queueItemId, outcome: input.outcome, resultingStatus: resultingStatus(input.outcome), loggedAt: "2026-09-04T09:00:00Z" };
}

async function mount(property: PropertyDetail | null = detail, meta: Meta | null = META_WITH_FX) {
  const scope = fork({
    values: [[$callDetail, property], [$meta, meta]],
    handlers: [
      [releaseFx, async () => undefined],
      [submitFx, async (input: CallLogInput) => fakeLogCall(input)],
    ],
  });
  await allSettled(sessionRestored, { scope, params: agent });
  await allSettled(router.setHistory, { scope, params: createMemoryHistory({ initialEntries: [`/queue/${property?.id ?? "gone"}`] }) });
  render(
    <Provider value={scope}>
      <RouterProvider router={router}><CallPage /></RouterProvider>
    </Provider>,
  );
  return scope;
}

describe("CallPage", () => {
  beforeAll(() => i18nReady);

  it("shows the property itself — its real photos and description — with the price and the outcome buttons", async () => {
    await mount();
    expect(screen.getByAltText("Obyekt rasmi")).toHaveAttribute("src", "/api/v1/photos/l1/0.jpg");
    expect(screen.getByText("Oilaga beriladi, mebel bor")).toBeInTheDocument();
    expect(screen.queryByText(/Rasm 1 \//)).not.toBeInTheDocument(); // no stand-in photo blocks
    expect(screen.getByText("$450")).toBeInTheDocument();
    // the real fx rate from $meta.fx.usd_uzs (12500) — 450 * 12500 = 5 625 000 so'm
    expect(screen.getByText("≈ 5 625 000 so'm")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Bo'sh — hali bor" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Topshirilgan" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Javob yo'q" })).toBeInTheDocument();
    expect(screen.getByText(/Saqlash — holat:/)).toBeInTheDocument();
  });

  it("makes the owner's number tappable, leads to the ad and the property page, and drops the tab bar", async () => {
    await mount();
    expect(screen.getByRole("link", { name: "+998 90 811 24 37" })).toHaveAttribute("href", "tel:+998908112437");
    expect(screen.getByRole("link", { name: "Manbada ochish" })).toHaveAttribute("href", AD_URL);
    expect(screen.getByRole("link", { name: "Obyekt sahifasi" })).toHaveAttribute("href", "/properties/p1");
    expect(screen.queryByRole("navigation", { name: "Bo'limlar" })).not.toBeInTheDocument();
  });

  it("with only an OLX account and no number, offers the ad where the number is", async () => {
    const olxAccount = { ...detail.probable_owner!, kind: "olx_user", identifier: "540098704" };
    await mount({ ...detail, probable_owner: olxAccount, listings: [{ ...detail.listings[0]!, contacts: [] }] } as PropertyDetail);
    expect(screen.queryByRole("link", { name: /\+998/ })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Manbada ochish" })).toHaveAttribute("href", AD_URL);
    expect(screen.getByText("Egasi")).toBeInTheDocument();
  });

  it("hides the so'm line rather than show a fake rate when $meta or $meta.fx hasn't loaded", async () => {
    await mount(detail, null);
    expect(screen.getByText("$450")).toBeInTheDocument();
    expect(screen.queryByText(/≈/)).not.toBeInTheDocument();
  });

  it("renders a not-found message when the property can't be loaded", async () => {
    await mount(null);
    expect(screen.getByText("Obyekt topilmadi")).toBeInTheDocument();
  });

  it("choosing Bo'sh — hali bor updates the save button's status to the vacant label", async () => {
    await mount();
    await userEvent.click(screen.getByRole("button", { name: "Bo'sh — hali bor" }));
    const save = screen.getByRole("button", { name: /Saqlash/ });
    expect(save).toHaveTextContent("Saqlash — holat: Bo'sh");
    expect(save).toBeEnabled();
  });

  it("choosing Topshirilgan updates the save button's status label; saving returns to the queue", async () => {
    const scope = await mount();
    await userEvent.click(screen.getByRole("button", { name: "Topshirilgan" }));
    const save = screen.getByRole("button", { name: /Saqlash/ });
    expect(save).toHaveTextContent("Topshirilgan");
    expect(save).toBeEnabled();
    await userEvent.click(save);
    await waitFor(() => expect(scope.getState(routes.queue.$isOpened)).toBe(true));
  });

  it("speaks of a sale in the outcomes and the price", async () => {
    await mount({ ...detail, deal_type: "sale" } as PropertyDetail);
    expect(screen.getByRole("button", { name: "Sotuvda — hali bor" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sotilgan" })).toBeInTheDocument();
    expect(screen.queryByText("/ oy")).not.toBeInTheDocument();
  });
});
