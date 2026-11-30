/**
 * GVPStrategy.ts
 * Concrete ingestion strategy for GVP's volcanic eruption WFS.
 *
 * Full reconstruction (from <= origin) pulls the historical layer (pre-1960,
 * Confirmed + Uncertain eruptions) plus the whole recent layer in one go;
 * every later/incremental call only needs the small recent layer, since the
 * historical layer is effectively static once seeded. Same
 * full-archive-vs-recent-window split as IBTrACSStrategy, just over two WFS
 * layers instead of two CSV files — one strategy, one eventType, no merge
 * logic needed because the two layers are disjoint by StartDateYear.
 */

import { Filter } from "mongodb";
import { GVPEruptions1960Adapter } from "../adapters/GVPEruptions1960Adapter";
import { GVPHoloceneAdapter } from "../adapters/GVPHoloceneAdapter";
import { GVPConfig } from "../configs/GVPConfig";
import {
  createModuleLogger,
  logHttpError,
  logNetworkError,
} from "../logger/logger";
import { IPhenomenonPlugin } from "../plugins/IPhenomenonPlugin";
import { EventSearchParams } from "../types/EventSearchParams";
import { GeoJSONFeature } from "../types/GeoJSONFeature";
import {
  GVPHistoricalEruptionProperties,
  GVPRecentEruptionProperties,
  GVPWfsFeatureCollection,
} from "../types/GVPWfsResponse";

export class GVPStrategy implements IPhenomenonPlugin {
  private readonly _logger = createModuleLogger("GVP Strategy");
  private readonly _recentAdapter = new GVPEruptions1960Adapter();
  private readonly _historicalAdapter = new GVPHoloceneAdapter();
  private readonly _name = "GVP Volcano API";
  private readonly _origin = GVPConfig.TimeOrigin;

  private async _request<T>(
    layer: string,
    cqlFilter?: string,
  ): Promise<GVPWfsFeatureCollection<T>> {
    const url = new URL(GVPConfig.WfsBaseUrl);
    url.searchParams.set("service", "wfs");
    url.searchParams.set("version", "2.0.0");
    url.searchParams.set("request", "GetFeature");
    url.searchParams.set("typeName", layer);
    url.searchParams.set("outputFormat", "application/json");
    if (cqlFilter) url.searchParams.set("CQL_FILTER", cqlFilter);

    let res: Response;
    this._logger.http(`${this._name} request`, { url: url.toString() });
    try {
      res = await fetch(url, {
        signal: AbortSignal.timeout(GVPConfig.RequestTimeout),
      });
    } catch (error) {
      logNetworkError(this._logger, this._name, url, error);
      throw error;
    }
    this._logger.http(`${this._name} response`, { status: res.status });

    if (!res.ok) {
      const body = await res.text();
      logHttpError(
        this._logger,
        this._name,
        url,
        res.status,
        body,
        `HTTP ${res.status}`,
      );
      throw new Error(
        `GVP API Error - Status: ${res.status}\n ${url.toString()}`,
      );
    }

    return (await res.json()) as GVPWfsFeatureCollection<T>;
  }

  public async fetch(from: number, to: number): Promise<GeoJSONFeature[]> {
    void to; // both layers are always read in full; 'to' has no separate meaning here

    const recentData = await this._request<GVPRecentEruptionProperties>(
      GVPConfig.RecentLayer,
    );
    const features = this._recentAdapter.toGeoJSON(recentData);

    const isFullReconstruction = from <= this._origin;
    if (isFullReconstruction) {
      const historicalData =
        await this._request<GVPHistoricalEruptionProperties>(
          GVPConfig.HistoricalLayer,
          `StartDateYear < ${GVPConfig.HistoricalCutoffYear} AND Activity_Type IN ('Confirmed Eruption','Uncertain Eruption')`,
        );
      features.push(...this._historicalAdapter.toGeoJSON(historicalData));
    }

    return features;
  }

  public getNextBatchEnd(_cursor: number, to: number): number {
    void _cursor; // one bulk read covers the whole requested range
    return to;
  }

  public getDelay(): number {
    return 0; // a single bulk request (or two, on reconstruction), nothing to pace
  }

  public getName(): string {
    return this._name;
  }

  public getTimeOrigin(): number {
    return this._origin;
  }

  public getRefreshRate(): number {
    return GVPConfig.DefaultRefreshRateMinutes * 60_000;
  }

  public getEventType(): string {
    return this._recentAdapter.getEventType();
  }

  public getProjectionFields(): string[] {
    return ["startTimestamp", "location", "vei", "ongoing", "volcanoNumber"];
  }

  public parseSearchParams(
    query: Record<string, unknown>,
  ): Partial<EventSearchParams> {
    void query; // no volcano-specific query params for v1
    return {};
  }

  public validateSearchParams(_params: EventSearchParams): void {
    void _params; // no clamps needed today — the interface still requires the parameter
  }

  public buildQueryFragment(params: EventSearchParams): Filter<GeoJSONFeature> {
    const filter: Filter<GeoJSONFeature> = {
      "properties.eventType": { $in: [this.getEventType()] },
    };
    if (params.from !== undefined || params.to !== undefined) {
      const overlap: Filter<GeoJSONFeature> = {};
      if (params.from !== undefined)
        overlap["properties.timestamp"] = { $gte: params.from };
      if (params.to !== undefined)
        overlap["properties.startTimestamp"] = { $lte: params.to };
      // An eruption GVP still flags as continuing always satisfies a time
      // window — its own timestamp is only as fresh as GVP's last check
      // (observed lag: up to ~13 days), not "now".
      filter.$or = [{ "properties.ongoing": true }, overlap];
    }
    return filter;
  }
}
