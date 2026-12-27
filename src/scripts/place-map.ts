import { geoMercator, type GeoProjection } from "d3-geo";
import type { DetailScene, DetailView, GroupHandover } from "./detail-scene";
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
const MAX_PIXEL_RATIO = 1.5;
const LABEL_GAP_PX = 14;
const LABEL_HEIGHT_PX = 12;

function pinLabel(id: PlaceId): string {
  return places[places[id].within ?? id].name.toUpperCase();
}

/** The places a hovered item points at; a region points at each place it spans. */
function hoveredPlaces(scene: MapScene): PlaceId[] {
  if (!scene.hover || scene.hover === scene.focus) return [];
  return places[scene.hover].spans ?? [scene.hover];
}

/** Every pin to draw, most important first; a place inside a city takes over that city's pin, and a focused region shows only the places it spans. */
function shownPins(scene: MapScene): PlaceId[] {
  const active = [scene.focus, ...hoveredPlaces(scene), scene.route?.from, scene.route?.to].filter(
    (id): id is PlaceId => id !== undefined && !places[id].spans,
  );
  const takenOver = new Set(active.map((id) => places[id].within));
  const focusedRegion = scene.focus && places[scene.focus].spans;
  const cities = CITY_PINS.filter(
    (city) => (!takenOver.has(city) || active.includes(city)) && (!focusedRegion || focusedRegion.includes(city)),
  );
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

/** Whether a pin's label, drawn to its right, would run into another pin. */
function labelRunsIntoPin(pin: PlacedPin, pins: PlacedPin[], labelWidth: number): boolean {
  const labelEnd = pin.x + LABEL_GAP_PX + labelWidth;
  return pins.some(
    (other) => other !== pin && other.x > pin.x && other.x - LABEL_HEIGHT_PX < labelEnd && Math.abs(other.y - pin.y) < LABEL_HEIGHT_PX,
  );
}

export interface MapScene {
  camera: Camera;
  route?: Route;
  /** How much of the route is drawn, from its start: 0 to 1. */
  routeDrawn?: number;
  /** A ripple spreading out from the focused pin, from 0 to 1. */
  pulse?: number;
  focus?: PlaceId;
  hover?: PlaceId;
  tilt?: Tilt;
  detail?: { scene: DetailScene; view: DetailView; mix: number; group: string; handover?: GroupHandover };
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

/** The land outline in flat Mercator units, so each frame only needs one transform to place it. */
function planePathOf(land: LandShape): Path2D {
  const path = new Path2D();
  for (const polygon of land.coordinates) {
    for (const ring of polygon) {
      ring.forEach((point, i) => {
        const [u, v] = toPlane(point as LonLat);
        if (i === 0) path.moveTo(u, v);
        else path.lineTo(u, v);
      });
      path.closePath();
    }
  }
  return path;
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

function resizeCanvas(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  if (ctx.canvas.width !== width) ctx.canvas.width = width;
  if (ctx.canvas.height !== height) ctx.canvas.height = height;
}

export class PlaceMap {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly mask: CanvasRenderingContext2D;
  private readonly dotLayer: CanvasRenderingContext2D;
  private readonly landPlane: Path2D;
  private dotLayerKey = "";
  private cachedDotPattern?: { key: string; pattern: CanvasPattern };
  private ratio = 1;
  private palette: Palette;
  private projection: GeoProjection = geoMercator();
  width = 0;
  height = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    land: LandShape,
  ) {
    this.ctx = canvas.getContext("2d")!;
    this.mask = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    this.dotLayer = document.createElement("canvas").getContext("2d")!;
    this.landPlane = planePathOf(land);
    this.palette = readPalette(canvas);
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
    this.ratio = ratio;
    this.width = rect.width;
    this.height = rect.height;
    this.canvas.width = Math.round(rect.width * ratio);
    this.canvas.height = Math.round(rect.height * ratio);
    this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.refreshPalette();
  }

  refreshPalette(): void {
    this.palette = readPalette(this.canvas);
  }

  cameraFor(view: ViewId, extent: Extent): Camera {
    const { west, south, east, north } = views[view];
    const corners = { type: "MultiPoint", coordinates: [[west, south], [west, north], [east, north], [east, south]] };
    const fitted = geoMercator().fitExtent(extent, corners as any);
    return { center: fitted.invert!([this.width / 2, this.height / 2]) as LonLat, scale: fitted.scale() };
  }

  cameraAt(point: LonLat, anchor: [number, number], scale: number): Camera {
    const placed = geoMercator().center(point).scale(scale).translate(anchor);
    return { center: placed.invert!([this.width / 2, this.height / 2]) as LonLat, scale };
  }

  screenPoint(camera: Camera, point: LonLat): [number, number] {
    return this.projectionFor(camera)(point)!;
  }

  groundAt(camera: Camera, point: [number, number]): LonLat {
    return this.projectionFor(camera).invert!(point) as LonLat;
  }

  private projectionFor(camera: Camera): GeoProjection {
    return geoMercator().center(camera.center).scale(camera.scale).translate([this.width / 2, this.height / 2]);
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
      if (scene.route && (scene.routeDrawn ?? 1) > 0) this.drawRoute(scene.route, scene.routeDrawn ?? 1);
      this.ctx.restore();
      this.ctx.globalAlpha = 1 - detailMix;
      this.drawPins(scene, tilt);
      this.ctx.globalAlpha = 1;
    }
    if (scene.detail && detailMix > 0) scene.detail.scene.draw(this.ctx, scene.detail.view, detailMix, scene.detail.group, scene.detail.handover);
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
    const key = [...this.projection.center(), this.projection.scale(), x0, y0, cols, rows, this.ratio, this.palette.dot].join();
    if (key !== this.dotLayerKey) {
      this.paintDotLayer(x0, y0, cols, rows);
      this.dotLayerKey = key;
    }
    this.ctx.drawImage(this.dotLayer.canvas, x0, y0, cols * DOT_SPACING, rows * DOT_SPACING);
  }

  /** Paints one dot per land cell: a dot pattern cut to a one-pixel-per-cell land mask. */
  private paintDotLayer(x0: number, y0: number, cols: number, rows: number): void {
    resizeCanvas(this.mask, cols, rows);
    this.mask.clearRect(0, 0, cols, rows);
    const k = this.projection.scale() / DOT_SPACING;
    const [uc, vc] = toPlane(this.projection.center() as LonLat);
    this.mask.setTransform(k, 0, 0, -k, (this.width / 2 - x0) / DOT_SPACING - k * uc, (this.height / 2 - y0) / DOT_SPACING + k * vc);
    this.mask.fill(this.landPlane);
    this.mask.setTransform(1, 0, 0, 1, 0, 0);
    const cells = this.mask.getImageData(0, 0, cols, rows);
    for (let i = 3; i < cells.data.length; i += 4) cells.data[i] = cells.data[i] < 64 ? 0 : 255;
    this.mask.putImageData(cells, 0, 0);

    const cellPx = Math.round(DOT_SPACING * this.ratio);
    const layer = this.dotLayer;
    resizeCanvas(layer, cols * cellPx, rows * cellPx);
    layer.globalCompositeOperation = "copy";
    layer.fillStyle = this.dotPattern(cellPx);
    layer.fillRect(0, 0, layer.canvas.width, layer.canvas.height);
    layer.globalCompositeOperation = "destination-in";
    layer.imageSmoothingEnabled = false;
    layer.drawImage(this.mask.canvas, 0, 0, layer.canvas.width, layer.canvas.height);
    layer.globalCompositeOperation = "source-over";
  }

  private dotPattern(cellPx: number): CanvasPattern {
    const key = `${cellPx}:${this.palette.dot}`;
    if (this.cachedDotPattern?.key !== key) this.cachedDotPattern = { key, pattern: this.drawDotPattern(cellPx) };
    return this.cachedDotPattern.pattern;
  }

  private drawDotPattern(cellPx: number): CanvasPattern {
    const tile = document.createElement("canvas");
    tile.width = tile.height = cellPx;
    const tileCtx = tile.getContext("2d")!;
    tileCtx.fillStyle = this.palette.dot;
    tileCtx.beginPath();
    tileCtx.arc(cellPx / 2, cellPx / 2, DOT_RADIUS * this.ratio, 0, Math.PI * 2);
    tileCtx.fill();
    return this.dotLayer.createPattern(tile, "repeat")!;
  }

  private drawRoute(route: Route, drawn: number): void {
    const from = this.project(route.from);
    const end = this.project(route.to);
    const to = [from[0] + (end[0] - from[0]) * drawn, from[1] + (end[1] - from[1]) * drawn];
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
    if (drawn < 1) {
      // The leading end of a route that is still drawing.
      ctx.fillStyle = this.palette.route;
      ctx.beginPath();
      ctx.arc(to[0], to[1], 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** A ring spreading out from a pin and fading as it goes. */
  private drawPulse(x: number, y: number, t: number, colour: string): void {
    const ctx = this.ctx;
    const spread = 1 - (1 - t) ** 3;
    ctx.save();
    ctx.strokeStyle = colour;
    ctx.lineWidth = 1.5 * (1 - t) + 0.5;
    ctx.globalAlpha *= 1 - t;
    ctx.beginPath();
    ctx.arc(x, y, 11 + spread * 34, 0, Math.PI * 2);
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
    const hovered = hoveredPlaces(scene);
    const kept = withoutOverlaps(placed);
    for (const pin of kept) {
      const { id, x, y } = pin;
      const isFocus = id === scene.focus;
      const isHover = hovered.includes(id);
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
      if (isFocus && scene.pulse !== undefined) this.drawPulse(x, y, scene.pulse, colour);
      if (!isFocus) this.drawLabel(pin, kept);
    }
  }

  private drawLabel(pin: PlacedPin, pins: PlacedPin[]): void {
    const ctx = this.ctx;
    const label = pinLabel(pin.id);
    const onLeft = labelRunsIntoPin(pin, pins, ctx.measureText(label).width);
    ctx.textAlign = onLeft ? "right" : "left";
    ctx.fillText(label, pin.x + (onLeft ? -LABEL_GAP_PX : LABEL_GAP_PX), pin.y);
  }
}
