import { i18n, i18nReady } from "@/shared/i18n";
import { formatLand, pricePerSqm, propertyFacts, type PropertyFacts } from "./facts";

const apartment: PropertyFacts = {
  property_type: "apartment", deal_type: "rent", rooms: 2, floor: 4, total_floors: 9, area_sqm: 60.4,
  land_area_sotix: null, subtypes: [], market: null,
};

describe("propertyFacts", () => {
  beforeAll(() => i18nReady);
  const t = () => i18n.getFixedT("uz");

  it("apartment: rooms · floor · area, plus the market on a sale", () => {
    expect(propertyFacts(apartment, t(), "uz")).toEqual(["2-xonali", "4/9 qavat", "60 m²"]);
    // a room rental in that flat says so first
    expect(propertyFacts({ ...apartment, subtypes: ["room"] }, t(), "uz")).toEqual(["Xona", "2-xonali", "4/9 qavat", "60 m²"]);
    expect(propertyFacts({ ...apartment, deal_type: "sale", market: "new_building" }, t(), "uz"))
      .toEqual(["2-xonali", "4/9 qavat", "60 m²", "yangi bino"]);
  });

  it("house: rooms and kind together, then area, land in sotix and storeys", () => {
    const house: PropertyFacts = { ...apartment, property_type: "house", rooms: 6, floor: null, total_floors: 2, area_sqm: 180, land_area_sotix: 4.5, subtypes: ["cottage"] };
    expect(propertyFacts(house, t(), "uz")).toEqual(["6-xonali kottej", "180 m²", "4,5 sotix", "2 qavatli"]);
    const dacha: PropertyFacts = { ...house, rooms: null, total_floors: null, area_sqm: null, land_area_sotix: 6.28, subtypes: ["dacha"] };
    expect(propertyFacts(dacha, t(), "uz")).toEqual(["Dala hovli", "6,28 sotix"]);
  });

  it("commercial: the first named kind, area and floor", () => {
    const shop: PropertyFacts = { ...apartment, property_type: "commercial", rooms: null, floor: 1, total_floors: null, area_sqm: 47, subtypes: ["other", "shop", "office"] };
    expect(propertyFacts(shop, t(), "uz")).toEqual(["Do'kon", "47 m²", "1-qavat"]);
  });

  it("formats land with the locale's decimal mark", () => {
    expect(formatLand(12.57, "uz")).toBe("12,57");
    expect(formatLand(6, "ru")).toBe("6");
  });

  it("prices a sale per square metre, never a rental or a house", () => {
    expect(pricePerSqm({ ...apartment, deal_type: "sale", area_sqm: 30 }, 6609500, t())).toBe("$2 203/m²");
    expect(pricePerSqm(apartment, 60100, t())).toBeNull();
    expect(pricePerSqm({ ...apartment, deal_type: "sale", property_type: "house" }, 10014300, t())).toBeNull();
    expect(pricePerSqm({ ...apartment, deal_type: "sale", area_sqm: null }, 6609500, t())).toBeNull();
  });
});
