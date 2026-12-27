import { geoContains } from "d3-geo";
import { feature } from "topojson-client";
import land110m from "world-atlas/land-110m.json";
import { spherePoint, type GlobeDots } from "./sphere-points";

/** Roughly how far apart, in degrees, the globe's dots sit. */
const SPACING_DEGREES = 1.15;
/** Antarctica is left off: it would be a big white cap under the tilted globe. */
const SOUTHERNMOST = -62;

/**
 * Which evenly spread points on the globe fall on land. Worked out when the site is built and
 * sent as the gaps between point numbers, which is far smaller than their coordinates.
 */
export function globeDots(): GlobeDots {
  const land = feature(land110m as any, (land110m as any).objects.land) as any;
  const spacing = (SPACING_DEGREES * Math.PI) / 180;
  const count = Math.round((4 * Math.PI) / (spacing * spacing));
  const gaps: string[] = [];
  let previous = 0;
  for (let i = 0; i < count; i++) {
    const point = spherePoint(i, count);
    if (point[1] < SOUTHERNMOST || !geoContains(land, point)) continue;
    gaps.push((i - previous).toString(36));
    previous = i;
  }
  return { count, land: gaps.join(",") };
}
