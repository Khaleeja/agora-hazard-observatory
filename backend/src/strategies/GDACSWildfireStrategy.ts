/**
 * GDACSWildfireStrategy.ts
 * Concrete ingestion strategy for GDACS's wildfire (WF) events, themselves
 * sourced from GWIS. Unlike GVP/IBTrACS's single bulk call, the event-list
 * endpoint silently caps at ~100 results total (confirmed live), so
 * requested windows are split into fixed batches rather than read in one
 * shot.
 *
 * fetch() only ever uses the event-list's own centroid Point — it never
 * calls the per-event polygon endpoint. Resolving a real burnt-area
 * perimeter for each of GDACS's ~2500 historical wildfires during
 * ingestion itself would mean thousands of extra requests; resolvePerimeter()
 * is exposed separately for GDACSEnrichmentService, which fetches real
 * perimeters in the background, one at a time, independent of ingestion, so
 * a historical backfill never needs more than one request per batch.
 */

import { Filter } from "mongodb";
import { GDACSWildfireAdapter, GDACSWildfireInput } from "../adapters/GDACSWildfireAdapter";
import { GDACSConfig } from "../configs/GDACSConfig";
import {
  createModuleLogger,
  logHttpError,
  logNetworkError,
} from "../logger/logger";
import { IPhenomenonPlugin } from "../plugins/IPhenomenonPlugin";
import { EventSearchParams } from "../types/EventSearchParams";
import {
  GDACSEventListResponse,
  GDACSPolygonResponse,
} from "../types/GDACSResponse";
import { GeoJSONFeature } from "../types/GeoJSONFeature";
import { GeoJSONGeometry } from "../types/GeoJSONGeometry";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function formatDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

type Ring = Extract<GeoJSONGeometry, { type: "Polygon" }>["coordinates"][number];

// A valid ring needs at least 3 distinct vertices (plus the closing repeat
// of the first). GWIS's satellite-derived polygons occasionally include a
// "hole" that's really just one point repeated 4 times — noise from their
// vectorization pipeline, confirmed live (2026-12-11).
function isDegenerateRing(ring: Ring): boolean {
  const distinct = new Set(ring.map((point) => point.join(",")));
  return distinct.size < 3;
}

// Drops degenerate rings (and whole polygons, for a MultiPolygon) before
// storage — MongoDB's 2dsphere index rejects them outright ("Can't extract
// geo keys"), which would otherwise make the entire perimeter unstorable.
// Returns null when nothing usable survives, so the caller can fall back to
// the centroid instead.
export function sanitizeGeometry(geometry: GeoJSONGeometry): GeoJSONGeometry | null {
  if (geometry.type === "Polygon") {
    const rings = geometry.coordinates.filter((ring) => !isDegenerateRing(ring));
    if (rings.length === 0) return null; // the exterior ring itself was degenerate
    return { type: "Polygon", coordinates: rings };
  }
  if (geometry.type === "MultiPolygon") {
    const polygons = geometry.coordinates
      .map((rings) => rings.filter((ring) => !isDegenerateRing(ring)))
      .filter((rings) => rings.length > 0);
    if (polygons.length === 0) return null;
    return { type: "MultiPolygon", coordinates: polygons };
  }
  return geometry;
}

export class GDACSWildfireStrategy implements IPhenomenonPlugin {
  private readonly _logger = createModuleLogger("GDACS Wildfire Strategy");
  private readonly _adapter = new GDACSWildfireAdapter();
  private readonly _name = "GDACS API";
  private _lastRequestAt = 0;
  // Ingestion (fetch) and GDACSEnrichmentService call _request() on this
  // same instance from two independent async chains. Without this chain,
  // two concurrent callers could both read the same stale _lastRequestAt,
  // both compute "the minimum gap already passed", and fire within ms of
  // each other — defeating the whole point of the throttle. Chaining onto
  // whatever's already queued fully serializes every wait-then-timestamp
  // check.
  private _throttleQueue: Promise<void> = Promise.resolve();

  // Waits out whatever's left of the minimum gap since our last request —
  // see GDACSConfig.MinRequestIntervalMs for why this is small, not the
  // 60s originally (and incorrectly) assumed to be required.
  private _throttle(): Promise<void> {
    const runAfterPrevious = this._throttleQueue.then(async () => {
      const sinceLastRequest = Date.now() - this._lastRequestAt;
      const minWait = GDACSConfig.MinRequestIntervalMs - sinceLastRequest;
      if (minWait > 0) await sleep(minWait);
      this._lastRequestAt = Date.now();
    });
    this._throttleQueue = runAfterPrevious;
    return runAfterPrevious;
  }

  private async _request<T>(path: string, params: Record<string, string>): Promise<T> {
    await this._throttle();

    const url = new URL(GDACSConfig.BaseUrl + path);
    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(key, value);
    }

    let res: Response;
    this._logger.http(`${this._name} request`, { url: url.toString() });
    try {
      res = await fetch(url, {
        // "Connection: close" avoids reusing a pooled TCP socket across the
        // gap _throttle() enforces between requests — a connection left
        // idle that long may already have been dropped by GDACS's own load
        // balancer, which can otherwise surface as a client-side timeout on
        // the next reuse.
        headers: {
          "User-Agent": "AGORA-Hazard-Observatory/1.0 (+https://github.com/Khaleeja/agora-hazard-observatory)",
          Connection: "close",
        },
        signal: AbortSignal.timeout(GDACSConfig.RequestTimeout),
      });
    } catch (error) {
      logNetworkError(this._logger, this._name, url, error);
      throw error;
    }
    this._logger.http(`${this._name} response`, { status: res.status });

    if (!res.ok) {
      const body = await res.text();
      logHttpError(this._logger, this._name, url, res.status, body, `HTTP ${res.status}`);
      throw new Error(`GDACS API Error - Status: ${res.status}\n ${url.toString()}`);
    }

    return (await res.json()) as T;
  }

  // Prefers the real delineated perimeter (Polygon/MultiPolygon) when GWIS
  // has one for this event/episode; falls back to the centroid Point
  // (always present) for small/newly-detected fires GWIS hasn't mapped yet.
  // Only called by GDACSEnrichmentService — see the class-level comment for
  // why fetch() itself never calls this.
  public async resolvePerimeter(eventId: number, episodeId: number): Promise<GeoJSONGeometry> {
    const data = await this._request<GDACSPolygonResponse>(GDACSConfig.PolygonPath, {
      eventtype: "WF",
      eventid: String(eventId),
      episodeid: String(episodeId),
    });
    const centroid = data.features.find((f) => f.geometry.type === "Point")?.geometry;
    const perimeter = data.features.find(
      (f) => f.geometry.type === "Polygon" || f.geometry.type === "MultiPolygon",
    );
    const sanitized = perimeter ? sanitizeGeometry(perimeter.geometry as GeoJSONGeometry) : null;
    return (sanitized ?? centroid ?? data.features[0]?.geometry) as GeoJSONGeometry;
  }

  public async fetch(from: number, to: number): Promise<GeoJSONFeature[]> {
    const list = await this._request<GDACSEventListResponse>(GDACSConfig.EventListPath, {
      eventlist: "WF",
      "alertlevel": "green;orange;red",
      fromDate: formatDate(from),
      toDate: formatDate(to),
    });

    // Confirmed against GDACS's own OpenAPI spec (swagger/v1/swagger.json,
    // 2026-12-11): the real query parameter is "eventlist", not the
    // "eventtypes" this used to send — which GDACS likely ignored outright,
    // silently returning every hazard type (not just wildfire) for each
    // window. Filtering client-side is kept regardless as a safety net,
    // since the spec doesn't document how reliably this param is honored.
    const wildfires = list.features.filter((f) => f.properties.eventtype === "WF");

    const resolved: GDACSWildfireInput[] = wildfires.map((feature) => ({
      properties: feature.properties,
      geometry: feature.geometry,
    }));

    return this._adapter.toGeoJSON(resolved);
  }

  public getNextBatchEnd(cursor: number, to: number): number {
    return Math.min(cursor + GDACSConfig.BatchStep, to);
  }

  // No extra inter-batch delay needed: _request() already enforces the
  // minimum gap between requests, including the first one of the next batch.
  public getDelay(): number {
    return 0;
  }

  public getName(): string {
    return this._name;
  }

  public getTimeOrigin(): number {
    return GDACSConfig.TimeOrigin;
  }

  public getRefreshRate(): number {
    return GDACSConfig.DefaultRefreshRateMinutes * 60_000;
  }

  public getEventType(): string {
    return this._adapter.getEventType();
  }

  public getProjectionFields(): string[] {
    return ["startTimestamp", "location", "burntAreaHectares", "country"];
  }

  public parseSearchParams(query: Record<string, unknown>): Partial<EventSearchParams> {
    void query; // no wildfire-specific query params for v1
    return {};
  }

  public validateSearchParams(_params: EventSearchParams): void {
    void _params; // no clamps needed today — the interface still requires the parameter
  }

  public buildQueryFragment(params: EventSearchParams): Filter<GeoJSONFeature> {
    const filter: Filter<GeoJSONFeature> = {
      "properties.eventType": { $in: [this.getEventType()] },
    };
    // Overlap-style window, same idiom as GVPStrategy: a wildfire's own
    // timestamp (last known episode) must be at/after `from`, and its
    // startTimestamp (first known episode) must be at/before `to` — so a
    // fire whose active window merely overlaps the search range matches,
    // not just one that started exactly inside it.
    if (params.from !== undefined || params.to !== undefined) {
      if (params.from !== undefined) filter["properties.timestamp"] = { $gte: params.from };
      if (params.to !== undefined) filter["properties.startTimestamp"] = { $lte: params.to };
    }
    return filter;
  }
}
