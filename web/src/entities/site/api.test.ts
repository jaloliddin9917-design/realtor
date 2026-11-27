import { toPublicQuery } from "./api";

describe("toPublicQuery", () => {
  it("reads the home page's address as API filters, rent by default", () => {
    expect(toPublicQuery({})).toEqual({ deal: "rent", property_type: undefined, district: undefined, price_min: undefined, price_max: undefined, page: undefined });
    expect(toPublicQuery({ deal: "sale", type: "house", district: "chilonzor", price_min: "50000", price_max: "90000", page: "2" })).toEqual({ deal: "sale", property_type: "house", district: "chilonzor", price_min: 50000, price_max: 90000, page: 2 });
  });

  it("drops what it doesn't understand", () => {
    expect(toPublicQuery({ deal: "swap", type: "castle", price_min: "-5", page: "x" })).toEqual({ deal: "rent", property_type: undefined, district: undefined, price_min: undefined, price_max: undefined, page: undefined });
  });
});
