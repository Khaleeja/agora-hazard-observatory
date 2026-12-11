/**
 * IEventReadRepository.ts
 * IEventReadRepository interface for GeoEventRepository.
 */

import { EventSearchParams } from "../types/EventSearchParams";
import { GeoJSONFeature } from "../types/GeoJSONFeature";

export interface IEventReadRepository {
  isEmpty(type: string): Promise<boolean>;
  findById(id: string, source: string): Promise<GeoJSONFeature | null>;
  count(): Promise<number>;
  countByType(type: string): Promise<number>;
  getLastEvent(type: string): Promise<GeoJSONFeature | null>;
  getLastEventTime(type: string): Promise<number | null>;
  getDailyEvents(): Promise<GeoJSONFeature[]>;
  getSearchEvents(params: EventSearchParams): Promise<GeoJSONFeature[]>;
  // The oldest-checked (or never-checked) event of `type` that still only
  // has a centroid Point geometry — see GDACSEnrichmentService, the only
  // current user. Generic by design (any phenomenon could use it), but
  // only wildfire ever has events that start as a Point and later get a
  // real Polygon/MultiPolygon.
  findOldestUnresolvedPerimeter(type: string): Promise<GeoJSONFeature | null>;
}
