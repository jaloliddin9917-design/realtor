import { allSettled, fork } from "effector";
import { createMemoryHistory } from "history";
import type { PropertyDetail } from "@/entities/property";
import { router } from "@/shared/router";
import { $callDetail, callClosed, callOpened, fetchCallDetailFx } from "./model";

const detailFor = (id: string) => ({ id, listings: [] }) as unknown as PropertyDetail;

async function openCall(id: string, answer: (id: string) => Promise<PropertyDetail>) {
  const scope = fork({ handlers: [[fetchCallDetailFx, answer]] });
  await allSettled(router.setHistory, { scope, params: createMemoryHistory({ initialEntries: [`/queue/${id}`] }) });
  return scope;
}

describe("the call screen's property", () => {
  it("loads the property behind the open call by its id", async () => {
    const asked: string[] = [];
    const scope = await openCall("p1", async (id) => { asked.push(id); return detailFor(id); });
    await allSettled(callOpened, { scope, params: "p1" });
    expect(asked).toEqual(["p1"]);
    expect(scope.getState($callDetail)?.id).toBe("p1");
    await allSettled(callClosed, { scope });
    expect(scope.getState($callDetail)).toBeNull();
  });

  it("drops a late answer for a property the agent already left", async () => {
    const scope = await openCall("p1", async (id) => detailFor(id));
    await allSettled(callOpened, { scope, params: "p2" }); // answered for p2 while the URL says p1
    expect(scope.getState($callDetail)).toBeNull();
  });
});
