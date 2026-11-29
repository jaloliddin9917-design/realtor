import { useEffect } from "react";
import { Link } from "atomic-router-react";
import { useUnit } from "effector-react";
import { ArrowLeft } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formReset, LogResultForm } from "@/features/call/log-result";
import { districtKey } from "@/shared/i18n";
import { routes } from "@/shared/router";
import { Skeleton } from "@/shared/ui/skeleton";
import { AppLayout } from "@/widgets/app-layout";
import { PropertyHeader } from "@/widgets/property-header";
import { $callDetail, $callDetailPending } from "./model";
import { CallContact } from "./ui/CallContact";

export function CallPage() {
  const { t } = useTranslation();
  const [detail, pending, params, reset] = useUnit([$callDetail, $callDetailPending, routes.call.$params, formReset]);

  // These are plain global stores (features/call/log-result/model.ts), so a draft typed for
  // one item must be cleared whenever the route's :id changes to another — including the very
  // first mount — or it would leak onto the next item opened.
  useEffect(() => { reset(); }, [params.id, reset]);

  const title = detail?.district ? t(districtKey(detail.district)) : t("call.back");

  return (
    <AppLayout title={title} bottomNav={false}>
      <Link to={routes.queue} className="inline-flex min-h-11 items-center gap-1 text-sm text-primary lg:min-h-0"><ArrowLeft className="size-4" />{t("call.back")}</Link>
      {!detail ? (
        pending ? (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
            <Skeleton className="h-96 rounded-card" />
            <Skeleton className="h-64 rounded-card" />
          </div>
        ) : <p className="text-muted-foreground">{t("call.notFound")}</p>
      ) : (
        // The property's own page layout from `lg:` up — its real photos, characteristics,
        // description and location, with the price/contact card and the result form on the
        // right. On phones the right column dissolves (`contents`): whom to call comes first,
        // then the property, then the form.
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="order-2 min-w-0 lg:order-none"><PropertyHeader detail={detail} /></div>
          <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-3">
            <CallContact detail={detail} className="order-1 lg:order-none" />
            <div className="order-3 min-w-0 lg:order-none"><LogResultForm queueItemId={detail.id} deal={detail.deal_type} /></div>
          </div>
        </div>
      )}
    </AppLayout>
  );
}
