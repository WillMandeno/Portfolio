import { geoMercator, geoPath, type GeoProjection } from "d3-geo";
import type { DetailScene, DetailView } from "./detail-scene";
import { places, views, type LonLat, type PlaceId, type Route, type ViewId } from "../data/portfolio";

const DOT_SPACING = 7;
const DOT_RADIUS = 1.4;

export interface LandShape {
  type: "MultiPolygon";
  coordinates: number[][][][];
}

export interface Camera {
  center: LonLat;
  scale: number;
}

export type Extent = [[number, number], [number, number]];

export interface Tilt {
  anchor: [number, number];
  yaw: number;
  pitch: number;
}

interface Bounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function tiltMatrix({ anchor: [ax, ay], yaw, pitch }: Tilt): DOMMatrix {
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const squash = Math.cos(pitch);
  const ground = new DOMMatrix([cos, -sin * squash, sin, cos * squash, 0, 0]);
  return new DOMMatrix().translate(ax, ay).multiply(ground).translate(-ax, -ay);
}

const CITY_PINS: PlaceId[] = ["auckland", "sydney"];
const PIN_MERGE_PX = 24;

function pinLabel(id: PlaceId): string {
  return places[places[id].within ?? id].name.toUpperCase();
}

/** Every pin to draw, most important first; a place inside a city takes over that city's pin. */
function shownPins(scene: MapScene): PlaceId[] {
  const active = [scene.focus, scene.hover, scene.route?.from, scene.route?.to].filter((id): id is PlaceId => id !== undefined);
  const takenOver = new Set(active.map((id) => places[id].within));
  const cities = CITY_PINS.filter((city) => !takenOver.has(city) || active.includes(city));
  return [...new Set([...active, ...cities])];
}

type PlacedPin = { id: PlaceId; x: number; y: number };

/** Drops each pin that would sit on top of a more important one. */
function withoutOverlaps(pins: PlacedPin[]): PlacedPin[] {
  const kept: PlacedPin[] = [];
  for (const pin of pins) {
    if (!kept.some((other) => Math.hypot(other.x - pin.x, other.y - pin.y) < PIN_MERGE_PX)) kept.push(pin);
  }
  return kept;
}

export interface MapScene {
  camera: Camera;
  route?: Route;
  focus?: PlaceId;
  hover?: PlaceId;
  tilt?: Tilt;
  detail?: { scene: DetailScene; view: DetailView; mix: number };
}

interface Palette {
  dot: string;
  route: string;
  label: string;
  pin: string;
}

function readPalette(el: HTMLElement): Palette {
  const css = getComputedStyle(el);
  const v = (name: string) => css.getPropertyValue(name).trim();
  return { dot: v("--map-dot"), route: v("--map-route"), label: v("--map-label"), pin: v("--map-pin") };
}

export interface CameraPath {
  at(t: number): Camera;
  length: number;
}

const ZOOM_CURVATURE = 1.2;
const DEGREES = 180 / Math.PI;

function toPlane([lon, lat]: LonLat): [number, number] {
  return [lon / DEGREES, Math.log(Math.tan(Math.PI / 4 + lat / DEGREES / 2))];
}

function fromPlane([u, v]: [number, number]): LonLat {
  return [u * DEGREES, (2 * Math.atan(Math.exp(v)) - Math.PI / 2) * DEGREES];
}

/** Smooth pan-and-zoom between two cameras (van Wijk & Nuij), zooming out only as far as the distance needs. */
export function cameraPath(from: Camera, to: Camera, viewWidth: number): CameraPath {
  const rho = ZOOM_CURVATURE;
  const [u0, v0] = toPlane(from.center);
  const [u1, v1] = toPlane(to.center);
  const w0 = viewWidth / from.scale;
  const w1 = viewWidth / to.scale;
  const du = u1 - u0;
  const dv = v1 - v0;
  const d = Math.hypot(du, dv);
  const camera = (u: number, v: number, w: number): Camera => ({ center: fromPlane([u, v]), scale: viewWidth / w });
  if (d < 1e-9) {
    const length = Math.log(w1 / w0) / rho;
    return { length: Math.abs(length), at: (t) => camera(u0 + t * du, v0 + t * dv, w0 * Math.exp(rho * t * length)) };
  }
  const b0 = (w1 * w1 - w0 * w0 + rho ** 4 * d * d) / (2 * w0 * rho * rho * d);
  const b1 = (w1 * w1 - w0 * w0 - rho ** 4 * d * d) / (2 * w1 * rho * rho * d);
  const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0);
  const r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1);
  const length = (r1 - r0) / rho;
  return {
    length,
    at: (t) => {
      const r = rho * t * length + r0;
      const along = (w0 / (rho * rho * d)) * (Math.cosh(r0) * Math.tanh(r) - Math.sinh(r0));
      return camera(u0 + along * du, v0 + along * dv, (w0 * Math.cosh(r0)) / Math.cosh(r));
    },
  };
}

export class PlaceMap {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly mask: CanvasRenderingContext2D;
  private palette: Palette;
  private projection: GeoProjection = geoMercator();
  width = 0;
  height = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly land: LandShape,
  ) {
    this.ctx = canvas.getContext("2d")!;
    this.mask = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    this.palette = readPalette(canvas);
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    this.width = rect.width;
    this.height = rect.height;
    this.canvas.width = Math.round(rect.width * ratio);
    this.canvas.height = Math.round(rect.height * ratio);
    this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.palette = readPalette(this.canvas);
  }

  cameraFor(view: ViewId, extent: Extent): Camera {
    const { west, south, east, north } = views[view];
    const box = { type: "Polygon", coordinates: [[[west, south], [west, north], [east, north], [east, south], [west, south]]] };
    const fitted = geoMercator().fitExtent(extent, box as any);
    return { center: fitted.invert!([this.width / 2, this.height / 2]) as LonLat, scale: fitted.scale() };
  }

  cameraAt(point: LonLat, anchor: [number, number], scale: number): Camera {
    const placed = geoMercator().center(point).scale(scale).translate(anchor);
    return { center: placed.invert!([this.width / 2, this.height / 2]) as LonLat, scale };
  }

  screenPoint(camera: Camera, point: LonLat): [number, number] {
    return geoMercator().center(camera.center).scale(camera.scale).translate([this.width / 2, this.height / 2])(point)!;
  }

  project(place: PlaceId): [number, number] {
    return this.projection(places[place].coords)!;
  }

  render(scene: MapScene): void {
    if (this.width === 0 || this.height === 0) return;
    this.projection = geoMercator().center(scene.camera.center).scale(scene.camera.scale).translate([this.width / 2, this.height / 2]);
    this.ctx.clearRect(0, 0, this.width, this.height);
    const detailMix = scene.detail?.mix ?? 0;
    if (detailMix < 1) {
      const tilt = scene.tilt ? tiltMatrix(scene.tilt) : new DOMMatrix();
      this.ctx.save();
      this.ctx.globalAlpha = 1 - detailMix;
      this.ctx.transform(tilt.a, tilt.b, tilt.c, tilt.d, tilt.e, tilt.f);
      this.drawLandDots(this.groundBounds(tilt));
      if (scene.route) this.drawRoute(scene.route);
      this.ctx.restore();
      this.ctx.globalAlpha = 1 - detailMix;
      this.drawPins(scene, tilt);
      this.ctx.globalAlpha = 1;
    }
    if (scene.detail && detailMix > 0) scene.detail.scene.draw(this.ctx, scene.detail.view, detailMix);
  }

  private groundBounds(tilt: DOMMatrix): Bounds {
    const back = tilt.inverse();
    const corners = [[0, 0], [this.width, 0], [0, this.height], [this.width, this.height]].map(([x, y]) => back.transformPoint({ x, y }));
    const xs = corners.map((p) => p.x);
    const ys = corners.map((p) => p.y);
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  }

  private drawLandDots(bounds: Bounds): void {
    const x0 = Math.floor(bounds.x0 / DOT_SPACING) * DOT_SPACING;
    const y0 = Math.floor(bounds.y0 / DOT_SPACING) * DOT_SPACING;
    const cols = Math.ceil((bounds.x1 - x0) / DOT_SPACING);
    const rows = Math.ceil((bounds.y1 - y0) / DOT_SPACING);
    this.mask.canvas.width = cols;
    this.mask.canvas.height = rows;
    const small = geoMercator()
      .center(this.projection.center())
      .scale(this.projection.scale() / DOT_SPACING)
      .translate([(this.width / 2 - x0) / DOT_SPACING, (this.height / 2 - y0) / DOT_SPACING]);
    this.mask.beginPath();
    geoPath(small, this.mask)(this.land as any);
    this.mask.fill();
    const alpha = this.mask.getImageData(0, 0, cols, rows).data;
    this.ctx.fillStyle = this.palette.dot;
    this.ctx.beginPath();
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        if (alpha[(y * cols + x) * 4 + 3] < 64) continue;
        const cx = x0 + (x + 0.5) * DOT_SPACING;
        const cy = y0 + (y + 0.5) * DOT_SPACING;
        this.ctx.moveTo(cx + DOT_RADIUS, cy);
        this.ctx.arc(cx, cy, DOT_RADIUS, 0, Math.PI * 2);
      }
    }
    this.ctx.fill();
  }

  private drawRoute(route: Route): void {
    const from = this.project(route.from);
    const to = this.project(route.to);
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = this.palette.route;
    ctx.lineWidth = 1.75;
    ctx.lineCap = "round";
    ctx.setLineDash([3, 5]);
    ctx.beginPath();
    ctx.moveTo(from[0], from[1]);
    ctx.lineTo(to[0], to[1]);
    ctx.stroke();
    ctx.restore();
  }

  private drawPins(scene: MapScene, tilt: DOMMatrix): void {
    const ctx = this.ctx;
    ctx.font = "500 12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    ctx.textBaseline = "middle";
    const placed = shownPins(scene).map((id) => {
      const [px, py] = this.project(id);
      const { x, y } = tilt.transformPoint({ x: px, y: py });
      return { id, x, y };
    });
    for (const { id, x, y } of withoutOverlaps(placed)) {
      const isFocus = id === scene.focus;
      const isHover = id === scene.hover;
      const colour = isFocus || isHover ? this.palette.pin : this.palette.label;
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.arc(x, y, isFocus ? 4.5 : 3, 0, Math.PI * 2);
      ctx.fill();
      if (isFocus || isHover) {
        ctx.strokeStyle = colour;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(x, y, isFocus ? 11 : 8, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (!isFocus) ctx.fillText(pinLabel(id), x + 14, y);
    }
  }
}
