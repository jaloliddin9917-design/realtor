import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PropertyDetail } from "@/entities/property";
import { i18nReady } from "@/shared/i18n";
import { CallBar } from "./CallBar";

const base = {
  id: "p1", status: "active", district: "chilonzor", rooms: 2, floor: 3, total_floors: 9, area_sqm: 54,
  price_usd_min_minor: 45000, source_removed: false, needs_recheck: false, queued_at: null, property_type: "apartment", deal_type: "rent", land_area_sotix: null, subtypes: [], market: null,
  first_seen_at: "2026-08-12T09:00:00Z", last_seen_at: "2026-08-29T12:40:00Z", listing_count: 2, source_kinds: ["olx", "telegram"],
  probable_owner: { contact_id: "c1", kind: "phone", identifier: "+998908112437", display_name: null, classification: "owner", agency_score: 0.1, confidence: 0.8 },
  photo_url: null, last_status_event: null,
  latitude: null, longitude: null, location_label: null, location_radius_m: null,
  building_type: null, is_furnished: null, renovation: null, year_built: null,
  listings: [], status_events: [], duplicates: [],
} as PropertyDetail;

const OLX_URL = "https://www.olx.uz/d/obyavlenie/fixture-ID1.html";
// OLX rarely reveals phones to the crawler, so the probable owner is often just the OLX account
const olxAccount = { ...base.probable_owner!, kind: "olx_user", identifier: "100000001" };
const phoneContact = { id: "c2", kind: "phone", identifier: "+998935556677", display_name: null, classification: "owner", agency_score: 0 };
const listing = (contacts: unknown[]) => ({ id: "l1", url: OLX_URL, source_removed: false, contacts }) as unknown as PropertyDetail["listings"][number];

describe("CallBar", () => {
  beforeAll(() => i18nReady);

  it("shows the price and the owner's classification, and reveals the number before calling", async () => {
    render(<CallBar detail={base} />);
    expect(screen.getByText("$450")).toBeInTheDocument();
    expect(screen.getByText("Egasi")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Telefonni ko'rsatish" }));
    expect(screen.getByRole("link", { name: "Hozir qo'ng'iroq qilish" })).toHaveAttribute("href", "tel:+998908112437");
  });

  it("disables the reveal when the property has no number to call and no source to open", () => {
    render(<CallBar detail={{ ...base, probable_owner: null }} />);
    expect(screen.getByRole("button", { name: "Telefonni ko'rsatish" })).toBeDisabled();
  });

  it("calls a listing's phone when the probable owner is only an OLX account", async () => {
    render(<CallBar detail={{ ...base, probable_owner: olxAccount, listings: [listing([phoneContact])] }} />);
    await userEvent.click(screen.getByRole("button", { name: "Telefonni ko'rsatish" }));
    expect(screen.getByRole("link", { name: "Hozir qo'ng'iroq qilish" })).toHaveAttribute("href", "tel:+998935556677");
  });

  it("with no phone at all, offers the ad at its source instead of dialling the OLX account id", () => {
    render(<CallBar detail={{ ...base, probable_owner: olxAccount, listings: [listing([])] }} />);
    expect(screen.queryByRole("button", { name: "Telefonni ko'rsatish" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Manbada ochish" })).toHaveAttribute("href", OLX_URL);
    expect(screen.queryByText(/100000001/)).not.toBeInTheDocument();
  });
  it("shows a sale's price without a monthly unit", () => {
    render(<CallBar detail={{ ...base, deal_type: "sale" }} />);
    expect(screen.getByText("$450")).toBeInTheDocument();
    expect(screen.queryByText("/ oy")).not.toBeInTheDocument();
  });
});
