import { GDACSWildfireAdapter, GDACSWildfireInput } from "../adapters/GDACSWildfireAdapter";
import { GDACSEventProperties } from "../types/GDACSResponse";

function eventProperties(
  overrides: Partial<GDACSEventProperties> = {},
): GDACSEventProperties {
  return {
    eventtype: "WF",
    eventid: 1034291,
    episodeid: 6,
    name: "Forest fires in Australia",
    alertlevel: "Green",
    fromdate: "2026-12-07T00:00:00",
    todate: "2026-12-09T00:00:00",
    country: "Australia",
    iso3: "AUS",
    source: "GWIS",
    severitydata: { severity: 12660, severitytext: "Green impact for forestfire in 12660 ha", severityunit: "ha" },
    url: {
      geometry: "https://www.gdacs.org/gdacsapi/api/polygons/getgeometry?eventtype=WF&eventid=1034291&episodeid=6",
      report: "https://www.gdacs.org/report.aspx?eventid=1034291&episodeid=6&eventtype=WF",
      details: "https://www.gdacs.org/gdacsapi/api/events/geteventdata?eventtype=WF&eventid=1034291",
    },
    ...overrides,
  };
}

function input(overrides: Partial<GDACSWildfireInput> = {}): GDACSWildfireInput {
  return {
    properties: eventProperties(),
    geometry: { type: "Point", coordinates: [136.3595, -20.4945] },
    ...overrides,
  };
}

describe("GDACSWildfireAdapter.toGeoJSON", () => {
  const adapter = new GDACSWildfireAdapter();

  it("converts an event to a Feature with id = eventid, source = GDACS, eventType = wildfire", () => {
    const result = adapter.toGeoJSON([input()]);
    expect(result).toHaveLength(1);
    expect(result[0].properties.id).toBe("1034291");
    expect(result[0].properties.source).toBe("GDACS");
    expect(result[0].properties.eventType).toBe("wildfire");
    expect(result[0].properties.location).toBe("Australia");
    expect(result[0].properties.burntAreaHectares).toBe(12660);
    expect(result[0].properties.country).toBe("Australia");
  });

  it("passes through whatever geometry it was given (centroid Point or real perimeter)", () => {
    const polygonInput = input({
      geometry: { type: "MultiPolygon", coordinates: [[[[1, 1], [2, 2], [3, 1], [1, 1]]]] },
    });
    const result = adapter.toGeoJSON([polygonInput]);
    expect(result[0].geometry.type).toBe("MultiPolygon");
  });

  it.each([
    ["Green", "Low"],
    ["Orange", "Medium"],
    ["Red", "High"],
  ] as const)("maps alertlevel %s to severity %s", (alertlevel, severity) => {
    const result = adapter.toGeoJSON([input({ properties: eventProperties({ alertlevel }) })]);
    expect(result[0].properties.severity).toBe(severity);
  });

  it("parses fromdate/todate as UTC despite the missing 'Z' suffix", () => {
    const result = adapter.toGeoJSON([input()]);
    expect(result[0].properties.startTimestamp).toBe(Date.UTC(2026, 11, 7));
    expect(result[0].properties.timestamp).toBe(Date.UTC(2026, 11, 9));
  });
});
