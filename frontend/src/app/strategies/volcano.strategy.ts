import { GeoJSONFeature } from '../types/GeoJSONFeature';
import { EventTypeStrategy, FilterField } from './event-type.strategy';

export class VolcanoStrategy implements EventTypeStrategy {
  readonly name = 'volcano';
  readonly label = 'Volcano';
  // No magnitude-style numeric filter for v1 — VEI/ongoing aren't exposed as
  // search params yet (see backend GVPStrategy.parseSearchParams).
  readonly filterFields: ReadonlySet<FilterField> = new Set(['position']);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  renderOnMap(feature: GeoJSONFeature, Cesium: any, dataSource: any, getPin: (f: GeoJSONFeature) => string): unknown {
    if (feature.geometry.type !== 'Point') return null;
    const [lon, lat] = feature.geometry.coordinates as number[];
    return dataSource.entities.add({
      position: Cesium.Cartesian3.fromDegrees(lon, lat),
      billboard: { image: getPin(feature), verticalOrigin: Cesium.VerticalOrigin.BOTTOM },
    });
  }

  // GVP gives every eruption of a volcano the same fixed summit coordinate
  // (confirmed live: Etna's 172 eruption records all sit at the exact same
  // point) — group by volcano so the map shows one pin per volcano instead
  // of an unseparable stack of identical-coordinate pins.
  groupKey(feature: GeoJSONFeature): string | undefined {
    const n = feature.properties.volcanoNumber;
    return n != null ? `volcano-${n}` : undefined;
  }
}
