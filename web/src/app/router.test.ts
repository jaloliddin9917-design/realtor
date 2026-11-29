import { allSettled, fork, scopeBind } from "effector";
import { createMemoryHistory } from "history";
import { $districts } from "@/entities/meta";
import { $detail } from "@/entities/property";
import { $sessionChecked, $tokens, sessionRestored } from "@/entities/session";
import { $lang } from "@/features/i18n/switch-language";
import { $manual, deleteFx as manualDeletedFx, saveFx as manualSaveFx } from "@/features/publication/manual-edit";
import { i18n } from "@/shared/i18n";
import { router, routes } from "@/shared/router";
import { authorized } from "./router";

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const detailFor = (id: string) => ({ id, status: "new", district: "chilonzor", rooms: 2, floor: 3, total_floors: 9, area_sqm: 54, price_usd_min_minor: 45000, source_removed: false, needs_recheck: false, queued_at: null, property_type: "apartment", deal_type: "rent", land_area_sotix: null, subtypes: [], market: null, first_seen_at: "2026-08-12T09:00:00Z", last_seen_at: "2026-08-29T12:40:00Z", listing_count: 1, source_kinds: ["olx"], probable_owner: null, photo_url: null, last_status_event: null, listings: [], status_events: [], duplicates: [] });

describe("auth guard", () => {
  it("sends an anonymous visitor from /properties to /login", async () => {
    const scope = fork({ values: [[$tokens, null]] });
    const history = createMemoryHistory({ initialEntries: ["/properties"] });
    await allSettled(router.setHistory, { scope, params: history });
    await allSettled(sessionRestored, { scope, params: null });
    expect(scope.getState(routes.login.$isOpened)).toBe(true);
    expect(scope.getState(authorized.properties.$isOpened)).toBe(false);
  });

  it("opens /properties for a restored session", async () => {
    const scope = fork({ values: [[$tokens, { access: "a", refresh: "r" }]] });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ id: "u", phone: "+998900000001", name: "A", role: "agent", locale: "uz" }), { status: 200, headers: { "content-type": "application/json" } })));
    const history = createMemoryHistory({ initialEntries: ["/properties"] });
    await allSettled(router.setHistory, { scope, params: history });
    expect(scope.getState(authorized.properties.$isOpened)).toBe(true);
  });

  it("keeps agents out of /admin/sources", async () => {
    const scope = fork({ values: [[$tokens, { access: "a", refresh: "r" }]] });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ id: "u", phone: "+998900000001", name: "A", role: "agent", locale: "uz" }), { status: 200, headers: { "content-type": "application/json" } })));
    const history = createMemoryHistory({ initialEntries: ["/admin/sources"] });
    await allSettled(router.setHistory, { scope, params: history });
    expect(scope.getState(authorized.adminSources.$isOpened)).toBe(false);
    expect(scope.getState(authorized.properties.$isOpened)).toBe(true);
    expect(history.location.pathname).toBe("/properties");
  });

  it("lets an admin into /admin/sources", async () => {
    const scope = fork({ values: [[$tokens, { access: "a", refresh: "r" }]] });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ id: "u", phone: "+998900000001", name: "A", role: "admin", locale: "uz" }), { status: 200, headers: { "content-type": "application/json" } })));
    const history = createMemoryHistory({ initialEntries: ["/admin/sources"] });
    await allSettled(router.setHistory, { scope, params: history });
    expect(scope.getState(authorized.adminSources.$isOpened)).toBe(true);
  });

  it("sends a logged-in visitor from /login to the list", async () => {
    const scope = fork({ values: [[$tokens, { access: "a", refresh: "r" }]] });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ id: "u", phone: "+998900000001", name: "A", role: "agent", locale: "uz" }), { status: 200, headers: { "content-type": "application/json" } })));
    const history = createMemoryHistory({ initialEntries: ["/login"] });
    await allSettled(router.setHistory, { scope, params: history });
    expect(scope.getState(routes.login.$isOpened)).toBe(false);
    expect(scope.getState(authorized.properties.$isOpened)).toBe(true);
  });

  it("loads the API's enumerations once per session, not once per page", async () => {
    const scope = fork({ values: [[$tokens, { access: "a", refresh: "r" }]] });
    let metaCalls = 0;
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    vi.stubGlobal("fetch", vi.fn(async (req: Request) => {
      if (req.url.includes("/api/v1/meta")) {
        metaCalls += 1;
        return json({ districts: ["chilonzor", "yunusobod"], statuses: ["new", "active", "inactive"], source_kinds: ["olx", "telegram", "manual"], contact_classifications: ["owner", "agent", "unknown"] });
      }
      if (req.url.includes("/api/v1/properties")) return json({ items: [], total: 0, page: 1, page_size: 20 });
      return json({ id: "u", phone: "+998900000001", name: "A", role: "agent", locale: "uz" });
    }));
    await allSettled(router.setHistory, { scope, params: createMemoryHistory({ initialEntries: ["/properties"] }) });
    expect(metaCalls).toBe(1);
    expect(scope.getState($districts)).toEqual(["chilonzor", "yunusobod"]);
    await allSettled(routes.property.navigate, { scope, params: { params: { id: "p1" }, query: {} } });
    expect(scope.getState(authorized.property.$isOpened)).toBe(true);
    expect(metaCalls).toBe(1);
  });

  it("also loads meta on a deep link straight to /queue/:id — the call screen's fx line needs it without visiting /properties first", async () => {
    const scope = fork({ values: [[$tokens, { access: "a", refresh: "r" }]] });
    let metaCalls = 0;
    vi.stubGlobal("fetch", vi.fn(async (req: Request) => {
      if (req.url.includes("/api/v1/meta")) {
        metaCalls += 1;
        return json({ districts: [], statuses: [], source_kinds: [], contact_classifications: [], fx: null, rules: { lock_hours: 4, recheck_days: 3, new_listing_check_days: 2, duplicate_merge_threshold: 0.75, telegram_per_hour: null, telegram_per_day: null, sms_per_day: null } });
      }
      return json({ id: "u", phone: "+998900000001", name: "A", role: "agent", locale: "uz" });
    }));
    await allSettled(router.setHistory, { scope, params: createMemoryHistory({ initialEntries: ["/queue/1042"] }) });
    expect(scope.getState(authorized.call.$isOpened)).toBe(true);
    expect(metaCalls).toBe(1);
  });

  it("also loads meta on a deep link straight to /settings — the rules section needs it without visiting /admin/sources first", async () => {
    const scope = fork({ values: [[$tokens, { access: "a", refresh: "r" }]] });
    let metaCalls = 0;
    vi.stubGlobal("fetch", vi.fn(async (req: Request) => {
      if (req.url.includes("/api/v1/meta")) {
        metaCalls += 1;
        return json({ districts: [], statuses: [], source_kinds: [], contact_classifications: [], fx: null, rules: { lock_hours: 4, recheck_days: 3, new_listing_check_days: 2, duplicate_merge_threshold: 0.75, telegram_per_hour: null, telegram_per_day: null, sms_per_day: null } });
      }
      if (req.url.includes("/api/v1/users")) return json([]);
      if (req.url.includes("/api/v1/sources")) return json({ items: [], fx: null });
      if (req.url.includes("/api/v1/bot")) return json({ channels: [], counters: { today: 0, queued: 0, answered: 0, unclear: 0, errors: 0 }, items: [] });
      return json({ id: "u", phone: "+998900000001", name: "A", role: "admin", locale: "uz" });
    }));
    await allSettled(router.setHistory, { scope, params: createMemoryHistory({ initialEntries: ["/settings"] }) });
    expect(scope.getState(authorized.settings.$isOpened)).toBe(true);
    expect(metaCalls).toBe(1);
  });

  it("loads the property when /properties/:id opens and drops it when the route closes", async () => {
    const scope = fork({ values: [[$tokens, { access: "a", refresh: "r" }]] });
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    vi.stubGlobal("fetch", vi.fn(async (req: Request) => {
      if (req.url.includes("/api/v1/properties/p1")) return json({ id: "p1", status: "new", district: "chilonzor", rooms: 2, floor: 3, total_floors: 9, area_sqm: 54, price_usd_min_minor: 45000, source_removed: false, needs_recheck: false, queued_at: null, property_type: "apartment", deal_type: "rent", land_area_sotix: null, subtypes: [], market: null, first_seen_at: "2026-08-12T09:00:00Z", last_seen_at: "2026-08-29T12:40:00Z", listing_count: 1, source_kinds: ["olx"], probable_owner: null, photo_url: null, last_status_event: null, listings: [], status_events: [], duplicates: [] });
      if (req.url.includes("/api/v1/properties")) return json({ items: [], total: 0, page: 1, page_size: 20 });
      if (req.url.includes("/api/v1/meta")) return json({ districts: [], statuses: [], source_kinds: [], contact_classifications: [] });
      return json({ id: "u", phone: "+998900000001", name: "A", role: "agent", locale: "uz" });
    }));
    await allSettled(router.setHistory, { scope, params: createMemoryHistory({ initialEntries: ["/properties/p1"] }) });
    expect(scope.getState($detail)?.id).toBe("p1");
    await allSettled(routes.properties.navigate, { scope, params: { params: {}, query: {} } });
    expect(scope.getState(authorized.property.$isOpened)).toBe(false);
    expect(scope.getState($detail)).toBeNull();
  });

  it("ignores a stale property response once a different property is the open route", async () => {
    const scope = fork({ values: [[$tokens, { access: "a", refresh: "r" }], [$sessionChecked, true]] });
    vi.stubGlobal("fetch", vi.fn(async (req: Request) => {
      if (req.url.includes("/api/v1/properties/p1")) {
        // p1 is requested first but answers last — the exact race the fix guards against
        await new Promise((r) => setTimeout(r, 15));
        return json(detailFor("p1"));
      }
      if (req.url.includes("/api/v1/properties/p2")) return json(detailFor("p2"));
      if (req.url.includes("/api/v1/meta")) return json({ districts: [], statuses: [], source_kinds: [], contact_classifications: [] });
      return json({ items: [], total: 0, page: 1, page_size: 20 });
    }));

    const setHistory = scopeBind(router.setHistory, { scope });
    const navigate = scopeBind(routes.property.navigate, { scope });
    const tick = () => new Promise((r) => setTimeout(r, 0));

    setHistory(createMemoryHistory({ initialEntries: ["/properties/p1"] }));
    await tick(); // let /properties/p1 open and its (slow) request start
    navigate({ params: { id: "p2" }, query: {} });
    await tick(); // let /properties/p2 open and its (fast) request start — both now in flight

    await new Promise((r) => setTimeout(r, 100)); // both requests settle; p1's stale answer lands last
    expect(scope.getState($detail)?.id).toBe("p2");
  });

  it("refetches on a params-only navigation and never shows the previous property under the new route", async () => {
    const scope = fork({ values: [[$tokens, { access: "a", refresh: "r" }]] });
    const propertyCalls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (req: Request) => {
      if (req.url.includes("/api/v1/properties/p1")) { propertyCalls.push(req.url); return json(detailFor("p1")); }
      if (req.url.includes("/api/v1/properties/p2")) { propertyCalls.push(req.url); return json(detailFor("p2")); }
      if (req.url.includes("/api/v1/properties")) return json({ items: [], total: 0, page: 1, page_size: 20 });
      if (req.url.includes("/api/v1/meta")) return json({ districts: [], statuses: [], source_kinds: [], contact_classifications: [] });
      return json({ id: "u", phone: "+998900000001", name: "A", role: "agent", locale: "uz" });
    }));
    await allSettled(router.setHistory, { scope, params: createMemoryHistory({ initialEntries: ["/properties/p1"] }) });
    expect(scope.getState($detail)?.id).toBe("p1");
    // same route, only the :id param changes — atomic-router fires `updated`, not `opened`
    await allSettled(routes.property.navigate, { scope, params: { params: { id: "p2" }, query: {} } });
    expect(scope.getState(authorized.property.$isOpened)).toBe(true);
    expect(scope.getState($detail)?.id).toBe("p2");
    expect(propertyCalls).toHaveLength(2);
  });

  // No `notFoundRoute` (see shared/router): an unknown path is redirected, address bar and all.
  it("sends an unknown path to the public home page", async () => {
    const scope = fork({ values: [[$tokens, null]] });
    vi.stubGlobal("fetch", vi.fn(async () => json({ agency_name: "", phone: "", telegram: "", address: "", usd_uzs: null, items: [], total: 0, page: 1, page_size: 12, counts: [] })));
    const history = createMemoryHistory({ initialEntries: ["/nowhere"] });
    await allSettled(router.setHistory, { scope, params: history });
    expect(history.location.pathname).toBe("/");
    expect(scope.getState(routes.home.$isOpened)).toBe(true);
  });
});

describe("public site", () => {
  const urlOf = (input: unknown) => (input instanceof Request ? input.url : String(input));
  const publicFetch = (calls: string[]) =>
    vi.fn(async (input: unknown) => {
      const url = urlOf(input);
      calls.push(url);
      if (url.includes("/public/site")) return json({ agency_name: "Uy agentligi", phone: "", telegram: "", address: "", usd_uzs: null });
      if (url.includes("/public/listings/")) return json({ slug: "yakkasaroy-abc123" });
      return json({ items: [], total: 0, page: 1, page_size: 12, counts: [] });
    });

  it("opens the home page without a login and loads the rentals", async () => {
    const scope = fork({ values: [[$tokens, null]] });
    const calls: string[] = [];
    vi.stubGlobal("fetch", publicFetch(calls));
    const history = createMemoryHistory({ initialEntries: ["/"] });
    await allSettled(router.setHistory, { scope, params: history });
    expect(scope.getState(routes.home.$isOpened)).toBe(true);
    expect(scope.getState(routes.login.$isOpened)).toBe(false);
    expect(calls.some((u) => u.includes("/api/v1/public/site"))).toBe(true);
    expect(calls.some((u) => u.includes("/api/v1/public/listings?deal=rent"))).toBe(true);
    expect(calls.some((u) => u.includes("/auth/me"))).toBe(false); // no session needed
  });

  it("passes the address's filters to the list", async () => {
    const scope = fork({ values: [[$tokens, null]] });
    const calls: string[] = [];
    vi.stubGlobal("fetch", publicFetch(calls));
    const history = createMemoryHistory({ initialEntries: ["/?deal=sale&type=house&page=2&price_max=90000"] });
    await allSettled(router.setHistory, { scope, params: history });
    const list = calls.find((u) => u.includes("/api/v1/public/listings?")) ?? "";
    expect(list).toContain("deal=sale");
    expect(list).toContain("property_type=house");
    expect(list).toContain("page=2");
    expect(list).toContain("price_max=90000");
  });

  it("opens a listing page by its slug without a login", async () => {
    const scope = fork({ values: [[$tokens, null]] });
    const calls: string[] = [];
    vi.stubGlobal("fetch", publicFetch(calls));
    const history = createMemoryHistory({ initialEntries: ["/elon/yakkasaroy-abc123"] });
    await allSettled(router.setHistory, { scope, params: history });
    expect(scope.getState(routes.siteListing.$isOpened)).toBe(true);
    expect(calls.some((u) => u.endsWith("/api/v1/public/listings/yakkasaroy-abc123"))).toBe(true);
  });

  it("switches a Chinese reader to Uzbek on entering the CRM, which has no Chinese", async () => {
    const scope = fork({ values: [[$tokens, null], [$lang, "zh"]] });
    vi.stubGlobal("fetch", publicFetch([]));
    const history = createMemoryHistory({ initialEntries: ["/login"] });
    await allSettled(router.setHistory, { scope, params: history });
    expect(scope.getState($lang)).toBe("uz");
    expect(i18n.language).toBe("uz");
  });

  it("keeps Chinese on the public site", async () => {
    const scope = fork({ values: [[$tokens, null], [$lang, "zh"]] });
    vi.stubGlobal("fetch", publicFetch([]));
    await allSettled(router.setHistory, { scope, params: createMemoryHistory({ initialEntries: ["/"] }) });
    expect(scope.getState($lang)).toBe("zh");
  });
});

describe("hand-made site listings", () => {
  it("opens a blank editor without a draft, names the draft on its first save, and lists again after a delete", async () => {
    const manual = {
      id: "m9", status: "draft", slug: null, title: "Kvartira", description: "", deal_type: "rent", property_type: "apartment", subtypes: [], district: null, rooms: null,
      area_sqm: null, floor: null, total_floors: null, land_area_sotix: null, photo_urls: [], available_photos: [], photo_layout: {}, gallery_frame: "3:2",
      show_price: true, price_usd_minor: null, contact_user_id: "u", source_note: "", owner_contact: "", published_at: null, visible: false, request_count: 0,
      created_at: "2026-11-28T09:00:00Z", created_by_name: "A",
    };
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: Request | string) => {
      const request = typeof input === "string" ? new Request(new URL(input, "http://localhost")) : input;
      const path = new URL(request.url, "http://localhost").pathname;
      if (path.includes("/site/")) calls.push(`${request.method} ${path}`);
      if (path.endsWith("/site/publications") || path.endsWith("/site/realtors")) return json([]);
      if (path.endsWith("/site/manual") && request.method === "POST") return new Response(JSON.stringify(manual), { status: 201, headers: { "content-type": "application/json" } });
      if (path.endsWith("/site/manual/m9") && request.method === "DELETE") return new Response(null, { status: 204 });
      if (path.endsWith("/site/manual/m9")) return json(manual);
      return json({ id: "u", phone: "+998900000001", name: "A", role: "agent", locale: "uz" });
    }));
    const scope = fork({ values: [[$tokens, { access: "a", refresh: "r" }]] });
    const history = createMemoryHistory({ initialEntries: ["/site/listings/new"] });
    await allSettled(router.setHistory, { scope, params: history });
    expect(scope.getState(authorized.manualListing.$isOpened)).toBe(true);
    expect(scope.getState($manual)).toMatchObject({ id: "", status: "draft" });
    expect(calls.filter((c) => c.includes("/site/manual"))).toEqual([]); // opening made nothing
    await allSettled(manualSaveFx, { scope, params: { id: null, body: { title: "Kvartira" } as never } });
    expect(calls.filter((c) => c.includes("/site/manual"))).toEqual(["POST /api/v1/site/manual", "PUT /api/v1/site/manual/m9"]);
    expect(history.location.pathname).toBe("/site/listings/m9");
    expect(calls.filter((c) => c === "GET /api/v1/site/manual/m9")).toEqual([]); // the editor was not reopened
    await allSettled(manualDeletedFx, { scope, params: "m9" });
    expect(history.location.pathname).toBe("/site/listings");
  });
});
