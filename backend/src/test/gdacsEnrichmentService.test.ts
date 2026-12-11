import { GDACSEnrichmentService } from "../services/GDACSEnrichmentService";
import { GDACSWildfireStrategy } from "../strategies/GDACSWildfireStrategy";
import { IEventReadRepository } from "../repositories/IEventReadRepository";
import { IEventWriteRepository } from "../repositories/IEventWriteRepository";
import { GeoJSONFeature } from "../types/GeoJSONFeature";

const makeFeature = (overrides: Partial<GeoJSONFeature["properties"]> = {}): GeoJSONFeature => ({
  type: "Feature",
  geometry: { type: "Point", coordinates: [1, 2] },
  properties: {
    id: "1034291",
    title: "Forest fires in Australia",
    eventType: "wildfire",
    source: "GDACS",
    severity: "Low",
    timestamp: 1000,
    location: "Australia",
    episodeId: 6,
    ...overrides,
  },
});

function makeRepo(
  overrides: Partial<IEventReadRepository & IEventWriteRepository> = {},
): IEventReadRepository & IEventWriteRepository {
  return {
    isEmpty: jest.fn(),
    findById: jest.fn(),
    count: jest.fn(),
    countByType: jest.fn(),
    getLastEvent: jest.fn(),
    getLastEventTime: jest.fn(),
    getDailyEvents: jest.fn(),
    getSearchEvents: jest.fn(),
    findOldestUnresolvedPerimeter: jest.fn().mockResolvedValue(null),
    insertBatchEvents: jest.fn().mockResolvedValue(1),
    ...overrides,
  } as IEventReadRepository & IEventWriteRepository;
}

describe("GDACSEnrichmentService", () => {
  it("does nothing when there's no Point-only wildfire waiting", async () => {
    const repo = makeRepo();
    const strategy = { resolvePerimeter: jest.fn() } as unknown as GDACSWildfireStrategy;
    const service = new GDACSEnrichmentService(strategy, repo);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (service as any)._enrichOne();

    expect(strategy.resolvePerimeter).not.toHaveBeenCalled();
    expect(repo.insertBatchEvents).not.toHaveBeenCalled();
  });

  it("resolves the candidate's real perimeter and writes it back, stamping polygonCheckedAt", async () => {
    const candidate = makeFeature();
    const repo = makeRepo({
      findOldestUnresolvedPerimeter: jest.fn().mockResolvedValue(candidate),
    });
    const resolved = { type: "MultiPolygon" as const, coordinates: [[[[1, 1], [2, 2], [3, 1], [1, 1]]]] };
    const strategy = { resolvePerimeter: jest.fn().mockResolvedValue(resolved) } as unknown as GDACSWildfireStrategy;
    const service = new GDACSEnrichmentService(strategy, repo);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (service as any)._enrichOne();

    expect(strategy.resolvePerimeter).toHaveBeenCalledWith(1034291, 6);
    expect(repo.insertBatchEvents).toHaveBeenCalledTimes(1);
    const [type, features] = (repo.insertBatchEvents as jest.Mock).mock.calls[0];
    expect(type).toBe("wildfire");
    expect(features[0].geometry).toEqual(resolved);
    expect(features[0].properties.polygonCheckedAt).toBeGreaterThan(0);
    expect(features[0].properties.id).toBe("1034291"); // everything else about the candidate survives
  });

  it("keeps the existing (Point) geometry but still stamps polygonCheckedAt when resolution fails", async () => {
    const candidate = makeFeature();
    const repo = makeRepo({
      findOldestUnresolvedPerimeter: jest.fn().mockResolvedValue(candidate),
    });
    const strategy = {
      resolvePerimeter: jest.fn().mockRejectedValue(new Error("network error")),
    } as unknown as GDACSWildfireStrategy;
    const service = new GDACSEnrichmentService(strategy, repo);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (service as any)._enrichOne();

    const [, features] = (repo.insertBatchEvents as jest.Mock).mock.calls[0];
    expect(features[0].geometry).toEqual(candidate.geometry);
    expect(features[0].properties.polygonCheckedAt).toBeGreaterThan(0);
  });

  it("falls back to the existing geometry and still stamps polygonCheckedAt when the DB rejects the resolved geometry", async () => {
    // Confirmed live (2026-12-11): GWIS can delineate a perimeter whose ring
    // MongoDB's 2dsphere index rejects (e.g. self-intersecting). Without
    // this fallback, the write itself fails and polygonCheckedAt never
    // advances, so this exact candidate gets retried forever.
    const candidate = makeFeature();
    const insertBatchEvents = jest
      .fn()
      .mockRejectedValueOnce(new Error("Can't extract geo keys"))
      .mockResolvedValueOnce(1);
    const repo = makeRepo({
      findOldestUnresolvedPerimeter: jest.fn().mockResolvedValue(candidate),
      insertBatchEvents,
    });
    const resolved = { type: "Polygon" as const, coordinates: [[[1, 1], [2, 2], [3, 1], [1, 1]]] };
    const strategy = { resolvePerimeter: jest.fn().mockResolvedValue(resolved) } as unknown as GDACSWildfireStrategy;
    const service = new GDACSEnrichmentService(strategy, repo);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (service as any)._enrichOne();

    expect(insertBatchEvents).toHaveBeenCalledTimes(2);
    const [, retryFeatures] = insertBatchEvents.mock.calls[1];
    expect(retryFeatures[0].geometry).toEqual(candidate.geometry);
    expect(retryFeatures[0].properties.polygonCheckedAt).toBeGreaterThan(0);
  });

  it("stamps polygonCheckedAt without calling resolvePerimeter when episodeId is missing", async () => {
    const candidate = makeFeature({ episodeId: undefined });
    const repo = makeRepo({
      findOldestUnresolvedPerimeter: jest.fn().mockResolvedValue(candidate),
    });
    const strategy = { resolvePerimeter: jest.fn() } as unknown as GDACSWildfireStrategy;
    const service = new GDACSEnrichmentService(strategy, repo);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (service as any)._enrichOne();

    expect(strategy.resolvePerimeter).not.toHaveBeenCalled();
    expect(repo.insertBatchEvents).toHaveBeenCalledTimes(1);
    const [, features] = (repo.insertBatchEvents as jest.Mock).mock.calls[0];
    expect(features[0].properties.polygonCheckedAt).toBeGreaterThan(0);
  });
});
