import { GeoJSONFeature } from "./GeoJSONFeature";

export interface GeoJSONFeatures {
  type: "FeatureCollection";
  metadata: {
    count: number;
    // null when the search was truncated at `limit` — see
    // EventSearchService.searchEvents: an exact total beyond the limit
    // would mean scanning every matching document just for this number.
    total: number | null;
    limit: number;
    api: string;
  };
  features: GeoJSONFeature[];
}
