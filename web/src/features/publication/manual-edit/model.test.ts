import { allSettled, fork } from "effector";
import type { ManualPublication, ManualPublicationInput } from "@/entities/publication";
import { i18nReady } from "@/shared/i18n";
import { sessionRestored } from "@/entities/session";
import {
  $body, $form, $manual, $manualId, $preview, NEW_ID, deleteClicked, deleteFx, fetchManualFx, fetchRealtorsFx, filesPicked, formChanged,
  manualOpened, photoRemoved, publishClicked, publishFx, removePhotoFx, saveClicked, saveFx, subtypeToggled, uploadFx,
} from "./model";

const PHOTOS = ["/api/v1/photos/site/m1/a.jpg", "/api/v1/photos/site/m1/b.jpg"];
export const MANUAL: ManualPublication = {
  id: "m1", status: "draft", slug: null, title: "", description: "", deal_type: "rent", property_type: "apartment", subtypes: [], district: null,
  rooms: null, area_sqm: null, floor: null, total_floors: null, land_area_sotix: null, photo_urls: [], available_photos: [], photo_layout: {},
  gallery_frame: "3:2", show_price: true, price_usd_minor: null, contact_user_id: "u1", source_note: "", owner_contact: "", published_at: null,
  visible: false, request_count: 0, created_at: "2026-11-28T09:00:00Z", created_by_name: "Aziz",
};
const jpeg = (name: string) => new File(["x"], name, { type: "image/jpeg" });

describe("hand-made listing editor model", () => {
  beforeAll(() => i18nReady);

  it("turns the typed facts into the body, per type", async () => {
    const scope = fork({ handlers: [[fetchManualFx, async () => MANUAL], [fetchRealtorsFx, async () => []]] });
    await allSettled(manualOpened, { scope, params: "m1" });
    await allSettled(formChanged, {
      scope,
      params: { title: " Mirobodda kvartira ", district: "mirobod", rooms: "3", area: "85,5", floor: "4", totalFloors: "9", price: "700", sourceNote: "https://uybor.uz/1", ownerContact: "+998901234567" },
    });
    expect(scope.getState($body)).toMatchObject({
      title: "Mirobodda kvartira", district: "mirobod", rooms: 3, area_sqm: 85.5, floor: 4, total_floors: 9, land_area_sotix: null, price_usd_minor: 70000,
      source_note: "https://uybor.uz/1", owner_contact: "+998901234567", contact_user_id: "u1",
    });
    expect(scope.getState($preview).facts).toContain("Mirobod");
    // a house has storeys and land instead of a floor; its kinds go when the type changes
    await allSettled(formChanged, { scope, params: { type: "house", land: "6" } });
    await allSettled(subtypeToggled, { scope, params: "cottage" });
    expect(scope.getState($body)).toMatchObject({ property_type: "house", floor: null, land_area_sotix: 6, subtypes: ["cottage"] });
    await allSettled(formChanged, { scope, params: { type: "commercial" } });
    expect(scope.getState($body)).toMatchObject({ property_type: "commercial", subtypes: [], rooms: null, land_area_sotix: null });
  });

  it("chooses uploaded photos at once and forgets a removed one", async () => {
    const uploaded = { ...MANUAL, available_photos: PHOTOS };
    const scope = fork({
      handlers: [
        [fetchManualFx, async () => MANUAL],
        [fetchRealtorsFx, async () => []],
        [uploadFx, async () => uploaded],
        [removePhotoFx, async () => ({ ...uploaded, available_photos: [PHOTOS[1]!] })],
      ],
    });
    await allSettled(manualOpened, { scope, params: "m1" });
    await allSettled(filesPicked, { scope, params: [jpeg("a.jpg"), jpeg("b.jpg")] });
    expect(scope.getState($form).photos).toEqual(PHOTOS);
    await allSettled(photoRemoved, { scope, params: PHOTOS[0]! });
    expect(scope.getState($form).photos).toEqual([PHOTOS[1]]);
  });

  it("publishes the form as it stands and deletes the listing", async () => {
    const sent: ManualPublicationInput[] = [];
    let deleted = "";
    const scope = fork({
      handlers: [
        [fetchManualFx, async () => ({ ...MANUAL, available_photos: PHOTOS, photo_urls: PHOTOS })],
        [fetchRealtorsFx, async () => []],
        [publishFx, async ({ body }: { body: ManualPublicationInput }) => { sent.push(body); return { ...MANUAL, status: "published", visible: true, slug: "mirobod-x1y2z3" }; }],
        [deleteFx, async (id: string) => { deleted = id; }],
      ],
    });
    await allSettled(manualOpened, { scope, params: "m1" });
    await allSettled(formChanged, { scope, params: { title: "Kvartira", district: "mirobod" } });
    await allSettled(publishClicked, { scope });
    expect(sent[0]).toMatchObject({ title: "Kvartira", photo_urls: PHOTOS, contact_user_id: "u1", district: "mirobod", deal_type: "rent" });
    await allSettled(deleteClicked, { scope });
    expect(deleted).toBe("m1");
  });

  it("makes no draft for a new listing until the first save, then names it", async () => {
    let fetched = 0;
    const saved: Array<string | null> = [];
    const scope = fork({
      handlers: [
        [fetchManualFx, async () => { fetched += 1; return MANUAL; }],
        [fetchRealtorsFx, async () => []],
        [saveFx, async ({ id }: { id: string | null }) => { saved.push(id); return MANUAL; }],
      ],
    });
    await allSettled(sessionRestored, { scope, params: { id: "u7", phone: "+998900000007", name: "Malika", role: "agent", locale: "uz" } });
    await allSettled(manualOpened, { scope, params: NEW_ID });
    expect(fetched).toBe(0); // nothing asked of the server
    expect(scope.getState($manual)).toMatchObject({ id: "", status: "draft", contact_user_id: "u7" });
    expect(scope.getState($manualId)).toBeNull();
    expect(scope.getState($body).contact_user_id).toBe("u7");
    await allSettled(saveClicked, { scope });
    expect(saved).toEqual([null]); // the save itself makes the draft
    expect(scope.getState($manualId)).toBe("m1");
  });
});
