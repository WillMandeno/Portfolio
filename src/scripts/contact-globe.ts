import { places } from "../data/portfolio";
import type { GlobeDots } from "../lib/sphere-points";
import { createGlobe } from "./globe";

export interface ContactGlobeElements {
  canvas: HTMLCanvasElement;
  dots: GlobeDots;
}

/** Where I am now, until the site has asked. */
const FALLBACK = { city: "Sydney", coords: places.sydney.coords };
/** Written by a job on my Mac whenever I change city. */
const LOCATION_URL = "/api/location";

/** The globe on the contact screen, pinned on the city I am in now. */
export function startContactGlobe({ canvas, dots }: ContactGlobeElements): void {
  const globe = createGlobe(canvas, dots, { note: "CURRENT LOCATION" });
  const pin = (city: string, coords: [number, number]) => globe.show([{ label: city.toUpperCase(), coords }], coords);
  pin(FALLBACK.city, FALLBACK.coords);

  // Ask where I am now; the globe turns there. Without an answer it stays on the fallback.
  fetch(LOCATION_URL)
    .then((response) => (response.ok ? response.json() : null))
    .then((found: { city?: unknown; lon?: unknown; lat?: unknown } | null) => {
      if (!found || typeof found.city !== "string" || typeof found.lon !== "number" || typeof found.lat !== "number") return;
      pin(found.city, [found.lon, found.lat]);
    })
    .catch(() => {});
}
