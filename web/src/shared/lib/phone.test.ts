import { formatPhone, phoneOf } from "./phone";

describe("formatPhone", () => {
  it("groups an Uzbek E.164 number", () => {
    expect(formatPhone("+998908112437")).toBe("+998 90 811 24 37");
  });
  it("leaves other identifiers alone", () => {
    expect(formatPhone("@some_user")).toBe("@some_user");
  });
});

describe("phoneOf", () => {
  it("gives a number only for a phone contact — never an OLX account id or a Telegram username", () => {
    expect(phoneOf({ kind: "phone", identifier: "+998908112437" })).toBe("+998908112437");
    expect(phoneOf({ kind: "olx_user", identifier: "100000001" })).toBeNull();
    expect(phoneOf({ kind: "telegram", identifier: "@owner" })).toBeNull();
  });
});
