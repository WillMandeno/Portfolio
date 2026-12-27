import { places } from "../data/portfolio";
import { spherePoint, type GlobeDots } from "../lib/sphere-points";

export interface ContactGlobeElements {
  canvas: HTMLCanvasElement;
  dots: GlobeDots;
}

/** Where I am now, until the site has asked: the one place marked on the globe. */
const FALLBACK: Here = { city: "Sydney", coords: places.sydney.coords };
const HERE_NOTE = "CURRENT LOCATION";
/** Written by a job on my Mac whenever I change city. */
const LOCATION_URL = "/api/location";

interface Here {
  city: string;
  coords: [number, number];
}

/** The globe sways gently either side of where I am, tipped towards its latitude, so the pin stays in view. */
const TILT_PER_LATITUDE = 0.55;
const SWAY_DEGREES = 22;
const SWAY_PERIOD_MS = 36_000;
/** How quickly a fling slows, how long the globe stays where it was left, and how slowly it then drifts back. */
const FLING_DECAY_MS = 350;
const HOLD_MS = 4000;
const RETURN_MS = 2500;
const RIPPLE_MS = 2600;
const RAD = Math.PI / 180;

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

type Vec = [number, number, number];

const toVec = ([lon, lat]: [number, number]): Vec => [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD)];

const clampPitch = (pitch: number) => Math.max(-70, Math.min(70, pitch));

/** The shortest turn, in degrees, from one heading to another. */
const turnBetween = (from: number, to: number) => ((((to - from) % 360) + 540) % 360) - 180;

/**
 * A globe of dots on the contact screen, swaying gently around a pin that marks where I am now.
 * Drag it to turn it; let go and it drifts back. It only animates while on screen.
 */
export function startContactGlobe({ canvas, dots }: ContactGlobeElements): void {
  const ctx = canvas.getContext("2d")!;
  const gaps = dots.land.split(",");
  const count = gaps.length;
  const lon = new Float32Array(count);
  const cosLat = new Float32Array(count);
  const sinLat = new Float32Array(count);
  let index = 0;
  gaps.forEach((gap, i) => {
    index += parseInt(gap, 36);
    const [x, y] = spherePoint(index, dots.count);
    lon[i] = x * RAD;
    cosLat[i] = Math.cos(y * RAD);
    sinLat[i] = Math.sin(y * RAD);
  });
  let here = toVec(FALLBACK.coords);
  let hereLabel = FALLBACK.city.toUpperCase();
  let homeYaw = FALLBACK.coords[0];
  let homePitch = FALLBACK.coords[1] * TILT_PER_LATITUDE;
  const start = performance.now();
  const swayYaw = (now: number) => homeYaw + (reducedMotion.matches ? 0 : SWAY_DEGREES * Math.sin(((now - start) / SWAY_PERIOD_MS) * Math.PI * 2));

  let yaw = homeYaw;
  let pitch = homePitch;
  let fling = { yaw: 0, pitch: 0 };
  let releasedAt = -Infinity;
  let size = 0;
  let ratio = 1;
  let palette = readPalette();
  let visible = false;
  let frame = 0;
  let last = 0;
  let drag: { x: number; y: number; yaw: number; pitch: number; t: number; vYaw: number; vPitch: number } | undefined;

  function readPalette() {
    const css = getComputedStyle(canvas);
    const v = (name: string) => css.getPropertyValue(name).trim();
    return { dot: v("--globe-dot"), rim: v("--globe-rim"), glow: v("--globe-glow"), here: v("--globe-here"), label: v("--globe-label") };
  }

  /** Screen position of a point, and how directly it faces the viewer (above 0 is the near side). */
  const project = (v: Vec) => {
    const cy = Math.cos(yaw * RAD);
    const sy = Math.sin(yaw * RAD);
    const cp = Math.cos(pitch * RAD);
    const sp = Math.sin(pitch * RAD);
    const x = v[0] * cy + v[1] * sy;
    const right = -v[0] * sy + v[1] * cy;
    const depth = x * cp + v[2] * sp;
    const up = -x * sp + v[2] * cp;
    const radius = size * 0.46;
    return { x: size / 2 + right * radius, y: size / 2 - up * radius, depth };
  };

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    size = rect.width;
    ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size * ratio);
    canvas.height = Math.round(size * ratio);
    palette = readPalette();
    draw(performance.now());
  };

  function drawDots() {
    const radius = size * 0.46;
    const centre = size / 2;
    const cy = Math.cos(yaw * RAD);
    const sy = Math.sin(yaw * RAD);
    const cp = Math.cos(pitch * RAD);
    const sp = Math.sin(pitch * RAD);
    const dotSize = Math.max(0.9, size / 440);
    // Five bands of brightness, one fill each: the far edge of the near side fades out.
    const bands: Path2D[] = Array.from({ length: 5 }, () => new Path2D());
    for (let i = 0; i < count; i++) {
      const c = Math.cos(lon[i]);
      const s = Math.sin(lon[i]);
      const x = cosLat[i] * (c * cy + s * sy);
      const right = cosLat[i] * (-c * sy + s * cy);
      const depth = x * cp + sinLat[i] * sp;
      if (depth <= 0.02) continue;
      const up = -x * sp + sinLat[i] * cp;
      const r = dotSize * (0.55 + 0.45 * depth);
      const px = centre + right * radius;
      const py = centre - up * radius;
      const band = bands[Math.min(4, Math.floor(depth * 5))];
      band.moveTo(px + r, py);
      band.arc(px, py, r, 0, Math.PI * 2);
    }
    ctx.fillStyle = palette.dot;
    bands.forEach((band, i) => {
      ctx.globalAlpha = 0.18 + (i / 4) * 0.82;
      ctx.fill(band);
    });
    ctx.globalAlpha = 1;
  }

  /** The pin for where I am now: a dot with ripples spreading from it, and a label. */
  function drawHere(now: number) {
    const p = project(here);
    if (p.depth < 0.1) return;
    const fade = Math.min(1, (p.depth - 0.1) / 0.25);
    ctx.save();
    ctx.strokeStyle = palette.here;
    ctx.fillStyle = palette.here;
    if (!reducedMotion.matches) {
      for (const offset of [0, 0.5]) {
        const wave = (((now - start) / RIPPLE_MS + offset) % 1);
        ctx.lineWidth = 1.5;
        ctx.globalAlpha = fade * (1 - wave) * 0.7;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 5 + (1 - (1 - wave) ** 2) * size * 0.06, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = fade;
    ctx.shadowColor = palette.here;
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    const big = Math.max(10, Math.round(size / 42));
    const small = Math.max(8, Math.round(size / 62));
    ctx.textBaseline = "alphabetic";
    ctx.font = `500 ${big}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
    ctx.fillStyle = palette.label;
    ctx.fillText(hereLabel, p.x + 14, p.y - 2);
    ctx.font = `500 ${small}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
    ctx.fillStyle = palette.here;
    ctx.fillText(HERE_NOTE, p.x + 14, p.y + small + 2);
    ctx.restore();
  }

  function draw(now: number) {
    if (size === 0) return;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, size, size);
    const centre = size / 2;
    const radius = size * 0.46;
    // A soft glow behind the globe, and its rim.
    const glow = ctx.createRadialGradient(centre, centre, radius * 0.6, centre, centre, radius * 1.12);
    glow.addColorStop(0, "transparent");
    glow.addColorStop(0.75, palette.glow);
    glow.addColorStop(1, "transparent");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, size, size);
    // Light from the upper left, so it reads as a ball rather than a disc.
    const shade = ctx.createRadialGradient(centre - radius * 0.4, centre - radius * 0.45, 0, centre, centre, radius);
    shade.addColorStop(0, palette.glow);
    shade.addColorStop(1, "transparent");
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.arc(centre, centre, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = palette.rim;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(centre, centre, radius, 0, Math.PI * 2);
    ctx.stroke();
    drawDots();
    drawHere(now);
  }

  const tick = (now: number) => {
    const dt = Math.min(64, now - last);
    last = now;
    if (!drag) {
      // A fling carries on and slows. The globe stays where it was left for a while, then drifts back to the pin.
      const slow = Math.exp(-dt / FLING_DECAY_MS);
      yaw += fling.yaw * dt;
      pitch = clampPitch(pitch + fling.pitch * dt);
      fling = { yaw: fling.yaw * slow, pitch: fling.pitch * slow };
      if (now - releasedAt > HOLD_MS) {
        yaw += turnBetween(yaw, swayYaw(now)) * Math.min(1, dt / RETURN_MS);
        pitch += (homePitch - pitch) * Math.min(1, dt / RETURN_MS);
      }
    }
    draw(now);
    frame = visible ? requestAnimationFrame(tick) : 0;
  };

  const play = () => {
    if (frame || !visible) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  };

  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting && document.visibilityState === "visible";
    if (visible) play();
  }).observe(canvas);
  document.addEventListener("visibilitychange", () => {
    visible = document.visibilityState === "visible" && canvas.getBoundingClientRect().top < window.innerHeight;
    if (visible) play();
  });

  // Drag to turn, as if holding the globe: the land under the pointer moves with it, sideways and up and down.
  canvas.addEventListener("pointerdown", (event) => {
    drag = { x: event.clientX, y: event.clientY, yaw, pitch, t: event.timeStamp, vYaw: 0, vPitch: 0 };
    fling = { yaw: 0, pitch: 0 };
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // Some in-app browsers refuse capture; dragging still works while the pointer stays on the globe.
    }
    canvas.classList.add("is-dragging");
  });
  canvas.addEventListener("pointermove", (event) => {
    if (!drag) return;
    const degreesPerPixel = 180 / (Math.PI * size * 0.46);
    const nextYaw = drag.yaw - (event.clientX - drag.x) * degreesPerPixel;
    const nextPitch = clampPitch(drag.pitch + (event.clientY - drag.y) * degreesPerPixel);
    const dt = Math.max(1, event.timeStamp - drag.t);
    // Smoothed, so the speed on letting go is the recent movement rather than the last jittery step.
    drag.vYaw = drag.vYaw * 0.6 + ((nextYaw - yaw) / dt) * 0.4;
    drag.vPitch = drag.vPitch * 0.6 + ((nextPitch - pitch) / dt) * 0.4;
    drag.t = event.timeStamp;
    yaw = nextYaw;
    pitch = nextPitch;
    if (!frame) draw(performance.now());
  });
  const release = (event: PointerEvent) => {
    if (!drag) return;
    // A pointer held still before letting go should not fling.
    const still = event.timeStamp - drag.t > 80;
    const cap = (v: number) => (still ? 0 : Math.max(-0.5, Math.min(0.5, v)));
    fling = { yaw: cap(drag.vYaw), pitch: cap(drag.vPitch) };
    releasedAt = performance.now();
    drag = undefined;
    canvas.classList.remove("is-dragging");
  };
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);

  new ResizeObserver(resize).observe(canvas);

  // Ask where I am now; the globe turns there. Without an answer it stays on the fallback.
  fetch(LOCATION_URL)
    .then((response) => (response.ok ? response.json() : null))
    .then((found: { city?: unknown; lon?: unknown; lat?: unknown } | null) => {
      if (!found || typeof found.city !== "string" || typeof found.lon !== "number" || typeof found.lat !== "number") return;
      here = toVec([found.lon, found.lat]);
      hereLabel = found.city.toUpperCase();
      homeYaw = found.lon;
      homePitch = found.lat * TILT_PER_LATITUDE;
      if (!frame) draw(performance.now());
    })
    .catch(() => {});
}
