import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { fork } from "effector";
import { Provider } from "effector-react";
import { $meta } from "@/entities/meta";
import { $page } from "@/entities/property";
import { i18nReady } from "@/shared/i18n";
import { $deal, $district, $rooms, $type } from "./model";
import { FilterBar, FilterTitle, ResultsControls } from "./ui";

const META = { districts: ["chilonzor", "sergeli"], statuses: ["new", "active", "inactive"], source_kinds: ["olx", "telegram", "manual"], contact_classifications: ["owner", "agent", "unknown"] };

describe("phone filter sheet", () => {
  beforeAll(() => i18nReady);

  it("opens the filter rail from a Filtrlar button that counts active filters, and its results button closes it", async () => {
    const scope = fork({ values: [[$meta, META], [$district, "chilonzor"], [$rooms, "2"]] });
    render(<Provider value={scope}><ResultsControls /></Provider>);
    const open = screen.getByRole("button", { name: /Filtrlar/ });
    expect(open).toHaveTextContent("2");
    await userEvent.click(open);
    const sheet = screen.getByRole("dialog", { name: "Filtrlar" });
    expect(within(sheet).getByRole("checkbox", { name: "Sergeli" })).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole("button", { name: /ta obyekt/ }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("toolbar title row", () => {
  beforeAll(() => i18nReady);

  it("clears the filters but keeps the deal and the type", async () => {
    const scope = fork({ values: [[$district, "chilonzor"], [$rooms, "2"], [$deal, "sale"], [$type, "house"]] });
    render(<Provider value={scope}><FilterTitle /></Provider>);
    expect(screen.getByText("Filtrlar")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Tozalash" }));
    expect(scope.getState($district)).toBe("");
    expect(scope.getState($rooms)).toBe("");
    expect(scope.getState($deal)).toBe("sale");
    expect(scope.getState($type)).toBe("house");
  });

  it("is left out of the rail when the page shows it in the toolbar", () => {
    render(<Provider value={fork({ values: [[$meta, META]] })}><FilterBar header={false} /></Provider>);
    expect(screen.queryByRole("button", { name: "Filtrlarni tozalash" })).not.toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Bitim turi" })).toBeInTheDocument(); // the rail starts with the segment
  });
});

describe("filter rail by type", () => {
  beforeAll(() => i18nReady);

  it("starts with the deal switch and the type list, counting each type under the other filters", async () => {
    const page = { items: [], total: 0, page: 1, page_size: 20, segments: [{ property_type: "apartment" as const, count: 12 }, { property_type: "house" as const, count: 3 }] };
    const scope = fork({ values: [[$meta, META], [$page, page]] });
    render(<Provider value={scope}><FilterBar /></Provider>);
    const deal = screen.getByRole("group", { name: "Bitim turi" });
    expect(within(deal).getByRole("button", { name: "Ijara" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(within(deal).getByRole("button", { name: "Sotuv" }));
    expect(scope.getState($deal)).toBe("sale");
    const types = screen.getByRole("group", { name: "Toifa" });
    expect(within(types).getByRole("button", { name: /^Hammasi/ })).toHaveTextContent("15");
    expect(within(types).getByRole("button", { name: /^Tijorat/ })).toHaveTextContent("0");
    await userEvent.click(within(types).getByRole("button", { name: /^Uy/ }));
    expect(scope.getState($type)).toBe("house");
    expect(within(types).getByRole("button", { name: /^Uy/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("group", { name: "Uy turi" })).toBeInTheDocument(); // the house filters follow
  });

  it("shows land and house kinds for houses, without the floor switches", () => {
    render(<Provider value={fork({ values: [[$meta, META], [$type, "house"]] })}><FilterBar /></Provider>);
    expect(screen.getByRole("textbox", { name: "Uchastka, dan" })).toBeInTheDocument();
    expect(within(screen.getByRole("group", { name: "Uy turi" })).getByRole("button", { name: "Kottej" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Xonalar" })).toBeInTheDocument();
    expect(screen.queryByText("Birinchi qavat emas")).not.toBeInTheDocument();
  });

  it("shows premise kinds for commercial, without rooms or building type", () => {
    render(<Provider value={fork({ values: [[$meta, META], [$type, "commercial"]] })}><FilterBar /></Provider>);
    expect(within(screen.getByRole("group", { name: "Obyekt turi" })).getByRole("button", { name: "Ofis" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Xonalar" })).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Bino turi" })).not.toBeInTheDocument();
    expect(screen.getByText("Birinchi qavat emas")).toBeInTheDocument();
  });

  it("labels the statuses in the words of a sale", () => {
    render(<Provider value={fork({ values: [[$meta, META], [$deal, "sale"]] })}><FilterBar /></Provider>);
    expect(within(screen.getByRole("group", { name: "Holat" })).getByRole("button", { name: "Sotuvda" })).toBeInTheDocument();
  });
});
