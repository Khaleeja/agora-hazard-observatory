import { IEventWriteRepository } from "../repositories/IEventWriteRepository";
import { IngestionService } from "../services/IngestionService";
import { IEventIngestionStrategy } from "../strategies/IEventIngestionStrategy";
import { GeoJSONFeature } from "../types/GeoJSONFeature";

jest.mock("../logger/logger", () => ({
  createModuleLogger: () => ({
    info: jest.fn(),
    warn: jest.fn(),
    verbose: jest.fn(),
  }),
  serializeError: (error: unknown) => error,
}));

const makeStrategy = (
  fetch: jest.Mock,
  overrides: Partial<IEventIngestionStrategy> = {},
): IEventIngestionStrategy => ({
  fetch,
  getNextBatchEnd: jest.fn((cursor: number, to: number) => to),
  getDelay: jest.fn().mockReturnValue(0),
  getName: jest.fn().mockReturnValue("Test Strategy"),
  getTimeOrigin: jest.fn().mockReturnValue(0),
  getRefreshRate: jest.fn().mockReturnValue(1440),
  getEventType: jest.fn().mockReturnValue("test"),
  ...overrides,
});

const makeRepo = (
  insertBatchEvents: jest.Mock = jest.fn().mockResolvedValue(0),
): IEventWriteRepository => ({ insertBatchEvents });

describe("IngestionService.collectNewData retry behavior", () => {
  it("does not retry a batch that succeeds on the first attempt", async () => {
    const features: GeoJSONFeature[] = [];
    const fetch = jest.fn().mockResolvedValue(features);
    const strategy = makeStrategy(fetch);
    const repo = makeRepo(jest.fn().mockResolvedValue(0));
    const service = new IngestionService(repo);

    await service.collectNewData(strategy, 0, 1000);

    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("retries a failing batch and succeeds once it recovers within the attempt budget", async () => {
    const features: GeoJSONFeature[] = [];
    const fetch = jest
      .fn()
      .mockRejectedValueOnce(new Error("timeout"))
      .mockResolvedValueOnce(features);
    const strategy = makeStrategy(fetch);
    const insertBatchEvents = jest.fn().mockResolvedValue(0);
    const service = new IngestionService(makeRepo(insertBatchEvents));

    await service.collectNewData(strategy, 0, 1000);

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(insertBatchEvents).toHaveBeenCalledTimes(1);
  });

  it("gives up and skips the batch after exhausting all attempts", async () => {
    const fetch = jest.fn().mockRejectedValue(new Error("timeout"));
    const strategy = makeStrategy(fetch);
    const insertBatchEvents = jest.fn().mockResolvedValue(0);
    const service = new IngestionService(makeRepo(insertBatchEvents));

    await service.collectNewData(strategy, 0, 1000);

    expect(fetch).toHaveBeenCalledTimes(3);
    expect(insertBatchEvents).not.toHaveBeenCalled();
  });

  it("moves on to the next batch after one is permanently skipped", async () => {
    const features: GeoJSONFeature[] = [];
    const getNextBatchEnd = jest.fn((cursor: number) =>
      cursor === 0 ? 500 : 1000,
    );
    const fetch = jest.fn();
    const strategy = makeStrategy(fetch, { getNextBatchEnd });
    fetch
      .mockRejectedValueOnce(new Error("timeout"))
      .mockRejectedValueOnce(new Error("timeout"))
      .mockRejectedValueOnce(new Error("timeout"))
      .mockResolvedValueOnce(features);
    const insertBatchEvents = jest.fn().mockResolvedValue(0);
    const service = new IngestionService(makeRepo(insertBatchEvents));

    await service.collectNewData(strategy, 0, 1000);

    expect(fetch).toHaveBeenCalledTimes(4);
    expect(insertBatchEvents).toHaveBeenCalledTimes(1);
  });
});
