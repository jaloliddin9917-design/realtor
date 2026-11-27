import { useUnit } from "effector-react";
import { Pencil } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { SettingUser } from "@/entities/setting";
import { isApiProblem } from "@/shared/api";
import { problemKey } from "@/shared/i18n";
import { Button } from "@/shared/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/shared/ui/dialog";
import { Input } from "@/shared/ui/input";
import { saveTelegramFx } from "./model";

/** A user's Telegram in the users table, with an edit dialog: the public site links to it on the
 * listings this realtor is the contact for. */
export function UserTelegram({ user }: { user: SettingUser }) {
  const { t } = useTranslation();
  const [save, pending] = useUnit([saveTelegramFx, saveTelegramFx.pending]);
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(user.telegram ?? "");
  const [error, setError] = useState<string | null>(null);
  const title = t("settingsPage.users.telegramEdit", { name: user.name });

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) {
      setValue(user.telegram ?? "");
      setError(null);
    }
  };
  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await save({ id: user.id, telegram: value });
      setOpen(false);
    } catch (err) {
      setError(t(isApiProblem(err) ? problemKey(err.code) : "errors.network"));
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <span className="inline-flex items-center gap-1.5">
        <span className={user.telegram ? "" : "text-muted-foreground"}>{user.telegram ? `@${user.telegram}` : "—"}</span>
        <DialogTrigger asChild>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={title}><Pencil className="size-3.5" /></Button>
        </DialogTrigger>
      </span>
      <DialogContent>
        <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
        <form onSubmit={onSubmit} className="flex flex-col gap-3">
          <Input value={value} maxLength={64} placeholder={t("settingsPage.users.telegramPlaceholder")} onChange={(e) => setValue(e.target.value)} aria-label={t("settingsPage.users.columns.telegram")} />
          {error && <p role="alert" className="m-0 text-sm font-medium text-destructive">{error}</p>}
          <Button type="submit" disabled={pending}>{t("app.save")}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
