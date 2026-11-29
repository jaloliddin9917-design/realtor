import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RouterProvider } from "atomic-router-react";
import { fork } from "effector";
import { Provider } from "effector-react";
import type { PropertyRow } from "@/entities/property";
import { i18nReady } from "@/shared/i18n";
import { router } from "@/shared/router";
import { PropertyCardList } from "./PropertyCardList";

const row: PropertyRow = { id: "p2", status: "inactive", district: "yunusobod", rooms: 3, floor: 5, total_floors: 12, area_sqm: 72, price_usd_min_minor: 60000, source_removed: true, needs_recheck: false, queued_at: null, property_type: "apartment", deal_type: "rent", land_area_sotix: null, subtypes: [], market: null, first_seen_at: "2026-08-01T09:00:00Z", last_seen_at: "2026-08-28T10:00:00Z", listing_count: 1, source_kinds: ["telegram"], probable_owner: null, photo_url: null, last_status_event: null, latitude: null, longitude: null, location_radius_m: null, location_label: null, building_type: null, is_furnished: null, renovation: null, year_built: null };

describe("PropertyCardList", () => {
  beforeAll(() => i18nReady);

  it("renders a card per row, linked to the property page", () => {
    render(<Provider value={fork()}><RouterProvider router={router}><PropertyCardList rows={[row]} /></RouterProvider></Provider>);
    expect(screen.getByText("Yunusobod")).toBeInTheDocument();
    expect(screen.getByText("3-xonali · 5/12 qavat · 72 m²")).toBeInTheDocument();
    expect(screen.getByText("$600")).toBeInTheDocument();
    expect(screen.getByText("Nofaol")).toBeInTheDocument();
    // no probable owner yet — the badge falls back to a dash rather than an empty cell
    expect(screen.getByText("—")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Yunusobod/ })).toHaveAttribute("href", "/properties/p2");
  });

  it("shows a sale's total with its price per m², not a monthly rent", () => {
    const sale = { ...row, deal_type: "sale" as const, status: "active" as const, price_usd_min_minor: 6609500, area_sqm: 30 };
    render(<Provider value={fork()}><RouterProvider router={router}><PropertyCardList rows={[sale]} /></RouterProvider></Provider>);
    expect(screen.getByText("$66 095")).toBeInTheDocument();
    expect(screen.getByText("$2 203/m²")).toBeInTheDocument();
    expect(screen.queryByText("/ oy")).not.toBeInTheDocument();
    expect(screen.getByText("Sotuvda")).toBeInTheDocument();
  });

  it("names each card's type when every type is listed", () => {
    const house = { ...row, property_type: "house" as const, rooms: 6, floor: null, total_floors: 2, area_sqm: 180, land_area_sotix: 6, subtypes: ["house"] };
    render(<Provider value={fork()}><RouterProvider router={router}><PropertyCardList rows={[house]} showType /></RouterProvider></Provider>);
    expect(screen.getByText("Uy")).toBeInTheDocument();
    expect(screen.getByText("6-xonali hovli · 180 m² · 6 sotix · 2 qavatli")).toBeInTheDocument();
  });

  it("puts a tick box on each card for the call queue, but not on a listing gone from its source", async () => {
    const onToggle = vi.fn();
    const live = { ...row, id: "p3", source_removed: false };
    render(<Provider value={fork()}><RouterProvider router={router}><PropertyCardList rows={[row, live]} selected={["p3"]} onToggle={onToggle} /></RouterProvider></Provider>);
    const boxes = screen.getAllByRole("checkbox", { name: "Navbat uchun tanlash" });
    expect(boxes).toHaveLength(1); // the removed listing (p2) cannot be queued
    expect(boxes[0]).toBeChecked();
    await userEvent.click(boxes[0]!);
    expect(onToggle).toHaveBeenCalledWith("p3");
  });

  it("has no tick boxes where the caller doesn't ask for them", () => {
    render(<Provider value={fork()}><RouterProvider router={router}><PropertyCardList rows={[{ ...row, source_removed: false }]} /></RouterProvider></Provider>);
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("marks a property that is in the call queue", () => {
    render(<Provider value={fork()}><RouterProvider router={router}><PropertyCardList rows={[{ ...row, queued_at: "2026-11-29T08:00:00Z" }]} /></RouterProvider></Provider>);
    expect(screen.getByText("Navbatda")).toBeInTheDocument();
  });
});
