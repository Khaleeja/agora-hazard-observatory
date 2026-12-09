import { GDACSWildfireStrategy } from "../strategies/GDACSWildfireStrategy";
import { GDACSConfig } from "../configs/GDACSConfig";

function makeJsonResponse(
  body: unknown,
  opts: { ok?: boolean; status?: number } = {},
): Response {
  return {
    ok: opts.ok ?? true,
    status: opts.status ?? 200,
    headers: { get: () => "application/json" },
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

const wfEvent = (overrides: Record<string, unknown> = {}) => ({
  type: "Feature",
  geometry: { type: "Point", coordinates: [136.3595, -20.4945] },
  properties: {
    eventtype: "WF",
    eventid: 1034291,
    episodeid: 6,
    name: "Forest fires in Australia",
    alertlevel: "Green",
    fromdate: "2026-12-07T00:00:00",
    todate: "2026-12-09T00:00:00",
    country: "Australia",
    source: "GWIS",
    severitydata: { severity: 12660, severitytext: "", severityunit: "ha" },
    url: { geometry: "...", report: "...", details: "..." },
    ...overrides,
  },
});

const eqEvent = () => ({
  type: "Feature",
  geometry: { type: "Point", coordinates: [0, 0] },
  properties: { eventtype: "EQ", eventid: 1, episodeid: 1 },
});

const centroidOnlyPolygonResponse = {
  type: "FeatureCollection",
  features: [{ type: "Feature", geometry: { type: "Point", coordinates: [136.3595, -20.4945] } }],
};

const realPerimeterPolygonResponse = {
  type: "FeatureCollection",
  features: [
    { type: "Feature", geometry: { type: "Point", coordinates: [-1.0329, 44.8463] } },
    { type: "Feature", geometry: { type: "MultiPolygon", coordinates: [[[[1, 1], [2, 2], [3, 1], [1, 1]]]] } },
  ],
};

describe("GDACSWildfireStrategy.fetch", () => {
  let strategy: GDACSWildfireStrategy;
  let fetchSpy: jest.SpiedFunction<typeof fetch>;

  beforeEach(() => {
    strategy = new GDACSWildfireStrategy();
    fetchSpy = jest.spyOn(global, "fetch");
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  it("filters out non-WF events before resolving their geometry", async () => {
    fetchSpy
      .mockResolvedValueOnce(makeJsonResponse({ type: "FeatureCollection", features: [wfEvent(), eqEvent()] }))
      .mockResolvedValueOnce(makeJsonResponse(centroidOnlyPolygonResponse));

    const result = await strategy.fetch(0, Date.now());

    expect(result).toHaveLength(1);
    expect(result[0].properties.eventType).toBe("wildfire");
    // one event-list call + exactly one polygon call (for the single WF event, not the EQ one)
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("falls back to the centroid Point when GWIS hasn't delineated a perimeter yet", async () => {
    fetchSpy
      .mockResolvedValueOnce(makeJsonResponse({ type: "FeatureCollection", features: [wfEvent()] }))
      .mockResolvedValueOnce(makeJsonResponse(centroidOnlyPolygonResponse));

    const result = await strategy.fetch(0, Date.now());
    expect(result[0].geometry.type).toBe("Point");
  });

  it("uses the real MultiPolygon perimeter when GWIS has one", async () => {
    fetchSpy
      .mockResolvedValueOnce(makeJsonResponse({ type: "FeatureCollection", features: [wfEvent()] }))
      .mockResolvedValueOnce(makeJsonResponse(realPerimeterPolygonResponse));

    const result = await strategy.fetch(0, Date.now());
    expect(result[0].geometry.type).toBe("MultiPolygon");
  });

  it("fails fast on a non-OK HTTP status from the event-list call", async () => {
    fetchSpy.mockResolvedValueOnce(makeJsonResponse({ error: "boom" }, { ok: false, status: 500 }));

    await expect(strategy.fetch(0, Date.now())).rejects.toThrow(/GDACS API Error/);
  });
});

describe("GDACSWildfireStrategy.getNextBatchEnd", () => {
  const strategy = new GDACSWildfireStrategy();

  it("splits into fixed BatchStep-sized windows (the event-list endpoint caps at ~100 results)", () => {
    const from = 0;
    expect(strategy.getNextBatchEnd(from, from + GDACSConfig.BatchStep * 10)).toBe(from + GDACSConfig.BatchStep);
  });

  it("clamps the last batch to 'to' instead of overshooting", () => {
    const from = 0;
    const to = GDACSConfig.BatchStep / 2;
    expect(strategy.getNextBatchEnd(from, to)).toBe(to);
  });
});

describe("GDACSWildfireStrategy metadata", () => {
  const strategy = new GDACSWildfireStrategy();

  it("reports 'wildfire' as its event type", () => {
    expect(strategy.getEventType()).toBe("wildfire");
  });

  it("reports GDACSConfig.RequestDelay as its per-request delay", () => {
    expect(strategy.getDelay()).toBe(GDACSConfig.RequestDelay);
  });

  it("getTimeOrigin matches GDACSConfig.TimeOrigin", () => {
    expect(strategy.getTimeOrigin()).toBe(GDACSConfig.TimeOrigin);
  });

  it("getRefreshRate is GDACSConfig.DefaultRefreshRateMinutes converted to ms", () => {
    expect(strategy.getRefreshRate()).toBe(GDACSConfig.DefaultRefreshRateMinutes * 60_000);
  });

  it("includes the wildfire-specific projection fields", () => {
    expect(strategy.getProjectionFields()).toEqual(
      expect.arrayContaining(["startTimestamp", "location", "burntAreaHectares", "country"]),
    );
  });
});

describe("GDACSWildfireStrategy.buildQueryFragment", () => {
  const strategy = new GDACSWildfireStrategy();

  it("with no time bounds, is just an eventType match", () => {
    const filter = strategy.buildQueryFragment({ orderby: -1 });
    expect(filter).toEqual({ "properties.eventType": { $in: ["wildfire"] } });
  });

  it("with a time bound, adds an overlap-style timestamp/startTimestamp filter", () => {
    const filter = strategy.buildQueryFragment({ from: 100, to: 200, orderby: -1 }) as Record<string, unknown>;
    expect(filter).toEqual({
      "properties.eventType": { $in: ["wildfire"] },
      "properties.timestamp": { $gte: 100 },
      "properties.startTimestamp": { $lte: 200 },
    });
  });
});
