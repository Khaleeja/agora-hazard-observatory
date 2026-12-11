import { GDACSWildfireStrategy, sanitizeGeometry } from "../strategies/GDACSWildfireStrategy";
import { GDACSConfig } from "../configs/GDACSConfig";
import { GeoJSONGeometry } from "../types/GeoJSONGeometry";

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
    // _throttle enforces the minimum gap between requests — real, wanted
    // in production, but would make every test here wait for real
    // wall-clock time. Covered on its own by the concurrent-throttling
    // describe block below instead.
    jest.spyOn(strategy as unknown as { _throttle: () => Promise<void> }, "_throttle").mockResolvedValue(undefined);
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  it("filters out non-WF events", async () => {
    fetchSpy.mockResolvedValueOnce(
      makeJsonResponse({ type: "FeatureCollection", features: [wfEvent(), eqEvent()] }),
    );

    const result = await strategy.fetch(0, Date.now());

    expect(result).toHaveLength(1);
    expect(result[0].properties.eventType).toBe("wildfire");
  });

  it("only calls the event-list endpoint — never the per-event polygon endpoint", async () => {
    // Resolving a real perimeter for every event during ingestion would mean
    // one extra request per wildfire for a historical backfill of thousands
    // of events — see GDACSEnrichmentService instead.
    fetchSpy.mockResolvedValueOnce(
      makeJsonResponse({ type: "FeatureCollection", features: [wfEvent(), wfEvent({ eventid: 2 })] }),
    );

    await strategy.fetch(0, Date.now());

    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("uses the event-list's own centroid Point as the geometry", async () => {
    fetchSpy.mockResolvedValueOnce(makeJsonResponse({ type: "FeatureCollection", features: [wfEvent()] }));

    const result = await strategy.fetch(0, Date.now());
    expect(result[0].geometry).toEqual({ type: "Point", coordinates: [136.3595, -20.4945] });
  });

  it("fails fast on a non-OK HTTP status from the event-list call", async () => {
    fetchSpy.mockResolvedValueOnce(makeJsonResponse({ error: "boom" }, { ok: false, status: 500 }));

    await expect(strategy.fetch(0, Date.now())).rejects.toThrow(/GDACS API Error/);
  });

  it("uses the real 'eventlist' query parameter, not the incorrect 'eventtypes'", async () => {
    // Confirmed against GDACS's own OpenAPI spec (swagger/v1/swagger.json,
    // 2026-12-11): "eventtypes" isn't a real parameter on this endpoint and
    // was likely silently ignored, returning every hazard type per window.
    fetchSpy.mockResolvedValueOnce(makeJsonResponse({ type: "FeatureCollection", features: [wfEvent()] }));

    await strategy.fetch(0, Date.now());

    const requestedUrl = new URL(fetchSpy.mock.calls[0][0] as string | URL);
    expect(requestedUrl.searchParams.get("eventlist")).toBe("WF");
    expect(requestedUrl.searchParams.has("eventtypes")).toBe(false);
  });
});

describe("GDACSWildfireStrategy.resolvePerimeter", () => {
  let strategy: GDACSWildfireStrategy;
  let fetchSpy: jest.SpiedFunction<typeof fetch>;

  beforeEach(() => {
    strategy = new GDACSWildfireStrategy();
    fetchSpy = jest.spyOn(global, "fetch");
    jest.spyOn(strategy as unknown as { _throttle: () => Promise<void> }, "_throttle").mockResolvedValue(undefined);
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  it("falls back to the centroid Point when GWIS hasn't delineated a perimeter yet", async () => {
    fetchSpy.mockResolvedValueOnce(makeJsonResponse(centroidOnlyPolygonResponse));

    const geometry = await strategy.resolvePerimeter(1034291, 6);
    expect(geometry.type).toBe("Point");
  });

  it("uses the real MultiPolygon perimeter when GWIS has one", async () => {
    fetchSpy.mockResolvedValueOnce(makeJsonResponse(realPerimeterPolygonResponse));

    const geometry = await strategy.resolvePerimeter(1034291, 6);
    expect(geometry.type).toBe("MultiPolygon");
  });

  it("falls back to the centroid Point when the only perimeter found is entirely degenerate", async () => {
    // Confirmed live (2026-12-11): GWIS can return a Polygon whose sole
    // "ring" is one point repeated — unusable, not just a hole to strip.
    const degenerateResponse = {
      type: "FeatureCollection",
      features: [
        { type: "Feature", geometry: { type: "Point", coordinates: [136.3595, -20.4945] } },
        { type: "Feature", geometry: { type: "Polygon", coordinates: [[[1, 1], [1, 1], [1, 1], [1, 1]]] } },
      ],
    };
    fetchSpy.mockResolvedValueOnce(makeJsonResponse(degenerateResponse));

    const geometry = await strategy.resolvePerimeter(1034291, 6);
    expect(geometry).toEqual({ type: "Point", coordinates: [136.3595, -20.4945] });
  });

  it("strips a degenerate hole but keeps the real exterior ring", async () => {
    const withDegenerateHole = {
      type: "FeatureCollection",
      features: [
        { type: "Feature", geometry: { type: "Point", coordinates: [136.3595, -20.4945] } },
        {
          type: "Feature",
          geometry: {
            type: "Polygon",
            coordinates: [
              [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], // real exterior
              [[5, 5], [5, 5], [5, 5], [5, 5]], // degenerate hole: one point repeated
            ],
          },
        },
      ],
    };
    fetchSpy.mockResolvedValueOnce(makeJsonResponse(withDegenerateHole));

    const geometry = await strategy.resolvePerimeter(1034291, 6);
    expect(geometry).toEqual({
      type: "Polygon",
      coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]],
    });
  });
});

describe("sanitizeGeometry", () => {
  it("passes a Point through unchanged", () => {
    const point = { type: "Point" as const, coordinates: [1, 2] as [number, number] };
    expect(sanitizeGeometry(point)).toEqual(point);
  });

  it("drops a degenerate ring (fewer than 3 distinct points) from a Polygon", () => {
    const geometry: GeoJSONGeometry = {
      type: "Polygon",
      coordinates: [
        [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]],
        [[3, 3], [3, 3], [3, 3], [3, 3]],
      ],
    };
    expect(sanitizeGeometry(geometry)).toEqual({
      type: "Polygon",
      coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]],
    });
  });

  it("returns null for a Polygon whose only ring is degenerate", () => {
    const geometry: GeoJSONGeometry = {
      type: "Polygon",
      coordinates: [[[1, 1], [1, 1], [1, 1], [1, 1]]],
    };
    expect(sanitizeGeometry(geometry)).toBeNull();
  });

  it("drops a whole degenerate polygon from a MultiPolygon but keeps the valid ones", () => {
    const geometry: GeoJSONGeometry = {
      type: "MultiPolygon",
      coordinates: [
        [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]],
        [[[9, 9], [9, 9], [9, 9], [9, 9]]],
      ],
    };
    expect(sanitizeGeometry(geometry)).toEqual({
      type: "MultiPolygon",
      coordinates: [[[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]]],
    });
  });

  it("returns null for a MultiPolygon where every polygon is degenerate", () => {
    const geometry: GeoJSONGeometry = {
      type: "MultiPolygon",
      coordinates: [[[[1, 1], [1, 1], [1, 1], [1, 1]]]],
    };
    expect(sanitizeGeometry(geometry)).toBeNull();
  });
});

describe("GDACSWildfireStrategy concurrent throttling", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("serializes two concurrent requests instead of letting them both pass the 60s check at once", async () => {
    // Regression guard: ingestion (fetch) and GDACSEnrichmentService call
    // _request() on the same shared instance from independent async chains
    // — without the queue in _throttle, both could read the same stale
    // _lastRequestAt and fire within ms of each other.
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-12-10T13:00:00Z"));

    const strategy = new GDACSWildfireStrategy();
    const throttle = (strategy as unknown as { _throttle: () => Promise<void> })._throttle.bind(strategy);

    const calledAt: number[] = [];
    const call = async () => {
      await throttle();
      calledAt.push(Date.now());
    };

    const p1 = call();
    const p2 = call();

    await jest.advanceTimersByTimeAsync(GDACSConfig.MinRequestIntervalMs * 2);
    await Promise.all([p1, p2]);

    expect(calledAt).toHaveLength(2);
    expect(calledAt[1] - calledAt[0]).toBeGreaterThanOrEqual(GDACSConfig.MinRequestIntervalMs);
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

  it("reports 0 as its inter-batch delay — pacing lives inside _request() instead", () => {
    expect(strategy.getDelay()).toBe(0);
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
