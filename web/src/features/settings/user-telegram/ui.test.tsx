import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { fork } from "effector";
import { Provider, useUnit } from "effector-react";
import { $users, type SettingUser } from "@/entities/setting";
import { ApiProblem } from "@/shared/api";
import { i18nReady } from "@/shared/i18n";
import { saveTelegramFx } from "./model";
import { UserTelegram } from "./ui";

const AZIZ: SettingUser = { id: "u2", name: "Aziz", role: "agent", phone: "+998901112233", active: true, telegram: null };

function Row() {
  const [user] = useUnit($users);
  return user ? <UserTelegram user={user} /> : null;
}

function mount(save: (p: { id: string; telegram: string }) => Promise<SettingUser>) {
  const scope = fork({ values: [[$users, [AZIZ]]], handlers: [[saveTelegramFx, save]] });
  render(<Provider value={scope}><Row /></Provider>);
  return scope;
}

describe("UserTelegram", () => {
  beforeAll(() => i18nReady);

  it("sets a realtor's Telegram and updates the row", async () => {
    const scope = mount(async ({ id }) => ({ ...AZIZ, id, telegram: "aziz_rieltor" }));
    expect(screen.getByText("—")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Aziz: Telegram" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Telegram" }), "@aziz_rieltor");
    await userEvent.click(screen.getByRole("button", { name: "Saqlash" }));
    expect(await screen.findByText("@aziz_rieltor")).toBeInTheDocument();
    expect(scope.getState($users)[0]?.telegram).toBe("aziz_rieltor");
  });

  it("keeps the dialog open with the reason when the value is refused", async () => {
    mount(async () => { throw new ApiProblem(422, "user.invalid_telegram", "enter a Telegram username"); });
    await userEvent.click(screen.getByRole("button", { name: "Aziz: Telegram" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Telegram" }), "x");
    await userEvent.click(screen.getByRole("button", { name: "Saqlash" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Telegram username kiriting");
  });
});
