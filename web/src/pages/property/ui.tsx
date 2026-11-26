import { Link } from "atomic-router-react";
import { useUnit } from "effector-react";
import { ArrowLeft } from "lucide-react";
import { useTranslation } from "react-i18next";
import { $detail, $detailPending } from "@/entities/property";
import { districtKey } from "@/shared/i18n";
import { routes } from "@/shared/router";
import { Skeleton } from "@/shared/ui/skeleton";
import { AppLayout } from "@/widgets/app-layout";
import { ContactsList } from "@/widgets/contacts-list";
import { ListingsList } from "@/widgets/listings-list";
import { CallBar, PropertyHeader, PropertySidebar } from "@/widgets/property-header";
import { StatusTimeline } from "@/widgets/status-timeline";

export function PropertyPage() {
  const { t } = useTranslation();
  const [detail, pending] = useUnit([$detail, $detailPending]);
  const title = detail?.district ? t(districtKey(detail.district)) : t("property.back");
  // back to the list of this property's own segment ("Sotuv · Uy"), not to the default one
  const backQuery: Record<string, string> = detail
    ? { ...(detail.deal_type === "sale" ? { deal: "sale" } : {}), type: detail.property_type }
    : {};
  return (
    <AppLayout title={title} bottomNav={false}>
      <Link to={routes.properties} query={backQuery} className="inline-flex min-h-11 items-center gap-1 text-sm text-primary lg:min-h-0"><ArrowLeft className="size-4" />{t("property.back")}</Link>
      {!detail
        ? (pending ? <Skeleton className="h-64 w-full" /> : <p className="text-muted-foreground">{t("property.notFound")}</p>)
        : (
          <>
            {/* The OLX two-column detail layout from `lg:` up: a main column plus a sticky
                price/contact/CRM sidebar. On phones the main column dissolves (`contents`) so its
                parts and the sidebar form one stack — photos → price/owner → listings →
                contacts/history — and `CallBar` keeps price + call under the thumb. */}
            <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
              <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-3">
                <div className="order-1 min-w-0 lg:order-none"><PropertyHeader detail={detail} /></div>
                <div className="order-3 min-w-0 lg:order-none"><ListingsList listings={detail.listings} duplicates={detail.duplicates} /></div>
                <div className="order-4 grid gap-3 sm:grid-cols-2 lg:order-none">
                  <ContactsList detail={detail} />
                  <StatusTimeline events={detail.status_events} deal={detail.deal_type} />
                </div>
              </div>
              <PropertySidebar detail={detail} className="order-2 lg:order-none lg:sticky lg:top-0" />
            </div>
            <CallBar detail={detail} />
          </>
        )}
    </AppLayout>
  );
}
