import { GeoJSONFeature } from '../types/GeoJSONFeature';
import { EventTypeStrategy, FilterField } from './event-type.strategy';

const BURN_COLOR = '#F97316'; // orange

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toHierarchy(rings: number[][][], Cesium: any): unknown {
  return new Cesium.PolygonHierarchy(
    Cesium.Cartesian3.fromDegreesArray(rings[0].flat()),
    rings.slice(1).map((hole) => new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray(hole.flat()))),
  );
}

export class WildfireStrategy implements EventTypeStrategy {
  readonly name = 'wildfire';
  readonly label = 'Wildfire';
  readonly filterFields: ReadonlySet<FilterField> = new Set(['position']);

  /**
   * GDACS only has a real burnt-area perimeter once GWIS has delineated it
   * (see GDACSWildfireStrategy on the backend) — until then the event only
   * has its centroid Point, rendered as an ordinary pin like every other
   * point-based phenomenon.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  renderOnMap(feature: GeoJSONFeature, Cesium: any, dataSource: any, getPin: (f: GeoJSONFeature) => string): unknown {
    const geom = feature.geometry;

    if (geom.type === 'Point') {
      const [lon, lat] = geom.coordinates as number[];
      return dataSource.entities.add({
        position: Cesium.Cartesian3.fromDegrees(lon, lat),
        billboard: { image: getPin(feature), verticalOrigin: Cesium.VerticalOrigin.BOTTOM },
      });
    }

    if (geom.type === 'Polygon' || geom.type === 'MultiPolygon') {
      // A GeoJSON Polygon is one ring set (exterior + holes); a MultiPolygon
      // is several of those, which can be disjoint burn scars rather than
      // holes in one shape — GDACS's France wildfire sample had exactly
      // this. Cesium's PolygonGraphics only holds one exterior+holes set
      // per entity, so each ring set becomes its own entity.
      const polygons: number[][][][] = geom.type === 'Polygon' ? [geom.coordinates as number[][][]] : (geom.coordinates as number[][][][]);
      const color = Cesium.Color.fromCssColorString(BURN_COLOR);
      const allPositions = Cesium.Cartesian3.fromDegreesArray(polygons.flatMap((rings) => rings[0].flat()));
      const centroid = Cesium.BoundingSphere.fromPoints(allPositions).center;

      let primary: unknown;
      polygons.forEach((rings, i) => {
        const entity = dataSource.entities.add({
          // Only the first (primary) entity gets a position — map.ts's
          // _updateVisibleCount reads it for frustum culling, and the
          // caller (map.ts._refreshMarkers) tags the RETURNED entity with
          // _feature/_group for click selection and counting. Extra pieces
          // beyond the first are tagged with _feature directly here so
          // clicking on them still opens the right event, without also
          // double-counting the event in _updateVisibleCount.
          ...(i === 0 ? { position: centroid } : {}),
          polygon: {
            hierarchy: toHierarchy(rings, Cesium),
            material: color.withAlpha(0.35),
            outline: true,
            outlineColor: color.withAlpha(0.9),
          },
        });
        if (i === 0) primary = entity;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        else (entity as any)._feature = feature;
      });

      return primary;
    }

    return null;
  }
}
