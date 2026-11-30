import { GVPEruptions1960Adapter } from "../adapters/GVPEruptions1960Adapter";
import { GVPHoloceneAdapter } from "../adapters/GVPHoloceneAdapter";
import {
  GVPHistoricalEruptionProperties,
  GVPRecentEruptionProperties,
  GVPWfsFeature,
  GVPWfsFeatureCollection,
} from "../types/GVPWfsResponse";

function recentFeature(
  overrides: Partial<GVPRecentEruptionProperties> = {},
): GVPWfsFeature<GVPRecentEruptionProperties> {
  return {
    type: "Feature",
    geometry: { type: "Point", coordinates: [14.999, 37.748] },
    properties: {
      VolcanoNumber: 211060,
      VolcanoName: "Etna",
      ExplosivityIndexMax: 0,
      StartDateYear: 2026,
      StartDateMonth: 6,
      StartDateDay: 14,
      EndDateYear: 2026,
      EndDateMonth: 10,
      EndDateDay: 25,
      ContinuingEruption: "True",
      Activity_ID: 22659,
      ...overrides,
    },
  };
}

function historicalFeature(
  overrides: Partial<GVPHistoricalEruptionProperties> = {},
): GVPWfsFeature<GVPHistoricalEruptionProperties> {
  return {
    type: "Feature",
    geometry: { type: "Point", coordinates: [14.999, 37.748] },
    properties: {
      Volcano_Number: 211060,
      Volcano_Name: "Etna",
      Eruption_Number: 13484,
      Activity_Type: "Confirmed Eruption",
      ExplosivityIndexMax: null,
      StartDateYear: -6190,
      StartDateMonth: 0,
      StartDateDay: 0,
      EndDateYear: null,
      EndDateMonth: null,
      EndDateDay: null,
      ...overrides,
    },
  };
}

describe("GVPEruptions1960Adapter.toGeoJSON", () => {
  const adapter = new GVPEruptions1960Adapter();

  it("converts a feature with its id prefixed (shares the 'GVP' source namespace with the historical adapter)", () => {
    const result = adapter.toGeoJSON({
      type: "FeatureCollection",
      totalFeatures: 1,
      features: [recentFeature()],
    });
    expect(result).toHaveLength(1);
    expect(result[0].properties.id).toBe("recent-22659");
    expect(result[0].properties.source).toBe("GVP");
    expect(result[0].properties.eventType).toBe("volcano");
    expect(result[0].properties.location).toBe("Etna");
    expect(result[0].properties.volcanoNumber).toBe(211060);
  });

  it("maps ContinuingEruption 'True' to ongoing: true", () => {
    const result = adapter.toGeoJSON({
      type: "FeatureCollection",
      totalFeatures: 1,
      features: [recentFeature({ ContinuingEruption: "True" })],
    });
    expect(result[0].properties.ongoing).toBe(true);
  });

  it("maps ContinuingEruption 'False' to ongoing: false", () => {
    const result = adapter.toGeoJSON({
      type: "FeatureCollection",
      totalFeatures: 1,
      features: [recentFeature({ ContinuingEruption: "False" })],
    });
    expect(result[0].properties.ongoing).toBe(false);
  });

  it("falls back timestamp to startTimestamp when EndDateYear is null", () => {
    const result = adapter.toGeoJSON({
      type: "FeatureCollection",
      totalFeatures: 1,
      features: [
        recentFeature({ EndDateYear: null, EndDateMonth: null, EndDateDay: null }),
      ],
    });
    expect(result[0].properties.timestamp).toBe(result[0].properties.startTimestamp);
  });

  it("discards a feature missing Activity_ID", () => {
    const result = adapter.toGeoJSON({
      type: "FeatureCollection",
      totalFeatures: 1,
      features: [recentFeature({ Activity_ID: 0 })],
    });
    expect(result).toHaveLength(0);
  });
});

describe("GVPHoloceneAdapter.toGeoJSON", () => {
  const adapter = new GVPHoloceneAdapter();

  it("converts a feature with its id prefixed and no ongoing field at all", () => {
    const result = adapter.toGeoJSON({
      type: "FeatureCollection",
      totalFeatures: 1,
      features: [historicalFeature()],
    } as GVPWfsFeatureCollection<GVPHistoricalEruptionProperties>);
    expect(result).toHaveLength(1);
    expect(result[0].properties.id).toBe("hist-13484");
    expect(result[0].properties.source).toBe("GVP");
    expect(result[0].properties.eventType).toBe("volcano");
    expect("ongoing" in result[0].properties).toBe(false);
  });

  it("falls back to Jan 1 of the start year when month/day are both 0", () => {
    const result = adapter.toGeoJSON({
      type: "FeatureCollection",
      totalFeatures: 1,
      features: [historicalFeature({ StartDateYear: 1558, StartDateMonth: 0, StartDateDay: 0 })],
    });
    expect(new Date(result[0].properties.startTimestamp!).getUTCFullYear()).toBe(1558);
  });

  it("falls back timestamp to startTimestamp when EndDateYear is null", () => {
    const result = adapter.toGeoJSON({
      type: "FeatureCollection",
      totalFeatures: 1,
      features: [historicalFeature()],
    });
    expect(result[0].properties.timestamp).toBe(result[0].properties.startTimestamp);
  });

  it("discards a feature missing Eruption_Number", () => {
    const result = adapter.toGeoJSON({
      type: "FeatureCollection",
      totalFeatures: 1,
      features: [historicalFeature({ Eruption_Number: 0 })],
    });
    expect(result).toHaveLength(0);
  });
});
