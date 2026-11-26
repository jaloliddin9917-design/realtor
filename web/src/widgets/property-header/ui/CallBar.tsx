import { useState } from "react";
import { ExternalLink, Phone } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { PropertyDetail } from "@/entities/property";
import { classificationKey } from "@/shared/i18n";
import { cn, formatUsdFromMinor } from "@/shared/lib";
import { Button } from "@/shared/ui/button";
import { resolvePhone, sourceUrl } from "../lib/phone";

const CLASSIFICATION_STYLES: Record<"owner" | "agent" | "unknown", string> = {
  owner: "bg-owner-bg text-owner",
  agent: "bg-agent-bg text-agent",
  unknown: "bg-status-new-bg text-status-new",
};

/**
 * Phones only (`lg:hidden`): the apartment page's sticky bottom bar — price, the probable
 * owner's classification and the call action, always under the thumb. Same reveal-then-call
 * flow as `PropertySidebar` (the reveal is display-only); with no phone to call it opens the ad
 * at its source, where the agent sees the number themselves. It sticks to the bottom of
 * AppLayout's scrolling section, which this page renders without the tab bar
 * (`bottomNav={false}`); the negative margins cancel that section's padding so the bar spans
 * edge to edge.
 */
export function CallBar({ detail }: { detail: PropertyDetail }) {
  const { t } = useTranslation();
  const [revealed, setRevealed] = useState(false);
  const phone = resolvePhone(detail);
  const url = sourceUrl(detail);
  const owner = detail.probable_owner;
  return (
    <div className="sticky bottom-0 z-10 -mx-4 -mb-4 mt-auto flex items-center gap-3 border-t border-line bg-surface px-4 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] shadow-[0_-4px_14px_rgba(21,33,30,0.08)] lg:hidden">
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="flex items-baseline gap-1">
          <span className="num text-xl font-extrabold tracking-tight text-price">{formatUsdFromMinor(detail.price_usd_min_minor)}</span>
          {detail.deal_type !== "sale" && <span className="text-xs font-semibold text-muted-foreground">{t("property.perMonth")}</span>}
        </span>
        {owner && <span className={cn("w-fit rounded-md px-2 py-0.5 text-[11px] font-bold", CLASSIFICATION_STYLES[owner.classification])}>{t(classificationKey(owner.classification))}</span>}
      </div>
      {phone ? (
        revealed ? (
          <Button asChild className="h-12 px-5 text-base">
            <a href={`tel:${phone}`}><Phone className="size-4" />{t("properties.callNow")}</a>
          </Button>
        ) : (
          <Button type="button" className="h-12 px-5 text-base" onClick={() => setRevealed(true)}>
            <Phone className="size-4" />{t("properties.showPhone")}
          </Button>
        )
      ) : url ? (
        <Button asChild className="h-12 px-5 text-base">
          <a href={url} target="_blank" rel="noopener noreferrer"><ExternalLink className="size-4" />{t("property.openSource")}</a>
        </Button>
      ) : (
        <Button type="button" className="h-12 px-5 text-base" disabled>
          <Phone className="size-4" />{t("properties.showPhone")}
        </Button>
      )}
    </div>
  );
}
