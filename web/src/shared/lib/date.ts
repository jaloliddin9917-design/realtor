const DASH = "—";
const TZ = "Asia/Tashkent";

/** Uzbek month and weekday names. Browsers that ship without Uzbek date data (Chrome among them)
 * print a month as "M09", so Uzbek dates are put together here from numeric parts instead of
 * asking `Intl` for the "uz" locale. */
const UZ_MONTHS = ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"];
const UZ_WEEKDAYS = ["yakshanba", "dushanba", "seshanba", "chorshanba", "payshanba", "juma", "shanba"];

/** The moment on a Tashkent wall clock, whatever the runner's own time zone. Numeric "en-US"
 * parts exist in every browser's locale data. */
function tashkent(d: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ, year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(d);
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value);
  const [year, month, day] = [part("year"), part("month"), part("day")];
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    month,
    day,
    weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay(),
    time: `${pad(part("hour"))}:${pad(part("minute"))}`,
  };
}

/** "5-sentabr" / "5-sentabr, 17:13" in Uzbek, "05 сент." / "05 сент., 17:13" in Russian,
 * "9月5日" / "9月5日 17:13" in Chinese (the public site only). */
export function formatDate(iso: string | null, locale: string, mode: "date" | "datetime" = "date"): string {
  if (!iso) return DASH;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return DASH;
  if (locale === "ru") {
    const options: Intl.DateTimeFormatOptions =
      mode === "date"
        ? { day: "2-digit", month: "short" }
        : { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" };
    return new Intl.DateTimeFormat("ru-RU", { ...options, timeZone: TZ }).format(d);
  }
  if (locale === "zh") {
    const options: Intl.DateTimeFormatOptions =
      mode === "date"
        ? { month: "long", day: "numeric" }
        : { month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
    return new Intl.DateTimeFormat("zh-CN", { ...options, timeZone: TZ }).format(d);
  }
  const { day, month, time } = tashkent(d);
  const date = `${day}-${UZ_MONTHS[month - 1]}`;
  return mode === "date" ? date : `${date}, ${time}`;
}

/** "Shanba, 29-avgust" / "Суббота, 29 августа" — a day as a heading (the queue screen's). */
export function formatDayHeading(d: Date, locale: string): string {
  let text: string;
  if (locale === "ru") {
    text = new Intl.DateTimeFormat("ru-RU", { weekday: "long", day: "numeric", month: "long", timeZone: TZ }).format(d);
  } else {
    const { day, month, weekday } = tashkent(d);
    text = `${UZ_WEEKDAYS[weekday]}, ${day}-${UZ_MONTHS[month - 1]}`;
  }
  return text.charAt(0).toUpperCase() + text.slice(1);
}
