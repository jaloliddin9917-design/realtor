import { Link } from "atomic-router-react";
import { useUnit } from "effector-react";
import { Check, ExternalLink, Globe, ImageOff, ImagePlus, Lock, Pencil, Star, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { FrameButtons, PhotoEditorDialog } from "@/entities/publication";
import { DISTRICTS } from "@/shared/config";
import { dealKey, districtKey, propertyTypeKey, subtypeKey } from "@/shared/i18n";
import { cn, formatDate, formatUsdFromMinor } from "@/shared/lib";
import { routes } from "@/shared/router";
import { Button, buttonVariants } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { PhotoFrame } from "@/shared/ui/photo-frame";
import {
  $busy, $form, $manual, $preview, $realtors, $uploading, SUBTYPES, coverChosen, deleteClicked, filesPicked, formChanged, photoLayoutChanged, photoRemoved,
  photoToggled, publishClicked, saveClicked, subtypeToggled, unpublishClicked, type PropertyType,
} from "./model";

const card = "flex flex-col gap-3.5 rounded-card border border-line bg-surface p-5";
const field = "flex flex-col gap-1.5 text-[13px] font-semibold text-muted-foreground";
const hint = "m-0 text-[13px] text-muted-foreground";
const select = "h-11 rounded-[10px] border border-input bg-surface px-3 text-[15px] text-ink";
const segment = (on: boolean) => cn("h-9 rounded-lg px-3.5 text-sm font-semibold", on ? "bg-surface text-ink shadow-sm" : "text-muted-foreground hover:text-ink");
const chip = (on: boolean) => cn("h-9 rounded-full border px-3.5 text-sm font-medium", on ? "border-primary bg-primary text-white" : "border-line bg-surface text-ink hover:border-primary");
const TYPES: PropertyType[] = ["apartment", "house", "commercial"];

function NumberField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className={field}>
      {label}
      <Input inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} className="h-11 text-[15px] text-ink" />
    </label>
  );
}

function FactsCard() {
  const { t } = useTranslation();
  const form = useUnit($form);
  const [onChange, onSubtype] = useUnit([formChanged, subtypeToggled]);
  return (
    <section className={card} aria-labelledby="manual-facts">
      <h2 id="manual-facts" className="m-0 text-base font-bold">{t("manualListing.facts.title")}</h2>
      <div className="flex flex-wrap items-end gap-3">
        <div role="group" aria-label={t("manualListing.facts.deal")} className="inline-flex rounded-[10px] bg-muted p-1">
          {(["rent", "sale"] as const).map((d) => <button key={d} type="button" aria-pressed={form.deal === d} onClick={() => onChange({ deal: d })} className={segment(form.deal === d)}>{t(dealKey(d))}</button>)}
        </div>
        <label className={field}>
          {t("manualListing.facts.type")}
          <select value={form.type} onChange={(e) => onChange({ type: e.target.value as PropertyType })} className={select}>
            {TYPES.map((p) => <option key={p} value={p}>{t(propertyTypeKey(p))}</option>)}
          </select>
        </label>
        <label className={field}>
          {t("manualListing.facts.district")}
          <select value={form.district} onChange={(e) => onChange({ district: e.target.value })} className={select}>
            <option value="">—</option>
            {DISTRICTS.map((d) => <option key={d} value={d}>{t(districtKey(d))}</option>)}
          </select>
        </label>
      </div>
      {SUBTYPES[form.type].length > 0 && (
        <div role="group" aria-label={t("manualListing.facts.kind")} className="flex flex-wrap gap-2">
          {SUBTYPES[form.type].map((s) => <button key={s} type="button" aria-pressed={form.subtypes.includes(s)} onClick={() => onSubtype(s)} className={chip(form.subtypes.includes(s))}>{t(subtypeKey(s))}</button>)}
        </div>
      )}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-3">
        {form.type !== "commercial" && <NumberField label={t("manualListing.facts.rooms")} value={form.rooms} onChange={(rooms) => onChange({ rooms })} />}
        <NumberField label={t("manualListing.facts.area")} value={form.area} onChange={(area) => onChange({ area })} />
        {form.type !== "house" && <NumberField label={t("manualListing.facts.floor")} value={form.floor} onChange={(floor) => onChange({ floor })} />}
        <NumberField label={form.type === "house" ? t("manualListing.facts.storeys") : t("manualListing.facts.totalFloors")} value={form.totalFloors} onChange={(totalFloors) => onChange({ totalFloors })} />
        {form.type === "house" && <NumberField label={t("manualListing.facts.land")} value={form.land} onChange={(land) => onChange({ land })} />}
      </div>
    </section>
  );
}

function TextCard() {
  const { t } = useTranslation();
  const form = useUnit($form);
  const onChange = useUnit(formChanged);
  return (
    <section className={card} aria-labelledby="manual-text">
      <h2 id="manual-text" className="m-0 text-base font-bold">{t("publish.text.title")}</h2>
      <label className={field}>
        {t("publish.text.heading")}
        <Input value={form.title} maxLength={160} onChange={(e) => onChange({ title: e.target.value })} className="h-11 text-[15px] text-ink" />
      </label>
      <label className={field}>
        {t("publish.text.description")}
        <textarea value={form.description} maxLength={5000} rows={6} onChange={(e) => onChange({ description: e.target.value })} className="resize-y rounded-[10px] border border-input bg-surface px-3 py-2.5 text-[15px] leading-relaxed text-ink" />
      </label>
      <p className={hint}>{t("publish.text.descriptionHint")}</p>
    </section>
  );
}

function PhotosCard() {
  const { t } = useTranslation();
  const [manual, form, uploading] = useUnit([$manual, $form, $uploading]);
  const [onFiles, onRemove, onToggle, onCover, onLayout, onChange] = useUnit([filesPicked, photoRemoved, photoToggled, coverChosen, photoLayoutChanged, formChanged]);
  const [editing, setEditing] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const available = manual?.available_photos ?? [];
  const pick = (list: FileList | null) => {
    const files = Array.from(list ?? []).filter((f) => f.type.startsWith("image/"));
    if (files.length > 0) onFiles(files);
  };
  return (
    <section className={card} aria-labelledby="manual-photos">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="manual-photos" className="m-0 text-base font-bold">{t("publish.photos.title")}</h2>
        {available.length > 0 && <span className="num text-[13px] font-semibold text-muted-foreground">{t("publish.photos.picked", { count: form.photos.length, total: available.length })}</span>}
      </div>
      <div
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => { e.preventDefault(); setDragOver(false); pick(e.dataTransfer.files); }}
        className={cn("flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-6 text-center", dragOver ? "border-primary bg-accent" : "border-line")}
      >
        <ImagePlus className="size-7 text-muted-foreground" aria-hidden="true" />
        <p role="status" className="m-0 text-sm text-muted-foreground">{uploading ? t("manualListing.photos.uploading") : t("manualListing.photos.drop")}</p>
        <Button type="button" variant="outline" disabled={uploading} onClick={() => input.current?.click()}>{t("manualListing.photos.choose")}</Button>
        <input ref={input} type="file" accept="image/*" multiple hidden data-testid="manual-photo-input" onChange={(e) => { pick(e.target.files); e.target.value = ""; }} />
      </div>
      {available.length > 0 && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-2.5">
          {available.map((url, i) => {
            const on = form.photos.includes(url);
            const cover = form.photos[0] === url;
            return (
              <div key={url} className="relative">
                <button type="button" aria-pressed={on} aria-label={t("publish.photos.toggle", { n: i + 1 })} onClick={() => onToggle(url)} className={cn("relative block aspect-[4/3] w-full overflow-hidden rounded-xl border-[3px] p-0", on ? "border-primary" : "border-line opacity-50")}>
                  <PhotoFrame src={url} alt="" loading="lazy" layout={on ? form.layout[url] : null} className="absolute inset-0" />
                  {on && <span className="absolute right-1.5 top-1.5 flex size-6 items-center justify-center rounded-full bg-primary text-white"><Check className="size-3.5" strokeWidth={3} aria-hidden="true" /></span>}
                </button>
                <button type="button" onClick={() => onRemove(url)} aria-label={t("manualListing.photos.remove", { n: i + 1 })} className="absolute left-1.5 top-1.5 flex size-7 items-center justify-center rounded-full bg-surface/90 text-muted-foreground hover:text-destructive">
                  <Trash2 className="size-3.5" aria-hidden="true" />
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
          <FrameButtons frame={form.frame} onChange={(frame) => onChange({ frame })} />
        </div>
      )}
      <p className={hint}>{t("manualListing.photos.hint")}</p>
      {editing && <PhotoEditorDialog url={editing} n={available.indexOf(editing) + 1} layout={form.layout[editing]} frame={form.frame} onFrameChange={(frame) => onChange({ frame })} onApply={(layout) => onLayout({ url: editing, layout })} onClose={() => setEditing(null)} />}
    </section>
  );
}

function PriceContactCard() {
  const { t } = useTranslation();
  const [form, realtors] = useUnit([$form, $realtors]);
  const onChange = useUnit(formChanged);
  const options = realtors.some((r) => r.id === form.contact) || !form.contact ? realtors : [...realtors, { id: form.contact, name: form.contact }];
  return (
    <section className={card} aria-labelledby="manual-price">
      <h2 id="manual-price" className="m-0 text-base font-bold">{t("publish.price.title")}</h2>
      <div className="flex flex-wrap items-end gap-4">
        <label className={field}>
          {t("publish.price.label")}
          <Input inputMode="numeric" value={form.price} onChange={(e) => onChange({ price: e.target.value })} className="h-11 w-40 text-[15px] text-ink" />
        </label>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-ink">
          <input type="checkbox" checked={form.showPrice} onChange={() => onChange({ showPrice: !form.showPrice })} className="size-[18px] accent-primary" />
          {t("publish.price.show")}
        </label>
      </div>
      <label className={field}>
        {t("publish.contact.label")}
        <select value={form.contact} onChange={(e) => onChange({ contact: e.target.value })} className={cn(select, "max-w-80")}>
          <option value="">—</option>
          {options.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
      </label>
      <p className={hint}>{t("publish.contact.hint")}</p>
    </section>
  );
}

function PrivateCard() {
  const { t } = useTranslation();
  const form = useUnit($form);
  const onChange = useUnit(formChanged);
  const link = /^https?:\/\//i.test(form.sourceNote.trim()) ? form.sourceNote.trim() : null;
  return (
    <section className={cn(card, "border-warn-line")} aria-labelledby="manual-private">
      <h2 id="manual-private" className="m-0 flex items-center gap-2 text-base font-bold"><Lock className="size-4" aria-hidden="true" />{t("manualListing.private.title")}</h2>
      <label className={field}>
        {t("manualListing.private.source")}
        <Input value={form.sourceNote} maxLength={500} placeholder="https://…" onChange={(e) => onChange({ sourceNote: e.target.value })} className="h-11 text-[15px] text-ink" />
      </label>
      {link && <a href={link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 self-start text-sm"><ExternalLink className="size-4" aria-hidden="true" />{t("manualListing.private.open")}</a>}
      <label className={field}>
        {t("manualListing.private.owner")}
        <Input value={form.ownerContact} maxLength={64} inputMode="tel" placeholder="+998 …" onChange={(e) => onChange({ ownerContact: e.target.value })} className="h-11 max-w-80 text-[15px] text-ink" />
      </label>
      <p className={hint}>{t("manualListing.private.hint")}</p>
    </section>
  );
}

function StatusCard() {
  const { t, i18n } = useTranslation();
  const [manual, busy] = useUnit([$manual, $busy]);
  const [onSave, onPublish, onUnpublish, onDelete] = useUnit([saveClicked, publishClicked, unpublishClicked, deleteClicked]);
  const [confirming, setConfirming] = useState(false);
  if (!manual) return null;
  const published = manual.status === "published";
  return (
    <section className={card} aria-labelledby="manual-status">
      <div className="flex items-center justify-between gap-2">
        <h2 id="manual-status" className="m-0 text-base font-bold">{t("publish.side.title")}</h2>
        <span className={cn("rounded-full px-2.5 py-0.5 text-[13px] font-bold", manual.visible ? "bg-status-active-bg text-status-active" : "bg-status-new-bg text-status-new")}>{t(`publish.status.${manual.status}`)}</span>
      </div>
      {published
        ? (
          <>
            {manual.published_at && <p className="m-0 text-sm text-muted-foreground">{t("publish.side.publishedText", { date: formatDate(manual.published_at, i18n.language), count: manual.request_count })}</p>}
            {manual.slug && <Link to={routes.siteListing} params={{ slug: manual.slug }} target="_blank" className={cn(buttonVariants({ variant: "outline", size: "lg" }), "h-11")}><Globe className="size-4" aria-hidden="true" />{t("publish.side.open")}</Link>}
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
      <p className="m-0 border-t border-line-soft pt-3 text-[13px] text-muted-foreground">{t("manualListing.side.manualNote")}</p>
      {confirming
        ? (
          <div role="alert" className="flex flex-col gap-2.5 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
            <p className="m-0 text-sm text-ink">{t("manualListing.delete.confirm")}</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="destructive" disabled={busy} onClick={() => onDelete()}>{t("manualListing.delete.yes")}</Button>
              <Button type="button" variant="outline" onClick={() => setConfirming(false)}>{t("manualListing.delete.no")}</Button>
            </div>
          </div>
        )
        : <Button type="button" variant="ghost" className="self-start text-destructive" onClick={() => setConfirming(true)}><Trash2 className="size-4" aria-hidden="true" />{t("manualListing.delete.button")}</Button>}
    </section>
  );
}

function PreviewCard() {
  const { t } = useTranslation();
  const preview = useUnit($preview);
  return (
    <section className={card} aria-labelledby="manual-preview">
      <h2 id="manual-preview" className="m-0 text-base font-bold">{t("publish.side.preview")}</h2>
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

/** The whole hand-made listing editor: facts, text, photos, price and the team's notes on the
 * left; status, actions and the live preview on the right (stacked on a phone). */
export function ManualEditor() {
  return (
    <div className="flex flex-wrap items-start gap-6">
      <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-4">
        <FactsCard />
        <TextCard />
        <PhotosCard />
        <PriceContactCard />
        <PrivateCard />
      </div>
      <div className="flex flex-[1_1_320px] flex-col gap-4 lg:max-w-[420px]">
        <StatusCard />
        <PreviewCard />
      </div>
    </div>
  );
}
