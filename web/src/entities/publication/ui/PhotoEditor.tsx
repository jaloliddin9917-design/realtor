import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/shared/lib";
import { Button } from "@/shared/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/shared/ui/dialog";
import { FRAME_CLASS, GALLERY_FRAMES, PhotoFrame, WHOLE, type GalleryFrame, type PhotoLayout } from "@/shared/ui/photo-frame";

const segment = (on: boolean) => cn("h-8 rounded-lg px-3 text-[13px] font-semibold", on ? "bg-surface text-ink shadow-sm" : "text-muted-foreground hover:text-ink");
const hint = "m-0 text-[13px] text-muted-foreground";
const field = "flex flex-col gap-1.5 text-[13px] font-semibold text-muted-foreground";

/** A listing page's gallery frame: one for all its photos. */
export function FrameButtons({ frame, onChange }: { frame: GalleryFrame; onChange: (frame: GalleryFrame) => void }) {
  const { t } = useTranslation();
  return (
    <div role="group" aria-label={t("publish.photos.frame")} className="inline-flex rounded-[10px] bg-muted p-1">
      {GALLERY_FRAMES.map((f) => (
        <button key={f} type="button" aria-pressed={frame === f} onClick={() => onChange(f)} className={cn("num", segment(frame === f))}>{f}</button>
      ))}
    </div>
  );
}

const clamp = (v: number) => Math.min(100, Math.max(0, v));
// the arrows move the photo the way a drag does: → shows more of its left side
const NUDGE: Record<string, [number, number]> = { ArrowLeft: [2, 0], ArrowRight: [-2, 0], ArrowUp: [0, 2], ArrowDown: [0, -2] };

interface PhotoEditorDialogProps {
  url: string;
  /** The photo's place in the list, for its accessible name ("Rasm 2"). */
  n: number;
  layout: PhotoLayout | undefined;
  frame: GalleryFrame;
  onFrameChange: (frame: GalleryFrame) => void;
  onApply: (layout: PhotoLayout) => void;
  onClose: () => void;
}

/** "Rasmni tahrirlash": how one photo sits in the gallery frame — whole, or filling it (zoom and
 * drag). "Qo'llash" hands the layout to the editor's form; it reaches the site with the next save
 * or publish. Shared by the property publish editor and the hand-made listing editor. */
export function PhotoEditorDialog({ url, n, layout, frame, onFrameChange, onApply, onClose }: PhotoEditorDialogProps) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<PhotoLayout>(() => layout ?? WHOLE);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const drag = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
  const cover = draft.fit === "cover";
  // the gallery is about 800 px wide on a computer: a narrower photo can only be enlarged blurry
  const small = size !== null && size.w < 800;

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!cover) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { px: e.clientX, py: e.clientY, x: draft.x, y: draft.y };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (!start) return;
    const box = e.currentTarget.getBoundingClientRect();
    setDraft((cur) => ({
      ...cur,
      x: clamp(start.x - ((e.clientX - start.px) / box.width) * 100 / cur.zoom),
      y: clamp(start.y - ((e.clientY - start.py) / box.height) * 100 / cur.zoom),
    }));
  };
  const endDrag = () => { drag.current = null; };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = NUDGE[e.key];
    if (!cover || !step) return;
    e.preventDefault();
    setDraft((cur) => ({ ...cur, x: clamp(cur.x + step[0]), y: clamp(cur.y + step[1]) }));
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent showCloseButton={false} className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("publish.editor.title")}</DialogTitle>
          <DialogDescription>{t("publish.editor.description")}</DialogDescription>
        </DialogHeader>
        <div
          tabIndex={cover ? 0 : -1}
          aria-label={cover ? t("publish.editor.move") : undefined}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onKeyDown={onKeyDown}
          className={cn("relative overflow-hidden rounded-xl", FRAME_CLASS[frame], cover && "cursor-grab touch-none active:cursor-grabbing")}
        >
          <PhotoFrame src={url} alt={t("publish.photos.toggle", { n })} layout={draft} className="absolute inset-0" onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />
        </div>
        {size && <p className={cn(hint, small && "text-warn")}>{t("publish.editor.size", { w: size.w, h: size.h })}{small && ` · ${t("publish.editor.small")}`}</p>}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div role="group" aria-label={t("publish.editor.fitLabel")} className="inline-flex rounded-[10px] bg-muted p-1">
            <button type="button" aria-pressed={!cover} onClick={() => setDraft((cur) => ({ ...cur, fit: "contain" }))} className={segment(!cover)}>{t("publish.editor.fit.contain")}</button>
            <button type="button" aria-pressed={cover} onClick={() => setDraft((cur) => ({ ...cur, fit: "cover" }))} className={segment(cover)}>{t("publish.editor.fit.cover")}</button>
          </div>
          <span className={hint}>{cover ? t("publish.editor.fitHint.cover") : t("publish.editor.fitHint.contain")}</span>
        </div>
        <label className={cn(field, !cover && "opacity-50")}>
          <span className="flex items-center justify-between">{t("publish.editor.zoom")}<span className="num text-ink">{draft.zoom.toFixed(1)}×</span></span>
          <input type="range" min={1} max={3} step={0.05} value={draft.zoom} disabled={!cover} aria-label={t("publish.editor.zoom")} onChange={(e) => setDraft((cur) => ({ ...cur, zoom: Number(e.target.value) }))} className="accent-primary" />
        </label>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="text-[13px] font-semibold text-muted-foreground">{t("publish.editor.frame")}</span>
          <FrameButtons frame={frame} onChange={onFrameChange} />
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          <Button type="button" variant="ghost" onClick={() => setDraft(WHOLE)}>{t("publish.editor.reset")}</Button>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={onClose}>{t("publish.editor.cancel")}</Button>
            <Button type="button" onClick={() => { onApply(draft); onClose(); }}>{t("publish.editor.apply")}</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
