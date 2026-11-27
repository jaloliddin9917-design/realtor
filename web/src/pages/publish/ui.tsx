import { Link } from "atomic-router-react";
import { useUnit } from "effector-react";
import { ArrowLeft } from "lucide-react";
import { useTranslation } from "react-i18next";
import { $publication, PublishEditor } from "@/features/publication/edit";
import { routes } from "@/shared/router";
import { Skeleton } from "@/shared/ui/skeleton";
import { AppLayout } from "@/widgets/app-layout";

/** `/properties/:id/publish` — a property's public version on the agency site. */
export function PublishPage() {
  const { t } = useTranslation();
  const [params, pub] = useUnit([routes.publish.$params, $publication]);
  return (
    <AppLayout title={t("publish.title")} bottomNav={false}>
      <Link to={routes.property} params={{ id: params.id }} className="inline-flex min-h-11 items-center gap-1 self-start text-sm text-primary lg:min-h-0"><ArrowLeft className="size-4" aria-hidden="true" />{t("publish.back")}</Link>
      {pub ? <PublishEditor /> : <Skeleton className="h-96 w-full rounded-card" />}
    </AppLayout>
  );
}
