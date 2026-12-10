import { geoArea } from "d3-geo";
import { feature } from "topojson-client";
import land50m from "world-atlas/land-50m.json";
import { mapDataBounds, type Bounds } from "../data/portfolio";

type Point = [number, number];
type Ring = Point[];
type Polygon = Ring[];

const MAX_SEGMENT_DEGREES = 1;
const MID_ATLANTIC_SEAM = -30;

const edges: { inside: (p: Point, b: Bounds) => boolean; cross: (a: Point, c: Point, b: Bounds) => Point }[] = [
  { inside: ([x], b) => x >= b.west, cross: (a, c, b) => atLon(a, c, b.west) },
  { inside: ([x], b) => x <= b.east, cross: (a, c, b) => atLon(a, c, b.east) },
  { inside: ([, y], b) => y >= b.south, cross: (a, c, b) => atLat(a, c, b.south) },
  { inside: ([, y], b) => y <= b.north, cross: (a, c, b) => atLat(a, c, b.north) },
];

function atLon(a: Point, c: Point, lon: number): Point {
  const t = (lon - a[0]) / (c[0] - a[0]);
  return [lon, a[1] + (c[1] - a[1]) * t];
}

function atLat(a: Point, c: Point, lat: number): Point {
  const t = (lat - a[1]) / (c[1] - a[1]);
  return [a[0] + (c[0] - a[0]) * t, lat];
}

function clipRing(ring: Ring, bounds: Bounds): Ring {
  let points = ring.slice(0, -1);
  for (const edge of edges) {
    const clipped: Point[] = [];
    points.forEach((current, i) => {
      const previous = points[(i + points.length - 1) % points.length];
      const currentIn = edge.inside(current, bounds);
      const previousIn = edge.inside(previous, bounds);
      if (currentIn !== previousIn) clipped.push(edge.cross(previous, current, bounds));
      if (currentIn) clipped.push(current);
    });
    points = clipped;
    if (points.length === 0) return [];
  }
  return points.length < 3 ? [] : [...points, points[0]];
}

function densify(ring: Ring): Ring {
  return ring.flatMap((point, i) => {
    const next = ring[i + 1];
    if (!next) return [point];
    const steps = Math.ceil(Math.max(Math.abs(next[0] - point[0]), Math.abs(next[1] - point[1])) / MAX_SEGMENT_DEGREES);
    return Array.from({ length: steps }, (_, s): Point => [
      point[0] + ((next[0] - point[0]) * s) / steps,
      point[1] + ((next[1] - point[1]) * s) / steps,
    ]);
  });
}

function round(ring: Ring): Ring {
  return ring.map(([lon, lat]) => [Math.round(lon * 100) / 100, Math.round(lat * 100) / 100]);
}

function moveSeamToMidAtlantic(ring: Ring): Ring {
  return ring.map(([lon, lat]) => [lon < MID_ATLANTIC_SEAM ? lon + 360 : lon, lat]);
}

function assertFacesOutward(polygon: Polygon, index: number): Polygon {
  const hemisphere = 2 * Math.PI;
  if (geoArea({ type: "Polygon", coordinates: polygon }) > hemisphere) {
    throw new Error(`Clipped land polygon ${index} (starting at ${polygon[0][0]}) is inside out`);
  }
  return polygon;
}

function clipPolygon(polygon: Polygon): Polygon {
  const [outer, ...holes] = polygon.map((ring) => clipRing(moveSeamToMidAtlantic(ring), mapDataBounds));
  if (outer.length === 0) return [];
  return [outer, ...holes.filter((hole) => hole.length > 0)].map((ring) => round(densify(ring)));
}

export function regionalLand() {
  const world = feature(land50m as any, (land50m as any).objects.land) as any;
  const polygons: Polygon[] = world.features.flatMap((f: any) =>
    f.geometry.type === "MultiPolygon" ? f.geometry.coordinates : [f.geometry.coordinates],
  );
  return {
    type: "MultiPolygon" as const,
    coordinates: polygons
      .map(clipPolygon)
      .filter((polygon) => polygon.length > 0)
      .map(assertFacesOutward),
  };
}
