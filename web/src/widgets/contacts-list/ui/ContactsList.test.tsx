import { render, screen } from "@testing-library/react";
import type { PropertyDetail } from "@/entities/property";
import { i18nReady } from "@/shared/i18n";
import { ContactsList } from "./ContactsList";

const base = {
  id: "p1", status: "active", district: "chilonzor", rooms: 2, floor: 3, total_floors: 9, area_sqm: 54,
  price_usd_min_minor: 45000, source_removed: false, needs_recheck: false, queued_at: null, property_type: "apartment", deal_type: "rent", land_area_sotix: null, subtypes: [], market: null,
  first_seen_at: "2026-08-12T09:00:00Z", last_seen_at: "2026-08-29T12:40:00Z", listing_count: 1, source_kinds: ["olx"],
  probable_owner: { contact_id: "c1", kind: "phone", identifier: "+998908112437", display_name: null, classification: "owner", agency_score: 0.1, confidence: 0.8 },
  photo_url: null, last_status_event: null,
  latitude: null, longitude: null, location_label: null, location_radius_m: null,
  building_type: null, is_furnished: null, renovation: null, year_built: null,
  listings: [], status_events: [], duplicates: [],
} as PropertyDetail;

describe("ContactsList", () => {
  beforeAll(() => i18nReady);

  it("makes a phone owner a tel: link", () => {
    render(<ContactsList detail={base} />);
    expect(screen.getByRole("link", { name: "+998 90 811 24 37" })).toHaveAttribute("href", "tel:+998908112437");
  });

  it("gives an OLX-account owner no tel: link and no fake number, and labels other OLX accounts", () => {
    const olxAccount = { ...base.probable_owner!, kind: "olx_user", identifier: "100000001" };
    const otherAccount = { id: "c9", kind: "olx_user", identifier: "100000002", display_name: null, classification: "unknown", agency_score: 0.3 };
    const listing = { id: "l1", contacts: [otherAccount] } as unknown as PropertyDetail["listings"][number];
    render(<ContactsList detail={{ ...base, probable_owner: olxAccount, listings: [listing] }} />);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.getByText("Telefon noma'lum")).toBeInTheDocument();
    expect(screen.getByText("OLX akkaunti")).toBeInTheDocument();
    expect(screen.queryByText(/10000000/)).not.toBeInTheDocument();
  });
});
