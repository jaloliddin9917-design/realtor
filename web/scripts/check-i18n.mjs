// Every key used in code must exist in uz and ru, and those two must have the same key set.
// zh covers only the public site: its key groups must be complete there, and zh may hold no key
// uz lacks.
import { execFileSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";

const flatten = (obj, prefix = "") => Object.entries(obj).flatMap(([k, v]) => (v && typeof v === "object" ? flatten(v, `${prefix}${k}.`) : [`${prefix}${k}`]));
rmSync("i18n-extracted", { recursive: true, force: true });
execFileSync("pnpm", ["exec", "i18next", "-c", "i18next-parser.config.js", "--silent"], { stdio: "inherit" });
const used = new Set(flatten(JSON.parse(readFileSync("i18n-extracted/uz.json", "utf8"))));
const uz = new Set(flatten(JSON.parse(readFileSync("src/shared/i18n/uz.json", "utf8"))));
const ru = new Set(flatten(JSON.parse(readFileSync("src/shared/i18n/ru.json", "utf8"))));
const zh = new Set(flatten(JSON.parse(readFileSync("src/shared/i18n/zh.json", "utf8"))));
// what the public site shows: its own strings plus the shared names and facts it reuses
const SITE_KEYS = [
  "site.", "deal.", "propertyType.", "district.", "subtype.", "market.", "buildingType.", "renovation.", "lang.", "errors.request.", "property.spec.",
  "properties.area", "properties.floor", "properties.floorOnly", "properties.floors", "properties.land", "properties.perSqm", "properties.rooms",
  "properties.filters.deal", "properties.filters.type", "property.attrs.area", "property.attrs.floor", "property.attrs.rooms", "property.yes", "property.no",
  "call.approxSum", "errors.unknown", "errors.network", "errors.validation_error", "errors.not_found",
];
const isSiteKey = (k) => SITE_KEYS.some((p) => (p.endsWith(".") ? k.startsWith(p) : k === p));
rmSync("i18n-extracted", { recursive: true, force: true });

const problems = [];
for (const k of used) { if (!uz.has(k)) problems.push(`missing in uz.json: ${k}`); if (!ru.has(k)) problems.push(`missing in ru.json: ${k}`); }
for (const k of uz) if (!ru.has(k)) problems.push(`only in uz.json: ${k}`);
for (const k of ru) if (!uz.has(k)) problems.push(`only in ru.json: ${k}`);
for (const k of uz) if (isSiteKey(k) && !zh.has(k)) problems.push(`missing in zh.json (public site): ${k}`);
for (const k of zh) if (!uz.has(k)) problems.push(`only in zh.json: ${k}`);
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
console.log(`i18n ok: ${used.size} keys used in code, ${uz.size} keys in uz/ru, ${zh.size} public-site keys in zh`);
