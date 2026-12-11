/**
 * GDACSWildfireAdapter.ts
 * Converts GDACS wildfire (WF) events — already matched with their resolved
 * geometry by GDACSWildfireStrategy (centroid Point, or a real
 * Polygon/MultiPolygon burn-scar perimeter when GWIS has delineated one) —
 * into Feature[].
 */

import { GeoJSONFeature } from "../types/GeoJSONFeature";
import { GeoJSONGeometry } from "../types/GeoJSONGeometry";
import { GDACSEventProperties } from "../types/GDACSResponse";
import { Adapter } from "./Adapter";

export interface GDACSWildfireInput {
  properties: GDACSEventProperties;
  geometry: GeoJSONGeometry;
}

// GDACS's date strings (e.g. "2026-12-07T00:00:00") have no trailing 'Z' but
// are confirmed (live, 2026-12-09) to already be UTC — appending 'Z' avoids
// Date.parse silently treating them as local time on a non-UTC host.
function parseGdacsDate(value: string): number {
  return Date.parse(`${value}Z`);
}

function alertLevelToSeverity(
  level: GDACSEventProperties["alertlevel"],
): "Low" | "Medium" | "High" {
  if (level === "Red") return "High";
  if (level === "Orange") return "Medium";
  return "Low";
}

export class GDACSWildfireAdapter extends Adapter<GDACSWildfireInput[]> {
  protected readonly _type: string = "wildfire";

  public toGeoJSON(data: GDACSWildfireInput[]): GeoJSONFeature[] {
    return data.map(({ properties: p, geometry }) => ({
      type: "Feature",
      geometry,
      properties: {
        id: String(p.eventid),
        title: p.name,
        eventType: this._type,
        source: "GDACS",
        sourceURL: p.url.report,
        severity: alertLevelToSeverity(p.alertlevel),
        timestamp: parseGdacsDate(p.todate),
        startTimestamp: parseGdacsDate(p.fromdate),
        location: p.country ?? p.name,
        burntAreaHectares: p.severitydata.severity,
        country: p.country,
        episodeId: p.episodeid,
      },
    }));
  }
}
