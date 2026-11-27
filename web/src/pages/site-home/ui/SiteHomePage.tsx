import { Link } from "atomic-router-react";
import { useUnit } from "effector-react";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { $listingsPage, $listingsPending, toPublicQuery, type PublicType } from "@/entities/site";
import { RequestForm } from "@/features/site/request-form";
import { propertyTypeKey } from "@/shared/i18n";
import { cn } from "@/shared/lib";
import { routes } from "@/shared/router";
import { Skeleton } from "@/shared/ui/skeleton";
import { SiteLayout, useBrand } from "@/widgets/site-layout";
import { homeQuery } from "../lib";
import { SearchForm } from "./SearchForm";
import { SiteCard } from "./SiteCard";

const TYPES: (PublicType | "all")[] = ["all", "apartment", "house", "commercial"];
const STEPS = ["step1", "step2", "step3"] as const;

/** The public home page (mockup board Main): search, the newest published listings of the
 * chosen deal and type, how the agency works and the general request form. */
export function SiteHomePage() {
  const { t } = useTranslation();
  const [query, page, pending] = useUnit([routes.home.$query, $listingsPage, $listingsPending]);
  const q = toPublicQuery(query);
  const brand = useBrand();
  useEffect(() => {
    document.title = brand;
  }, [brand]);

  const counts = page?.counts ?? [];
  const count = (k: PublicType | "all") => (k === "all" ? counts.reduce((n, c) => n + c.count, 0) : counts.find((c) => c.property_type === k)?.count ?? 0);
  const pages = page ? Math.max(1, Math.ceil(page.total / page.page_size)) : 1;
  const current = q.page ?? 1;

  return (
    <SiteLayout>
      <section className="bg-surface-soft">
        <div className="mx-auto flex max-w-6xl flex-col gap-7 px-4 pb-16 pt-12 lg:px-6 lg:pt-16">
          <div className="flex max-w-3xl flex-col gap-3.5">
            <span className="text-sm font-semibold uppercase tracking-[0.06em] text-primary">{t("site.hero.eyebrow")}</span>
            <h1 className="m-0 text-balance text-[32px] font-bold leading-tight tracking-tight lg:text-5xl">{t("site.hero.title")}</h1>
            <p className="m-0 max-w-2xl text-lg leading-relaxed text-muted-foreground">{t("site.hero.lede")}</p>
          </div>
          <SearchForm q={q} />
        </div>
      </section>

      <section id="listings" className="scroll-mt-4">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-14 lg:px-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-col gap-1.5">
              <h2 className="m-0 text-[28px] font-bold tracking-tight">{t("site.list.title")}</h2>
              <p className="m-0 text-[15px] text-muted-foreground">{t("site.list.subtitle")}</p>
            </div>
            <nav aria-label={t("properties.filters.type")} className="flex flex-wrap gap-2">
              {TYPES.map((k) => {
                const on = (q.property_type ?? "all") === k;
                return (
                  <Link key={k} to={routes.home} query={homeQuery(q, { property_type: k === "all" ? undefined : k })} aria-current={on ? "page" : undefined} className={cn("inline-flex h-10 items-center gap-2 rounded-full border px-4 text-sm font-semibold no-underline", on ? "border-primary bg-primary text-white" : "border-line bg-surface text-ink hover:bg-surface-soft")}>
                    {t(propertyTypeKey(k))}
                    <span className={cn("num text-xs", on ? "text-white/80" : "text-muted-foreground")}>{count(k)}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          {pending && !page
            ? <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-5">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-96 rounded-[14px]" />)}</div>
            : page && page.items.length > 0
              ? <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-5">{page.items.map((card) => <SiteCard key={card.slug} card={card} />)}</div>
              : <p className="m-0 py-12 text-center text-base text-muted-foreground">{t("site.list.empty")}</p>}

          {pages > 1 && (
            <nav aria-label={t("site.list.page", { page: current, pages })} className="flex items-center justify-center gap-4 text-sm">
              {current > 1 ? <Link to={routes.home} query={homeQuery(q, { page: current - 1 })} className="font-semibold">{t("site.list.prev")}</Link> : <span className="text-muted-foreground">{t("site.list.prev")}</span>}
              <span className="num text-muted-foreground">{t("site.list.page", { page: current, pages })}</span>
              {current < pages ? <Link to={routes.home} query={homeQuery(q, { page: current + 1 })} className="font-semibold">{t("site.list.next")}</Link> : <span className="text-muted-foreground">{t("site.list.next")}</span>}
            </nav>
          )}
        </div>
      </section>

      <section className="border-t border-line bg-surface-soft">
        <div className="mx-auto flex max-w-6xl flex-col gap-7 px-4 py-14 lg:px-6">
          <h2 className="m-0 text-[28px] font-bold tracking-tight">{t("site.how.title")}</h2>
          <ol className="m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-5 p-0">
            {STEPS.map((s, i) => (
              <li key={s} className="flex flex-col gap-2.5 rounded-[14px] border border-line bg-surface p-5">
                <span className="flex size-9 items-center justify-center rounded-full bg-accent font-bold text-accent-foreground">{i + 1}</span>
                <b className="text-lg">{t(`site.how.${s}.title`)}</b>
                <p className="m-0 text-[15px] leading-relaxed text-muted-foreground">{t(`site.how.${s}.text`)}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="bg-primary text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-8 px-4 py-14 lg:px-6">
          <div className="flex flex-[1_1_340px] flex-col gap-2.5">
            <h2 className="m-0 text-[28px] font-bold tracking-tight">{t("site.general.title")}</h2>
            <p className="m-0 text-base leading-relaxed text-white/85">{t("site.general.text")}</p>
          </div>
          <RequestForm variant="general" className="flex-[1_1_380px] rounded-2xl bg-surface p-5 text-ink" />
        </div>
      </section>
    </SiteLayout>
  );
}
