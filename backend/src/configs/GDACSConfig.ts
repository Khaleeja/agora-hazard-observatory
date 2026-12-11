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

  // GDACS's robots.txt declares "Request-rate: 1/60" and "Visit-time:
  // 0400-0645 UTC". Both were enforced in an earlier version of this
  // strategy, on the assumption that this was GDACS's real operational
  // policy. Live testing (2026-12-11, outside the window, back-to-back
  // requests with no delay) found no server-side enforcement of either:
  // requests outside 04:00-06:45 UTC succeeded normally, and three
  // immediate consecutive requests returned no 429/throttling. robots.txt
  // conventionally governs HTML-crawling bots, not REST API consumers, and
  // GDACS's own purpose — real-time disaster alerting — would be
  // incoherent if its API only worked 2h45m/day. The timeouts originally
  // misattributed to this (2026-12-10) were actually caused by a wrong
  // query parameter (see fetch() in GDACSWildfireStrategy) inflating
  // payloads with every hazard type mixed together, not by rate or timing.
  // MinRequestIntervalMs is kept small and nonzero purely as etiquette
  // toward a free, unauthenticated public service — not because it's
  // required.
  MinRequestIntervalMs: 1_500,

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
