// GVPConfig.ts
// Smithsonian Global Volcanism Program (GVP) GeoServer WFS — verified live,
// public, unauthenticated, no pagination cap (AccessConstraints: NONE in its
// own capabilities). Not the same host as volcano.si.edu, which blocks
// scripted requests with a 403 regardless of User-Agent.
export const GVPConfig = {
  WfsBaseUrl: "https://webservices.volcano.si.edu/geoserver/GVP-VOTW/wfs",

  // 1960-present, carries the ContinuingEruption flag — used for every
  // incremental cycle (GVPStrategy.fetch, same split as IBTrACSStrategy's
  // full-archive-vs-recent-window).
  RecentLayer: "GVP-VOTW:E3WebApp_Eruptions1960",
  // Full Holocene history, no continuing-flag — used only for the one-time
  // full reconstruction, restricted to StartDateYear < HistoricalCutoffYear
  // so it never overlaps RecentLayer's own range.
  HistoricalLayer: "GVP-VOTW:Smithsonian_VOTW_Holocene_Eruptions",

  HistoricalCutoffYear: 1960,
  RequestTimeout: 60_000,

  // Deep enough to precede the oldest Holocene entries (observed: several
  // thousand years BCE) without needing the dataset's exact minimum. This is
  // the strategy's genuine full-reconstruction coverage, same role as
  // IBTrACSConfig.TimeOrigin.
  TimeOrigin: Date.UTC(-10000, 0, 1),

  // Minutes between scheduled checks — a fact about GVP's own curation
  // cadence (observed live: the freshest EndDate across the whole recent
  // layer was ~13 days old), not an arbitrary knob, so it's a plain
  // constant, same as USGSConfig/IBTrACSConfig. Governs incremental cycles
  // only — those always hit the small RecentLayer, never a re-fetch of the
  // full historical layer.
  DefaultRefreshRateMinutes: 1440, // 24h
};
