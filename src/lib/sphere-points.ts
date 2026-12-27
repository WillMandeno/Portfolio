/** Shared by the build (which picks the land dots) and the browser (which draws them). */

export interface GlobeDots {
  /** How many points are spread over the whole sphere. */
  count: number;
  /** Which of those points are on land, as gaps between their numbers in base 36. */
  land: string;
}

/** Where the i-th of count evenly spread points on a sphere (a Fibonacci sphere) sits. */
export function spherePoint(i: number, count: number): [number, number] {
  const z = 1 - (2 * (i + 0.5)) / count;
  const lat = (Math.asin(z) * 180) / Math.PI;
  // Each point turns by the golden angle from the last.
  const lon = (((i * (3 - Math.sqrt(5)) * 180) % 360) + 540) % 360 - 180;
  return [lon, lat];
}
