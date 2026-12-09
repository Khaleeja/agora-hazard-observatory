import { Component, input } from '@angular/core';
import { CycloneTrackPoint, GeoJSONFeature } from '../../types/GeoJSONFeature';
import { TimeFormatPipe } from '../../pipes/time-format.pipe';

@Component({
  selector: 'app-event-detail-panel',
  imports: [TimeFormatPipe],
  templateUrl: './event-detail-panel.html',
  styleUrl: './event-detail-panel.scss',
})
export class EventDetailPanel {
  readonly event = input.required<GeoJSONFeature>();
  // Other eruptions of the same volcano (includes the event itself) — see
  // MapComponent.siblings / group-events.ts. Empty/single-member for every
  // non-grouped event type.
  readonly siblings = input<GeoJSONFeature[]>([]);

  protected severityIcon(severity: string): string {
    if (severity === 'Low')  return 'pi pi-info-circle';
    if (severity === 'High') return 'pi pi-times-circle';
    return 'pi pi-exclamation-triangle';
  }

  // GeoJSON stores [longitude, latitude]; display convention is lat first
  protected formatLat(lat: number): string {
    return `${Math.abs(lat).toFixed(5)}° ${lat >= 0 ? 'N' : 'S'}`;
  }

  protected formatLon(lon: number): string {
    return `${Math.abs(lon).toFixed(5)}° ${lon >= 0 ? 'E' : 'W'}`;
  }

  protected lastCoordinate(): number[] | undefined {
    const geom = this.event().geometry;
    if (geom.type === 'Point') return geom.coordinates as number[];
    if (geom.type === 'LineString') return (geom.coordinates as number[][]).at(-1);
    return undefined;
  }

  // A simple vertex average of each ring's exterior — good enough as a
  // human-readable "roughly here" reference; the real shape is on the map.
  protected polygonCentroid(): number[] | undefined {
    const geom = this.event().geometry;
    if (geom.type !== 'Polygon' && geom.type !== 'MultiPolygon') return undefined;
    const polygons = geom.type === 'Polygon' ? [geom.coordinates as number[][][]] : (geom.coordinates as number[][][][]);
    const points = polygons.flatMap((rings) => rings[0]);
    if (points.length === 0) return undefined;
    const [sumLon, sumLat] = points.reduce(([lo, la], [lon, lat]) => [lo + lon, la + lat], [0, 0]);
    return [sumLon / points.length, sumLat / points.length];
  }

  // track[] is index-aligned with geometry.coordinates (see IBTrACSAdapter);
  // reversed here so the panel reads most-recent-first, like the rest of the app.
  protected trackChronological(): (CycloneTrackPoint & { lon: number; lat: number })[] {
    const geom = this.event().geometry;
    const track = this.event().properties.track;
    if (!track || geom.type !== 'LineString') return [];
    const coords = geom.coordinates as number[][];
    return track
      .map((p, i) => ({ ...p, lon: coords[i]?.[0], lat: coords[i]?.[1] }))
      .reverse();
  }

  // Most-recent-first, like trackChronological() above. Only meaningful
  // (and only rendered) when there's more than one sibling — a one-member
  // group is just the event itself, nothing extra to show.
  protected eruptionsChronological(): GeoJSONFeature[] {
    return [...this.siblings()].sort(
      (a, b) => (b.properties.startTimestamp ?? 0) - (a.properties.startTimestamp ?? 0),
    );
  }
}
