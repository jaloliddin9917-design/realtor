import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { fork } from "effector";
import { Provider } from "effector-react";
import { $meta } from "@/entities/meta";
import { i18nReady } from "@/shared/i18n";
import { $district, $rooms } from "./model";
import { ResultsBar } from "./ui";

const META = { districts: ["chilonzor", "sergeli"], statuses: ["new", "active", "inactive"], source_kinds: ["olx", "telegram", "manual"], contact_classifications: ["owner", "agent", "unknown"] };

describe("phone filter sheet", () => {
  beforeAll(() => i18nReady);

  it("opens the filter rail from a Filtrlar button that counts active filters, and its results button closes it", async () => {
    const scope = fork({ values: [[$meta, META], [$district, "chilonzor"], [$rooms, "2"]] });
    render(<Provider value={scope}><ResultsBar /></Provider>);
    const open = screen.getByRole("button", { name: /Filtrlar/ });
    expect(open).toHaveTextContent("2");
    await userEvent.click(open);
    const sheet = screen.getByRole("dialog", { name: "Filtrlar" });
    expect(within(sheet).getByRole("checkbox", { name: "Sergeli" })).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole("button", { name: /ta uy/ }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
