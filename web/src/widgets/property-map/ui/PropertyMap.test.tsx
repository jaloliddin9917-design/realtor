import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { allSettled, fork } from "effector";
import { Provider } from "effector-react";
import { createMemoryHistory } from "history";
import { beforeEach, expect, test, vi } from "vitest";
import type { Mock } from "vitest";
import { $pins, type Pin } from "@/entities/property";
import { $bounds, $searchArea, hovered } from "@/features/property/filters";
import { i18nReady } from "@/shared/i18n";
import { router, routes } from "@/shared/router";

// OpenLayers renders to a real <canvas>, which jsdom can't paint — mock it so no real map is
// constructed. Trimmed copy of the mock in shared/ui/map/MapView.test.tsx (cluster mode only —
// PropertyMap never passes `singleMarker`), kept local since that file exports none of it. Every
// ol/* submodule MapView.tsx imports still needs a stub here too, even ones this file's own
// scenarios never exercise (e.g. `ol/geom/Circle`), since those imports run unconditionally.
type Handler = (arg?: unknown) => void;
interface MockFeature {
  setId: Mock;
  getId: Mock;
  getGeometry: Mock;
  setGeometry: Mock;
  get: Mock;
  set: Mock;
}

let handlers: Record<string, Handler> = {};
let features: MockFeature[] = [];

const getSize = vi.fn(() => [800, 600]);
const calculateExtent = vi.fn(() => [2, 1, 4, 3]);
const fit = vi.fn();
const changed = vi.fn();
const forEachFeatureAtPixel = vi.fn();
const mockView = { calculateExtent, fit, setCenter: vi.fn(), setZoom: vi.fn(), getZoom: vi.fn(() => 12) };

const clear = vi.fn(() => { features = []; });
const addFeature = vi.fn((f: MockFeature) => { features.push(f); });
const addFeatures = vi.fn((fs: MockFeature[]) => { features.push(...fs); });
const removeFeature = vi.fn((f: MockFeature) => { features = features.filter((x) => x !== f); });
const getFeatureById = vi.fn((id: string) => features.find((f) => f.getId() === id) ?? null);
const getFeatures = vi.fn(() => features);

const on = vi.fn((type: string, cb: Handler) => {
  handlers[type] = cb;
});

const addOverlay = vi.fn();
const getOverlayById = vi.fn();

vi.mock("ol/Map", () => ({
  default: vi.fn(function MockMap() {
    handlers = {};
    return { on, forEachFeatureAtPixel, getSize, getView: () => mockView, updateSize: vi.fn(), setTarget: vi.fn(), addOverlay, getOverlayById };
  }),
}));
vi.mock("ol/View", () => ({ default: vi.fn(function MockView(opts: unknown) { return opts; }) }));
vi.mock("ol/layer/Tile", () => ({ default: vi.fn(function MockTileLayer() { return {}; }) }));
vi.mock("ol/source/OSM", () => ({ default: vi.fn(function MockOSM() { return { on: vi.fn() }; }) }));
vi.mock("ol/layer/Vector", () => ({ default: vi.fn(function MockVectorLayer() { return { changed }; }) }));
vi.mock("ol/source/Vector", () => ({
  default: vi.fn(function MockVectorSource() {
    features = [];
    return { clear, addFeature, addFeatures, removeFeature, getFeatureById, getFeatures };
  }),
}));
vi.mock("ol/source/Cluster", () => ({ default: vi.fn(function MockCluster(opts: unknown) { return opts; }) }));
vi.mock("ol/Feature", () => ({
  default: vi.fn(function MockFeatureCtor(opts?: { geometry?: unknown }) {
    let id: string | number | undefined;
    let geometry = opts?.geometry;
    const props: Record<string, unknown> = {};
    const feature: MockFeature = {
      setId: vi.fn((v: string | number | undefined) => { id = v; }),
      getId: vi.fn(() => id),
      getGeometry: vi.fn(() => geometry),
      setGeometry: vi.fn((g: unknown) => { geometry = g; }),
      get: vi.fn((key: string) => props[key]),
      set: vi.fn((key: string, value: unknown) => { props[key] = value; }),
    };
    return feature;
  }),
}));
vi.mock("ol/geom/Point", () => ({
  default: vi.fn(function MockPoint(coordinates: [number, number]) {
    let c = coordinates;
    return { getCoordinates: () => c, setCoordinates: (next: [number, number]) => { c = next; } };
  }),
}));
vi.mock("ol/geom/Circle", () => ({
  default: vi.fn(function MockCircleGeom(center: [number, number], radius: number) {
    return { getCenter: () => center, getRadius: () => radius, setCenterAndRadius: vi.fn() };
  }),
}));
vi.mock("ol/proj", () => ({
  fromLonLat: vi.fn((c: [number, number]) => c),
  toLonLat: vi.fn((c: [number, number]) => c),
}));
vi.mock("ol/style", () => ({
  Style: vi.fn(() => ({})),
  Fill: vi.fn(() => ({})),
  Stroke: vi.fn(() => ({})),
  Circle: vi.fn(() => ({})),
  Text: vi.fn(() => ({})),
  Icon: vi.fn(() => ({})),
}));
vi.mock("ol/control/defaults", () => ({ defaults: vi.fn(() => []) }));
vi.mock("ol/Overlay", () => ({ default: vi.fn(function MockOverlay() { return { setPosition: vi.fn() }; }) }));

function getHandler(key: string): Handler {
  const handler = handlers[key];
  if (!handler) throw new Error(`no "${key}" handler recorded; got: ${Object.keys(handlers).join(", ") || "(none)"}`);
  return handler;
}

/** Waits for the lazily-imported MapView to mount its (mocked) OpenLayers map. */
async function waitForMap() {
  const { default: OlMap } = await import("ol/Map");
  await waitFor(() => expect(OlMap).toHaveBeenCalled());
}

const PIN_A: Pin = {
  id: "p1", latitude: 41.3, longitude: 69.2, price_usd_min_minor: 45000, rooms: 2, status: "active", source_removed: false,
  district: "chilonzor", area_sqm: 54, floor: 3, total_floors: 9, photo_url: "https://example.com/photo.jpg", location_label: null, property_type: "apartment", deal_type: "rent", land_area_sotix: null, subtypes: [], market: null,
};
const PIN_B: Pin = {
  id: "p2", latitude: 41.31, longitude: 69.21, price_usd_min_minor: 80000, rooms: 3, status: "new", source_removed: false,
  district: null, area_sqm: null, floor: null, total_floors: null, photo_url: null, location_label: "Yunusobod tumani", property_type: "apartment", deal_type: "rent", land_area_sotix: null, subtypes: [], market: null,
};

async function mount(pins: Pin[] = [PIN_A, PIN_B]) {
  const { PropertyMap } = await import("./PropertyMap");
  const scope = fork({ values: [[$pins, pins]] });
  await allSettled(router.setHistory, { scope, params: createMemoryHistory({ initialEntries: ["/properties"] }) });
  render(<Provider value={scope}><PropertyMap /></Provider>);
  return scope;
}

beforeAll(() => i18nReady);
beforeEach(() => {
  vi.clearAllMocks();
});

test("renders the pins as map points once the lazily-loaded map mounts", async () => {
  await mount();
  await waitForMap();

  expect(getFeatures().map((f) => f.getId())).toEqual(["p1", "p2"]);
  expect(getFeatures().map((f) => f.get("label"))).toEqual(["$450", "$800"]);
});

test("clicking a pin opens its popup, and its Open button navigates to that property", async () => {
  const scope = await mount();
  await waitForMap();

  // OL's `Cluster` source wraps every point in a cluster feature, even a lone one — a "cluster"
  // of exactly one underlying feature is how an unclustered pin actually renders/hit-tests. The
  // outer (cluster) feature's own geometry is what positions the popup overlay.
  const innerFeature = { getId: () => "p1" };
  const clusterFeature = {
    get: (key: string) => (key === "features" ? [innerFeature] : undefined),
    getGeometry: () => ({ getCoordinates: () => [0, 0] }),
  };
  forEachFeatureAtPixel.mockImplementation((_pixel: unknown, cb: (f: unknown) => unknown) => cb(clusterFeature));

  act(() => { getHandler("click")({ pixel: [10, 10] }); });

  // the click opens a popup — it does not navigate straight away
  expect(scope.getState(routes.property.$isOpened)).toBe(false);
  expect(document.querySelector('img[src="https://example.com/photo.jpg"]')).toBeInTheDocument();
  expect(screen.getByText("$450")).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Ochish" }));

  await waitFor(() => expect(scope.getState(routes.property.$isOpened)).toBe(true));
  expect(scope.getState(routes.property.$params)).toEqual({ id: "p1" });
});

test("clicking a cluster whose pins share one spot lists them, and picking one opens that pin's popup", async () => {
  // OLX often gives only a district's approximate spot, so apartments can share exact
  // coordinates — no zoom level splits them, so the cluster click must list them instead.
  const scope = await mount([PIN_A, { ...PIN_B, latitude: PIN_A.latitude, longitude: PIN_A.longitude }]);
  await waitForMap();

  const inner = ["p1", "p2"].map((id) => ({ getId: () => id, getGeometry: () => ({ getCoordinates: () => [69.2, 41.3] }) }));
  const clusterFeature = {
    get: (key: string) => (key === "features" ? inner : undefined),
    getGeometry: () => ({ getCoordinates: () => [69.2, 41.3] }),
  };
  forEachFeatureAtPixel.mockImplementation((_pixel: unknown, cb: (f: unknown) => unknown) => cb(clusterFeature));
  act(() => { getHandler("click")({ pixel: [10, 10] }); });

  expect(fit).not.toHaveBeenCalled();
  expect(screen.getByText("Bu nuqtada: 2 ta")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /\$450/ })).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: /\$800/ }));

  // the list gives way to that apartment's own popup, Open button included
  expect(screen.queryByText("Bu nuqtada: 2 ta")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Ochish" }));
  await waitFor(() => expect(scope.getState(routes.property.$params)).toEqual({ id: "p2" }));
});

test("the search-this-area switch toggles $searchArea", async () => {
  const scope = await mount();
  expect(scope.getState($searchArea)).toBe("");

  await userEvent.click(screen.getByRole("switch", { name: "Bu hududda qidirish" }));

  await waitFor(() => expect(scope.getState($searchArea)).toBe("1"));
});

test("panning the map feeds the new viewport into $bounds", async () => {
  const scope = await mount();
  await waitForMap();

  getHandler("moveend")();

  await waitFor(() => expect(scope.getState($bounds)).toEqual({ minLat: 1, minLon: 2, maxLat: 3, maxLon: 4 }));
});

test("forwards $hoveredId into the map so the matching pin glows", async () => {
  const scope = await mount();
  await waitForMap();
  // the mount-time hover-sync effect already calls `changed()` once (for the initial, unset
  // hoveredId) — clear that so the assertion below actually proves the *update* triggered it.
  changed.mockClear();

  // the hover store update re-renders PropertyMap outside of any user-event/RTL helper, so it
  // must be wrapped explicitly to keep React's act() warning quiet
  await act(async () => { await allSettled(hovered, { scope, params: "p1" }); });

  // OpenLayers has no MapLibre-style feature-state — re-styling on hover means forcing the
  // vector layer to re-run its style function, which is what makes the matching pin glow.
  await waitFor(() => expect(changed).toHaveBeenCalled());
});

test("shows the no-coordinates state once pins have loaded empty", async () => {
  await mount([]);
  expect(await screen.findByText("Koordinatalar yo'q")).toBeInTheDocument();
});

test("a sale pin's popup shows its total and price per m², not a monthly rent", async () => {
  await mount([{ ...PIN_A, deal_type: "sale", price_usd_min_minor: 6609500, area_sqm: 30 }]);
  await waitForMap();
  const innerFeature = { getId: () => "p1" };
  const clusterFeature = {
    get: (key: string) => (key === "features" ? [innerFeature] : undefined),
    getGeometry: () => ({ getCoordinates: () => [0, 0] }),
  };
  forEachFeatureAtPixel.mockImplementation((_pixel: unknown, cb: (f: unknown) => unknown) => cb(clusterFeature));
  act(() => { getHandler("click")({ pixel: [10, 10] }); });
  expect(screen.getByText("$66 095")).toBeInTheDocument();
  expect(screen.getByText("$2 203/m²")).toBeInTheDocument();
  expect(screen.queryByText("/ oy")).not.toBeInTheDocument();
});
