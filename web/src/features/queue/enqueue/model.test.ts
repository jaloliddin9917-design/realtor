import { allSettled, fork } from "effector";
import { $page, type PropertyPage, type PropertyRow } from "@/entities/property";
import { fetchQueueFx, removed } from "@/entities/queue";
import { $selected, addClicked, addSelectedClicked, selectionCleared, selectionToggled } from "./model";

const base: PropertyRow = { id: "a", status: "active", district: "chilonzor", rooms: 2, floor: 3, total_floors: 9, area_sqm: 54, price_usd_min_minor: 45000, source_removed: false, needs_recheck: false, queued_at: null, property_type: "apartment", deal_type: "rent", land_area_sotix: null, subtypes: [], market: null, first_seen_at: "2026-11-01T09:00:00Z", last_seen_at: "2026-11-28T10:00:00Z", listing_count: 1, source_kinds: ["olx"], probable_owner: null, photo_url: null, last_status_event: null, latitude: null, longitude: null, location_radius_m: null, location_label: null, building_type: null, is_furnished: null, renovation: null, year_built: null };
const QUEUED_EARLIER = "2026-11-20T08:00:00Z";
const page = (): PropertyPage => ({
  items: [base, { ...base, id: "b", queued_at: QUEUED_EARLIER }, { ...base, id: "c" }],
  page: 1, page_size: 24, segments: [], total: 3,
});
const queuedOf = (scope: ReturnType<typeof fork>) => Object.fromEntries(scope.getState($page)!.items.map((r) => [r.id, r.queued_at]));
// a removal reloads the open queue board; nothing to show for it here
const quietBoard: [typeof fetchQueueFx, () => Promise<{ items: never[]; counts: { today: 0; retry: 0; all: 0 } }>] = [fetchQueueFx, async () => ({ items: [], counts: { today: 0, retry: 0, all: 0 } })];

/** Stands in for the API: POST /queue/items answers `added`, DELETE answers 204. */
function serve(added: string[]) {
  const calls: { method: string; url: string; body: unknown }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (req: Request) => {
    calls.push({ method: req.method, url: req.url, body: req.method === "POST" ? await req.json() : null });
    return req.method === "DELETE"
      ? new Response(null, { status: 204 })
      : new Response(JSON.stringify({ added }), { status: 200, headers: { "content-type": "application/json" } });
  }));
  return calls;
}

describe("putting properties in the call queue", () => {
  it("ticks a property in and out of the selection", async () => {
    const scope = fork();
    await allSettled(selectionToggled, { scope, params: "a" });
    await allSettled(selectionToggled, { scope, params: "c" });
    expect(scope.getState($selected)).toEqual(["a", "c"]);
    await allSettled(selectionToggled, { scope, params: "a" });
    expect(scope.getState($selected)).toEqual(["c"]);
    await allSettled(selectionCleared, { scope });
    expect(scope.getState($selected)).toEqual([]);
  });

  it("queues the ticked ones, marks only what the server added, and clears the ticks", async () => {
    const calls = serve(["a"]); // "b" was already queued, so the server leaves it be
    const scope = fork({ values: [[$page, page()], [$selected, ["a", "b"]]] });
    await allSettled(addSelectedClicked, { scope });
    expect(calls).toEqual([{ method: "POST", url: expect.stringMatching(/\/api\/v1\/queue\/items$/), body: { property_ids: ["a", "b"] } }]);
    const queued = queuedOf(scope);
    expect(queued.a).not.toBeNull();
    expect(queued.b).toBe(QUEUED_EARLIER); // keeps its place in the queue
    expect(queued.c).toBeNull();
    expect(scope.getState($selected)).toEqual([]);
  });

  it("sends nothing while nothing is ticked", async () => {
    const calls = serve([]);
    await allSettled(addSelectedClicked, { scope: fork() });
    expect(calls).toEqual([]);
  });

  it("queues one property from its page", async () => {
    const calls = serve(["c"]);
    const scope = fork({ values: [[$page, page()]] });
    await allSettled(addClicked, { scope, params: "c" });
    expect(calls[0]?.body).toEqual({ property_ids: ["c"] });
    expect(queuedOf(scope).c).not.toBeNull();
  });

  it("clears the mark when a property is taken out of the queue", async () => {
    const calls = serve([]);
    const scope = fork({ values: [[$page, page()]], handlers: [quietBoard] });
    await allSettled(removed, { scope, params: "b" });
    expect(calls).toEqual([{ method: "DELETE", url: expect.stringMatching(/\/api\/v1\/queue\/items\/b$/), body: null }]);
    expect(queuedOf(scope).b).toBeNull();
  });
});
