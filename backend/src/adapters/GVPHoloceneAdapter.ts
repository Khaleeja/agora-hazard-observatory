/**
 * GVPHoloceneAdapter.ts
 * Converts GVP's Smithsonian_VOTW_Holocene_Eruptions WFS response (pre-1960
 * slice only — see GVPStrategy) into Feature[].
 */

import { createModuleLogger } from "../logger/logger";
import { GeoJSONFeature } from "../types/GeoJSONFeature";
import {
  GVPHistoricalEruptionProperties,
  GVPWfsFeatureCollection,
} from "../types/GVPWfsResponse";
import { combineGvpDate, veiToSeverity } from "../util/gvpDate";
import { Adapter } from "./Adapter";

export class GVPHoloceneAdapter extends Adapter<
  GVPWfsFeatureCollection<GVPHistoricalEruptionProperties>
> {
  protected readonly _type: string = "volcano";
  private readonly _logger = createModuleLogger("GVP Historical Adapter");

  public toGeoJSON(
    data: GVPWfsFeatureCollection<GVPHistoricalEruptionProperties>,
  ): GeoJSONFeature[] {
    return data.features.reduce<GeoJSONFeature[]>((acc, f) => {
      const p = f.properties;
      if (!p.Eruption_Number || !p.Volcano_Name) {
        this._logger.error("Feature discarded: missing Eruption_Number or Volcano_Name", {
          feature: f,
        });
        return acc;
      }

      const startTimestamp = combineGvpDate(
        p.StartDateYear,
        p.StartDateMonth,
        p.StartDateDay,
      );
      // Null EndDate here genuinely means "no separate end recorded" (a
      // single/short historical eruption), not "ongoing" — this layer has
      // no continuing-flag concept at all, unlike GVPEruptions1960Adapter.
      const timestamp =
        p.EndDateYear !== null && p.EndDateYear !== undefined
          ? combineGvpDate(p.EndDateYear, p.EndDateMonth, p.EndDateDay)
          : startTimestamp;

      acc.push({
        type: "Feature",
        geometry: f.geometry,
        properties: {
          id: `hist-${p.Eruption_Number}`,
          title: `${p.Volcano_Name} eruption`,
          eventType: this._type,
          source: "GVP",
          sourceURL: `https://volcano.si.edu/volcano.cfm?vn=${p.Volcano_Number}`,
          severity: veiToSeverity(p.ExplosivityIndexMax),
          timestamp,
          startTimestamp,
          location: p.Volcano_Name,
          vei: p.ExplosivityIndexMax ?? undefined,
          volcanoNumber: p.Volcano_Number,
          // no `ongoing` — absent, not false: this source has no such concept.
        },
      });
      return acc;
    }, []);
  }
}
