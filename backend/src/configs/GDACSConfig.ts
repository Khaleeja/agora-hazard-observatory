// GDACSConfig.ts
// GDACS (Global Disaster Alert and Coordination System) — verified live,
// public, unauthenticated REST API. Wildfire events are sourced from GWIS
// (Global Wildfire Information System), pre-filtered by GDACS to
// significant burnt-area events (observed live: nothing under ~5,000 ha),
// which structurally avoids the industrial-heat-source false positives
// that plague raw satellite hotspot feeds (e.g. NASA FIRMS).
export const GDACSConfig = {
  BaseUrl: "https://www.gdacs.org/gdacsapi/api",
  EventListPath: "/events/geteventlist/SEARCH",
  PolygonPath: "/polygons/getgeometry",

  RequestTimeout: 30_000,
  // GDACS's own robots.txt asks for a low request rate; paces both the
  // per-batch event-list calls (via getDelay, like every other strategy)
  // and the extra per-event polygon calls inside fetch() (see
  // GDACSWildfireStrategy — this source is the first needing that second,
  // inner round trip).
  RequestDelay: 500,

  // Confirmed live (2026-12-09): the event-list endpoint silently caps at
  // 100 results *total, across every event type mixed together* (not just
  // wildfires) — a bulk one-shot read like GVPStrategy/IBTrACSStrategy use
  // would silently drop events once a time window has more than ~100
  // earthquakes+cyclones+floods+droughts+wildfires combined. Batches are
  // therefore split into fixed 14-day windows (see getNextBatchEnd) to stay
  // comfortably under that cap, rather than a single bulk call.
  BatchStep: 14 * 24 * 60 * 60 * 1000,

  // Confirmed live: GDACS's wildfire (WF) module has no data before late
  // December 2021 (a full-year 2021 query's earliest wildfire was dated
  // 2021-12-26; 2020 and earlier returned zero WF events in every window
  // tested). Starting the origin here means the initial reconstruction
  // never wastes batches probing years GDACS simply doesn't have.
  TimeOrigin: Date.UTC(2021, 11, 1),

  // Minutes between scheduled checks — matches cyclone/volcano cadence.
  // Burnt-area perimeters don't need minute-level freshness, and GDACS's
  // own episode updates for an ongoing fire land on a similar cadence.
  DefaultRefreshRateMinutes: 1440,
};
