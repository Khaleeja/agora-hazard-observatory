import { GVPStrategy } from "../strategies/GVPStrategy";
import { GVPConfig } from "../configs/GVPConfig";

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

const emptyCollection = { type: "FeatureCollection", totalFeatures: 0, features: [] };

describe("GVPStrategy.fetch", () => {
  let strategy: GVPStrategy;
  let fetchSpy: jest.SpiedFunction<typeof fetch>;

  beforeEach(() => {
    strategy = new GVPStrategy();
    fetchSpy = jest.spyOn(global, "fetch");
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  it("on a full reconstruction (from = getTimeOrigin()), fetches both the recent and the historical layer", async () => {
    fetchSpy
      .mockResolvedValueOnce(makeJsonResponse(emptyCollection))
      .mockResolvedValueOnce(makeJsonResponse(emptyCollection));

    await strategy.fetch(strategy.getTimeOrigin(), Date.now());

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    const urls = fetchSpy.mock.calls.map((c) => c[0]!.toString());
    expect(urls.some((u) => u.includes(encodeURIComponent(GVPConfig.RecentLayer)))).toBe(true);
    expect(urls.some((u) => u.includes(encodeURIComponent(GVPConfig.HistoricalLayer)))).toBe(true);
  });

  it("restricts the historical-layer request to pre-1960, confirmed-or-uncertain eruptions", async () => {
    fetchSpy
      .mockResolvedValueOnce(makeJsonResponse(emptyCollection))
      .mockResolvedValueOnce(makeJsonResponse(emptyCollection));

    await strategy.fetch(strategy.getTimeOrigin(), Date.now());

    const historicalUrl = fetchSpy.mock.calls
      .map((c) => c[0]!.toString())
      .find((u) => u.includes(encodeURIComponent(GVPConfig.HistoricalLayer)))!;
    const cql = decodeURIComponent(new URL(historicalUrl).searchParams.get("CQL_FILTER")!);
    expect(cql).toContain(`StartDateYear < ${GVPConfig.HistoricalCutoffYear}`);
    expect(cql).toContain("Confirmed Eruption");
    expect(cql).toContain("Uncertain Eruption");
  });

  it("on any incremental (non-origin) call, fetches only the small recent layer", async () => {
    fetchSpy.mockResolvedValueOnce(makeJsonResponse(emptyCollection));

    await strategy.fetch(strategy.getTimeOrigin() + 1000, Date.now());

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0][0]!.toString()).toContain(
      encodeURIComponent(GVPConfig.RecentLayer),
    );
  });

  it("fails fast on a non-OK HTTP status", async () => {
    fetchSpy.mockResolvedValueOnce(
      makeJsonResponse({ error: "boom" }, { ok: false, status: 500 }),
    );

    await expect(
      strategy.fetch(strategy.getTimeOrigin() + 1000, Date.now()),
    ).rejects.toThrow(/GVP API Error/);
  });
});

describe("GVPStrategy.getNextBatchEnd", () => {
  it("returns 'to' directly — a single bulk read covers the whole range", () => {
    const strategy = new GVPStrategy();
    expect(strategy.getNextBatchEnd(0, 12345)).toBe(12345);
  });
});

describe("GVPStrategy metadata", () => {
  const strategy = new GVPStrategy();

  it("reports 'volcano' as its event type", () => {
    expect(strategy.getEventType()).toBe("volcano");
  });

  it("reports no per-request delay", () => {
    expect(strategy.getDelay()).toBe(0);
  });

  it("getRefreshRate is GVPConfig.DefaultRefreshRateMinutes converted to ms", () => {
    expect(strategy.getRefreshRate()).toBe(GVPConfig.DefaultRefreshRateMinutes * 60_000);
  });

  it("includes the volcano-specific projection fields", () => {
    expect(strategy.getProjectionFields()).toEqual(
      expect.arrayContaining(["startTimestamp", "location", "vei", "ongoing", "volcanoNumber"]),
    );
  });
});

describe("GVPStrategy.buildQueryFragment", () => {
  const strategy = new GVPStrategy();

  it("with no time bounds, is just an eventType match", () => {
    const filter = strategy.buildQueryFragment({ orderby: -1 });
    expect(filter).toEqual({ "properties.eventType": { $in: ["volcano"] } });
  });

  it("with a time bound, ORs an ongoing:true match with the overlap clause", () => {
    const filter = strategy.buildQueryFragment({ from: 100, to: 200, orderby: -1 }) as Record<
      string,
      unknown
    >;
    expect(filter["properties.eventType"]).toEqual({ $in: ["volcano"] });
    expect(filter.$or).toEqual([
      { "properties.ongoing": true },
      {
        "properties.timestamp": { $gte: 100 },
        "properties.startTimestamp": { $lte: 200 },
      },
    ]);
  });
});
