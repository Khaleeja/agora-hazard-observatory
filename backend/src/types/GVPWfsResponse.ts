import { GeoJSONGeometry } from "./GeoJSONGeometry";

// GVP-VOTW:E3WebApp_Eruptions1960 — field names as returned by the WFS
// (ContinuingEruption is a literal "True"/"False" string, not a JSON boolean).
export interface GVPRecentEruptionProperties {
  VolcanoNumber: number;
  VolcanoName: string;
  ExplosivityIndexMax: number | null;
  StartDateYear: number;
  StartDateMonth: number;
  StartDateDay: number;
  EndDateYear: number | null;
  EndDateMonth: number | null;
  EndDateDay: number | null;
  ContinuingEruption: "True" | "False";
  Activity_ID: number;
}

// GVP-VOTW:Smithsonian_VOTW_Holocene_Eruptions
export interface GVPHistoricalEruptionProperties {
  Volcano_Number: number;
  Volcano_Name: string;
  Eruption_Number: number;
  Activity_Type: "Confirmed Eruption" | "Uncertain Eruption";
  ExplosivityIndexMax: number | null;
  StartDateYear: number;
  StartDateMonth: number | null;
  StartDateDay: number | null;
  EndDateYear: number | null;
  EndDateMonth: number | null;
  EndDateDay: number | null;
}

export interface GVPWfsFeature<TProperties> {
  type: "Feature";
  geometry: GeoJSONGeometry;
  properties: TProperties;
}

export interface GVPWfsFeatureCollection<TProperties> {
  type: "FeatureCollection";
  totalFeatures: number;
  features: GVPWfsFeature<TProperties>[];
}
