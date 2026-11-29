import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RouterProvider } from "atomic-router-react";
import { allSettled, fork } from "effector";
import { Provider } from "effector-react";
import { createMemoryHistory } from "history";
import { sessionRestored, type User } from "@/entities/session";
import { i18nReady } from "@/shared/i18n";
import { router } from "@/shared/router";
import { AppLayout } from "./AppLayout";

const admin: User = { id: "u1", phone: "+998900000001", name: "Aziz", role: "admin", locale: "uz" };
const agent: User = { ...admin, id: "u2", name: "Bekzod", role: "agent" };

async function mount(user: User, { bottomNav }: { bottomNav?: boolean } = {}) {
  const scope = fork();
  await allSettled(sessionRestored, { scope, params: user });
  await allSettled(router.setHistory, { scope, params: createMemoryHistory({ initialEntries: ["/properties"] }) });
  render(
    <Provider value={scope}>
      <RouterProvider router={router}>
        <AppLayout title="Uylar" actions={<button type="button">action</button>} bottomNav={bottomNav}>{null}</AppLayout>
      </RouterProvider>
    </Provider>,
  );
}

const sidebar = () => screen.getByRole("navigation", { name: "main" });
const tabBar = () => screen.getByRole("navigation", { name: "Bo'limlar" });

describe("AppLayout", () => {
  beforeAll(() => i18nReady);

  it("shows the title, the actions a page passes and the signed-in user", async () => {
    await mount(admin);
    expect(screen.getByRole("heading", { name: "Uylar" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "action" })).toBeInTheDocument();
    expect(screen.getByText("Aziz")).toBeInTheDocument();
    expect(screen.getByText("admin")).toBeInTheDocument();
    expect(screen.getByLabelText("Chiqish")).toBeInTheDocument();
    expect(within(sidebar()).getByRole("link", { name: "Manbalar" })).toHaveAttribute("href", "/admin/sources");
  });

  it("hides the admin-only sources link from an agent", async () => {
    await mount(agent);
    expect(within(sidebar()).getByRole("link", { name: "Obyektlar" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Manbalar" })).not.toBeInTheDocument();
  });

  it("carries the language switch itself, so pages no longer pass one", async () => {
    await mount(agent);
    expect(screen.getByRole("group", { name: "language" })).toBeInTheDocument();
  });

  it("puts the daily screens and Menyu in the phone tab bar, lighting the open one", async () => {
    await mount(agent);
    const tabs = tabBar();
    expect(within(tabs).getByRole("link", { name: "Asosiy" })).toHaveAttribute("href", "/dashboard");
    expect(within(tabs).getByRole("link", { name: "Obyektlar" })).toHaveAttribute("href", "/properties");
    expect(within(tabs).getByRole("link", { name: "Navbat" })).toHaveAttribute("href", "/queue");
    expect(within(tabs).queryByRole("link", { name: "Dublikatlar" })).not.toBeInTheDocument();
    expect(within(tabs).getByRole("link", { name: "Obyektlar" })).toHaveAttribute("aria-current", "page");
    expect(within(tabs).getByRole("link", { name: "Navbat" })).not.toHaveAttribute("aria-current");
    expect(within(tabs).getByRole("button", { name: "Menyu" })).toBeInTheDocument();
  });

  it("opens the Menyu sheet with the other sections, the language switch and logout", async () => {
    await mount(admin);
    await userEvent.click(within(tabBar()).getByRole("button", { name: "Menyu" }));
    const menu = screen.getByRole("dialog", { name: "Menyu" });
    expect(within(menu).getByText("Aziz")).toBeInTheDocument();
    expect(within(menu).getByRole("link", { name: "Sayt e'lonlari" })).toHaveAttribute("href", "/site/listings");
    expect(within(menu).queryByRole("link", { name: "Xabarlar" })).not.toBeInTheDocument();
    expect(within(menu).getByRole("link", { name: "Manbalar" })).toHaveAttribute("href", "/admin/sources");
    expect(within(menu).getByRole("link", { name: "Sozlamalar" })).toHaveAttribute("href", "/settings");
    expect(within(menu).getByRole("group", { name: "language" })).toBeInTheDocument();
    expect(within(menu).getByRole("button", { name: "Chiqish" })).toBeInTheDocument();
  });

  it("keeps admin-only sections out of an agent's Menyu sheet", async () => {
    await mount(agent);
    await userEvent.click(within(tabBar()).getByRole("button", { name: "Menyu" }));
    const menu = screen.getByRole("dialog", { name: "Menyu" });
    expect(within(menu).getByRole("link", { name: "So'rovlar" })).toBeInTheDocument();
    expect(within(menu).queryByRole("link", { name: "Manbalar" })).not.toBeInTheDocument();
    expect(within(menu).queryByRole("link", { name: "Sozlamalar" })).not.toBeInTheDocument();
  });

  it("drops the tab bar on task pages that bring their own action bar", async () => {
    await mount(admin, { bottomNav: false });
    expect(screen.queryByRole("navigation", { name: "Bo'limlar" })).not.toBeInTheDocument();
  });
});
