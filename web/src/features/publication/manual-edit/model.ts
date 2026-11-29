/**
 * A listing a realtor found on another site and puts on the agency site by hand — no CRM object
 * behind it (plan 2026-11-28-manual-listings): its facts, uploaded photos, text, price and
 * contact, plus two notes only the team sees (where it was found, whom to call).
 */
import { combine, createEffect, createEvent, createStore, sample } from "effector";
import { toast } from "sonner";
import { propertyFacts } from "@/entities/property";
import {
  createManual, deleteManual, fetchManual, fetchRealtors, publishManual, removeManualPhoto, saveManual, unpublishManual, uploadManualPhoto,
  type ManualPublication, type ManualPublicationInput, type Realtor,
} from "@/entities/publication";
import { $user } from "@/entities/session";
import { isApiProblem } from "@/shared/api";
import { districtKey, i18n, problemKey } from "@/shared/i18n";
import type { GalleryFrame, PhotoLayout } from "@/shared/ui/photo-frame";

export type DealType = ManualPublication["deal_type"];
export type PropertyType = ManualPublication["property_type"];

/** The kinds each type can carry — the same keys the OLX parser writes. */
export const SUBTYPES: Record<PropertyType, string[]> = {
  apartment: [],
  house: ["house", "cottage", "part", "dacha", "townhouse"],
  commercial: ["office", "shop", "salon", "restaurant", "warehouse", "building", "building_part", "free_purpose", "industrial", "maf", "recreation", "other"],
};

/** `/site/listings/new`: a listing that exists only in the browser until it has something worth
 * keeping — "+ Qo'lda e'lon" opens it, and leaving it leaves nothing behind. */
export const NEW_ID = "new";

/** The editor opened for a listing (or NEW_ID) — wired to `/site/listings/:id` in app/router.ts. */
export const manualOpened = createEvent<string>();

/** The id to save to, making the draft first for a new listing: the server only hears about a
 * hand-made listing on its first photo, save or publish. */
async function draftId(id: string | null): Promise<string> {
  return id ?? (await createManual()).id;
}

export const fetchManualFx = createEffect(fetchManual);
export const fetchRealtorsFx = createEffect(fetchRealtors);
export const saveFx = createEffect(async ({ id, body }: { id: string | null; body: ManualPublicationInput }) => saveManual(await draftId(id), body));
export const publishFx = createEffect(async ({ id, body }: { id: string | null; body: ManualPublicationInput }) => publishManual(await draftId(id), body));
export const unpublishFx = createEffect((id: string) => unpublishManual(id));
export const deleteFx = createEffect((id: string) => deleteManual(id));
/** Photos go up one at a time (the server takes 30 MB per request); the last answer wins. */
export const uploadFx = createEffect(async ({ id, files }: { id: string | null; files: File[] }): Promise<ManualPublication | null> => {
  const target = await draftId(id);
  let last: ManualPublication | null = null;
  for (const file of files) last = await uploadManualPhoto(target, file);
  return last;
});
export const removePhotoFx = createEffect(({ id, url }: { id: string; url: string }) => removeManualPhoto(id, url));

/** A new listing's draft now exists on the server (its first photo, save or publish). */
export const draftCreated = createEvent<string>();
sample({
  clock: [saveFx.done, publishFx.done, uploadFx.done],
  filter: ({ params, result }) => params.id === null && result !== null,
  fn: ({ result }) => result!.id,
  target: draftCreated,
});

/** A new listing as the editor shows it before the server knows about it. */
function blank(contact: string | null): ManualPublication {
  return {
    id: "", status: "draft", slug: null, title: "", description: "", deal_type: "rent", property_type: "apartment", subtypes: [], district: null, rooms: null,
    area_sqm: null, floor: null, total_floors: null, land_area_sotix: null, photo_urls: [], available_photos: [], photo_layout: {}, gallery_frame: "3:2",
    show_price: true, price_usd_minor: null, contact_user_id: contact, source_note: "", owner_contact: "", published_at: null, visible: false,
    request_count: 0, created_at: "", created_by_name: null,
  };
}
const blankOpened = createEvent<ManualPublication>();

export const $manualId = createStore<string | null>(null)
  .on(manualOpened, (_, id) => (id === NEW_ID ? null : id))
  .on([saveFx.doneData, publishFx.doneData, unpublishFx.doneData, removePhotoFx.doneData], (_, m) => m.id)
  .on(uploadFx.doneData, (current, m) => m?.id ?? current);
export const $manual = createStore<ManualPublication | null>(null)
  .on([fetchManualFx.doneData, saveFx.doneData, publishFx.doneData, unpublishFx.doneData, removePhotoFx.doneData, blankOpened], (_, m) => m)
  .on(uploadFx.doneData, (current, m) => m ?? current)
  .reset(manualOpened);
export const $realtors = createStore<Realtor[]>([]).on(fetchRealtorsFx.doneData, (_, r) => r);
// a save or publish while photos are going up would make a second draft for a new listing
export const $busy = combine(saveFx.pending, publishFx.pending, unpublishFx.pending, deleteFx.pending, uploadFx.pending, (a, b, c, d, e) => a || b || c || d || e);
export const $uploading = uploadFx.pending;

sample({ clock: manualOpened, filter: (id) => id !== NEW_ID, target: fetchManualFx });
sample({ clock: manualOpened, source: $user, filter: (_, id) => id === NEW_ID, fn: (user) => blank(user?.id ?? null), target: blankOpened });
sample({ clock: manualOpened, fn: () => undefined, target: fetchRealtorsFx });

// ---- the form ----
export interface ManualForm {
  title: string;
  description: string;
  deal: DealType;
  type: PropertyType;
  subtypes: string[];
  district: string;
  rooms: string;
  area: string;
  floor: string;
  totalFloors: string;
  land: string;
  /** The chosen photos in order; the first is the cover. */
  photos: string[];
  layout: Record<string, PhotoLayout>;
  frame: GalleryFrame;
  showPrice: boolean;
  price: string;
  contact: string;
  sourceNote: string;
  ownerContact: string;
}

const EMPTY: ManualForm = {
  title: "", description: "", deal: "rent", type: "apartment", subtypes: [], district: "", rooms: "", area: "", floor: "", totalFloors: "", land: "",
  photos: [], layout: {}, frame: "3:2", showPrice: true, price: "", contact: "", sourceNote: "", ownerContact: "",
};

/** Any field(s) of the form; a new type drops the kinds that belonged to the old one. */
export const formChanged = createEvent<Partial<ManualForm>>();
export const subtypeToggled = createEvent<string>();
export const photoToggled = createEvent<string>();
export const coverChosen = createEvent<string>();
export const photoLayoutChanged = createEvent<{ url: string; layout: PhotoLayout }>();
const formFilled = createEvent<ManualForm>();

const text = (n: number | null) => (n == null ? "" : String(n));
const dollars = (minor: number | null) => (minor == null ? "" : String(Math.round(minor / 100)));

function formFrom(m: ManualPublication): ManualForm {
  return {
    title: m.title,
    description: m.description,
    deal: m.deal_type,
    type: m.property_type,
    subtypes: m.subtypes,
    district: m.district ?? "",
    rooms: text(m.rooms),
    area: text(m.area_sqm),
    floor: text(m.floor),
    totalFloors: text(m.total_floors),
    land: text(m.land_area_sotix),
    photos: m.photo_urls,
    layout: m.photo_layout ?? {},
    frame: m.gallery_frame ?? "3:2",
    showPrice: m.show_price,
    price: dollars(m.price_usd_minor),
    contact: m.contact_user_id ?? "",
    sourceNote: m.source_note,
    ownerContact: m.owner_contact,
  };
}

export const $form = createStore<ManualForm>(EMPTY)
  .on(formChanged, (form, patch) => ({ ...form, ...patch, ...(patch.type && patch.type !== form.type ? { subtypes: [] } : {}) }))
  .on(formFilled, (_, form) => form)
  .on(subtypeToggled, (form, s) => ({ ...form, subtypes: form.subtypes.includes(s) ? form.subtypes.filter((x) => x !== s) : [...form.subtypes, s] }))
  .on(photoToggled, (form, url) => ({ ...form, photos: form.photos.includes(url) ? form.photos.filter((u) => u !== url) : [...form.photos, url] }))
  .on(coverChosen, (form, url) => ({ ...form, photos: [url, ...form.photos.filter((u) => u !== url)] }))
  .on(photoLayoutChanged, (form, { url, layout }) => ({ ...form, layout: { ...form.layout, [url]: layout } }))
  .reset(manualOpened);

// fill the form when the server state arrives (the first load, and after each save so the stored,
// trimmed values show); an upload or a removal only touches the photos, keeping unsaved typing
sample({ clock: [fetchManualFx.doneData, saveFx.doneData, publishFx.doneData, blankOpened], fn: formFrom, target: formFilled });
// a freshly uploaded photo is chosen at once (uploads are listed last, in order)
sample({
  clock: uploadFx.done,
  source: $form,
  fn: (form, { params, result }) => {
    const fresh = (result?.available_photos ?? []).slice(-params.files.length).filter((u) => !form.photos.includes(u));
    return { photos: [...form.photos, ...fresh] };
  },
  target: formChanged,
});
sample({
  clock: removePhotoFx.done,
  source: $form,
  fn: (form, { params }) => ({ photos: form.photos.filter((u) => u !== params.url), layout: Object.fromEntries(Object.entries(form.layout).filter(([u]) => u !== params.url)) }),
  target: formChanged,
});

const number = (s: string): number | null => {
  const n = Number(s.replace(",", ".").replace(/\s/g, ""));
  return s.trim() && Number.isFinite(n) ? n : null;
};
const whole = (s: string): number | null => {
  const n = number(s);
  return n == null ? null : Math.round(n);
};

export const $body = $form.map((f): ManualPublicationInput => {
  const price = number(f.price);
  return {
    title: f.title.trim(),
    description: f.description,
    deal_type: f.deal,
    property_type: f.type,
    subtypes: f.subtypes,
    district: f.district || null,
    rooms: f.type === "commercial" ? null : whole(f.rooms),
    area_sqm: number(f.area),
    floor: f.type === "house" ? null : whole(f.floor),
    total_floors: whole(f.totalFloors),
    land_area_sotix: f.type === "house" ? number(f.land) : null,
    photo_urls: f.photos,
    // only the chosen photos the realtor framed; a whole ("contain") photo needs no entry
    photo_layout: Object.fromEntries(f.photos.flatMap((u) => { const l = f.layout[u]; return l && l.fit !== "contain" ? [[u, l] as const] : []; })),
    gallery_frame: f.frame,
    show_price: f.showPrice,
    price_usd_minor: price == null || price < 0 ? null : Math.round(price * 100),
    contact_user_id: f.contact || null,
    source_note: f.sourceNote,
    owner_contact: f.ownerContact,
  };
});

/** The card the site would show, from the form as it stands. */
export const $preview = $body.map((body) => {
  const t = i18n.t.bind(i18n);
  const cover = body.photo_urls?.[0] ?? null;
  const facts = propertyFacts(
    {
      property_type: body.property_type ?? "apartment", deal_type: body.deal_type ?? "rent", rooms: body.rooms ?? null, floor: body.floor ?? null,
      total_floors: body.total_floors ?? null, area_sqm: body.area_sqm ?? null, land_area_sotix: body.land_area_sotix ?? null, subtypes: body.subtypes ?? [], market: null,
    },
    t,
    i18n.language,
  );
  return {
    cover,
    coverLayout: cover ? (body.photo_layout?.[cover] ?? null) : null,
    title: body.title,
    price: body.show_price ? (body.price_usd_minor ?? null) : null,
    dealType: body.deal_type ?? "rent",
    facts: [body.district ? t(districtKey(body.district)) : null, ...facts].filter(Boolean).join(" · "),
  };
});

// ---- actions ----
export const saveClicked = createEvent();
export const publishClicked = createEvent();
export const unpublishClicked = createEvent();
export const deleteClicked = createEvent();
export const filesPicked = createEvent<File[]>();
export const photoRemoved = createEvent<string>();

// save, publish and the first photo work on a new listing too (they make its draft); the rest
// need a listing the server knows
sample({ clock: saveClicked, source: { id: $manualId, body: $body }, target: saveFx });
sample({ clock: publishClicked, source: { id: $manualId, body: $body }, target: publishFx });
sample({ clock: filesPicked, source: $manualId, filter: (_, files) => files.length > 0, fn: (id, files) => ({ id, files }), target: uploadFx });
sample({ clock: unpublishClicked, source: $manualId, filter: (id): id is string => id !== null, target: unpublishFx });
sample({ clock: deleteClicked, source: $manualId, filter: (id): id is string => id !== null, target: deleteFx });
sample({ clock: photoRemoved, source: $manualId, filter: (id): id is string => id !== null, fn: (id, url) => ({ id: id!, url }), target: removePhotoFx });
// an upload that stopped half-way kept the photos before it: show what the server has
sample({ clock: uploadFx.fail, source: $manualId, filter: (id): id is string => id !== null, target: fetchManualFx });

const toastFx = createEffect((key: string) => { toast.success(i18n.t(key)); });
const toastErrorFx = createEffect((e: unknown) => { toast.error(i18n.t(isApiProblem(e) ? problemKey(e.code) : "errors.network")); });
sample({ clock: saveFx.done, fn: () => "publish.toast.saved", target: toastFx });
sample({ clock: publishFx.done, fn: () => "publish.toast.published", target: toastFx });
sample({ clock: unpublishFx.done, fn: () => "publish.toast.unpublished", target: toastFx });
sample({ clock: deleteFx.done, fn: () => "manualListing.toast.deleted", target: toastFx });
sample({ clock: [saveFx.failData, publishFx.failData, unpublishFx.failData, deleteFx.failData, uploadFx.failData, removePhotoFx.failData], target: toastErrorFx });
