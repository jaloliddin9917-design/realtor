import { Link } from "atomic-router-react";
import { useUnit } from "effector-react";
import { Check, Globe, ImageOff, Lock, Pencil, Star, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { FrameButtons, PhotoEditorDialog } from "@/entities/publication";
import { cn, formatDate, formatUsdFromMinor } from "@/shared/lib";
import { routes } from "@/shared/router";
import { Button, buttonVariants } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { PhotoFrame } from "@/shared/ui/photo-frame";
import {
  $busy, $contact, $description, $galleryFrame, $location, $photoLayout, $photos, $preview, $price, $property, $publication, $realtors, $showPrice, $title,
  contactChanged, coverChosen, descriptionChanged, galleryFrameChanged, locationChanged, photoLayoutChanged, photoToggled, priceChanged, publishClicked, saveClicked,
  showPriceToggled, titleChanged, unpublishClicked,
} from "./model";

const card = "flex flex-col gap-3.5 rounded-card border border-line bg-surface p-5";
const field = "flex flex-col gap-1.5 text-[13px] font-semibold text-muted-foreground";
const hint = "m-0 text-[13px] text-muted-foreground";

function TextCard() {
  const { t } = useTranslation();
  const [title, description, property] = useUnit([$title, $description, $property]);
  const [onTitle, onDescription] = useUnit([titleChanged, descriptionChanged]);
  const olxTitle = property?.listings.find((l) => l.title)?.title;
  return (
    <section className={card} aria-labelledby="publish-text">
      <h2 id="publish-text" className="m-0 text-base font-bold">{t("publish.text.title")}</h2>
      <label className={field}>
        {t("publish.text.heading")}
        <Input value={title} maxLength={160} onChange={(e) => onTitle(e.target.value)} className="h-11 text-[15px] text-ink" />
      </label>
      {olxTitle && <p className={hint}>OLX: «{olxTitle}»</p>}
      <label className={field}>
        {t("publish.text.description")}
        <textarea value={description} maxLength={5000} rows={6} onChange={(e) => onDescription(e.target.value)} className="resize-y rounded-[10px] border border-input bg-surface px-3 py-2.5 text-[15px] leading-relaxed text-ink" />
      </label>
      <p className={hint}>{t("publish.text.descriptionHint")}</p>
    </section>
  );
}

function PhotosCard() {
  const { t } = useTranslation();
  const [pub, photos, layouts, frame] = useUnit([$publication, $photos, $photoLayout, $galleryFrame]);
  const [onToggle, onCover, onLayout, onFrame] = useUnit([photoToggled, coverChosen, photoLayoutChanged, galleryFrameChanged]);
  const [editing, setEditing] = useState<string | null>(null);
  const available = pub?.available_photos ?? [];
  return (
    <section className={card} aria-labelledby="publish-photos">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="publish-photos" className="m-0 text-base font-bold">{t("publish.photos.title")}</h2>
        {available.length > 0 && <span className="num text-[13px] font-semibold text-muted-foreground">{t("publish.photos.picked", { count: photos.length, total: available.length })}</span>}
      </div>
      {available.length === 0
        ? <p className="m-0 flex items-center gap-2 text-sm text-warn"><ImageOff className="size-4" aria-hidden="true" />{t("publish.photos.none")}</p>
        : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-2.5">
            {available.map((url, i) => {
              const on = photos.includes(url);
              const cover = photos[0] === url;
              return (
                <div key={url} className="relative">
                  <button type="button" aria-pressed={on} aria-label={t("publish.photos.toggle", { n: i + 1 })} onClick={() => onToggle(url)} className={cn("relative block aspect-[4/3] w-full overflow-hidden rounded-xl border-[3px] p-0", on ? "border-primary" : "border-line opacity-50")}>
                    <PhotoFrame src={url} alt="" loading="lazy" layout={on ? layouts[url] : null} className="absolute inset-0" />
                    {on && <span className="absolute right-1.5 top-1.5 flex size-6 items-center justify-center rounded-full bg-primary text-white"><Check className="size-3.5" strokeWidth={3} aria-hidden="true" /></span>}
                  </button>
                  {cover && <span className="absolute bottom-1.5 left-1.5 rounded-full bg-surface px-2 py-0.5 text-xs font-bold text-accent-foreground">{t("publish.photos.cover")}</span>}
                  {on && !cover && (
                    <button type="button" onClick={() => onCover(url)} aria-label={`${t("publish.photos.cover")} · ${t("publish.photos.toggle", { n: i + 1 })}`} className="absolute bottom-1.5 left-1.5 flex size-7 items-center justify-center rounded-full bg-surface/90 text-muted-foreground hover:text-accent-foreground">
                      <Star className="size-3.5" aria-hidden="true" />
                    </button>
                  )}
                  {on && (
                    <button type="button" onClick={() => setEditing(url)} aria-label={t("publish.photos.edit", { n: i + 1 })} className="absolute bottom-1.5 right-1.5 flex size-7 items-center justify-center rounded-full bg-surface/90 text-muted-foreground hover:text-accent-foreground">
                      <Pencil className="size-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      {available.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="text-[13px] font-semibold text-muted-foreground">{t("publish.photos.frame")}</span>
          <FrameButtons frame={frame} onChange={onFrame} />
        </div>
      )}
      <p className={hint}>{t("publish.photos.hint")}</p>
      {editing && <PhotoEditorDialog url={editing} n={available.indexOf(editing) + 1} layout={layouts[editing]} frame={frame} onFrameChange={onFrame} onApply={(layout) => onLayout({ url: editing, layout })} onClose={() => setEditing(null)} />}
    </section>
  );
}

function PriceContactCard() {
  const { t } = useTranslation();
  const [pub, property, price, showPrice, contact, location, realtors] = useUnit([$publication, $property, $price, $showPrice, $contact, $location, $realtors]);
  const [onPrice, onShowPrice, onContact, onLocation] = useUnit([priceChanged, showPriceToggled, contactChanged, locationChanged]);
  const hasMap = property?.latitude != null && property?.longitude != null;
  const options = realtors.some((r) => r.id === contact) || !contact ? realtors : [...realtors, { id: contact, name: contact }];
  return (
    <section className={card} aria-labelledby="publish-price">
      <h2 id="publish-price" className="m-0 text-base font-bold">{t("publish.price.title")}</h2>
      <div className="flex flex-wrap items-end gap-4">
        <label className={field}>
          {t("publish.price.label")}
          <Input inputMode="numeric" value={price} onChange={(e) => onPrice(e.target.value)} className="h-11 w-40 text-[15px] text-ink" />
        </label>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-ink">
          <input type="checkbox" checked={showPrice} onChange={() => onShowPrice()} className="size-[18px] accent-primary" />
          {t("publish.price.show")}
        </label>
      </div>
      {pub?.property_price_usd_minor != null && <p className={hint}>{t("publish.price.propertyPrice", { price: formatUsdFromMinor(pub.property_price_usd_minor) })}</p>}
      <label className={field}>
        {t("publish.contact.label")}
        <select value={contact} onChange={(e) => onContact(e.target.value)} className="h-11 max-w-80 rounded-[10px] border border-input bg-surface px-3 text-[15px] text-ink">
          <option value="">—</option>
          {options.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
      </label>
      <p className={hint}>{t("publish.contact.hint")}</p>
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="mb-2 p-0 text-[13px] font-semibold text-muted-foreground">{t("publish.location.label")}</legend>
        <label className={cn("flex items-center gap-2 text-sm", hasMap ? "cursor-pointer" : "opacity-50")}>
          <input type="radio" name="publish-location" checked={location === "area"} disabled={!hasMap} onChange={() => onLocation("area")} className="size-[18px] accent-primary" />
          {t("publish.location.area")}
        </label>
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input type="radio" name="publish-location" checked={location === "district"} onChange={() => onLocation("district")} className="size-[18px] accent-primary" />
          {t("publish.location.district")}
        </label>
      </fieldset>
    </section>
  );
}

function StatusCard() {
  const { t, i18n } = useTranslation();
  const [pub, busy] = useUnit([$publication, $busy]);
  const [onSave, onPublish, onUnpublish] = useUnit([saveClicked, publishClicked, unpublishClicked]);
  if (!pub) return null;
  const published = pub.status === "published";
  return (
    <section className={card} aria-labelledby="publish-status">
      <div className="flex items-center justify-between gap-2">
        <h2 id="publish-status" className="m-0 text-base font-bold">{t("publish.side.title")}</h2>
        <span className={cn("rounded-full px-2.5 py-0.5 text-[13px] font-bold", pub.visible ? "bg-status-active-bg text-status-active" : "bg-status-new-bg text-status-new")}>{t(`publish.status.${pub.status}`)}</span>
      </div>
      {pub.hidden_reason && <p role="status" className="m-0 flex items-start gap-2 rounded-lg border border-warn-line bg-warn-bg p-2.5 text-sm text-warn"><TriangleAlert className="mt-0.5 size-4 flex-none" aria-hidden="true" />{t(`publish.hidden.${pub.hidden_reason}`)}</p>}
      {published
        ? (
          <>
            {pub.published_at && <p className="m-0 text-sm text-muted-foreground">{t("publish.side.publishedText", { date: formatDate(pub.published_at, i18n.language), count: pub.request_count })}</p>}
            {pub.slug && <Link to={routes.siteListing} params={{ slug: pub.slug }} target="_blank" className={cn(buttonVariants({ variant: "outline", size: "lg" }), "h-11")}><Globe className="size-4" aria-hidden="true" />{t("publish.side.open")}</Link>}
            <Button type="button" size="lg" className="h-12 text-base" disabled={busy} onClick={() => onSave()}>{t("publish.side.saveChanges")}</Button>
            <Button type="button" variant="outline" size="lg" className="h-11 text-destructive" disabled={busy} onClick={() => onUnpublish()}>{t("publish.side.unpublish")}</Button>
          </>
        )
        : (
          <>
            <p className="m-0 text-sm text-muted-foreground">{t("publish.side.draftText")}</p>
            <Button type="button" size="lg" className="h-12 text-base" disabled={busy} onClick={() => onPublish()}><Globe className="size-4" aria-hidden="true" />{t("publish.side.publish")}</Button>
            <Button type="button" variant="outline" size="lg" className="h-11" disabled={busy} onClick={() => onSave()}>{t("publish.side.save")}</Button>
          </>
        )}
      <p className="m-0 border-t border-line-soft pt-3 text-[13px] text-muted-foreground">{t("publish.side.autoHide")}</p>
    </section>
  );
}

function PreviewCard() {
  const { t } = useTranslation();
  const preview = useUnit($preview);
  if (!preview) return null;
  return (
    <section className={card} aria-labelledby="publish-preview">
      <h2 id="publish-preview" className="m-0 text-base font-bold">{t("publish.side.preview")}</h2>
      <div className="overflow-hidden rounded-[14px] border border-line">
        <div className="relative aspect-[4/3] bg-surface-soft">
          {preview.cover ? <PhotoFrame src={preview.cover} alt="" layout={preview.coverLayout} className="absolute inset-0" /> : <div className="absolute inset-0 flex items-center justify-center text-muted-foreground"><ImageOff className="size-8" aria-hidden="true" /></div>}
        </div>
        <div className="flex flex-col gap-1.5 px-4 pb-4 pt-3.5">
          {preview.price != null
            ? <div className="flex items-baseline gap-1.5"><b className="num text-[22px] tracking-tight text-price">{formatUsdFromMinor(preview.price)}</b>{preview.dealType === "rent" && <span className="text-sm text-muted-foreground">{t("site.card.perMonth")}</span>}</div>
            : <b className="text-lg text-price">{t("site.card.priceOnRequest")}</b>}
          <div className="text-base font-semibold">{preview.title || "—"}</div>
          <div className="text-sm text-muted-foreground">{preview.facts}</div>
        </div>
      </div>
    </section>
  );
}

/** The whole editor: the text, photos and contact on the left; status, actions and the
 * live preview on the right (stacked on a phone). */
export function PublishEditor() {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-start gap-6">
      <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-4">
        <TextCard />
        <PhotosCard />
        <PriceContactCard />
        <p className="m-0 flex items-center gap-2.5 rounded-xl border border-warn-line bg-warn-bg px-4 py-3 text-sm text-warn">
          <Lock className="size-4 flex-none" aria-hidden="true" />{t("publish.privacy")}
        </p>
      </div>
      <div className="flex flex-[1_1_320px] flex-col gap-4 lg:max-w-[420px]">
        <StatusCard />
        <PreviewCard />
      </div>
    </div>
  );
}
