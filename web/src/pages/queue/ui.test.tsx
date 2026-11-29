import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RouterProvider } from "atomic-router-react";
import { allSettled, fork } from "effector";
import { Provider } from "effector-react";
import { createMemoryHistory } from "history";
import { sessionRestored, type User } from "@/entities/session";
import { i18nReady } from "@/shared/i18n";
import { router } from "@/shared/router";
import { $counts, $items, fetchMoreFx, fetchQueueFx, MOCK_QUEUE, QUEUE_PAGE_SIZE, removeFx, type QueueItem, type QueuePage, type QueueQuery } from "@/entities/queue";
import { QueuePage as QueueScreen } from "./ui";

const agent: User = { id: "u1", phone: "+998900000001", name: "Aziz", role: "agent", locale: "uz" };

/** Stands in for GET /queue: the server filters, counts and pages; the page shows what it is sent. */
function serveQueue(all: QueueItem[], { scope, deal, type, offset }: QueueQuery): QueuePage {
  const segment = all.filter((i) => (deal === "all" || i.dealType === deal) && (type === "all" || i.propertyType === type));
  const retry = segment.filter((i) => i.state.kind === "retry");
  const today = segment.filter((i) => i.state.kind !== "retry");
  const board = scope === "retry" ? retry : scope === "today" ? today : segment;
  return { items: board.slice(offset, offset + QUEUE_PAGE_SIZE), counts: { today: today.length, retry: retry.length, all: segment.length } };
}

async function mount(all: QueueItem[] = MOCK_QUEUE) {
  const first = serveQueue(all, { scope: "today", deal: "all", type: "all", offset: 0 });
  const serve = async (query: QueueQuery) => serveQueue(all, query);
  // "Navbatdan olish" takes the item out of what the server serves from then on
  const remove = async (id: string) => { all.splice(all.findIndex((i) => i.id === id), 1); };
  const scope = fork({ values: [[$items, first.items], [$counts, first.counts]], handlers: [[fetchQueueFx, serve], [fetchMoreFx, serve], [removeFx, remove]] });
  await allSettled(sessionRestored, { scope, params: agent });
  await allSettled(router.setHistory, { scope, params: createMemoryHistory({ initialEntries: ["/queue"] }) });
  render(
    <Provider value={scope}>
      <RouterProvider router={router}>
        <QueueScreen />
      </RouterProvider>
    </Provider>,
  );
  return scope;
}

describe("QueuePage", () => {
  beforeAll(() => i18nReady);

  it("shows the queue heading, the signed-in agent, a card per state and the tab counts", async () => {
    await mount();
    expect(screen.getByRole("heading", { name: "Navbat" })).toBeInTheDocument(); // AppLayout's Topbar title (nav.queue)
    expect(screen.getByText("Navbatim")).toBeInTheDocument();
    // the date+agent line ("… · Aziz") — a plain /Aziz/ regex would also match the sidebar's
    // user badge and item 1046's unrelated activity note, both of which mention "Aziz" too
    expect(screen.getByText(/· Aziz$/)).toBeInTheDocument();

    // one card per non-retry state, using the screen spec's own worked examples — the default
    // "Bugun" tab excludes retry items (see the second test below for that state)
    expect(screen.getByText(/Chilonzor, Qatortol/)).toBeInTheDocument();
    expect(screen.getByText("$450")).toBeInTheDocument();
    expect(screen.getAllByText(/Siz olgansiz/)).toHaveLength(3); // three "mine" items seeded
    expect(screen.getByText(/Sergeli, 7-mavze/)).toBeInTheDocument();
    expect(screen.getByText(/Yunusobod, 4-kvartal/)).toBeInTheDocument();
    expect(screen.getByText(/Malika ishlamoqda/)).toBeInTheDocument();

    // 12 seeded items: 3 mine + 4 new + 2 locked = 9 "today"; 3 retry; 12 total
    expect(screen.getByRole("tab", { name: "Bugun · 9" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Qayta · 3" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Umumiy · 12" })).toBeInTheDocument();

    expect(screen.getAllByRole("button", { name: /Olish va qo'ng'iroq qilish/ })).toHaveLength(4); // four "new" items seeded
  });

  it("the Qayta tab filters the list down to the retry example only", async () => {
    await mount();
    await userEvent.click(screen.getByRole("tab", { name: "Qayta · 3" }));

    expect(await screen.findAllByRole("button", { name: /Qayta urinish/ })).toHaveLength(3);
    expect(screen.getByText(/Mirzo Ulug'bek, TTZ/)).toBeInTheDocument();
    // "Javob yo'q" appears both in a retry card's header and its note line, across three retry cards
    expect(screen.getAllByText(/Javob yo'q/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Siz olgansiz/)).not.toBeInTheDocument();
  });

  it("asks the server for the chosen segment and labels each card with it", async () => {
    const houseForSale: QueueItem = {
      ...MOCK_QUEUE[1]!, id: "2001", propertyId: "pr-2001", district: "bektemir", subArea: "Markaz",
      rooms: 6, floor: null, totalFloors: 1, areaSqm: null, priceUsd: 100143,
      propertyType: "house", dealType: "sale", subtypes: ["house"], landAreaSotix: 6, market: null,
    };
    await mount([...MOCK_QUEUE, houseForSale]);
    await userEvent.click(within(screen.getByRole("group", { name: "Bitim turi" })).getByRole("button", { name: "Sotuv" }));
    expect(await screen.findByText("Uy · Sotuv")).toBeInTheDocument();
    expect(screen.getByText("6-xonali hovli · 6 sotix · 1 qavatli")).toBeInTheDocument();
    expect(screen.getByText("$100 143")).toBeInTheDocument();
    expect(screen.queryByText("$450")).not.toBeInTheDocument(); // the rentals are gone
    expect(screen.queryByText("/ oy")).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Bugun · 1" })).toBeInTheDocument();
  });

  it("brings the next page on demand — the board is far bigger than one page", async () => {
    const many = Array.from({ length: QUEUE_PAGE_SIZE + 5 }, (_, n) => ({ ...MOCK_QUEUE[1]!, id: `n${n}`, propertyId: `n${n}` }));
    await mount(many);
    const takeButtons = () => screen.getAllByRole("button", { name: /Olish va qo'ng'iroq qilish/ });
    expect(takeButtons()).toHaveLength(QUEUE_PAGE_SIZE);
    await userEvent.click(screen.getByRole("button", { name: "Yana ko'rsatish" }));
    await waitFor(() => expect(takeButtons()).toHaveLength(QUEUE_PAGE_SIZE + 5));
    expect(screen.queryByRole("button", { name: "Yana ko'rsatish" })).not.toBeInTheDocument();
  });

  it("says a claimed sale is on sale, not vacant", async () => {
    await mount([{ ...MOCK_QUEUE[0]!, dealType: "sale" }]);
    expect(screen.getByText(/^Sotuvda · /)).toBeInTheDocument();
  });

  it("with nothing queued, says the queue is filled by hand and where from", async () => {
    await mount([]);
    expect(screen.getByText(/^Navbat bo'sh\./)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Obyektlarga o'tish" })).toHaveAttribute("href", "/properties");
  });

  it("takes a card out of the queue by hand, but not one another agent is working", async () => {
    const pool = [...MOCK_QUEUE];
    await mount(pool);
    const shown = pool.filter((i) => i.state.kind !== "retry"); // the Bugun board
    const removable = shown.filter((i) => i.state.kind !== "locked");
    const removeButtons = () => screen.getAllByRole("button", { name: "Navbatdan olish" });
    expect(removeButtons()).toHaveLength(removable.length);
    await userEvent.click(removeButtons()[0]!);
    await waitFor(() => expect(removeButtons()).toHaveLength(removable.length - 1));
  });

  it("shows a card's photo and place — no internal id, no dangling comma — and opens the property from them", async () => {
    const ad = "https://www.olx.uz/d/obyavlenie/kvartira-ID7.html";
    // a real item: the id is a UUID, the ad names no micro-district, the owner is only an OLX account
    const item = { ...MOCK_QUEUE[1]!, id: "01ec6095-f16e-4bba-9bd4-988dcbfbd1e5", propertyId: "01ec6095-f16e-4bba-9bd4-988dcbfbd1e5", district: "yakkasaroy", subArea: "", photoUrl: "/api/v1/photos/l7/0.jpg", sourceUrl: ad, owner: { phone: "", classification: "owner" as const } };
    await mount([item]);
    expect(screen.getByText("Yakkasaroy")).toBeInTheDocument();
    expect(screen.queryByText(/01ec6095/)).not.toBeInTheDocument();
    const open = screen.getByRole("link", { name: /Yakkasaroy/ });
    expect(open).toHaveAttribute("href", "/properties/01ec6095-f16e-4bba-9bd4-988dcbfbd1e5");
    expect(open.querySelector("img")).toHaveAttribute("src", "/api/v1/photos/l7/0.jpg");
    // no number to call: the ad, where the agent sees it
    expect(screen.getByRole("link", { name: "Manbada ochish" })).toHaveAttribute("href", ad);
  });

  it("joins the micro-district to the district when the ad names one", async () => {
    await mount([MOCK_QUEUE[0]!]);
    expect(screen.getByText("Chilonzor, Qatortol")).toBeInTheDocument();
  });
});
