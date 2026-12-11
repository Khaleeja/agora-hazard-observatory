# Changelog

All notable changes to this project are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
AGORA is versioned as a single product (backend + frontend share one
version number) under [Semantic Versioning](https://semver.org/).

## [1.0.3] - 2026-12-11

### Added

- New hazard type: wildfires, ingested from [GDACS](https://www.gdacs.org)
  (sourced from the Global Wildfire Information System, GWIS). Each event
  renders as a point while its burnt-area perimeter is still being
  resolved, then upgrades in place to the real polygon/multi-polygon once
  GWIS delineates it; selecting a wildfire highlights its own shape against
  overlapping neighbors.
- Event sidebar list is now virtualized, with full keyboard and
  screen-reader accessible navigation.

### Changed

- GDACS requests are no longer restricted to a narrow overnight window —
  live testing showed the API has no such requirement; a short minimum
  interval between requests is kept instead.

### Fixed

- GDACS wildfire ingestion now uses the correct `eventlist` query parameter
  (previously `eventtypes`, which silently dropped events behind an
  unrelated result cap).
- A batch that fails on a transient network error is now retried instead of
  leaving a permanent gap in the historical data.
- Malformed burnt-area perimeters (degenerate, zero-area rings) no longer
  get rejected by the database and stall enrichment of every other pending
  event behind them.
- `/api/health` no longer re-counts every document of every type on each
  poll.
- Map markers were being rebuilt twice per search.
- A new search no longer races a still-running previous one.

## [1.0.2] - 2026-11-30

### Added

- New hazard type: volcanic eruptions, ingested from the Smithsonian Global
  Volcanism Program (GVP) WFS endpoints (Holocene volcano catalog + 1960+
  eruption records). Eruptions sharing the same volcano are merged into a
  single map pin (eruption history shown in the detail panel) while the
  sidebar list still shows each eruption as its own entry.

### Changed

- Search no longer runs a separate exact `COUNT_SCAN` to populate the
  result total — a wide time range (e.g. full history) no longer pays
  several extra seconds just to compute a number used purely for the
  "truncated" UI hint. The backend now fetches `limit + 1` records: if
  fewer come back, that is the exact total for free; otherwise the UI
  shows "More than N events" instead of a precise count.
- Cyclone track camera fly-to now stays perpendicular to the ground
  (explicit nadir offset) instead of defaulting to Cesium's tilted
  45° pitch.

## [1.0.1] - 2026-11-24

### Changed

- Both Docker images now publish to GHCR (`ghcr.io/khaleeja/agora-backend`,
  `ghcr.io/khaleeja/agora-frontend`) on every tagged release; `setup-env.js`
  generates random MongoDB credentials instead of leaving `.env.example`'s
  placeholders in place.
- Backend container now drops to the built-in non-root `node` user after
  install; logs are bind-mounted as plain host files instead of a named
  volume, so they're reachable without `docker cp`.
- Frontend container now runs fully non-root (`nginxinc/nginx-unprivileged`,
  port 8080), on an nginx/Alpine base current enough to pick up
  outstanding OS CVEs.
- Backend dependency fixes (`body-parser`, `proxy-addr`, `qs`); `ts-node`/
  `typescript` moved to devDependencies so the production image no longer
  installs them.

## [1.0.0] - 2026-10-29

Initial public release.

### Added

- REST API ingesting earthquakes ([USGS](https://earthquake.usgs.gov)) and
  tropical cyclones ([NOAA IBTrACS](https://www.ncei.noaa.gov/products/international-best-track-archive)),
  stored in MongoDB as GeoJSON Features, with a unified, filterable search
  endpoint across every registered phenomenon type.
- Plugin architecture on both ends: a phenomenon/data source is a self-
  contained class owning its own ingestion, search-param parsing,
  query-building, and projection — no phenomenon-specific logic scattered
  across shared layers.
- `GET /api/health`, reporting per-phenomenon ingestion status and live
  document counts; a small accessible status badge in the frontend header
  polls it every 30s.
- Interactive 3D globe (CesiumJS) with clustered, per-type colour-coded
  markers; a cyclone renders its full historical track, resolved to
  whichever point was current as of the search's time window.
- Filter panel — type, severity, category, magnitude/wind range, time
  window, location radius with click-to-place on the globe — synchronised
  with an event list and a detail panel.
- An original logo: continent coastlines traced from a CC0 source map,
  rendered with a true perspective camera and surface-anchored hazard
  markers (see the root README for the full pipeline).
- Docker Compose setup for the full stack (MongoDB + backend + frontend).

[1.0.3]: https://github.com/Khaleeja/agora-hazard-observatory/releases/tag/v1.0.3
[1.0.2]: https://github.com/Khaleeja/agora-hazard-observatory/releases/tag/v1.0.2
[1.0.1]: https://github.com/Khaleeja/agora-hazard-observatory/releases/tag/v1.0.1
[1.0.0]: https://github.com/Khaleeja/agora-hazard-observatory/releases/tag/v1.0.0
