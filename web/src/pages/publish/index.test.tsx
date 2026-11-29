import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RouterProvider } from "atomic-router-react";
import { allSettled, fork } from "effector";
import { Provider } from "effector-react";
import { createMemoryHistory } from "history";
import type { PropertyDetail } from "@/entities/property";
import type { Publication, PublicationInput } from "@/entities/publication";
import { sessionRestored } from "@/entities/session";
import { editorOpened, fetchPropertyFx, fetchPublicationFx, fetchRealtorsFx, publishFx, unpublishFx } from "@/features/publication/edit";
import { i18nReady } from "@/shared/i18n";
import { router } from "@/shared/router";
import { PublishPage } from ".";

const PHOTOS = ["https://cdn.example/0.jpg", "https://cdn.example/1.jpg"];
const DRAFT: Publication = {
  property_id: "p1", saved: false, status: "draft", slug: null, title: "", description: "", photo_urls: PHOTOS, available_photos: PHOTOS,
  show_price: true, price_usd_minor: null, property_price_usd_minor: 50000, contact_user_id: "u1", location_mode: "area", published_at: null,
  visible: false, hidden_reason: null, request_count: 0, photo_layout: {}, gallery_frame: "3:2",
};
const PROPERTY = { id: "p1", property_type: "apartment", deal_type: "rent", rooms: 2, district: "yakkasaroy", subtypes: [], floor: 5, total_floors: 6, area_sqm: 60, land_area_sotix: null, market: null, latitude: 41.29, longitude: 69.26, listings: [] } as unknown as PropertyDetail;
const PUBLISHED: Publication = { ...DRAFT, saved: true, status: "published", slug: "yakkasaroy-a1b2c3", visible: true, published_at: "2026-11-27T09:00:00Z", title: "2-xonali kvartira, Yakkasaroy" };

async function mount(onPublish: (body: PublicationInput) => void = () => undefined) {
  const scope = fork({
    handlers: [
      [fetchPublicationFx, async () => DRAFT],
      [fetchPropertyFx, async () => PROPERTY],
      [fetchRealtorsFx, async () => [{ id: "u1", name: "Aziz" }, { id: "u2", name: "Malika" }]],
      [publishFx, async ({ body }: { body: PublicationInput }) => { onPublish(body); return PUBLISHED; }],
      [unpublishFx, async () => ({ ...PUBLISHED, status: "unpublished", visible: false })],
    ],
  });
  await allSettled(sessionRestored, { scope, params: { id: "u1", phone: "+998900000001", name: "Aziz", role: "agent", locale: "uz" } });
  await allSettled(router.setHistory, { scope, params: createMemoryHistory({ initialEntries: ["/properties/p1/publish"] }) });
  await allSettled(editorOpened, { scope, params: "p1" });
  render(<Provider value={scope}><RouterProvider router={router}><PublishPage /></RouterProvider></Provider>);
}

describe("PublishPage", () => {
  beforeAll(() => i18nReady);

  it("prefills the draft and publishes it", async () => {
    await mount();
    expect(screen.getByRole("textbox", { name: "Sarlavha" })).toHaveValue("2-xonali kvartira, Yakkasaroy");
    expect(screen.getByText("2 / 2 tanlandi")).toBeInTheDocument();
    expect(screen.getByText("Qoralama")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Mijoz kimga qo'ng'iroq qiladi" })).toHaveValue("u1");
    await userEvent.click(screen.getByRole("button", { name: "Saytga chiqarish" }));
    expect(await screen.findByRole("button", { name: "Saytdan olish" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Saytda ochish" })).toHaveAttribute("href", "/elon/yakkasaroy-a1b2c3");
  });

  it("drops a photo from the site with a click", async () => {
    await mount();
    await userEvent.click(screen.getByRole("button", { name: "Rasm 1" }));
    expect(screen.getByRole("button", { name: "Rasm 1" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByText("1 / 2 tanlandi")).toBeInTheDocument();
  });

  it("frames a photo in the editor and publishes its layout and the gallery frame", async () => {
    const sent: PublicationInput[] = [];
    await mount((body) => sent.push(body));
    await userEvent.click(screen.getByRole("button", { name: "Tahrirlash · rasm 1" }));
    const dialog = await screen.findByRole("dialog", { name: "Rasmni tahrirlash" });
    const zoom = within(dialog).getByRole("slider", { name: "Kattalashtirish" });
    expect(zoom).toBeDisabled(); // a whole photo has nothing to zoom
    await userEvent.click(within(dialog).getByRole("button", { name: "To'ldirish" }));
    fireEvent.change(zoom, { target: { value: "1.6" } });
    expect(within(dialog).getByText("1.6×")).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "1:1" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Qo'llash" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Saytga chiqarish" }));
    expect(sent[0]?.photo_layout).toEqual({ [PHOTOS[0]!]: { fit: "cover", zoom: 1.6, x: 50, y: 50 } });
    expect(sent[0]?.gallery_frame).toBe("1:1");
  });

  it("cancels the editor without changing the photo", async () => {
    const sent: PublicationInput[] = [];
    await mount((body) => sent.push(body));
    await userEvent.click(screen.getByRole("button", { name: "Tahrirlash · rasm 2" }));
    const dialog = await screen.findByRole("dialog", { name: "Rasmni tahrirlash" });
    await userEvent.click(within(dialog).getByRole("button", { name: "To'ldirish" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Bekor qilish" }));
    await userEvent.click(screen.getByRole("button", { name: "Saytga chiqarish" }));
    expect(sent[0]?.photo_layout).toEqual({});
  });
});
