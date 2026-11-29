import { Link } from "atomic-router-react";
import { useUnit } from "effector-react";
import { ArrowLeft, ChevronLeft, ChevronRight, ImageOff, MapPin, Phone, Send, ShieldCheck } from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatLand, propertyFacts } from "@/entities/property";
import { $listing, $listingMissing, $listingPending, $site, type PublicListing } from "@/entities/site";
import { RequestForm } from "@/features/site/request-form";
import { buildingTypeKey, dealKey, districtKey, marketKey, propertyTypeKey, renovationKey, subtypeKey } from "@/shared/i18n";
import { cn, formatDate, formatMoney, formatPhone, formatUsdFromMinor } from "@/shared/lib";
import { routes } from "@/shared/router";
import { FRAME_CLASS, PhotoFrame } from "@/shared/ui/photo-frame";
import { Skeleton } from "@/shared/ui/skeleton";
import { SiteLayout, useBrand } from "@/widgets/site-layout";

const MapView = lazy(() => import("@/shared/ui/map").then((m) => ({ default: m.MapView })));

interface Contact {
  name: string;
  phone: string;
  telegram: string | null;
}

/** The facts grid: the segment always, every other cell only when the listing has it. */
function factCells(l: PublicListing, t: (k: string, o?: Record<string, unknown>) => string, lang: string) {
  const kinds = l.subtypes.filter((s) => s !== "other").map((s) => t(subtypeKey(s)));
  const cells: { key: string; label: string; value: string }[] = [
    { key: "deal", label: t("property.spec.deal"), value: t(dealKey(l.deal_type)) },
    { key: "type", label: t("property.spec.type"), value: [t(propertyTypeKey(l.property_type)), ...kinds].join(" · ") },
  ];
  if (l.rooms != null) cells.push({ key: "rooms", label: t("property.attrs.rooms"), value: t("properties.rooms", { count: l.rooms }) });
  if (l.property_type === "house") {
    if (l.total_floors != null) cells.push({ key: "floors", label: t("property.spec.floors"), value: String(l.total_floors) });
  } else if (l.floor != null && l.total_floors != null) {
    cells.push({ key: "floor", label: t("property.attrs.floor"), value: `${l.floor}/${l.total_floors}` });
  }
  if (l.area_sqm != null) cells.push({ key: "area", label: t("property.attrs.area"), value: t("properties.area", { area: Math.round(l.area_sqm) }) });
  if (l.land_area_sotix != null) cells.push({ key: "land", label: t("property.spec.land"), value: t("properties.land", { value: formatLand(l.land_area_sotix, lang) }) });
  if (l.market != null && l.market !== "other") cells.push({ key: "market", label: t("property.spec.market"), value: t(marketKey(l.market)) });
  if (l.building_type != null) cells.push({ key: "building", label: t("property.spec.buildingType"), value: t(buildingTypeKey(l.building_type)) });
  if (l.renovation != null) cells.push({ key: "renovation", label: t("property.spec.renovation"), value: t(renovationKey(l.renovation)) });
  if (l.year_built != null) cells.push({ key: "year", label: t("property.spec.yearBuilt"), value: String(l.year_built) });
  if (l.is_furnished != null) cells.push({ key: "furnished", label: t("property.spec.furnished"), value: t(l.is_furnished ? "property.yes" : "property.no") });
  return cells;
}

/**
 * A published listing (mockup boards Listing and PhoneListing): the realtor's photos and text,
 * facts, the approximate area (or just the district), the price, and the contact realtor with
 * Call, Telegram and the call-back form — pinned as a bottom bar on phones.
 */
export function SiteListingPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const [listing, missing, pending, site] = useUnit([$listing, $listingMissing, $listingPending, $site]);
  const brand = useBrand();
  const [photo, setPhoto] = useState(0);
  useEffect(() => setPhoto(0), [listing?.slug]);
  useEffect(() => {
    if (listing) document.title = `${listing.title} · ${brand}`;
  }, [listing, brand]);

  if (!listing) {
    return (
      <SiteLayout>
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-10 lg:px-6">
          {missing && !pending
            ? (
              <>
                <p className="m-0 text-lg">{t("site.listing.notFound")}</p>
                <Link to={routes.home} className="inline-flex items-center gap-1.5 font-semibold"><ArrowLeft className="size-4" aria-hidden="true" />{t("site.listing.back")}</Link>
              </>
            )
            : <Skeleton className="h-[480px] w-full rounded-2xl" />}
        </div>
      </SiteLayout>
    );
  }

  const photos = listing.photo_urls;
  const current = photos[Math.min(photo, Math.max(photos.length - 1, 0))];
  const contact: Contact | null = listing.contact ?? (site?.phone ? { name: brand, phone: site.phone, telegram: site.telegram || null } : null);
  const approxUzs = site?.usd_uzs && listing.price_usd_minor != null
    ? t("call.approxSum", { amount: formatMoney(listing.price_usd_minor * Number(site.usd_uzs), "UZS", lang) })
    : null;
  const status = t(listing.deal_type === "sale" ? "site.card.onSale" : "site.card.vacant");
  const facts = propertyFacts(listing, t, lang).join(" · ");
  const district = listing.district ? t(districtKey(listing.district)) : null;

  return (
    <SiteLayout>
      <div className="mx-auto flex max-w-6xl flex-col gap-5 px-4 pb-28 pt-5 lg:px-6 lg:pb-14">
        <nav aria-label={t("site.listing.back")} className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <Link to={routes.home} query={listing.deal_type === "sale" ? { deal: "sale" } : {}} className="inline-flex items-center gap-1.5 font-semibold no-underline"><ArrowLeft className="size-4" aria-hidden="true" />{t("site.listing.back")}</Link>
          <span aria-hidden="true">·</span>
          <span>{[t(dealKey(listing.deal_type)), t(propertyTypeKey(listing.property_type)), district].filter(Boolean).join(" / ")}</span>
        </nav>

        <div className="flex flex-wrap items-start gap-8">
          <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-6">
            <div className="flex flex-col gap-2.5">
              <div className={cn("relative overflow-hidden rounded-2xl bg-surface-soft", FRAME_CLASS[listing.gallery_frame] ?? FRAME_CLASS["3:2"])}>
                {current
                  ? <PhotoFrame key={current} src={current} alt={t("site.listing.photo", { n: photo + 1 })} layout={listing.photo_layout[current]} className="absolute inset-0" />
                  : <div className="absolute inset-0 flex items-center justify-center text-muted-foreground"><ImageOff className="size-10" aria-hidden="true" /></div>}
                {photos.length > 1 && (
                  <>
                    <button type="button" aria-label={t("site.listing.prevPhoto")} onClick={() => setPhoto((photo + photos.length - 1) % photos.length)} className="absolute left-3 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-surface/90 text-ink"><ChevronLeft className="size-5" /></button>
                    <button type="button" aria-label={t("site.listing.nextPhoto")} onClick={() => setPhoto((photo + 1) % photos.length)} className="absolute right-3 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-surface/90 text-ink"><ChevronRight className="size-5" /></button>
                    <span className="num absolute bottom-3 right-3 rounded-full bg-ink/70 px-2.5 py-1 text-[13px] font-semibold text-white">{t("site.listing.photoCounter", { n: photo + 1, total: photos.length })}</span>
                  </>
                )}
              </div>
              {photos.length > 1 && (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-2">
                  {photos.map((url, i) => (
                    <button key={url} type="button" aria-label={t("site.listing.photo", { n: i + 1 })} aria-pressed={i === photo} onClick={() => setPhoto(i)} className={cn("relative aspect-[4/3] overflow-hidden rounded-[10px] border-[3px] p-0", i === photo ? "border-primary" : "border-transparent")}>
                      <img src={url} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-2.5">
              <h1 className="m-0 text-balance text-[26px] font-bold leading-tight tracking-tight lg:text-[32px]">{listing.title}</h1>
              <span className="inline-flex items-center gap-1.5 text-[15px] text-muted-foreground"><MapPin className="size-4" aria-hidden="true" />{[district, facts].filter(Boolean).join(" · ")}</span>
            </div>

            <section aria-label={t("site.listing.facts")} className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-px overflow-hidden rounded-[14px] border border-line bg-line">
              {factCells(listing, t, lang).map((c) => (
                <div key={c.key} className="flex flex-col gap-1 bg-surface px-4 py-3.5">
                  <span className="text-[13px] text-muted-foreground">{c.label}</span>
                  <span className="text-base font-semibold">{c.value}</span>
                </div>
              ))}
            </section>

            {listing.description && (
              <section className="flex flex-col gap-2.5">
                <h2 className="m-0 text-[22px] font-bold">{t("site.listing.description")}</h2>
                <p className="m-0 max-w-[68ch] whitespace-pre-line text-base leading-relaxed">{listing.description}</p>
              </section>
            )}

            <section className="flex flex-col gap-2.5">
              <h2 className="m-0 text-[22px] font-bold">{t("site.listing.location")}</h2>
              {listing.location
                ? (
                  <>
                    <Suspense fallback={<Skeleton className="h-64 w-full rounded-[14px]" />}>
                      <MapView
                        singleMarker
                        points={[{ id: listing.slug, lat: listing.location.latitude, lon: listing.location.longitude }]}
                        radiusMeters={listing.location.radius_m}
                        center={[listing.location.longitude, listing.location.latitude]}
                        className="h-64 w-full rounded-[14px]"
                      />
                    </Suspense>
                    <p className="m-0 text-sm text-muted-foreground">{t("site.listing.approxArea")}</p>
                  </>
                )
                : district && <p className="m-0 text-base">{t("site.listing.district", { district })}</p>}
            </section>
          </div>

          <aside id="contact" aria-label={t("site.listing.realtor")} className="flex flex-[1_1_320px] flex-col gap-4 rounded-2xl border border-line bg-surface p-5 shadow-[0_16px_40px_-30px_rgba(16,40,36,0.5)] lg:max-w-[400px]">
            <div className="flex flex-col gap-1">
              {listing.price_usd_minor != null
                ? <div className="flex items-baseline gap-1.5"><b className="num text-[32px] tracking-tight text-price">{formatUsdFromMinor(listing.price_usd_minor)}</b>{listing.deal_type === "rent" && <span className="text-base text-muted-foreground">{t("site.card.perMonth")}</span>}</div>
                : <b className="text-2xl text-price">{t("site.card.priceOnRequest")}</b>}
              {approxUzs && <span className="num text-sm text-muted-foreground">{approxUzs}</span>}
            </div>
            {listing.checked_at && (
              <span className="inline-flex items-center gap-1.5 self-start rounded-lg bg-status-active-bg px-2.5 py-1.5 text-sm font-semibold text-status-active">
                <ShieldCheck className="size-4" aria-hidden="true" />{t("site.card.checked", { status, date: formatDate(listing.checked_at, lang, "datetime") })}
              </span>
            )}
            {contact && (
              <>
                <div className="flex items-center gap-3 border-t border-line pt-4">
                  <span className="flex size-12 items-center justify-center rounded-full bg-primary text-lg font-bold text-white">{contact.name.slice(0, 1).toUpperCase()}</span>
                  <div className="flex flex-col"><b className="text-base">{contact.name}</b><span className="text-sm text-muted-foreground">{t("site.listing.realtor")}</span></div>
                </div>
                {/* the label and the number on two lines that never wrap: side by side they broke
                    into four in the narrow side panel */}
                <a href={`tel:${contact.phone}`} className="flex min-h-14 items-center justify-center gap-3 rounded-xl bg-primary px-4 py-2 text-white no-underline hover:bg-primary-dark">
                  <Phone className="size-5 flex-none" aria-hidden="true" />
                  <span className="flex flex-col items-start leading-tight">
                    <span className="whitespace-nowrap text-base font-semibold">{t("site.listing.call")}</span>
                    <span className="num whitespace-nowrap text-sm text-white/85">{formatPhone(contact.phone)}</span>
                  </span>
                </a>
                {contact.telegram && (
                  <a href={`https://t.me/${contact.telegram}`} target="_blank" rel="noreferrer" className="flex min-h-14 items-center justify-center gap-2.5 rounded-xl border border-primary/30 bg-surface px-4 text-base font-semibold text-accent-foreground no-underline hover:bg-accent">
                    <Send className="size-[18px]" aria-hidden="true" />{t("site.listing.telegram")}
                  </a>
                )}
                <div className="flex items-center gap-2.5 text-[13px] text-muted-foreground"><span className="h-px flex-1 bg-line" />{t("site.form.or")}<span className="h-px flex-1 bg-line" /></div>
              </>
            )}
            <RequestForm slug={listing.slug} realtorName={listing.contact?.name ?? null} />
          </aside>
        </div>
      </div>

      {contact && (
        <div className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-2 gap-2.5 border-t border-line bg-surface px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 lg:hidden">
          <a href={`tel:${contact.phone}`} className="flex h-[50px] items-center justify-center gap-2 rounded-xl bg-primary text-base font-semibold text-white no-underline">
            <Phone className="size-[18px]" aria-hidden="true" />{t("site.listing.callShort")}
          </a>
          {contact.telegram
            ? <a href={`https://t.me/${contact.telegram}`} target="_blank" rel="noreferrer" className="flex h-[50px] items-center justify-center gap-2 rounded-xl border border-primary/30 bg-surface text-base font-semibold text-accent-foreground no-underline"><Send className="size-[18px]" aria-hidden="true" />{t("site.listing.telegramShort")}</a>
            : <a href="#contact" className="flex h-[50px] items-center justify-center rounded-xl border border-line bg-surface text-base font-semibold text-ink no-underline">{t("site.form.submit")}</a>}
        </div>
      )}
    </SiteLayout>
  );
}
