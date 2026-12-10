import { geoMercator, geoPath, type GeoProjection } from "d3-geo";
import { flights, places, views, type LonLat, type PlaceId, type Route, type ViewId } from "../data/portfolio";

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

export interface MapScene {
  camera: Camera;
  flightProgress: number;
  route?: Route;
  focus?: PlaceId;
  hover?: PlaceId;
}

interface Palette {
  dot: string;
  route: string;
  routeTrail: string;
  label: string;
  pin: string;
}

function readPalette(el: HTMLElement): Palette {
  const css = getComputedStyle(el);
  const v = (name: string) => css.getPropertyValue(name).trim();
  return { dot: v("--map-dot"), route: v("--map-route"), routeTrail: v("--map-route-trail"), label: v("--map-label"), pin: v("--map-pin") };
}

export function blendCameras(a: Camera, b: Camera, t: number): Camera {
  const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  return {
    center: [a.center[0] + (b.center[0] - a.center[0]) * eased, a.center[1] + (b.center[1] - a.center[1]) * eased],
    scale: a.scale * Math.pow(b.scale / a.scale, eased),
  };
}

function arcPoint(from: [number, number], to: [number, number], t: number, lift: number): [number, number] {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const control: [number, number] = [(from[0] + to[0]) / 2 + dy * lift, (from[1] + to[1]) / 2 - dx * lift];
  const u = 1 - t;
  return [u * u * from[0] + 2 * u * t * control[0] + t * t * to[0], u * u * from[1] + 2 * u * t * control[1] + t * t * to[1]];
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

  project(place: PlaceId): [number, number] {
    return this.projection(places[place].coords)!;
  }

  render(scene: MapScene): void {
    if (this.width === 0 || this.height === 0) return;
    this.projection = geoMercator().center(scene.camera.center).scale(scene.camera.scale).translate([this.width / 2, this.height / 2]);
    this.ctx.clearRect(0, 0, this.width, this.height);
    this.drawLandDots();
    flights.forEach((flight, i) => this.drawRoute(flight, Math.min(1, Math.max(0, scene.flightProgress - i)), true));
    if (scene.route) this.drawRoute(scene.route, 1, false);
    this.drawPins(scene);
  }

  private drawLandDots(): void {
    const cols = Math.ceil(this.width / DOT_SPACING);
    const rows = Math.ceil(this.height / DOT_SPACING);
    this.mask.canvas.width = cols;
    this.mask.canvas.height = rows;
    const small = geoMercator()
      .center(this.projection.center())
      .scale(this.projection.scale() / DOT_SPACING)
      .translate([this.width / 2 / DOT_SPACING, this.height / 2 / DOT_SPACING]);
    this.mask.beginPath();
    geoPath(small, this.mask)(this.land as any);
    this.mask.fill();
    const alpha = this.mask.getImageData(0, 0, cols, rows).data;
    this.ctx.fillStyle = this.palette.dot;
    this.ctx.beginPath();
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        if (alpha[(y * cols + x) * 4 + 3] < 64) continue;
        const cx = (x + 0.5) * DOT_SPACING;
        const cy = (y + 0.5) * DOT_SPACING;
        this.ctx.moveTo(cx + DOT_RADIUS, cy);
        this.ctx.arc(cx, cy, DOT_RADIUS, 0, Math.PI * 2);
      }
    }
    this.ctx.fill();
  }

  private drawRoute(route: Route, progress: number, settles: boolean): void {
    if (progress <= 0) return;
    const from = this.project(route.from);
    const to = this.project(route.to);
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = settles && progress >= 1 ? this.palette.routeTrail : this.palette.route;
    ctx.lineWidth = 1.75;
    ctx.lineCap = "round";
    if (route.mode === "road") ctx.setLineDash([3, 5]);
    const lift = route.mode === "flight" ? 0.18 : 0;
    const steps = 64;
    ctx.beginPath();
    ctx.moveTo(from[0], from[1]);
    for (let s = 1; s <= Math.ceil(steps * progress); s++) {
      const [x, y] = arcPoint(from, to, Math.min(progress, s / steps), lift);
      ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  private drawPins(scene: MapScene): void {
    const extra = [scene.route?.from, scene.route?.to, scene.focus].filter((id): id is PlaceId => id !== undefined);
    const shown = [...new Set<PlaceId>(["auckland", "sydney", ...extra])];
    const ctx = this.ctx;
    ctx.font = "500 12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    ctx.textBaseline = "middle";
    for (const id of shown) {
      const [x, y] = this.project(id);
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
      if (!isFocus) ctx.fillText(places[id].name.toUpperCase(), x + 14, y);
    }
  }
}
