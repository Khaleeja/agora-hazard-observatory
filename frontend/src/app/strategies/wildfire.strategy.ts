import { GeoJSONFeature } from '../types/GeoJSONFeature';
import { EventTypeStrategy, FilterField } from './event-type.strategy';

// Dark grey: reads semantically as ash/char, unlike a hue — and still gives
// strong luminance contrast against most basemaps independent of color
// vision, so it stays legible for colorblind/low-vision users too.
const BURN_FILL = '#242424';
// Black outline: strong luminance contrast against the fill AND the
// basemap regardless of color vision, independent of hue perception.
const BURN_OUTLINE = '#000000';
const BORDER_WIDTH = 2;
// The outline is a fixed pixel width on screen, not a real-world size — at
// low zoom a shrunk, jagged burn-scar outline reads as a solid black spiky
// blob ("sea urchin" effect) rather than a colored area. Past this camera
// distance (meters), show a plain pin instead — exactly like every other
// point-based phenomenon — and only render the real shape once close enough
// for its detail to actually read as a shape.
const DETAIL_DISTANCE_METERS = 400_000;
// Highlight for the currently-selected wildfire (see renderDetail) — bright
// and warm-yellow so it reads as "selected" against the magenta/black burn
// scars even where several overlap and blend into a harder-to-trace,
// more-saturated patch.
const SELECTED_OUTLINE = '#FFEA00';
const SELECTED_BORDER_WIDTH = 4;
// Drawing the highlight at the exact same ground position as the black
// boundary (both height 0) causes z-fighting — the GPU can't consistently
// decide which one wins per pixel, which read as a flickering dashed line
// rather than a clean highlight (confirmed live, 2026-12-11). A small
// vertical offset gives the depth test an unambiguous answer.
const HIGHLIGHT_HEIGHT_METERS = 50;

function ringToHeightArray(ring: number[][]): number[] {
  return ring.flatMap(([lon, lat]) => [lon, lat, HIGHLIGHT_HEIGHT_METERS]);
}

// A GeoJSON Polygon is one ring set (exterior + holes); a MultiPolygon is
// several of those, which can be disjoint burn scars rather than holes in
// one shape — GDACS's France wildfire sample had exactly this.
function toPolygonsArray(geom: GeoJSONFeature['geometry']): number[][][][] {
  return geom.type === 'Polygon'
    ? [geom.coordinates as number[][][]]
    : (geom.coordinates as number[][][][]);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toHierarchy(rings: number[][][], Cesium: any): unknown {
  return new Cesium.PolygonHierarchy(
    Cesium.Cartesian3.fromDegreesArray(rings[0].flat()),
    rings
      .slice(1)
      .map((hole) => new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray(hole.flat()))),
  );
}

// Cesium's polygon.outlineWidth is capped at 1px on most WebGL backends
// (a native GL line-width limitation) — a separate polyline per ring uses
// a different, width-unrestricted shader, which is the only reliable way
// to get a visibly thick border (same technique CycloneStrategy.renderDetail
// uses for its track line).
/* eslint-disable @typescript-eslint/no-explicit-any */
function addBoundary(
  dataSource: any,
  rings: number[][][],
  Cesium: any,
  feature: GeoJSONFeature,
): void {
  const outlineColor = Cesium.Color.fromCssColorString(BURN_OUTLINE);
  const distanceDisplayCondition = new Cesium.DistanceDisplayCondition(0, DETAIL_DISTANCE_METERS);
  for (const ring of rings) {
    const positions = Cesium.Cartesian3.fromDegreesArray(ring.flat());
    positions.push(positions[0]); // close the loop
    const entity = dataSource.entities.add({
      polyline: {
        positions,
        width: BORDER_WIDTH,
        material: new Cesium.ColorMaterialProperty(outlineColor),
        clampToGround: false,
        distanceDisplayCondition,
      },
    });
    (entity as any)._feature = feature;
  }
}
/* eslint-enable @typescript-eslint/no-explicit-any */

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
  /* eslint-disable @typescript-eslint/no-explicit-any */
  renderOnMap(
    feature: GeoJSONFeature,
    Cesium: any,
    dataSource: any,
    getPin: (f: GeoJSONFeature) => string,
  ): unknown {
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
      const polygons = toPolygonsArray(geom);
      const fill = Cesium.Color.fromCssColorString(BURN_FILL);
      const allPositions = Cesium.Cartesian3.fromDegreesArray(
        polygons.flatMap((rings) => rings[0].flat()),
      );
      const centroid = Cesium.BoundingSphere.fromPoints(allPositions).center;

      const nearDistance = new Cesium.DistanceDisplayCondition(0, DETAIL_DISTANCE_METERS);
      const farDistance = new Cesium.DistanceDisplayCondition(
        DETAIL_DISTANCE_METERS,
        Number.POSITIVE_INFINITY,
      );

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
          ...(i === 0
            ? {
                position: centroid,
                // Same plain pin every other point-based phenomenon gets,
                // shown only when too far out for the real shape to read as
                // one (see DETAIL_DISTANCE_METERS) — without this, a
                // zoomed-out wildfire would show nothing at all until the
                // spiky outline fades in.
                billboard: {
                  image: getPin(feature),
                  verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                  distanceDisplayCondition: farDistance,
                },
              }
            : {}),
          polygon: {
            hierarchy: toHierarchy(rings, Cesium),
            material: fill.withAlpha(0.4),
            outline: false, // superseded by the dedicated boundary polyline below
            distanceDisplayCondition: nearDistance,
          },
        });
        addBoundary(dataSource, rings, Cesium, feature);
        if (i === 0) primary = entity;
        else (entity as any)._feature = feature;
      });

      return primary;
    }

    return null;
  }
  /* eslint-enable @typescript-eslint/no-explicit-any */

  /**
   * Overlapping burn scars blend into a harder-to-trace, more-saturated
   * patch (confirmed live, 2026-12-11) — this draws a bright outline around
   * just the selected wildfire's own perimeter, on top of everything else,
   * so it's unambiguous which shape belongs to the event the user picked.
   * Gated to the same near distance as the passive shape in renderOnMap —
   * past that, the outline itself degenerates into the same illegible
   * "sea urchin" clutter it's meant to cut through.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  renderDetail(feature: GeoJSONFeature, Cesium: any, dataSource: any): unknown {
    const geom = feature.geometry;
    if (geom.type !== 'Polygon' && geom.type !== 'MultiPolygon') return null; // a bare centroid has no shape to trace

    const outlineColor = Cesium.Color.fromCssColorString(SELECTED_OUTLINE);
    const distanceDisplayCondition = new Cesium.DistanceDisplayCondition(0, DETAIL_DISTANCE_METERS);
    let primary: unknown;
    for (const rings of toPolygonsArray(geom)) {
      for (const ring of rings) {
        const positions = Cesium.Cartesian3.fromDegreesArrayHeights(ringToHeightArray(ring));
        positions.push(positions[0]); // close the loop
        const entity = dataSource.entities.add({
          polyline: {
            positions,
            width: SELECTED_BORDER_WIDTH,
            material: new Cesium.ColorMaterialProperty(outlineColor),
            clampToGround: false,
            distanceDisplayCondition,
          },
        });
        primary ??= entity;
      }
    }
    return primary;
  }
}
