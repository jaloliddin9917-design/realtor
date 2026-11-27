import { formatDate, formatDayHeading } from "./date";

describe("formatDate", () => {
  it("renders a date and a datetime in the locale", () => {
    expect(formatDate("2026-08-29T12:40:00+05:00", "uz", "date")).toMatch(/29/);
    expect(formatDate("2026-08-29T12:40:00+05:00", "ru", "datetime")).toMatch(/12:40/); // Asia/Tashkent, never the runner's zone
    expect(formatDate("2026-08-29T07:40:00Z", "uz", "datetime")).toMatch(/12:40/);
  });
  it("writes Uzbek months out itself, so a browser without Uzbek date data never shows M09", () => {
    expect(formatDate("2026-09-05T12:13:00Z", "uz", "date")).toBe("5-sentabr");
    expect(formatDate("2026-09-05T12:13:00Z", "uz", "datetime")).toBe("5-sentabr, 17:13");
    expect(formatDate("2026-09-04T19:05:00Z", "uz", "datetime")).toBe("5-sentabr, 00:05"); // midnight is 00, not 24
  });
  it("writes Chinese dates for the public site", () => {
    expect(formatDate("2026-09-05T12:13:00Z", "zh", "date")).toBe("9月5日");
    expect(formatDate("2026-09-05T12:13:00Z", "zh", "datetime")).toBe("9月5日 17:13");
  });
  it("returns a dash for null", () => {
    expect(formatDate(null, "uz", "date")).toBe("—");
  });
});

describe("formatDayHeading", () => {
  it("names the Tashkent day with its weekday", () => {
    expect(formatDayHeading(new Date("2026-08-29T07:00:00Z"), "uz")).toBe("Shanba, 29-avgust");
    expect(formatDayHeading(new Date("2026-08-29T07:00:00Z"), "ru")).toBe("Суббота, 29 августа");
    expect(formatDayHeading(new Date("2026-08-29T20:00:00Z"), "uz")).toBe("Yakshanba, 30-avgust"); // already Sunday in Tashkent
  });
});
