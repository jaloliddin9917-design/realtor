import { useUnit } from "effector-react";
import { Pencil } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { SettingUser, UserPatch, UserRole } from "@/entities/setting";
import { isApiProblem } from "@/shared/api";
import { problemKey } from "@/shared/i18n";
import { formatPhone } from "@/shared/lib";
import { Button } from "@/shared/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/shared/ui/dialog";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/shared/ui/select";
import { deleteUserFx, saveDetailsFx, setActiveFx, setPasswordFx } from "./model";

const ROLES: UserRole[] = ["agent", "admin"];
type Part = "details" | "password" | "status" | "delete";

const part = "flex flex-col gap-2.5 border-t border-line-soft pt-4";
const partTitle = "text-[11px] font-semibold uppercase tracking-wider text-muted-foreground";
const field = "flex flex-col gap-1.5";

/** The users table's "Tahrirlash": one dialog for everything an admin does to a user — details,
 * a new password, block / unblock, delete — each with its own button. On yourself (`isSelf`) the
 * role, block and delete are not offered (the server refuses them too: 409 `user.self`). */
export function EditUserDialog({ user, isSelf }: { user: SettingUser; isSelf: boolean }) {
  const { t } = useTranslation();
  const id = useId();
  const [saveDetails, setPassword, setActive, remove] = useUnit([saveDetailsFx, setPasswordFx, setActiveFx, deleteUserFx]);
  const [savingDetails, savingPassword, savingActive, deleting] = useUnit([saveDetailsFx.pending, setPasswordFx.pending, setActiveFx.pending, deleteUserFx.pending]);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(user.name);
  const [phone, setPhone] = useState(user.phone);
  const [role, setRole] = useState<UserRole>(user.role);
  const [telegram, setTelegram] = useState(user.telegram ?? "");
  const [password, setPasswordValue] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<{ part: Part; text: string } | null>(null);

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) {
      setName(user.name); setPhone(user.phone); setRole(user.role); setTelegram(user.telegram ?? "");
      setPasswordValue(""); setConfirmDelete(false); setError(null);
    }
  };
  /** Run one part's request; a refusal shows its reason in that part. */
  const run = async (which: Part, action: () => Promise<unknown>): Promise<boolean> => {
    setError(null);
    try {
      await action();
      return true;
    } catch (err) {
      setError({ part: which, text: t(isApiProblem(err) ? problemKey(err.code) : "errors.network") });
      return false;
    }
  };
  const alert = (which: Part) => error?.part === which && <p role="alert" className="m-0 text-sm font-medium text-destructive">{error.text}</p>;

  const onSaveDetails = (e: FormEvent) => {
    e.preventDefault();
    // only what changed — the server leaves the rest as it is
    const patch: UserPatch = {};
    if (name.trim() !== user.name) patch.name = name.trim();
    if (phone.trim() !== user.phone) patch.phone = phone.trim();
    if (role !== user.role) patch.role = role;
    if (telegram.trim() !== (user.telegram ?? "")) patch.telegram = telegram.trim();
    if (Object.keys(patch).length > 0) void run("details", () => saveDetails({ id: user.id, patch }));
  };
  const onSetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (await run("password", () => setPassword({ id: user.id, password }))) setPasswordValue("");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm"><Pencil className="size-3.5" aria-hidden="true" />{t("settingsPage.users.edit.button")}</Button>
      </DialogTrigger>
      <DialogContent showCloseButton={false} className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{user.name}</DialogTitle>
          <DialogDescription>
            {t(`nav.role.${user.role}`)} · <span className="num">{formatPhone(user.phone)}</span> · {t(user.active ? "settingsPage.users.status.active" : "settingsPage.users.status.inactive")}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={onSaveDetails} className="flex flex-col gap-2.5">
          {/* two columns from sm: up, so the whole dialog fits on a laptop screen */}
          <div className="grid gap-2.5 sm:grid-cols-2">
          <div className={field}><Label htmlFor={`${id}-name`}>{t("settingsPage.users.columns.name")}</Label><Input id={`${id}-name`} value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={80} /></div>
          <div className={field}><Label htmlFor={`${id}-phone`}>{t("settingsPage.users.columns.phone")}</Label><Input id={`${id}-phone`} type="tel" placeholder={t("auth.phonePlaceholder")} value={phone} onChange={(e) => setPhone(e.target.value)} required /></div>
          <div className={field}>
            <Label htmlFor={`${id}-role`}>{t("settingsPage.users.columns.role")}</Label>
            <Select value={role} onValueChange={(v) => setRole(v as UserRole)} disabled={isSelf}>
              <SelectTrigger id={`${id}-role`} aria-label={t("settingsPage.users.columns.role")}><SelectValue /></SelectTrigger>
              <SelectContent>{ROLES.map((r) => <SelectItem key={r} value={r}>{t(`nav.role.${r}`)}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className={field}><Label htmlFor={`${id}-telegram`}>{t("settingsPage.users.columns.telegram")}</Label><Input id={`${id}-telegram`} value={telegram} maxLength={64} placeholder={t("settingsPage.users.telegramPlaceholder")} onChange={(e) => setTelegram(e.target.value)} /></div>
          </div>
          {alert("details")}
          <Button type="submit" disabled={savingDetails} className="self-end">{t("app.save")}</Button>
        </form>

        <form onSubmit={onSetPassword} className={part}>
          <Label htmlFor={`${id}-password`} className={partTitle}>{t("settingsPage.users.edit.password")}</Label>
          <Input id={`${id}-password`} type="password" autoComplete="new-password" value={password} onChange={(e) => setPasswordValue(e.target.value)} required minLength={8} maxLength={128} aria-describedby={`${id}-password-hint`} />
          <p id={`${id}-password-hint`} className="m-0 text-xs text-muted-foreground">{t("settingsPage.users.edit.passwordHint")}</p>
          {alert("password")}
          <Button type="submit" variant="secondary" disabled={savingPassword || password.length < 8} className="self-end">{t("settingsPage.users.edit.setPassword")}</Button>
        </form>

        {isSelf ? (
          <p className={`${part} m-0 text-sm text-muted-foreground`}>{t("settingsPage.users.edit.self")}</p>
        ) : (
          <>
            <div className={part}>
              <span className={partTitle}>{t("settingsPage.users.columns.status")}</span>
              <p className="m-0 text-sm text-muted-foreground">{t(user.active ? "settingsPage.users.edit.blockHint" : "settingsPage.users.edit.unblockHint")}</p>
              {alert("status")}
              <Button type="button" variant={user.active ? "outline" : "secondary"} disabled={savingActive} className="self-start" onClick={() => void run("status", () => setActive({ id: user.id, active: !user.active }))}>
                {t(user.active ? "settingsPage.users.edit.block" : "settingsPage.users.edit.unblock")}
              </Button>
            </div>

            <div className={part}>
              <span className={partTitle}>{t("settingsPage.users.edit.danger")}</span>
              {confirmDelete ? (
                // brought into view: the dialog scrolls, and the confirming button must not hide below it
                <div ref={(el) => el?.scrollIntoView?.({ block: "nearest" })} className="flex flex-col gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
                  <p className="m-0 text-sm">{t("settingsPage.users.edit.deleteConfirm", { name: user.name })}</p>
                  {alert("delete")}
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="destructive" disabled={deleting} onClick={() => void run("delete", () => remove(user.id))}>{t("settingsPage.users.edit.deleteYes")}</Button>
                    <Button type="button" variant="ghost" onClick={() => setConfirmDelete(false)}>{t("app.cancel")}</Button>
                  </div>
                </div>
              ) : (
                <Button type="button" variant="outline" className="self-start text-destructive" onClick={() => setConfirmDelete(true)}>{t("settingsPage.users.edit.delete")}</Button>
              )}
            </div>
          </>
        )}

        <Button type="button" variant="ghost" className="self-end" onClick={() => setOpen(false)}>{t("app.close")}</Button>
      </DialogContent>
    </Dialog>
  );
}
