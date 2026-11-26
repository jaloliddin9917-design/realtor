import { allSettled, fork, scopeBind } from "effector";
import { createMemoryHistory } from "history";
import { toast } from "sonner";
import { $tokens, sessionRestored } from "@/entities/session";
import { fetchPinsFx, fetchPropertiesFx } from "@/entities/property";
import { i18n, i18nReady } from "@/shared/i18n";
import { controls, router, routes } from "@/shared/router";
import { $activeFilterCount, $advancedCount, $bounds, $district, $hoveredId, $page, $pageCount, $q, $query, $rooms, $searchArea, $view, advancedReset, areaChanged, boundsChanged, buildingTypeToggled, dealChanged, districtToggled, filtersCleared, floorChanged, furnishedChanged, hasPhotosToggled, hovered, notFirstFloorToggled, notTopFloorToggled, ownerOnlyToggled, pageChanged, postedWithinChanged, priceChanged, renovationToggled, roomsToggled, searchAreaToggled, searchChanged, typeChanged, viewChanged } from "./model";

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

async function openList(scope: ReturnType<typeof fork>, url = "/properties") {
  const history = createMemoryHistory({ initialEntries: [url] });
  await allSettled(router.setHistory, { scope, params: history });
  await allSettled(sessionRestored, { scope, params: { id: "u", phone: "+998900000001", name: "A", role: "agent", locale: "uz" } });
  return history;
}

describe("filters ↔ URL", () => {
  beforeAll(() => i18nReady);

  it("requests the list exactly once for a URL that already carries filters", async () => {
    const scope = fork({ values: [[$tokens, { access: "a", refresh: "r" }]] });
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (req: Request) => {
      if (req.url.includes("/api/v1/properties")) calls.push(req.url);
      return new Response(JSON.stringify({ items: [], total: 0, page: 1, page_size: 20 }), { status: 200, headers: { "content-type": "application/json" } });
    }));
    await openList(scope, "/properties?district=chilonzor&status=active");
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("district=chilonzor");
    expect(calls[0]).toContain("status=active");
  });

  it("reads filters from the query string", async () => {
    const scope = fork({ values: [[$tokens, { access: "a", refresh: "r" }]] });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [], total: 0, page: 1, page_size: 20 }), { status: 200, headers: { "content-type": "application/json" } })));
    await openList(scope, "/properties?district=chilonzor,yunusobod&rooms=2&price_min=300&status=active&sort=price_asc&page=2");
    expect(scope.getState($query)).toEqual({ deal: "rent", district: ["chilonzor", "yunusobod"], rooms: [2], price_min: 300, price_max: undefined, status: ["active"], source: undefined, owner_only: false, removed: false, q: undefined, sort: "price_asc", page: 2, page_size: 20 });
  });

  it("writes filter changes back to the URL and resets the page", async () => {
    const scope = fork({ values: [[$tokens, { access: "a", refresh: "r" }]] });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [], total: 0, page: 1, page_size: 20 }), { status: 200, headers: { "content-type": "application/json" } })));
    const history = await openList(scope, "/properties?page=3");
    await allSettled(districtToggled, { scope, params: "sergeli" });
    await allSettled(roomsToggled, { scope, params: "4" });
    expect(history.location.search).toContain("district=sergeli");
    expect(history.location.search).toContain("rooms=4");
    expect(history.location.search).not.toContain("page=3");
    expect(scope.getState($query).rooms).toEqual([4, 5, 6, 7, 8]);
    await allSettled(pageChanged, { scope, params: 2 });
    expect(history.location.search).toContain("page=2");
    await allSettled(filtersCleared, { scope });
    expect(history.location.search).toBe("");
    expect(scope.getState(routes.properties.$isOpened)).toBe(true);
  });

  it("leaves one history entry for a burst of typing, not one per keystroke", async () => {
    const scope = fork({ values: [[$tokens, { access: "a", refresh: "r" }]] });
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (req: Request) => {
      if (req.url.includes("/api/v1/properties")) calls.push(req.url);
      return new Response(JSON.stringify({ items: [], total: 0, page: 1, page_size: 20 }), { status: 200, headers: { "content-type": "application/json" } });
    }));
    const history = await openList(scope);
    const indexBefore = history.index;
    calls.length = 0; // opening the bare list fetched once already; count what the typing costs
    const type = scopeBind(searchChanged, { scope });
    type("c");
    type("ch");
    type("chi");
    await allSettled(searchChanged, { scope, params: "chil" });
    expect(history.index).toBe(indexBefore + 1);
    expect(history.location.search).toBe("?q=chil");
    // and the API is asked once, for the settled term
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("q=chil");
  });

  it("derives the page count from the total the API reports", async () => {
    const scope = fork();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [], total: 45, page: 1, page_size: 20 }), { status: 200, headers: { "content-type": "application/json" } })));
    expect(scope.getState($pageCount)).toBe(1);
    await allSettled(fetchPropertiesFx, { scope, params: { district: [], rooms: [], status: [], owner_only: false, removed: false, sort: "last_seen", page: 1, page_size: 20 } });
    expect(scope.getState($pageCount)).toBe(3);
  });

  it("clears the filter stores when the list route closes, so revisiting the bare list is not filtered by stale state", async () => {
    const scope = fork({ values: [[$tokens, { access: "a", refresh: "r" }]] });
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (req: Request) => {
      if (req.url.includes("/api/v1/properties")) calls.push(req.url);
      return new Response(JSON.stringify({ items: [], total: 0, page: 1, page_size: 20 }), { status: 200, headers: { "content-type": "application/json" } });
    }));
    const history = await openList(scope, "/properties?district=chilonzor");
    expect(scope.getState($district)).toBe("chilonzor");
    await allSettled(routes.property.navigate, { scope, params: { params: { id: "p1" }, query: {} } });
    calls.length = 0; // count only what the re-open costs
    await allSettled(routes.properties.navigate, { scope, params: { params: {}, query: {} } });
    expect(scope.getState($district)).toBe("");
    expect(history.location.search).toBe("");
    expect(calls).toHaveLength(1);
    expect(calls[0]).not.toContain("district");
  });

  it("restores the filter stores from the URL when the back button returns to a filtered list", async () => {
    const scope = fork({ values: [[$tokens, { access: "a", refresh: "r" }]] });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [], total: 0, page: 1, page_size: 20 }), { status: 200, headers: { "content-type": "application/json" } })));
    await openList(scope, "/properties?district=chilonzor&rooms=2");
    await allSettled(routes.property.navigate, { scope, params: { params: { id: "p1" }, query: {} } });
    expect(scope.getState($district)).toBe(""); // reset when the list closed
    await allSettled(controls.back, { scope });
    expect(scope.getState($district)).toBe("chilonzor");
    expect(scope.getState($rooms)).toBe("2");
  });

  it("sanitises malformed URL input before it reaches the API", async () => {
    const scope = fork({ values: [[$tokens, { access: "a", refresh: "r" }]] });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [], total: 0, page: 1, page_size: 20 }), { status: 200, headers: { "content-type": "application/json" } })));
    await openList(scope, "/properties?rooms=abc,2&page=0&price_min=-5&price_max=300.5");
    const query = scope.getState($query);
    expect(query.rooms).toEqual([2]);
    expect(query.page).toBe(1);
    expect(query.price_min).toBeUndefined();
    expect(query.price_max).toBe(300);
  });

  it("toasts a translated error when the list request fails", async () => {
    const scope = fork({ values: [[$tokens, { access: "a", refresh: "r" }]] });
    vi.mocked(toast.error).mockClear();
    vi.stubGlobal("fetch", vi.fn(async () =>
      new Response(JSON.stringify({ title: "Server Error", status: 500, detail: "boom", code: "internal_error", type: "about:blank" }), { status: 500, headers: { "content-type": "application/problem+json" } }),
    ));
    await openList(scope);
    expect(toast.error).toHaveBeenCalledWith(i18n.t("errors.internal_error"));
  });

  it("does not fetch for an anonymous visitor before the auth guard redirects", async () => {
    const scope = fork({ values: [[$tokens, null]] });
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (req: Request) => {
      if (req.url.includes("/api/v1/properties")) calls.push(req.url);
      return new Response(JSON.stringify({ items: [], total: 0, page: 1, page_size: 20 }), { status: 200, headers: { "content-type": "application/json" } });
    }));
    const history = createMemoryHistory({ initialEntries: ["/properties"] });
    await allSettled(router.setHistory, { scope, params: history });
    await allSettled(sessionRestored, { scope, params: null });
    expect(calls).toHaveLength(0);
  });

  it("maps advanced filters into $query, but $advancedCount counts only the dialog's own fields", async () => {
    const scope = fork({ values: [[$tokens, { access: "a", refresh: "r" }]] });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [], total: 0, page: 1, page_size: 20 }), { status: 200, headers: { "content-type": "application/json" } })));
    await openList(scope);
    await allSettled(areaChanged, { scope, params: { min: "40", max: "" } });
    await allSettled(buildingTypeToggled, { scope, params: "brick" });
    await allSettled(postedWithinChanged, { scope, params: "7d" });
    const query = scope.getState($query);
    expect(query.area_min).toBe(40);
    expect(query.area_max).toBeUndefined();
    expect(query.building_type).toEqual(["brick"]);
    expect(query.posted_within).toBe("7d");
    // buildingType reaches $query like any filter, but it lives in the rail now (not the "More
    // filters" dialog) — only areaMin and postedWithin are the dialog's own, so the count is 2
    expect(scope.getState($advancedCount)).toBe(2);
  });

  it("resets only the dialog's own advanced filters on advancedReset, leaving district/search and the rail's promoted filters intact", async () => {
    const scope = fork({ values: [[$tokens, { access: "a", refresh: "r" }]] });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [], total: 0, page: 1, page_size: 20 }), { status: 200, headers: { "content-type": "application/json" } })));
    await openList(scope);
    await allSettled(districtToggled, { scope, params: "chilonzor" });
    await allSettled(searchChanged, { scope, params: "chil" });
    await allSettled(areaChanged, { scope, params: { min: "40", max: "80" } });
    await allSettled(floorChanged, { scope, params: { min: "2", max: "9" } });
    await allSettled(notFirstFloorToggled, { scope });
    await allSettled(notTopFloorToggled, { scope });
    await allSettled(buildingTypeToggled, { scope, params: "brick" });
    await allSettled(furnishedChanged, { scope, params: "1" });
    await allSettled(renovationToggled, { scope, params: "euro" });
    await allSettled(postedWithinChanged, { scope, params: "7d" });
    await allSettled(hasPhotosToggled, { scope });
    // only the dialog's own 7 fields count toward the badge — buildingType/notFirstFloor/
    // notTopFloor/hasPhotos are set too but, living in the rail now, don't inflate it
    expect(scope.getState($advancedCount)).toBe(7);
    await allSettled(advancedReset, { scope });
    expect(scope.getState($advancedCount)).toBe(0);
    const query = scope.getState($query);
    expect(query.area_min).toBeUndefined();
    expect(query.floor_min).toBeUndefined();
    expect(query.furnished).toBeUndefined();
    expect(query.renovation).toBeUndefined();
    expect(query.posted_within).toBeUndefined();
    expect(scope.getState($district)).toBe("chilonzor");
    expect(scope.getState($q)).toBe("chil");
    // the rail's promoted filters are not the dialog's to reset — advancedReset must not
    // silently clear them out from under the always-visible rail
    expect(query.building_type).toEqual(["brick"]);
    expect(query.not_first_floor).toBe(true);
    expect(query.not_top_floor).toBe(true);
    expect(query.has_photos).toBe(true);
  });

  it("returns to page 1 on advancedReset too, like every other filter change", async () => {
    const scope = fork({ values: [[$tokens, { access: "a", refresh: "r" }]] });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [], total: 0, page: 1, page_size: 20 }), { status: 200, headers: { "content-type": "application/json" } })));
    await openList(scope);
    await allSettled(pageChanged, { scope, params: 3 });
    expect(scope.getState($page)).toBe("3");
    await allSettled(advancedReset, { scope });
    expect(scope.getState($page)).toBe("");
  });
});

describe("map view", () => {
  beforeAll(() => i18nReady);

  it("defaults $view to list and serializes a switch to map into the URL", async () => {
    const scope = fork({ values: [[$tokens, { access: "a", refresh: "r" }]] });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [], total: 0, page: 1, page_size: 20 }), { status: 200, headers: { "content-type": "application/json" } })));
    const history = await openList(scope);
    expect(scope.getState($view)).toBe("list");
    // the default is never written into the address bar, same as every other filter's default
    expect(history.location.search).toBe("");
    await allSettled(viewChanged, { scope, params: "map" });
    expect(scope.getState($view)).toBe("map");
    expect(history.location.search).toContain("view=map");
  });

  it("fetches pins only in map view, on route-open and on filter-settle", async () => {
    const pinCalls: unknown[] = [];
    const scope = fork({
      values: [[$tokens, { access: "a", refresh: "r" }]],
      handlers: [[fetchPinsFx, async (q: unknown) => { pinCalls.push(q); return []; }]],
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [], total: 0, page: 1, page_size: 20 }), { status: 200, headers: { "content-type": "application/json" } })));
    await openList(scope); // still list view — no pins fetch on open
    expect(pinCalls).toHaveLength(0);
    await allSettled(viewChanged, { scope, params: "map" });
    expect(pinCalls).toHaveLength(1); // switching to map fetches once
    await allSettled(districtToggled, { scope, params: "chilonzor" });
    expect(pinCalls).toHaveLength(2); // filters settling while in map view fetches again
    await allSettled(viewChanged, { scope, params: "list" });
    await allSettled(roomsToggled, { scope, params: "2" });
    expect(pinCalls).toHaveLength(2); // back in list view — settling filters must not fetch pins
  });

  it("sets $hoveredId on hovered", async () => {
    const scope = fork();
    await allSettled(hovered, { scope, params: "p1" });
    expect(scope.getState($hoveredId)).toBe("p1");
  });

  it("feeds the search-area bounding box into $query only once both are set", async () => {
    const scope = fork({ values: [[$tokens, { access: "a", refresh: "r" }]] });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [], total: 0, page: 1, page_size: 20 }), { status: 200, headers: { "content-type": "application/json" } })));
    await openList(scope);
    await allSettled(boundsChanged, { scope, params: { minLat: 41, minLon: 69, maxLat: 42, maxLon: 70 } });
    expect(scope.getState($query).min_lat).toBeUndefined(); // "search this area" still off
    await allSettled(searchAreaToggled, { scope });
    const query = scope.getState($query);
    expect(query.min_lat).toBe(41);
    expect(query.min_lon).toBe(69);
    expect(query.max_lat).toBe(42);
    expect(query.max_lon).toBe(70);
  });

  it("returns to page 1 when search-area is toggled, like every other filter change", async () => {
    const scope = fork({ values: [[$tokens, { access: "a", refresh: "r" }]] });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [], total: 0, page: 1, page_size: 20 }), { status: 200, headers: { "content-type": "application/json" } })));
    await openList(scope);
    await allSettled(pageChanged, { scope, params: 3 });
    expect(scope.getState($page)).toBe("3");
    await allSettled(searchAreaToggled, { scope });
    expect(scope.getState($page)).toBe("");
  });

  it("resets the page on a bbox pan only once search-area is on — panning with it off must not touch the page", async () => {
    const scope = fork({ values: [[$tokens, { access: "a", refresh: "r" }]] });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [], total: 0, page: 1, page_size: 20 }), { status: 200, headers: { "content-type": "application/json" } })));
    await openList(scope);

    // "search this area" is off (the default): `moveend` fires on every pan regardless, but it
    // must not reset a page the bbox is not even filtering on
    await allSettled(pageChanged, { scope, params: 3 });
    await allSettled(boundsChanged, { scope, params: { minLat: 1, minLon: 2, maxLat: 3, maxLon: 4 } });
    expect(scope.getState($page)).toBe("3");

    // once "search this area" is on, the bbox is part of the effective query, so panning again
    // must reset the page like any other filter change
    await allSettled(searchAreaToggled, { scope });
    await allSettled(pageChanged, { scope, params: 3 });
    await allSettled(boundsChanged, { scope, params: { minLat: 5, minLon: 6, maxLat: 7, maxLon: 8 } });
    expect(scope.getState($page)).toBe("");
  });

  it("clears the search-area bbox when filters are cleared, so a stale viewport cannot silently reapply", async () => {
    const scope = fork({ values: [[$tokens, { access: "a", refresh: "r" }]] });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [], total: 0, page: 1, page_size: 20 }), { status: 200, headers: { "content-type": "application/json" } })));
    await openList(scope);
    await allSettled(searchAreaToggled, { scope });
    await allSettled(boundsChanged, { scope, params: { minLat: 1, minLon: 2, maxLat: 3, maxLon: 4 } });
    expect(scope.getState($searchArea)).toBe("1");
    expect(scope.getState($bounds)).toEqual({ minLat: 1, minLon: 2, maxLat: 3, maxLon: 4 });

    await allSettled(filtersCleared, { scope });
    expect(scope.getState($searchArea)).toBe("");
    expect(scope.getState($bounds)).toBeNull();
  });
});

describe("$activeFilterCount", () => {
  it("counts every filter that is set — a price range once, the dialog's own filters included", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [], total: 0, page: 1, page_size: 20 }), { status: 200, headers: { "content-type": "application/json" } })));
    const scope = fork();
    expect(scope.getState($activeFilterCount)).toBe(0);
    await allSettled(districtToggled, { scope, params: "chilonzor" });
    await allSettled(roomsToggled, { scope, params: "2" });
    await allSettled(priceChanged, { scope, params: { min: "300", max: "800" } });
    await allSettled(ownerOnlyToggled, { scope });
    await allSettled(areaChanged, { scope, params: { min: "40", max: "" } });
    expect(scope.getState($activeFilterCount)).toBe(5);
  });
});

describe("deal and type", () => {
  beforeAll(() => i18nReady);
  const ok = () => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [], total: 0, page: 1, page_size: 20, segments: [] }), { status: 200, headers: { "content-type": "application/json" } })));
  const scopeWithToken = () => fork({ values: [[$tokens, { access: "a", refresh: "r" }]] });

  it("defaults to rent with every type and keeps the URL bare", async () => {
    const scope = scopeWithToken();
    ok();
    const history = await openList(scope);
    expect(scope.getState($query)).toMatchObject({ deal: "rent", property_type: undefined });
    expect(history.location.search).toBe("");
  });

  it("reads deal, type, land and kinds from the URL", async () => {
    const scope = scopeWithToken();
    ok();
    await openList(scope, "/properties?deal=sale&type=house&land_min=4,5&land_max=8&subtype=cottage,dacha");
    expect(scope.getState($query)).toMatchObject({ deal: "sale", property_type: "house", land_min: 4.5, land_max: 8, subtype: ["cottage", "dacha"] });
  });

  it("writes the segment to the URL and goes back to page 1", async () => {
    const scope = scopeWithToken();
    ok();
    const history = await openList(scope, "/properties?page=3");
    await allSettled(dealChanged, { scope, params: "sale" });
    await allSettled(typeChanged, { scope, params: "commercial" });
    expect(history.location.search).toContain("deal=sale");
    expect(history.location.search).toContain("type=commercial");
    expect(history.location.search).not.toContain("page=3");
  });

  it("switching type clears the filters the new type does not have", async () => {
    const scope = scopeWithToken();
    ok();
    await openList(scope, "/properties?type=house&land_min=4&subtype=cottage&rooms=3");
    await allSettled(typeChanged, { scope, params: "commercial" });
    expect(scope.getState($query)).toMatchObject({ property_type: "commercial", land_min: undefined, subtype: undefined, rooms: [] });
    await allSettled(notFirstFloorToggled, { scope });
    await allSettled(typeChanged, { scope, params: "house" });
    expect(scope.getState($query).not_first_floor).toBeUndefined();
  });

  it("switching deal clears only the price range", async () => {
    const scope = scopeWithToken();
    ok();
    await openList(scope, "/properties?price_min=300&price_max=900&district=chilonzor");
    await allSettled(dealChanged, { scope, params: "sale" });
    expect(scope.getState($query)).toMatchObject({ deal: "sale", price_min: undefined, price_max: undefined, district: ["chilonzor"] });
  });

  it("counts a land range as one active filter and the kinds as one", async () => {
    const scope = scopeWithToken();
    ok();
    await openList(scope, "/properties?type=house&land_min=4&land_max=8&subtype=cottage,dacha");
    expect(scope.getState($activeFilterCount)).toBe(2);
  });
});
