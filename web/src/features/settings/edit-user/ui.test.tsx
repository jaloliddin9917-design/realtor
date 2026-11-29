import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { fork } from "effector";
import { Provider, useUnit } from "effector-react";
import { $users, type SettingUser, type UserPatch } from "@/entities/setting";
import { ApiProblem } from "@/shared/api";
import { i18nReady } from "@/shared/i18n";
import { deleteUserFx, saveDetailsFx, setActiveFx, setPasswordFx } from "./model";
import { EditUserDialog } from "./ui";

const AZIZ: SettingUser = { id: "u2", name: "Aziz", role: "agent", phone: "+998901112233", active: true, telegram: null };

function Rows({ selfId }: { selfId?: string }) {
  const users = useUnit($users);
  return <>{users.map((u) => <EditUserDialog key={u.id} user={u} isSelf={u.id === selfId} />)}</>;
}

/** The four requests stand in for the API; each call is recorded. */
function mount({ selfId, saveDetails }: { selfId?: string; saveDetails?: (p: { id: string; patch: UserPatch }) => Promise<SettingUser> } = {}) {
  const calls: unknown[] = [];
  const scope = fork({
    values: [[$users, [AZIZ]]],
    handlers: [
      [saveDetailsFx, saveDetails ?? (async ({ id, patch }: { id: string; patch: UserPatch }) => { calls.push({ details: patch }); return { ...AZIZ, ...patch, id } as SettingUser; })],
      [setPasswordFx, async ({ password }: { password: string }) => { calls.push({ password }); }],
      [setActiveFx, async ({ id, active }: { id: string; active: boolean }) => { calls.push({ active }); return { ...AZIZ, id, active }; }],
      [deleteUserFx, async (id: string) => { calls.push({ deleted: id }); return id; }],
    ],
  });
  render(<Provider value={scope}><Rows selfId={selfId} /></Provider>);
  return { scope, calls };
}
const openDialog = () => userEvent.click(screen.getByRole("button", { name: "Tahrirlash" }));

describe("EditUserDialog", () => {
  beforeAll(() => i18nReady);

  it("saves only the changed details and updates the row", async () => {
    const { scope, calls } = mount();
    await openDialog();
    const name = screen.getByLabelText("Ism");
    await userEvent.clear(name);
    await userEvent.type(name, "Aziz Karimov");
    await userEvent.click(screen.getByRole("button", { name: "Saqlash" }));
    expect(calls).toEqual([{ details: { name: "Aziz Karimov" } }]);
    expect(scope.getState($users)[0]?.name).toBe("Aziz Karimov");
  });

  it("sets a new password and clears the field", async () => {
    const { calls } = mount();
    await openDialog();
    const password = screen.getByLabelText("Yangi parol");
    await userEvent.type(password, "fresh-pass-1");
    await userEvent.click(screen.getByRole("button", { name: "Parolni o'rnatish" }));
    expect(calls).toEqual([{ password: "fresh-pass-1" }]);
    expect(password).toHaveValue("");
  });

  it("blocks the user, then offers to unblock", async () => {
    const { scope, calls } = mount();
    await openDialog();
    await userEvent.click(screen.getByRole("button", { name: "Bloklash" }));
    expect(calls).toEqual([{ active: false }]);
    expect(scope.getState($users)[0]?.active).toBe(false);
    expect(await screen.findByRole("button", { name: "Blokdan chiqarish" })).toBeInTheDocument();
  });

  it("deletes only after the second click, and the row goes", async () => {
    const { scope, calls } = mount();
    await openDialog();
    await userEvent.click(screen.getByRole("button", { name: "Foydalanuvchini o'chirish" }));
    expect(screen.getByText(/Aziz butunlay o'chiriladi/)).toBeInTheDocument();
    expect(calls).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Ha, butunlay o'chirish" }));
    expect(calls).toEqual([{ deleted: "u2" }]);
    expect(scope.getState($users)).toEqual([]);
  });

  it("on yourself, offers no block or delete and keeps the role", async () => {
    mount({ selfId: "u2" });
    await openDialog();
    expect(screen.queryByRole("button", { name: "Bloklash" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Foydalanuvchini o'chirish" })).not.toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Rol" })).toBeDisabled();
    expect(screen.getByText(/Bu sizning hisobingiz/)).toBeInTheDocument();
  });

  it("shows why a change was refused, in the part that was used", async () => {
    mount({ saveDetails: async () => { throw new ApiProblem(409, "user.exists", "taken"); } });
    await openDialog();
    const phone = screen.getByLabelText("Telefon");
    await userEvent.clear(phone);
    await userEvent.type(phone, "+998900000001");
    await userEvent.click(screen.getByRole("button", { name: "Saqlash" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Bunday raqamli foydalanuvchi allaqachon bor");
  });
});
