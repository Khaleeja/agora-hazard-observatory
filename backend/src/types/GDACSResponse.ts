// GDACSResponse.ts
// Field names as returned live by GDACS's gdacsapi (verified 2026-12-09) —
// only the fields GDACSWildfireAdapter actually reads are typed; the real
// response carries more (icon/iconoverall/glide/eventname/...), deliberately
// left untyped/ignored.

export interface GDACSSeverityData {
  severity: number;
  severitytext: string;
  severityunit: string; // "ha" for wildfires
}

export interface GDACSEventProperties {
  eventtype: string;
  eventid: number;
  episodeid: number;
  name: string;
  alertlevel: "Green" | "Orange" | "Red";
  // Both ISO-like but without a trailing 'Z' (e.g. "2026-12-07T00:00:00") —
  // GDACS reports these in UTC regardless, confirmed by comparing against
  // datemodified during live testing.
  fromdate: string;
  todate: string;
  country?: string;
  iso3?: string;
  source: string; // "GWIS" for wildfires
  severitydata: GDACSSeverityData;
  url: {
    geometry: string;
    report: string;
    details: string;
  };
}

// The event-list endpoint's geometry is always a centroid Point — the real
// perimeter (when GWIS has delineated one) only comes from the dedicated
// polygon endpoint (GDACSPolygonResponse below).
export interface GDACSEventFeature {
  type: "Feature";
  geometry: { type: "Point"; coordinates: [number, number] };
  properties: GDACSEventProperties;
}

export interface GDACSEventListResponse {
  type: "FeatureCollection";
  features: GDACSEventFeature[];
}

// The polygon endpoint (gdacsapi/api/polygons/getgeometry) returns a
// FeatureCollection with one Point feature (the same centroid) plus, only
// when GWIS has delineated a real burn scar, a second Polygon/MultiPolygon
// feature with the actual perimeter — confirmed live for a 47,910 ha French
// wildfire (Red alert). Smaller/newer fires may have only the Point.
export interface GDACSPolygonFeature {
  type: "Feature";
  geometry:
    | { type: "Point"; coordinates: [number, number] }
    | { type: "Polygon"; coordinates: number[][][] }
    | { type: "MultiPolygon"; coordinates: number[][][][] };
}

export interface GDACSPolygonResponse {
  type: "FeatureCollection";
  features: GDACSPolygonFeature[];
}
