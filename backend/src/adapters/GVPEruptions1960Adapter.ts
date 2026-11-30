/**
 * GVPEruptions1960Adapter.ts
 * Converts GVP's E3WebApp_Eruptions1960 WFS response into Feature[].
 */

import { createModuleLogger } from "../logger/logger";
import { GeoJSONFeature } from "../types/GeoJSONFeature";
import {
  GVPRecentEruptionProperties,
  GVPWfsFeatureCollection,
} from "../types/GVPWfsResponse";
import { combineGvpDate, veiToSeverity } from "../util/gvpDate";
import { Adapter } from "./Adapter";

export class GVPEruptions1960Adapter extends Adapter<
  GVPWfsFeatureCollection<GVPRecentEruptionProperties>
> {
  protected readonly _type: string = "volcano";
  private readonly _logger = createModuleLogger("GVP Recent Adapter");

  public toGeoJSON(
    data: GVPWfsFeatureCollection<GVPRecentEruptionProperties>,
  ): GeoJSONFeature[] {
    return data.features.reduce<GeoJSONFeature[]>((acc, f) => {
      const p = f.properties;
      if (!p.Activity_ID || !p.VolcanoName) {
        this._logger.error("Feature discarded: missing Activity_ID or VolcanoName", {
          feature: f,
        });
        return acc;
      }

      const startTimestamp = combineGvpDate(
        p.StartDateYear,
        p.StartDateMonth,
        p.StartDateDay,
      );
      // No recent eruption has been observed with a null EndDate (verified
      // live) — GVP always assigns one, advancing it while activity
      // continues. Falling back to startTimestamp is defensive, not the
      // normal case.
      const timestamp =
        p.EndDateYear !== null && p.EndDateYear !== undefined
          ? combineGvpDate(p.EndDateYear, p.EndDateMonth, p.EndDateDay)
          : startTimestamp;

      acc.push({
        type: "Feature",
        geometry: f.geometry,
        properties: {
          // Prefixed: Activity_ID and the historical layer's Eruption_Number
          // are independent numbering schemes that could otherwise collide
          // now that both adapters share one source ("GVP").
          id: `recent-${p.Activity_ID}`,
          title: `${p.VolcanoName} eruption`,
          eventType: this._type,
          source: "GVP",
          sourceURL: `https://volcano.si.edu/volcano.cfm?vn=${p.VolcanoNumber}`,
          severity: veiToSeverity(p.ExplosivityIndexMax),
          timestamp,
          startTimestamp,
          location: p.VolcanoName,
          vei: p.ExplosivityIndexMax ?? undefined,
          ongoing: p.ContinuingEruption === "True",
          volcanoNumber: p.VolcanoNumber,
        },
      });
      return acc;
    }, []);
  }
}
