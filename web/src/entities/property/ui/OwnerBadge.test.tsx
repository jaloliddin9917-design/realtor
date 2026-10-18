import { render, screen } from "@testing-library/react";
import { i18nReady } from "@/shared/i18n";
import { OwnerBadge } from "./OwnerBadge";

describe("OwnerBadge", () => {
  beforeAll(() => i18nReady);

  it("shows a phone owner's number with its classification", () => {
    render(<OwnerBadge owner={{ contact_id: "c1", kind: "phone", identifier: "+998908112437", display_name: null, classification: "owner", agency_score: 0.1, confidence: 0.8 }} />);
    expect(screen.getByText("+998 90 811 24 37")).toBeInTheDocument();
  });

  it("never shows an OLX account id as if it were a phone number", () => {
    render(<OwnerBadge owner={{ contact_id: "c1", kind: "olx_user", identifier: "100000001", display_name: null, classification: "agent", agency_score: 0.6, confidence: null }} />);
    expect(screen.getByText("Rieltor")).toBeInTheDocument();
    expect(screen.queryByText(/100000001/)).not.toBeInTheDocument();
  });
});
