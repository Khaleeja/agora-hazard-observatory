import { IngestionStatusService } from "../services/IngestionStatusService";

describe("IngestionStatusService", () => {
  it("has no status for a type until something is recorded", () => {
    const status = new IngestionStatusService();
    expect(status.getAll()).toEqual({});
  });

  it("setLoading marks a type as loading", () => {
    const status = new IngestionStatusService();
    status.setLoading("earthquake");
    expect(status.getAll().earthquake).toMatchObject({ state: "loading" });
  });

  it("setReady marks a type as ready, stamps lastUpdated, and stores the count", () => {
    const status = new IngestionStatusService();
    status.setReady("earthquake", 4242);
    const entry = status.getAll().earthquake;
    expect(entry.state).toBe("ready");
    expect(typeof entry.lastUpdated).toBe("number");
    expect(entry.count).toBe(4242);
  });

  it("setFailed records the error message", () => {
    const status = new IngestionStatusService();
    status.setFailed("cyclone", new Error("network blip"));
    expect(status.getAll().cyclone).toMatchObject({
      state: "failed",
      error: "network blip",
    });
  });

  it("setFailed stringifies a non-Error thrown value", () => {
    const status = new IngestionStatusService();
    status.setFailed("cyclone", "plain string failure");
    expect(status.getAll().cyclone.error).toBe("plain string failure");
  });

  it("keeps the last successful lastUpdated and count after a later failure", () => {
    const status = new IngestionStatusService();
    status.setReady("cyclone", 100);
    const readyTime = status.getAll().cyclone.lastUpdated;

    status.setFailed("cyclone", new Error("down"));
    const entry = status.getAll().cyclone;
    expect(entry.lastUpdated).toBe(readyTime);
    expect(entry.count).toBe(100);
  });

  it("setLoading after a failure keeps the previous lastUpdated and count, not the failure", () => {
    const status = new IngestionStatusService();
    status.setReady("cyclone", 100);
    const readyTime = status.getAll().cyclone.lastUpdated;
    status.setFailed("cyclone", new Error("down"));

    status.setLoading("cyclone");
    const entry = status.getAll().cyclone;
    expect(entry.state).toBe("loading");
    expect(entry.lastUpdated).toBe(readyTime);
    expect(entry.count).toBe(100);
  });

  it("a later setReady replaces the previous count, not just lastUpdated", () => {
    const status = new IngestionStatusService();
    status.setReady("earthquake", 100);
    status.setReady("earthquake", 150);
    expect(status.getAll().earthquake.count).toBe(150);
  });

  it("tracks multiple types independently", () => {
    const status = new IngestionStatusService();
    status.setReady("earthquake", 1);
    status.setFailed("cyclone", new Error("down"));

    const all = status.getAll();
    expect(all.earthquake.state).toBe("ready");
    expect(all.cyclone.state).toBe("failed");
  });
});
