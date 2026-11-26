import { render, screen } from "@testing-library/react";
import { i18nReady } from "@/shared/i18n";
import { StatusPill } from "./StatusPill";

describe("StatusPill", () => {
  beforeAll(() => i18nReady);

  it("speaks of a rental by default and of a sale when the deal says so", () => {
    const { rerender } = render(<StatusPill status="active" />);
    expect(screen.getByText("Faol")).toBeInTheDocument();
    rerender(<StatusPill status="active" deal="sale" />);
    expect(screen.getByText("Sotuvda")).toBeInTheDocument();
    rerender(<StatusPill status="inactive" deal="sale" />);
    expect(screen.getByText("Sotilgan")).toBeInTheDocument();
  });
});
