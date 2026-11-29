import { Link } from "atomic-router-react";
import { useUnit } from "effector-react";
import { ArrowLeft } from "lucide-react";
import { useTranslation } from "react-i18next";
import { $manual, ManualEditor } from "@/features/publication/manual-edit";
import { routes } from "@/shared/router";
import { Skeleton } from "@/shared/ui/skeleton";
import { AppLayout } from "@/widgets/app-layout";

/** `/site/listings/:id` — a listing found on another site, put on the agency site by hand. */
export function ManualListingPage() {
  const { t } = useTranslation();
  const manual = useUnit($manual);
  return (
    <AppLayout title={t("manualListing.title")} bottomNav={false}>
      <Link to={routes.siteListings} className="inline-flex min-h-11 items-center gap-1 self-start text-sm text-primary lg:min-h-0"><ArrowLeft className="size-4" aria-hidden="true" />{t("manualListing.back")}</Link>
      {manual ? <ManualEditor /> : <Skeleton className="h-96 w-full rounded-card" />}
    </AppLayout>
  );
}
