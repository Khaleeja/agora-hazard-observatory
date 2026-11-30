import { combineGvpDate, veiToSeverity } from "../util/gvpDate";

describe("combineGvpDate", () => {
  it("combines a fully-known year/month/day (1-based month) into the right UTC instant", () => {
    const ms = combineGvpDate(2026, 6, 14);
    const d = new Date(ms);
    expect(d.getUTCFullYear()).toBe(2026);
    expect(d.getUTCMonth()).toBe(5); // June, 0-indexed
    expect(d.getUTCDate()).toBe(14);
  });

  it("falls back to Jan 1 when month and day are both 0 (unknown)", () => {
    const d = new Date(combineGvpDate(1558, 0, 0));
    expect(d.getUTCFullYear()).toBe(1558);
    expect(d.getUTCMonth()).toBe(0);
    expect(d.getUTCDate()).toBe(1);
  });

  it("falls back to day 1 when only the day is unknown", () => {
    const d = new Date(combineGvpDate(2010, 7, 0));
    expect(d.getUTCFullYear()).toBe(2010);
    expect(d.getUTCMonth()).toBe(6); // July
    expect(d.getUTCDate()).toBe(1);
  });

  it("handles a negative (BCE) year as a literal year, not relative to 1900", () => {
    const d = new Date(combineGvpDate(-6300, 0, 0));
    expect(d.getUTCFullYear()).toBe(-6300);
  });

  // JS Date.UTC adds 1900 to any year in [0, 99] — GVP's historical layer
  // has real entries in that exact range (e.g. Vesuvius, 79 CE), so this
  // must NOT silently become 1979.
  it("handles a year in [0, 99] literally instead of applying Date's +1900 quirk", () => {
    const d = new Date(combineGvpDate(79, 8, 24));
    expect(d.getUTCFullYear()).toBe(79);
    expect(d.getUTCMonth()).toBe(7); // August
    expect(d.getUTCDate()).toBe(24);
  });

  it("handles year 0 itself correctly", () => {
    const d = new Date(combineGvpDate(0, 1, 1));
    expect(d.getUTCFullYear()).toBe(0);
  });

  it("handles year 99 (upper edge of the quirk range) correctly", () => {
    const d = new Date(combineGvpDate(99, 12, 31));
    expect(d.getUTCFullYear()).toBe(99);
    expect(d.getUTCMonth()).toBe(11);
    expect(d.getUTCDate()).toBe(31);
  });

  it("is unaffected for a year just outside the quirk range (100)", () => {
    const d = new Date(combineGvpDate(100, 1, 1));
    expect(d.getUTCFullYear()).toBe(100);
  });
});

describe("veiToSeverity", () => {
  it("is Low when VEI is null (no assessment)", () => {
    expect(veiToSeverity(null)).toBe("Low");
  });

  it("is Low when VEI is undefined", () => {
    expect(veiToSeverity(undefined)).toBe("Low");
  });

  it("is Low for VEI 0 and 1", () => {
    expect(veiToSeverity(0)).toBe("Low");
    expect(veiToSeverity(1)).toBe("Low");
  });

  it("is Medium for VEI 2 and 3", () => {
    expect(veiToSeverity(2)).toBe("Medium");
    expect(veiToSeverity(3)).toBe("Medium");
  });

  it("is High for VEI 4 and above", () => {
    expect(veiToSeverity(4)).toBe("High");
    expect(veiToSeverity(8)).toBe("High");
  });
});
