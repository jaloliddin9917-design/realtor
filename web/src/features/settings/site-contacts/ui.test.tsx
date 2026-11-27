import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RouterProvider } from "atomic-router-react";
import { allSettled, fork } from "effector";
import { Provider } from "effector-react";
import { createMemoryHistory } from "history";
import { $siteSettings, type SiteSettingsInput } from "@/entities/setting";
import { ApiProblem } from "@/shared/api";
import { i18nReady } from "@/shared/i18n";
import { router } from "@/shared/router";
import { saveSiteFx } from "./model";
import { SiteContactsForm } from "./ui";

const STORED = { agency_name: "", phone: "", telegram: "", address: "", updated_at: "2026-11-27T09:00:00Z" };

async function mount(save: (b: SiteSettingsInput) => Promise<typeof STORED>) {
  const scope = fork({ values: [[$siteSettings, STORED]], handlers: [[saveSiteFx, save]] });
  await allSettled(router.setHistory, { scope, params: createMemoryHistory({ initialEntries: ["/settings"] }) });
  render(<Provider value={scope}><RouterProvider router={router}><SiteContactsForm /></RouterProvider></Provider>);
  return scope;
}

describe("SiteContactsForm", () => {
  beforeAll(() => i18nReady);

  it("saves the agency's name and contacts and shows what was stored", async () => {
    const sent: SiteSettingsInput[] = [];
    const scope = await mount(async (b) => { sent.push(b); return { ...STORED, agency_name: "Uy agentligi", phone: "+998712000000", telegram: "uyagent" }; });
    await userEvent.type(screen.getByLabelText("Agentlik nomi"), "Uy agentligi");
    await userEvent.type(screen.getByLabelText("Telefon"), "71 200 00 00");
    await userEvent.type(screen.getByLabelText("Telegram"), "@uyagent");
    await userEvent.click(screen.getByRole("button", { name: "Saqlash" }));
    expect(sent[0]).toEqual({ agency_name: "Uy agentligi", phone: "71 200 00 00", telegram: "@uyagent", address: "" });
    expect(scope.getState($siteSettings)?.telegram).toBe("uyagent");
    expect(screen.getByLabelText("Telefon")).toHaveValue("+998712000000");
  });

  it("explains a refused Telegram value", async () => {
    await mount(async () => { throw new ApiProblem(422, "site.invalid_telegram", "enter a Telegram username"); });
    await userEvent.type(screen.getByLabelText("Telegram"), "a b");
    await userEvent.click(screen.getByRole("button", { name: "Saqlash" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Telegram username kiriting");
  });
});
