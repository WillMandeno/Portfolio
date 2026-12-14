import type { DetailData } from "../data/portfolio";

const GROUND_DOT_SPACING_M = 14;
const DOT_TILE_PX = 4;
const RIPPLE_WIDTH = 0.55;

type Point = [number, number];

export interface DetailView {
  anchor: Point;
  metresToPx: number;
  yaw: number;
  pitch: number;
  grow: number;
}

interface Building {
  ring: Point[];
  centroid: Point;
  height: number;
  reach: number;
  isFocus: boolean;
}

interface Palette {
  ground: string;
  road: string;
  green: string;
  wall: string;
  roof: string;
  edge: string;
  focus: string;
  focusRoof: string;
  panel: string;
}

function pairs(flat: number[]): Point[] {
  const points: Point[] = [];
  for (let i = 0; i < flat.length; i += 2) points.push([flat[i], flat[i + 1]]);
  return points;
}

function signedArea(ring: Point[]): number {
  let area = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % ring.length];
    area += x1 * y2 - x2 * y1;
  }
  return area / 2;
}

function counterClockwise(ring: Point[]): Point[] {
  return signedArea(ring) < 0 ? [...ring].reverse() : ring;
}

function centroidOf(ring: Point[]): Point {
  const sum = ring.reduce(([x, y], [px, py]) => [x + px, y + py], [0, 0]);
  return [sum[0] / ring.length, sum[1] / ring.length];
}

function riseAt(grow: number, reach: number): number {
  const front = grow * (1 + RIPPLE_WIDTH);
  const t = Math.min(1, Math.max(0, (front - reach) / RIPPLE_WIDTH));
  return t * t * (3 - 2 * t);
}

function groundDots(radius: number): Point[] {
  const dots: Point[] = [];
  for (let x = -radius; x <= radius; x += GROUND_DOT_SPACING_M) {
    for (let y = -radius; y <= radius; y += GROUND_DOT_SPACING_M) {
      if (Math.hypot(x, y) <= radius) dots.push([x, y]);
    }
  }
  return dots;
}

function dotPattern(ctx: CanvasRenderingContext2D, colour: string, ratio: number): CanvasPattern {
  const tile = document.createElement("canvas");
  tile.width = tile.height = Math.round(DOT_TILE_PX * ratio);
  const tileCtx = tile.getContext("2d")!;
  tileCtx.fillStyle = colour;
  tileCtx.beginPath();
  tileCtx.arc(tile.width / 2, tile.height / 2, 0.75 * ratio, 0, Math.PI * 2);
  tileCtx.fill();
  const pattern = ctx.createPattern(tile, "repeat")!;
  pattern.setTransform(new DOMMatrix().scale(1 / ratio));
  return pattern;
}

export class DetailScene {
  private readonly buildings: Building[];
  private readonly roads: Point[][];
  private readonly green: Point[][];
  private readonly dots: Point[];
  private readonly layer: CanvasRenderingContext2D;
  private patterns?: { wall: CanvasPattern; focus: CanvasPattern; ratio: number };
  readonly radius: number;

  constructor(
    data: DetailData,
    private readonly palette: Palette,
  ) {
    const shapes = data.buildings.map((b) => {
      const ring = counterClockwise(pairs(b.ring));
      return { ring, centroid: centroidOf(ring), height: b.h, isFocus: Boolean(b.focus) };
    });
    this.radius = Math.max(...shapes.map((b) => Math.hypot(...b.centroid)));
    this.buildings = shapes.map((b) => ({ ...b, reach: Math.hypot(...b.centroid) / this.radius }));
    this.roads = data.roads.map(pairs);
    this.green = data.green.map(pairs);
    this.dots = groundDots(this.radius);
    this.layer = document.createElement("canvas").getContext("2d")!;
  }

  focusTop(view: DetailView): Point {
    const focus = this.buildings.find((b) => b.isFocus)!;
    return this.projector(view)(focus.centroid[0], focus.centroid[1], focus.height * riseAt(view.grow, focus.reach));
  }

  draw(target: CanvasRenderingContext2D, view: DetailView, opacity: number): void {
    const { width, height } = target.canvas;
    const ratio = target.getTransform().a;
    this.prepareLayer(width, height, ratio);
    const ctx = this.layer;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const project = this.projector(view);
    this.drawGround(ctx, project);
    const isOnScreen = ([x, y]: Point) => x > -80 && x < width / ratio + 80 && y > -120 && y < height / ratio + 80;
    for (const building of this.sortedFarToNear(view)) {
      if (isOnScreen(project(building.centroid[0], building.centroid[1], 0))) this.drawBuilding(ctx, project, view, building);
    }
    this.fadeEdges(ctx, view);
    target.save();
    target.setTransform(1, 0, 0, 1, 0, 0);
    target.globalAlpha = opacity;
    target.drawImage(ctx.canvas, 0, 0);
    target.restore();
  }

  private prepareLayer(width: number, height: number, ratio: number): void {
    if (this.layer.canvas.width !== width || this.layer.canvas.height !== height) {
      this.layer.canvas.width = width;
      this.layer.canvas.height = height;
    }
    if (this.patterns?.ratio !== ratio) {
      this.patterns = { wall: dotPattern(this.layer, this.palette.wall, ratio), focus: dotPattern(this.layer, this.palette.focus, ratio), ratio };
    }
  }

  private projector(view: DetailView) {
    const cos = Math.cos(view.yaw);
    const sin = Math.sin(view.yaw);
    const tiltY = Math.cos(view.pitch);
    const tiltZ = Math.sin(view.pitch);
    const k = view.metresToPx;
    const [ax, ay] = view.anchor;
    return (x: number, y: number, z: number): Point => {
      const xr = x * cos - y * sin;
      const yr = x * sin + y * cos;
      return [ax + xr * k, ay - (yr * tiltY + z * tiltZ) * k];
    };
  }

  private sortedFarToNear(view: DetailView): Building[] {
    const sin = Math.sin(view.yaw);
    const cos = Math.cos(view.yaw);
    const depth = (b: Building) => b.centroid[0] * sin + b.centroid[1] * cos;
    return [...this.buildings].sort((a, b) => depth(b) - depth(a));
  }

  private drawGround(ctx: CanvasRenderingContext2D, project: (x: number, y: number, z: number) => Point): void {
    ctx.fillStyle = this.palette.ground;
    for (const [x, y] of this.dots) {
      const [sx, sy] = project(x, y, 0);
      ctx.fillRect(sx - 0.6, sy - 0.6, 1.2, 1.2);
    }
    ctx.fillStyle = this.palette.green;
    for (const area of this.green) {
      this.tracePolygon(ctx, area.map(([x, y]) => project(x, y, 0)));
      ctx.fill();
    }
    ctx.strokeStyle = this.palette.road;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (const road of this.roads) {
      road.forEach(([x, y], i) => {
        const [sx, sy] = project(x, y, 0);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
    }
    ctx.stroke();
  }

  private drawBuilding(
    ctx: CanvasRenderingContext2D,
    project: (x: number, y: number, z: number) => Point,
    view: DetailView,
    building: Building,
  ): void {
    const top = building.height * riseAt(view.grow, building.reach);
    const walls = new Path2D();
    const sin = Math.sin(view.yaw);
    const cos = Math.cos(view.yaw);
    const { ring } = building;
    for (let i = 0; i < ring.length; i++) {
      const [x1, y1] = ring[i];
      const [x2, y2] = ring[(i + 1) % ring.length];
      const facesViewer = (y2 - y1) * sin - (x2 - x1) * cos < 0;
      if (!facesViewer || top <= 0) continue;
      const corners = [project(x1, y1, 0), project(x2, y2, 0), project(x2, y2, top), project(x1, y1, top)];
      walls.moveTo(...corners[0]);
      for (const corner of corners.slice(1)) walls.lineTo(...corner);
      walls.closePath();
    }
    ctx.fillStyle = this.palette.panel;
    ctx.fill(walls);
    ctx.fillStyle = building.isFocus ? this.patterns!.focus : this.patterns!.wall;
    ctx.fill(walls);
    this.tracePolygon(ctx, ring.map(([x, y]) => project(x, y, top)));
    ctx.fillStyle = building.isFocus ? this.palette.focusRoof : this.palette.roof;
    ctx.fill();
    ctx.strokeStyle = building.isFocus ? this.palette.focus : this.palette.edge;
    ctx.lineWidth = building.isFocus ? 1.4 : 0.8;
    ctx.stroke();
  }

  private tracePolygon(ctx: CanvasRenderingContext2D, points: Point[]): void {
    ctx.beginPath();
    points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
  }

  private fadeEdges(ctx: CanvasRenderingContext2D, view: DetailView): void {
    const reach = this.radius * view.metresToPx;
    const [ax, ay] = view.anchor;
    const squash = Math.max(0.35, Math.cos(view.pitch));
    ctx.save();
    ctx.globalCompositeOperation = "destination-in";
    ctx.translate(ax, ay);
    ctx.scale(1, squash);
    const fade = ctx.createRadialGradient(0, 0, reach * 0.55, 0, 0, reach * 0.95);
    fade.addColorStop(0, "rgb(0 0 0 / 1)");
    fade.addColorStop(1, "rgb(0 0 0 / 0)");
    ctx.fillStyle = fade;
    ctx.fillRect(-reach * 2, -reach * 2 / squash, reach * 4, (reach * 4) / squash);
    ctx.restore();
  }
}

export function readDetailPalette(el: HTMLElement): Palette {
  const css = getComputedStyle(el);
  const v = (name: string) => css.getPropertyValue(name).trim();
  return {
    ground: v("--map-dot"),
    road: v("--detail-road"),
    green: v("--detail-green"),
    wall: v("--detail-wall"),
    roof: v("--detail-roof"),
    edge: v("--detail-edge"),
    focus: v("--map-pin"),
    focusRoof: v("--detail-focus-roof"),
    panel: v("--panel"),
  };
}
