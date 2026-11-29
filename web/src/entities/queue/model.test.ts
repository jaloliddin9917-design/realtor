import { allSettled, fork } from "effector";
import { $counts, $items, dealFilterChanged, fetchMoreFx, fetchQueueFx, moreRequested, released, releaseFx, scopeChanged, take, takeFx, typeFilterChanged } from "./model";
import type { QueueItem, QueuePage, QueueQuery } from "./api";

const base: QueueItem = {
  id: "x", propertyId: "x", district: "chilonzor", subArea: "Qatortol", rooms: 2, floor: 3, totalFloors: 9,
  areaSqm: 54, priceUsd: 450, availability: { status: "unknown", at: new Date().toISOString() },
  owner: { phone: "", classification: "unknown" }, lastActivity: { text: "", at: new Date().toISOString() },
  state: { kind: "new" }, source: "olx",
  propertyType: "apartment", dealType: "rent", subtypes: [], landAreaSotix: null, market: null, photoUrl: null, sourceUrl: null,
};
const item = (over: Partial<QueueItem>): QueueItem => ({ ...base, ...over });
const page = (items: QueueItem[]): QueuePage => ({ items, counts: { today: items.length, retry: 0, all: items.length } });
const BOARD: QueueQuery = { scope: "today", deal: "all", type: "all", offset: 0 };

describe("queue model", () => {
  it("fetchQueueFx replaces $items and $counts from the API", async () => {
    const scope = fork({ handlers: [[fetchQueueFx, async () => page([item({ id: "a" }), item({ id: "b" })])]] });
    await allSettled(fetchQueueFx, { scope, params: BOARD });
    expect(scope.getState($items).map((i) => i.id)).toEqual(["a", "b"]);
    expect(scope.getState($counts)).toEqual({ today: 2, retry: 0, all: 2 });
  });

  it("a tab or segment change reloads the first page of that board", async () => {
    const asked: QueueQuery[] = [];
    const scope = fork({ handlers: [[fetchQueueFx, async (q: QueueQuery) => { asked.push(q); return page([]); }]] });
    await allSettled(scopeChanged, { scope, params: "retry" });
    await allSettled(dealFilterChanged, { scope, params: "sale" });
    await allSettled(typeFilterChanged, { scope, params: "house" });
    expect(asked.at(-1)).toEqual({ scope: "retry", deal: "sale", type: "house", offset: 0 });
  });

  it("moreRequested appends the next page without repeating an item", async () => {
    const asked: QueueQuery[] = [];
    const scope = fork({
      values: [[$items, [item({ id: "a" }), item({ id: "b" })]]],
      handlers: [[fetchMoreFx, async (q: QueueQuery) => { asked.push(q); return page([item({ id: "b" }), item({ id: "c" })]); }]],
    });
    await allSettled(moreRequested, { scope });
    expect(asked).toEqual([{ ...BOARD, offset: 2 }]);
    expect(scope.getState($items).map((i) => i.id)).toEqual(["a", "b", "c"]);
  });

  it("take claims the item via takeFx and swaps it into $items as mine", async () => {
    const scope = fork({
      values: [[$items, [item({ id: "x1", state: { kind: "new" } })]]],
      handlers: [[takeFx, async (id: string) => item({ id, state: { kind: "mine", until: new Date(Date.now() + 4 * 3600_000).toISOString() } })]],
    });
    await allSettled(take, { scope, params: "x1" });
    expect(scope.getState($items).find((i) => i.id === "x1")!.state.kind).toBe("mine");
  });

  it("released calls releaseFx for that item", async () => {
    let seen: string | null = null;
    const scope = fork({
      handlers: [
        [releaseFx, async (id: string) => { seen = id; }],
        [fetchQueueFx, async () => page([])],
      ],
    });
    await allSettled(released, { scope, params: "x9" });
    expect(seen).toBe("x9");
  });
});
