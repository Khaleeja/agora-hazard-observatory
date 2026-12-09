/**
 * GDACSWildfireStrategy.ts
 * Concrete ingestion strategy for GDACS's wildfire (WF) events, themselves
 * sourced from GWIS. Unlike USGS/IBTrACS/GVP, this source needs a second,
 * per-event round trip (the event-list endpoint only ever returns a
 * centroid point; the real burn-scar polygon, when GWIS has delineated
 * one, lives behind a separate per-event polygon endpoint) — and, unlike
 * GVP/IBTrACS's single bulk call, the event-list endpoint silently caps at
 * ~100 results total (confirmed live), so requested windows are split into
 * fixed batches rather than read in one shot.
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
  GDACSEventProperties,
  GDACSPolygonResponse,
} from "../types/GDACSResponse";
import { GeoJSONFeature } from "../types/GeoJSONFeature";
import { GeoJSONGeometry } from "../types/GeoJSONGeometry";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function formatDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export class GDACSWildfireStrategy implements IPhenomenonPlugin {
  private readonly _logger = createModuleLogger("GDACS Wildfire Strategy");
  private readonly _adapter = new GDACSWildfireAdapter();
  private readonly _name = "GDACS API";

  private async _request<T>(path: string, params: Record<string, string>): Promise<T> {
    const url = new URL(GDACSConfig.BaseUrl + path);
    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(key, value);
    }

    let res: Response;
    this._logger.http(`${this._name} request`, { url: url.toString() });
    try {
      res = await fetch(url, {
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
  private async _resolveGeometry(
    event: GDACSEventProperties,
  ): Promise<GeoJSONGeometry> {
    const data = await this._request<GDACSPolygonResponse>(GDACSConfig.PolygonPath, {
      eventtype: "WF",
      eventid: String(event.eventid),
      episodeid: String(event.episodeid),
    });
    const perimeter = data.features.find(
      (f) => f.geometry.type === "Polygon" || f.geometry.type === "MultiPolygon",
    );
    return (perimeter?.geometry ?? data.features[0]?.geometry) as GeoJSONGeometry;
  }

  public async fetch(from: number, to: number): Promise<GeoJSONFeature[]> {
    const list = await this._request<GDACSEventListResponse>(GDACSConfig.EventListPath, {
      eventtypes: "WF",
      "alertlevel": "green;orange;red",
      fromDate: formatDate(from),
      toDate: formatDate(to),
    });

    // The eventtypes filter isn't reliably honored server-side (confirmed
    // live — mixed event types still come back) — always filter client-side.
    const wildfires = list.features.filter((f) => f.properties.eventtype === "WF");

    const resolved: GDACSWildfireInput[] = [];
    for (const feature of wildfires) {
      const geometry = await this._resolveGeometry(feature.properties);
      resolved.push({ properties: feature.properties, geometry });
      await sleep(GDACSConfig.RequestDelay);
    }

    return this._adapter.toGeoJSON(resolved);
  }

  public getNextBatchEnd(cursor: number, to: number): number {
    return Math.min(cursor + GDACSConfig.BatchStep, to);
  }

  public getDelay(): number {
    return GDACSConfig.RequestDelay;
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
