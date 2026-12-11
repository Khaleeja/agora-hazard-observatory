import { CycloneTrackPoint } from "./CycloneTrackPoint";
import { GeoJSONGeometry } from "./GeoJSONGeometry";

export interface GeoJSONFeature {
  _id?: string;
  type: "Feature";
  geometry: GeoJSONGeometry;
  properties: {
    id: string;
    title: string;
    eventType: string;
    description?: string;
    accessibility?: string;
    source: string;
    sourceURL?: string;
    severity: "Low" | "Medium" | "High";
    timestamp: number;
    location: string;
    magnitude?: number; // reserved for USGS (earthquake magnitude)
    // ── Cyclone-specific (optional; populated by IBTrACSAdapter) ──────────
    startTimestamp?: number; // first known observation — timestamp is the last; together they bound the track's overlap for time-window search
    windSpeed?: number; // peak sustained wind speed across the whole track (kt)
    pressure?: number; // minimum central pressure across the whole track (hPa)
    basin?: string; // e.g. "NA", "WP", "EP" — see IBTrACS basin codes
    category?: string; // Saffir-Simpson category at peak intensity: "TD"|"TS"|"1".."5"
    track?: CycloneTrackPoint[]; // per-point detail, index-aligned with geometry.coordinates
    // ── Volcano-specific (optional; populated by GVPEruptions1960Adapter/GVPHoloceneAdapter) ──
    vei?: number; // Volcanic Explosivity Index, raw (0-8); absent when GVP has no VEI assessment
    ongoing?: boolean; // true only for GVPEruptions1960Adapter entries GVP itself still flags as continuing; absent (not false) for historical entries, which have no such concept
    volcanoNumber?: number; // Smithsonian VNUM — stable across both GVP layers, kept for reference/future cross-referencing
    // ── Wildfire-specific (optional; populated by GDACSWildfireAdapter) ───
    burntAreaHectares?: number; // GDACS/GWIS's own burnt-area estimate for the event
    country?: string; // GDACS's primary affected country for the event
    // Internal bookkeeping, not part of the public API projection (see
    // GeoEventRepository._projection) — used by GDACSEnrichmentService to
    // fetch the real burnt-area perimeter in the background, one event at a
    // time, instead of during ingestion itself (which would mean one extra
    // request per wildfire for a historical backfill of thousands).
    episodeId?: number; // needed to re-query GDACS's polygon endpoint for this event
    polygonCheckedAt?: number; // last time enrichment checked for a real perimeter; unset = never checked
  };
}
