import { geoArea } from "d3-geo";
import { feature } from "topojson-client";
import land110m from "world-atlas/land-110m.json";
import land50m from "world-atlas/land-50m.json";
import { mapDataBounds, type Bounds } from "../data/portfolio";

type Point = [number, number];
type Ring = Point[];
type Polygon = Ring[];

const MAX_SEGMENT_DEGREES = 1;
const MID_ATLANTIC_SEAM = -30;
const BERING_STRAIT_SEAM = -168.5;
const WORLD_BOUNDS: Bounds = { west: BERING_STRAIT_SEAM, south: -58, east: BERING_STRAIT_SEAM + 360, north: 84 };

/** The world outside mapDataBounds, as boxes that tile it. */
const AROUND_DETAILED: Bounds[] = [
  { ...WORLD_BOUNDS, east: mapDataBounds.west },
  { ...WORLD_BOUNDS, west: mapDataBounds.east },
  { west: mapDataBounds.west, east: mapDataBounds.east, south: mapDataBounds.north, north: WORLD_BOUNDS.north },
  { west: mapDataBounds.west, east: mapDataBounds.east, south: WORLD_BOUNDS.south, north: mapDataBounds.south },
];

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

function withSeamAt(seam: number, ring: Ring): Ring {
  return ring.map(([lon, lat]) => [lon < seam ? lon + 360 : lon, lat]);
}

function assertFacesOutward(polygon: Polygon, index: number): Polygon {
  const hemisphere = 2 * Math.PI;
  if (geoArea({ type: "Polygon", coordinates: polygon }) > hemisphere) {
    throw new Error(`Clipped land polygon ${index} (starting at ${polygon[0][0]}) is inside out`);
  }
  return polygon;
}

function clipPolygon(polygon: Polygon, seam: number, bounds: Bounds): Polygon {
  const [outer, ...holes] = polygon.map((ring) => clipRing(withSeamAt(seam, ring), bounds));
  if (outer.length === 0) return [];
  return [outer, ...holes.filter((hole) => hole.length > 0)].map((ring) => round(densify(ring)));
}

function polygonsOf(topology: any): Polygon[] {
  const land = feature(topology, topology.objects.land) as any;
  return land.features.flatMap((f: any) => (f.geometry.type === "MultiPolygon" ? f.geometry.coordinates : [f.geometry.coordinates]));
}

function clippedLand(topology: any, seam: number, bounds: Bounds): Polygon[] {
  return polygonsOf(topology)
    .map((polygon) => clipPolygon(polygon, seam, bounds))
    .filter((polygon) => polygon.length > 0);
}

/** Detailed land where the map zooms in, and coarse land for the rest of the world. */
export function regionalLand() {
  const detailed = clippedLand(land50m, MID_ATLANTIC_SEAM, mapDataBounds);
  const coarse = AROUND_DETAILED.flatMap((bounds) => clippedLand(land110m, BERING_STRAIT_SEAM, bounds));
  return {
    type: "MultiPolygon" as const,
    coordinates: [...coarse, ...detailed].map(assertFacesOutward),
  };
}
