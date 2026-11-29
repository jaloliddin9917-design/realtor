import type { SyntheticEvent } from "react";
import type { Schemas } from "@/shared/api";
import { cn } from "@/shared/lib";

/** How a photo sits in its frame (spec: plan 2026-11-28-photo-framing). */
export type PhotoLayout = Schemas["PhotoLayout"];
export type GalleryFrame = Schemas["PublicationOut"]["gallery_frame"];

/** A photo nobody framed: shown whole. */
export const WHOLE: PhotoLayout = { fit: "contain", zoom: 1, x: 50, y: 50 };

export const GALLERY_FRAMES: GalleryFrame[] = ["4:3", "3:2", "16:9", "1:1"];

/** Tailwind only builds class names it finds whole in the source. */
export const FRAME_CLASS: Record<GalleryFrame, string> = {
  "4:3": "aspect-[4/3]",
  "3:2": "aspect-[3/2]",
  "16:9": "aspect-video",
  "1:1": "aspect-square",
};

interface PhotoFrameProps {
  src: string;
  alt: string;
  layout?: PhotoLayout | null;
  /** The frame's size and place, e.g. an aspect class or `absolute inset-0`. */
  className?: string;
  loading?: "lazy" | "eager";
  onLoad?: (e: SyntheticEvent<HTMLImageElement>) => void;
}

/**
 * A photo in its frame. `contain` (the default) shows the whole photo over a blurred copy of
 * itself and never enlarges it past its own size, so a small or portrait OLX photo is not
 * stretched or cut; `cover` fills the frame, scaled by `zoom` around the point (`x`%, `y`%).
 */
export function PhotoFrame({ src, alt, layout, className, loading, onLoad }: PhotoFrameProps) {
  const l = layout ?? WHOLE;
  if (l.fit === "cover") {
    return (
      <div className={cn("relative overflow-hidden bg-surface-soft", className)}>
        <img
          src={src}
          alt={alt}
          loading={loading}
          onLoad={onLoad}
          draggable={false}
          className="absolute inset-0 size-full object-cover"
          style={{ objectPosition: `${l.x}% ${l.y}%`, transform: l.zoom > 1 ? `scale(${l.zoom})` : undefined, transformOrigin: `${l.x}% ${l.y}%` }}
        />
      </div>
    );
  }
  return (
    <div className={cn("relative overflow-hidden bg-surface-soft", className)}>
      <img src={src} alt="" aria-hidden="true" loading={loading} draggable={false} className="absolute inset-0 size-full scale-110 object-cover blur-2xl brightness-90" />
      <div className="absolute inset-0 flex items-center justify-center">
        <img src={src} alt={alt} loading={loading} onLoad={onLoad} draggable={false} className="max-h-full max-w-full object-contain" />
      </div>
    </div>
  );
}
