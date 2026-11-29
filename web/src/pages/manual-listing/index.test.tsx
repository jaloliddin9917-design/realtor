import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RouterProvider } from "atomic-router-react";
import { allSettled, fork } from "effector";
import { Provider } from "effector-react";
import { createMemoryHistory } from "history";
import type { ManualPublication, ManualPublicationInput } from "@/entities/publication";
import { sessionRestored } from "@/entities/session";
import { deleteFx, fetchManualFx, fetchRealtorsFx, manualOpened, publishFx, uploadFx } from "@/features/publication/manual-edit";
import { i18nReady } from "@/shared/i18n";
import { router } from "@/shared/router";
import { ManualListingPage } from ".";

const PHOTOS = ["/api/v1/photos/site/m1/a.jpg", "/api/v1/photos/site/m1/b.jpg"];
const MANUAL: ManualPublication = {
  id: "m1", status: "draft", slug: null, title: "", description: "", deal_type: "rent", property_type: "apartment", subtypes: [], district: null,
  rooms: null, area_sqm: null, floor: null, total_floors: null, land_area_sotix: null, photo_urls: [], available_photos: [], photo_layout: {},
  gallery_frame: "3:2", show_price: true, price_usd_minor: null, contact_user_id: "u1", source_note: "", owner_contact: "", published_at: null,
  visible: false, request_count: 0, created_at: "2026-11-28T09:00:00Z", created_by_name: "Aziz",
};

async function mount(log: { uploaded: File[]; sent: ManualPublicationInput[]; deleted: string[] }) {
  const scope = fork({
    handlers: [
      [fetchManualFx, async () => MANUAL],
      [fetchRealtorsFx, async () => [{ id: "u1", name: "Aziz" }]],
      [uploadFx, async ({ files }: { files: File[] }) => { log.uploaded.push(...files); return { ...MANUAL, available_photos: PHOTOS }; }],
      [publishFx, async ({ body }: { body: ManualPublicationInput }) => { log.sent.push(body); return { ...MANUAL, status: "published", visible: true, slug: "mirobod-x1y2z3" }; }],
      [deleteFx, async (id: string) => { log.deleted.push(id); }],
    ],
  });
  await allSettled(sessionRestored, { scope, params: { id: "u1", phone: "+998900000001", name: "Aziz", role: "agent", locale: "uz" } });
  await allSettled(router.setHistory, { scope, params: createMemoryHistory({ initialEntries: ["/site/listings/m1"] }) });
  await allSettled(manualOpened, { scope, params: "m1" });
  render(<Provider value={scope}><RouterProvider router={router}><ManualListingPage /></RouterProvider></Provider>);
}

describe("ManualListingPage", () => {
  beforeAll(() => i18nReady);

  it("fills a listing found elsewhere, uploads its photos and publishes it", async () => {
    const log = { uploaded: [] as File[], sent: [] as ManualPublicationInput[], deleted: [] as string[] };
    await mount(log);
    await userEvent.type(screen.getByRole("textbox", { name: "Sarlavha" }), "Mirobodda 3 xonali kvartira");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Tuman" }), "mirobod");
    await userEvent.type(screen.getByRole("textbox", { name: "Xonalar" }), "3");
    await userEvent.type(screen.getByRole("textbox", { name: "Qayerdan topildi (havola)" }), "https://uybor.uz/1");
    await userEvent.upload(screen.getByTestId("manual-photo-input"), [new File(["a"], "a.jpg", { type: "image/jpeg" }), new File(["b"], "b.jpg", { type: "image/jpeg" })]);
    expect(log.uploaded).toHaveLength(2);
    expect(await screen.findByText("2 / 2 tanlandi")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Havolani ochish" })).toHaveAttribute("href", "https://uybor.uz/1");
    await userEvent.click(screen.getByRole("button", { name: "Saytga chiqarish" }));
    expect(log.sent[0]).toMatchObject({ title: "Mirobodda 3 xonali kvartira", district: "mirobod", rooms: 3, photo_urls: PHOTOS, source_note: "https://uybor.uz/1", contact_user_id: "u1" });
  });

  it("asks before deleting the listing", async () => {
    const log = { uploaded: [] as File[], sent: [] as ManualPublicationInput[], deleted: [] as string[] };
    await mount(log);
    await userEvent.click(screen.getByRole("button", { name: "E'lonni o'chirish" }));
    expect(log.deleted).toEqual([]);
    expect(screen.getByRole("alert")).toHaveTextContent("butunlay o'chiriladi");
    await userEvent.click(screen.getByRole("button", { name: "Ha, o'chirish" }));
    expect(log.deleted).toEqual(["m1"]);
  });
});
