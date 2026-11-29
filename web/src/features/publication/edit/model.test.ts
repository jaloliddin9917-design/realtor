import { allSettled, fork } from "effector";
import type { PropertyDetail } from "@/entities/property";
import type { Publication, PublicationInput } from "@/entities/publication";
import { i18nReady } from "@/shared/i18n";
import {
  $body, $galleryFrame, $photoLayout, $photos, $preview, $price, $publication, $title, coverChosen, editorOpened, fetchPropertyFx, fetchPublicationFx,
  fetchRealtorsFx, galleryFrameChanged, photoLayoutChanged, photoToggled, priceChanged, publishClicked, publishFx, showPriceToggled,
} from "./model";

const PHOTOS = ["https://cdn.example/0.jpg", "https://cdn.example/1.jpg", "https://cdn.example/2.jpg"];
export const DRAFT: Publication = {
  property_id: "p1", saved: false, status: "draft", slug: null, title: "", description: "Yorug' kvartira", photo_urls: PHOTOS, available_photos: PHOTOS,
  show_price: true, price_usd_minor: null, property_price_usd_minor: 50000, contact_user_id: "u1", location_mode: "area", published_at: null,
  visible: false, hidden_reason: null, request_count: 0, photo_layout: {}, gallery_frame: "3:2",
};
export const PROPERTY = {
  id: "p1", property_type: "apartment", deal_type: "rent", rooms: 2, district: "yakkasaroy", subtypes: [], floor: 5, total_floors: 6, area_sqm: 60,
  land_area_sotix: null, market: null, latitude: 41.29, longitude: 69.26, listings: [{ title: "Сдается 2-комн. квартира" }],
} as unknown as PropertyDetail;

function scopeWith(publish: (p: { id: string; body: PublicationInput }) => Promise<Publication> = async () => DRAFT) {
  return fork({
    handlers: [
      [fetchPublicationFx, async () => DRAFT],
      [fetchPropertyFx, async () => PROPERTY],
      [fetchRealtorsFx, async () => [{ id: "u1", name: "Aziz" }]],
      [publishFx, publish],
    ],
  });
}

describe("publish editor model", () => {
  beforeAll(() => i18nReady);

  it("prefills an unsaved draft: a title from the facts, every photo, the property's price", async () => {
    const scope = scopeWith();
    await allSettled(editorOpened, { scope, params: "p1" });
    expect(scope.getState($title)).toBe("2-xonali kvartira, Yakkasaroy");
    expect(scope.getState($photos)).toEqual(PHOTOS);
    expect(scope.getState($price)).toBe("500");
    expect(scope.getState($body)).toMatchObject({ title: "2-xonali kvartira, Yakkasaroy", price_usd_minor: null, contact_user_id: "u1", location_mode: "area" });
  });

  it("picks photos, moves the cover first, and sends a changed price", async () => {
    const scope = scopeWith();
    await allSettled(editorOpened, { scope, params: "p1" });
    await allSettled(photoToggled, { scope, params: PHOTOS[0] });
    expect(scope.getState($photos)).toEqual([PHOTOS[1], PHOTOS[2]]);
    await allSettled(coverChosen, { scope, params: PHOTOS[2] });
    expect(scope.getState($photos)).toEqual([PHOTOS[2], PHOTOS[1]]);
    expect(scope.getState($preview)?.cover).toBe(PHOTOS[2]);
    await allSettled(priceChanged, { scope, params: "550" });
    expect(scope.getState($body).price_usd_minor).toBe(55000);
    await allSettled(showPriceToggled, { scope });
    expect(scope.getState($body).show_price).toBe(false);
    expect(scope.getState($preview)?.price).toBeNull();
  });

  it("publishes the form as it stands and keeps what the server answers", async () => {
    const sent: Array<{ id: string; body: PublicationInput }> = [];
    const scope = scopeWith(async (p) => { sent.push(p); return { ...DRAFT, saved: true, status: "published", slug: "yakkasaroy-a1b2c3", visible: true, title: p.body.title }; });
    await allSettled(editorOpened, { scope, params: "p1" });
    await allSettled(publishClicked, { scope });
    expect(sent[0]?.id).toBe("p1");
    expect(sent[0]?.body.photo_urls).toEqual(PHOTOS);
    expect(scope.getState($publication)?.status).toBe("published");
    expect(scope.getState($title)).toBe("2-xonali kvartira, Yakkasaroy");
  });

  it("sends the photos the realtor framed and the gallery frame; a whole photo needs no entry", async () => {
    const scope = scopeWith();
    await allSettled(editorOpened, { scope, params: "p1" });
    expect(scope.getState($body)).toMatchObject({ photo_layout: {}, gallery_frame: "3:2" });
    await allSettled(photoLayoutChanged, { scope, params: { url: PHOTOS[1], layout: { fit: "cover", zoom: 2, x: 20, y: 80 } } });
    await allSettled(photoLayoutChanged, { scope, params: { url: PHOTOS[2], layout: { fit: "contain", zoom: 1, x: 50, y: 50 } } });
    await allSettled(galleryFrameChanged, { scope, params: "16:9" });
    expect(scope.getState($body).photo_layout).toEqual({ [PHOTOS[1]!]: { fit: "cover", zoom: 2, x: 20, y: 80 } });
    expect(scope.getState($body).gallery_frame).toBe("16:9");
    // a framed photo taken off the site leaves the body too
    await allSettled(photoToggled, { scope, params: PHOTOS[1] });
    expect(scope.getState($body).photo_layout).toEqual({});
    // the preview card frames its cover the same way
    await allSettled(photoLayoutChanged, { scope, params: { url: PHOTOS[0], layout: { fit: "cover", zoom: 1.5, x: 50, y: 50 } } });
    expect(scope.getState($preview)?.coverLayout).toEqual({ fit: "cover", zoom: 1.5, x: 50, y: 50 });
  });

  it("fills the framing of a saved publication", async () => {
    const saved: Publication = { ...DRAFT, saved: true, status: "published", photo_layout: { [PHOTOS[0]!]: { fit: "cover", zoom: 1.2, x: 40, y: 60 } }, gallery_frame: "1:1" };
    const scope = fork({ handlers: [[fetchPublicationFx, async () => saved], [fetchPropertyFx, async () => PROPERTY], [fetchRealtorsFx, async () => []]] });
    await allSettled(editorOpened, { scope, params: "p1" });
    expect(scope.getState($photoLayout)).toEqual(saved.photo_layout);
    expect(scope.getState($galleryFrame)).toBe("1:1");
  });
});
