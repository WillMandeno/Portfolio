import { spherePoint, type GlobeDots } from "../lib/sphere-points";

export interface GlobePin {
  label: string;
  coords: [number, number];
}

export interface GlobeOptions {
  /** How much bigger than fitting the canvas the globe is drawn; above 1 it is cropped at the edges. */
  zoom?: number;
  /** A smaller line under each pin's label, such as "CURRENT LOCATION". */
  note?: string;
  /** How far it tips towards the place's latitude: 1 puts the place in the middle. */
  tilt?: number;
}

export interface Globe {
  /** Marks these pins and turns the globe to face the centre. */
  show(pins: GlobePin[], centre: [number, number]): void;
  /** Re-reads the colours, after the section colour changes. */
  refreshPalette(): void;
}

/** The globe sways gently either side of what it shows, tipped towards its latitude, so the pins stay in view. */
const DEFAULT_TILT = 0.55;
const SWAY_DEGREES = 22;
const SWAY_PERIOD_MS = 36_000;
/** How quickly a fling slows, how long the globe stays where it was left, and how slowly it then drifts back. */
const FLING_DECAY_MS = 350;
const HOLD_MS = 4000;
const RETURN_MS = 2500;
/** How quickly it turns to a newly shown place. */
const TURN_MS = 600;
const RIPPLE_MS = 2600;
const RAD = Math.PI / 180;
const FONT = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

type Vec = [number, number, number];

const toVec = ([lon, lat]: [number, number]): Vec => [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD)];

const clampPitch = (pitch: number) => Math.max(-70, Math.min(70, pitch));

/** The shortest turn, in degrees, from one heading to another. */
const turnBetween = (from: number, to: number) => ((((to - from) % 360) + 540) % 360) - 180;

/**
 * A globe of land dots on a canvas, swaying gently around the pins it shows. Drag it to turn it;
 * let go and it drifts back. It only animates while on screen. Its colours come from the
 * canvas's --globe-* custom properties.
 */
export function createGlobe(canvas: HTMLCanvasElement, dots: GlobeDots, options: GlobeOptions = {}): Globe {
  const zoom = options.zoom ?? 1;
  const tilt = options.tilt ?? DEFAULT_TILT;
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

  let pins: { label: string; v: Vec }[] = [];
  let homeYaw = 0;
  let homePitch = 0;
  let shown = false;
  const start = performance.now();
  const swayYaw = (now: number) => homeYaw + (reducedMotion.matches ? 0 : SWAY_DEGREES * Math.sin(((now - start) / SWAY_PERIOD_MS) * Math.PI * 2));

  let yaw = 0;
  let pitch = 0;
  let fling = { yaw: 0, pitch: 0 };
  let releasedAt = -Infinity;
  /** While turning to a newly shown place, the globe eases there faster than its usual drift. */
  let turningUntil = 0;
  let width = 0;
  let height = 0;
  let ratio = 1;
  let palette = readPalette();
  let visible = false;
  let frame = 0;
  let last = 0;
  let drag: { x: number; y: number; yaw: number; pitch: number; t: number; vYaw: number; vPitch: number } | undefined;

  const radius = () => Math.min(width, height) * 0.46 * zoom;

  function readPalette() {
    const css = getComputedStyle(canvas);
    const v = (name: string) => css.getPropertyValue(name).trim();
    return { dot: v("--globe-dot"), rim: v("--globe-rim"), glow: v("--globe-glow"), pin: v("--globe-here"), label: v("--globe-label") };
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
    return { x: width / 2 + right * radius(), y: height / 2 - up * radius(), depth };
  };

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    width = rect.width;
    height = rect.height;
    ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    palette = readPalette();
    draw(performance.now());
  };

  function drawDots() {
    const r0 = radius();
    const cx = width / 2;
    const cyCentre = height / 2;
    const cy = Math.cos(yaw * RAD);
    const sy = Math.sin(yaw * RAD);
    const cp = Math.cos(pitch * RAD);
    const sp = Math.sin(pitch * RAD);
    const dotSize = Math.max(0.9, (r0 * 2) / 400);
    // Five bands of brightness, one fill each: the far edge of the near side fades out.
    const bands: Path2D[] = Array.from({ length: 5 }, () => new Path2D());
    for (let i = 0; i < count; i++) {
      const c = Math.cos(lon[i]);
      const s = Math.sin(lon[i]);
      const x = cosLat[i] * (c * cy + s * sy);
      const depth = x * cp + sinLat[i] * sp;
      if (depth <= 0.02) continue;
      const right = cosLat[i] * (-c * sy + s * cy);
      const up = -x * sp + sinLat[i] * cp;
      const px = cx + right * r0;
      const py = cyCentre - up * r0;
      if (px < -4 || px > width + 4 || py < -4 || py > height + 4) continue;
      const r = dotSize * (0.55 + 0.45 * depth);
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

  /** Each pin: a dot with ripples spreading from it, and its label beside it. */
  function drawPins(now: number) {
    const big = Math.max(10, Math.round(Math.min(width, height) / 42));
    const small = Math.max(8, Math.round(Math.min(width, height) / 62));
    for (const pin of pins) {
      const p = project(pin.v);
      if (p.depth < 0.1) continue;
      const fade = Math.min(1, (p.depth - 0.1) / 0.25);
      ctx.save();
      ctx.strokeStyle = palette.pin;
      ctx.fillStyle = palette.pin;
      if (!reducedMotion.matches) {
        for (const offset of [0, 0.5]) {
          const wave = ((now - start) / RIPPLE_MS + offset) % 1;
          ctx.lineWidth = 1.5;
          ctx.globalAlpha = fade * (1 - wave) * 0.7;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 5 + (1 - (1 - wave) ** 2) * Math.max(24, radius() * 0.13), 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      ctx.globalAlpha = fade;
      ctx.shadowColor = palette.pin;
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.textBaseline = "alphabetic";
      ctx.font = `500 ${big}px ${FONT}`;
      const labelWidth = ctx.measureText(pin.label).width;
      // Put the label on the left of the pin when it would run off the right edge.
      const onLeft = p.x + 14 + labelWidth > width - 8;
      ctx.textAlign = onLeft ? "right" : "left";
      const tx = onLeft ? p.x - 14 : p.x + 14;
      ctx.fillStyle = palette.label;
      ctx.fillText(pin.label, tx, options.note ? p.y - 2 : p.y + big * 0.35);
      if (options.note) {
        ctx.font = `500 ${small}px ${FONT}`;
        ctx.fillStyle = palette.pin;
        ctx.fillText(options.note, tx, p.y + small + 2);
      }
      ctx.restore();
    }
  }

  function draw(now: number) {
    if (width === 0 || height === 0) return;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const cx = width / 2;
    const cy = height / 2;
    const r = radius();
    // A soft glow behind the globe, and its rim.
    const glow = ctx.createRadialGradient(cx, cy, r * 0.6, cx, cy, r * 1.12);
    glow.addColorStop(0, "transparent");
    glow.addColorStop(0.75, palette.glow);
    glow.addColorStop(1, "transparent");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);
    // Light from the upper left, so it reads as a ball rather than a disc.
    const shade = ctx.createRadialGradient(cx - r * 0.4, cy - r * 0.45, 0, cx, cy, r);
    shade.addColorStop(0, palette.glow);
    shade.addColorStop(1, "transparent");
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = palette.rim;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    drawDots();
    drawPins(now);
  }

  const tick = (now: number) => {
    const dt = Math.min(64, now - last);
    last = now;
    if (!drag) {
      // A fling carries on and slows. The globe stays where it was left for a while, then drifts back to the pins.
      const slow = Math.exp(-dt / FLING_DECAY_MS);
      yaw += fling.yaw * dt;
      pitch = clampPitch(pitch + fling.pitch * dt);
      fling = { yaw: fling.yaw * slow, pitch: fling.pitch * slow };
      if (now - releasedAt > HOLD_MS) {
        const pace = Math.min(1, dt / (now < turningUntil ? TURN_MS / 3 : RETURN_MS));
        yaw += turnBetween(yaw, swayYaw(now)) * pace;
        pitch += (homePitch - pitch) * pace;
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
    const box = canvas.getBoundingClientRect();
    visible = document.visibilityState === "visible" && box.height > 0 && box.top < window.innerHeight && box.bottom > 0;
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
    const degreesPerPixel = 180 / (Math.PI * radius());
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

  return {
    show(nextPins, centre) {
      pins = nextPins.map((pin) => ({ label: pin.label, v: toVec(pin.coords) }));
      homeYaw = centre[0];
      homePitch = centre[1] * tilt;
      releasedAt = -Infinity;
      fling = { yaw: 0, pitch: 0 };
      if (!shown || reducedMotion.matches) {
        // The first place is faced straight away; later ones are turned to.
        yaw = homeYaw;
        pitch = homePitch;
        shown = true;
      } else {
        turningUntil = performance.now() + TURN_MS * 2;
      }
      palette = readPalette();
      draw(performance.now());
    },
    refreshPalette() {
      palette = readPalette();
      if (!frame) draw(performance.now());
    },
  };
}
