/**
 * The publish editor (mockup board Publish): a property's public version, prefilled for a first
 * publish, edited field by field, then saved, published or taken off the site.
 */
import { combine, createEffect, createEvent, createStore, sample } from "effector";
import { toast } from "sonner";
import { fetchProperty, propertyFacts, type PropertyDetail } from "@/entities/property";
import { fetchPublication, fetchRealtors, publishPublication, savePublication, unpublishPublication, type Publication, type PublicationInput, type Realtor } from "@/entities/publication";
import { isApiProblem } from "@/shared/api";
import { districtKey, i18n, problemKey, propertyTypeKey, subtypeKey } from "@/shared/i18n";
import type { GalleryFrame, PhotoLayout } from "@/shared/ui/photo-frame";

export type LocationMode = "area" | "district";

/** The editor opened for a property — wired to `/properties/:id/publish` in app/router.ts. */
export const editorOpened = createEvent<string>();

export const fetchPublicationFx = createEffect(fetchPublication);
export const fetchPropertyFx = createEffect(fetchProperty);
export const fetchRealtorsFx = createEffect(fetchRealtors);
export const saveFx = createEffect(({ id, body }: { id: string; body: PublicationInput }) => savePublication(id, body));
export const publishFx = createEffect(({ id, body }: { id: string; body: PublicationInput }) => publishPublication(id, body));
export const unpublishFx = createEffect((id: string) => unpublishPublication(id));

export const $propertyId = createStore<string | null>(null).on(editorOpened, (_, id) => id);
export const $publication = createStore<Publication | null>(null)
  .on([fetchPublicationFx.doneData, saveFx.doneData, publishFx.doneData, unpublishFx.doneData], (_, p) => p)
  .reset(editorOpened);
/** The property itself — its facts feed the default title and the preview. */
export const $property = createStore<PropertyDetail | null>(null).on(fetchPropertyFx.doneData, (_, p) => p).reset(editorOpened);
export const $realtors = createStore<Realtor[]>([]).on(fetchRealtorsFx.doneData, (_, r) => r);
export const $busy = combine(saveFx.pending, publishFx.pending, unpublishFx.pending, (a, b, c) => a || b || c);

sample({ clock: editorOpened, target: [fetchPublicationFx, fetchPropertyFx] });
sample({ clock: editorOpened, fn: () => undefined, target: fetchRealtorsFx });

// ---- the form ----
export const titleChanged = createEvent<string>();
export const descriptionChanged = createEvent<string>();
export const photoToggled = createEvent<string>();
export const coverChosen = createEvent<string>();
export const showPriceToggled = createEvent();
export const priceChanged = createEvent<string>();
export const contactChanged = createEvent<string>();
export const locationChanged = createEvent<LocationMode>();
/** A photo framed in the editor dialog (a layout with `fit: "contain"` shows it whole again). */
export const photoLayoutChanged = createEvent<{ url: string; layout: PhotoLayout }>();
export const galleryFrameChanged = createEvent<GalleryFrame>();

interface Form {
  title: string;
  description: string;
  photos: string[];
  showPrice: boolean;
  price: string;
  contact: string;
  location: LocationMode;
  layout: Record<string, PhotoLayout>;
  frame: GalleryFrame;
}
const formFilled = createEvent<Form>();

/** "2-xonali kvartira, Yakkasaroy" / "6-xonali hovli, Mirobod" / "Ofis, Yunusobod" in the
 * realtor's language: rooms, the kind (or the type), the district. */
export function defaultTitle(p: PropertyDetail): string {
  const t = i18n.t.bind(i18n);
  const rooms = p.rooms != null && p.property_type !== "commercial" ? t("properties.rooms", { count: p.rooms }) : null;
  const kind = p.subtypes.find((s) => s !== "other");
  const name = kind ? t(subtypeKey(kind)) : t(propertyTypeKey(p.property_type));
  const head = rooms ? `${rooms} ${name.toLocaleLowerCase()}` : name;
  return p.district ? `${head}, ${t(districtKey(p.district))}` : head;
}

const dollars = (minor: number | null) => (minor == null ? "" : String(Math.round(minor / 100)));

function formFrom(pub: Publication, property: PropertyDetail | null): Form {
  const price = pub.price_usd_minor ?? pub.property_price_usd_minor;
  return {
    title: pub.saved ? pub.title : property ? defaultTitle(property) : "",
    description: pub.description,
    photos: pub.photo_urls,
    showPrice: pub.show_price,
    price: dollars(price),
    contact: pub.contact_user_id ?? "",
    location: pub.location_mode,
    layout: pub.photo_layout ?? {},
    frame: pub.gallery_frame ?? "3:2",
  };
}

export const $title = createStore("").on(titleChanged, (_, v) => v).on(formFilled, (_, f) => f.title);
export const $description = createStore("").on(descriptionChanged, (_, v) => v).on(formFilled, (_, f) => f.description);
/** The chosen photos in order; the first is the cover. */
export const $photos = createStore<string[]>([])
  .on(photoToggled, (list, url) => (list.includes(url) ? list.filter((u) => u !== url) : [...list, url]))
  .on(coverChosen, (list, url) => [url, ...list.filter((u) => u !== url)])
  .on(formFilled, (_, f) => f.photos);
export const $showPrice = createStore(true).on(showPriceToggled, (v) => !v).on(formFilled, (_, f) => f.showPrice);
export const $price = createStore("").on(priceChanged, (_, v) => v).on(formFilled, (_, f) => f.price);
export const $contact = createStore("").on(contactChanged, (_, v) => v).on(formFilled, (_, f) => f.contact);
export const $location = createStore<LocationMode>("area").on(locationChanged, (_, v) => v).on(formFilled, (_, f) => f.location);
/** How each photo sits in its frame on the site, keyed by URL; a photo without one is shown whole. */
export const $photoLayout = createStore<Record<string, PhotoLayout>>({})
  .on(photoLayoutChanged, (all, { url, layout }) => ({ ...all, [url]: layout }))
  .on(formFilled, (_, f) => f.layout);
/** The listing page's gallery frame. */
export const $galleryFrame = createStore<GalleryFrame>("3:2").on(galleryFrameChanged, (_, v) => v).on(formFilled, (_, f) => f.frame);

// fill the form when the server state arrives (the first load, and after each save so the
// stored, trimmed values show)
sample({ clock: [fetchPublicationFx.doneData, saveFx.doneData, publishFx.doneData], source: $property, fn: (property, pub) => formFrom(pub, property), target: formFilled });
// the property can answer after the publication: give an unsaved draft its default title then
sample({
  clock: fetchPropertyFx.doneData,
  source: { pub: $publication, title: $title },
  filter: ({ pub, title }) => pub !== null && !pub.saved && title === "",
  fn: (_, property) => defaultTitle(property),
  target: titleChanged,
});

/** A price the realtor left as the property's own goes out as null, so it follows the property. */
function priceMinor(price: string, propertyMinor: number | null): number | null {
  const n = Number(price.replace(/\s/g, ""));
  if (!price.trim() || !Number.isFinite(n) || n < 0) return null;
  const minor = Math.round(n * 100);
  return minor === propertyMinor ? null : minor;
}

export const $body = combine(
  { title: $title, description: $description, photos: $photos, showPrice: $showPrice, price: $price, contact: $contact, location: $location, layout: $photoLayout, frame: $galleryFrame, pub: $publication },
  (f): PublicationInput => ({
    title: f.title.trim(),
    description: f.description,
    photo_urls: f.photos,
    show_price: f.showPrice,
    price_usd_minor: priceMinor(f.price, f.pub?.property_price_usd_minor ?? null),
    contact_user_id: f.contact || null,
    location_mode: f.location,
    // only the chosen photos the realtor framed; a whole ("contain") photo needs no entry
    photo_layout: Object.fromEntries(f.photos.flatMap((u) => { const l = f.layout[u]; return l && l.fit !== "contain" ? [[u, l] as const] : []; })),
    gallery_frame: f.frame,
  }),
);

/** The card the site would show, from the form as it stands. */
export const $preview = combine({ body: $body, property: $property, pub: $publication }, ({ body, property, pub }) => {
  if (!property) return null;
  const t = i18n.t.bind(i18n);
  const price = body.show_price ? (body.price_usd_minor ?? pub?.property_price_usd_minor ?? null) : null;
  return {
    cover: body.photo_urls?.[0] ?? null,
    coverLayout: body.photo_urls?.[0] ? (body.photo_layout?.[body.photo_urls[0]] ?? null) : null,
    title: body.title,
    price,
    dealType: property.deal_type,
    facts: [property.district ? t(districtKey(property.district)) : null, ...propertyFacts(property, t, i18n.language)].filter(Boolean).join(" · "),
  };
});

// ---- actions ----
export const saveClicked = createEvent();
export const publishClicked = createEvent();
export const unpublishClicked = createEvent();

sample({ clock: saveClicked, source: { id: $propertyId, body: $body }, filter: ({ id }) => id !== null, fn: ({ id, body }) => ({ id: id!, body }), target: saveFx });
sample({ clock: publishClicked, source: { id: $propertyId, body: $body }, filter: ({ id }) => id !== null, fn: ({ id, body }) => ({ id: id!, body }), target: publishFx });
sample({ clock: unpublishClicked, source: $propertyId, filter: (id): id is string => id !== null, target: unpublishFx });

const toastFx = createEffect((key: string) => { toast.success(i18n.t(key)); });
const toastErrorFx = createEffect((e: unknown) => { toast.error(i18n.t(isApiProblem(e) ? problemKey(e.code) : "errors.network")); });
sample({ clock: saveFx.done, fn: () => "publish.toast.saved", target: toastFx });
sample({ clock: publishFx.done, fn: () => "publish.toast.published", target: toastFx });
sample({ clock: unpublishFx.done, fn: () => "publish.toast.unpublished", target: toastFx });
sample({ clock: [saveFx.failData, publishFx.failData, unpublishFx.failData], target: toastErrorFx });
