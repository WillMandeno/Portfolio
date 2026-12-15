import type { DetailData, LonLat } from "../data/portfolio";

const GROUND_DOT_SPACING_M = 14;
const MIN_GROUND_DOT_GAP_PX = 5;
const GROUND_DOT_PX = 1.2;
const AREA_DOT_PX = 1.8;
const FLAT_WALL_PX = 3;
const FADE_START = 0.55;
const FADE_END = 0.95;
const HANDOVER_FADE_OUT_ENDS = 0.65;
const HANDOVER_FADE_IN_STARTS = 0.2;
const DOT_TILE_PX = 4;
const RIPPLE_WIDTH = 0.55;
const MIN_CLOSE_UP_HALF_WIDTH_M = 250;
const CLOSE_UP_MARGIN = 1.15;
const RIPPLE_REACH_PER_HALF_WIDTH = 2.4;
const COVERAGE_PER_VISIBLE_HALF_WIDTH = 2;
const MIN_BUILDING_PX = 3.5;
const METRES_PER_DEGREE_LAT = 110540;
const METRES_PER_DEGREE_LON_AT_EQUATOR = 111320;

type Point = [number, number];

export interface DetailView {
  anchor: Point;
  pivot: LonLat;
  metresToPx: number;
  yaw: number;
  pitch: number;
  grow: number;
}

export interface GroupHandover {
  from: string;
  progress: number;
}

interface Building {
  ring: Point[];
  centroid: Point;
  size: number;
  height: number;
  group?: string;
}

interface Group {
  centre: Point;
  halfWidth: number;
  rippleReach: number;
  tallest?: Building;
  members: Set<Building>;
  area?: Point[];
}

type Projector = (x: number, y: number, z: number) => Point;

interface Palette {
  ground: string;
  road: string;
  green: string;
  wall: string;
  roof: string;
  edge: string;
  focus: string;
  focusRoof: string;
  area: string;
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

function boundsCentreOf(points: Point[]): Point {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
}

function isInside([x, y]: Point, ring: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function ramp(t: number, start: number, end: number): number {
  const x = Math.min(1, Math.max(0, (t - start) / (end - start)));
  return x * x * (3 - 2 * x);
}

function riseAt(grow: number, reach: number): number {
  const front = grow * (1 + RIPPLE_WIDTH);
  const t = Math.min(1, Math.max(0, (front - reach) / RIPPLE_WIDTH));
  return t * t * (3 - 2 * t);
}

function groundDots(radius: number, spacing: number): Point[] {
  const dots: Point[] = [];
  for (let x = -radius; x <= radius; x += spacing) {
    for (let y = -radius; y <= radius; y += spacing) {
      if (Math.hypot(x, y) <= radius) dots.push([x, y]);
    }
  }
  return dots;
}

function sortInPlace<T>(items: T[], key: (item: T) => number): void {
  for (let i = 1; i < items.length; i++) {
    const item = items[i];
    const value = key(item);
    let j = i - 1;
    while (j >= 0 && key(items[j]) > value) {
      items[j + 1] = items[j];
      j--;
    }
    items[j + 1] = item;
  }
}

function dotPattern(ctx: CanvasRenderingContext2D, colour: string, background: string, ratio: number): CanvasPattern {
  const tile = document.createElement("canvas");
  tile.width = tile.height = Math.round(DOT_TILE_PX * ratio);
  const tileCtx = tile.getContext("2d")!;
  tileCtx.fillStyle = background;
  tileCtx.fillRect(0, 0, tile.width, tile.height);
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
  private readonly drawOrder: Building[];
  private readonly dotsByKey = new Map<string, Point[]>();
  private readonly roads: Point[][];
  private readonly green: Point[][];
  private readonly areas: Map<string, Point[]>;
  private readonly groups = new Map<string, Group>();
  private patterns?: { wall: CanvasPattern; focus: CanvasPattern; ratio: number };
  private readonly radius: number;
  private readonly origin: LonLat;
  private readonly metresPerLon: number;

  constructor(
    data: DetailData,
    private palette: Palette,
  ) {
    this.origin = data.origin;
    this.metresPerLon = METRES_PER_DEGREE_LON_AT_EQUATOR * Math.cos((data.origin[1] * Math.PI) / 180);
    this.buildings = data.buildings.map((b) => {
      const ring = counterClockwise(pairs(b.ring));
      const centroid = centroidOf(ring);
      const size = Math.max(...ring.map(([x, y]) => Math.hypot(x - centroid[0], y - centroid[1])));
      return { ring, centroid, size, height: b.h, group: b.group };
    });
    this.drawOrder = [...this.buildings];
    this.radius = data.radius;
    this.roads = data.roads.map(pairs);
    this.green = data.green.map(pairs);
    this.areas = new Map(Object.entries(data.areas ?? {}).map(([id, ring]) => [id, pairs(ring)]));
  }

  setPalette(palette: Palette): void {
    this.palette = palette;
    this.patterns = undefined;
  }

  /** Where a group's buildings sit, in longitude and latitude. */
  centreOf(group: string): LonLat {
    const [x, y] = this.group(group).centre;
    return [this.origin[0] + x / this.metresPerLon, this.origin[1] + y / METRES_PER_DEGREE_LAT];
  }

  hasArea(group: string): boolean {
    return this.areas.has(group);
  }

  /** Half the ground width, in metres, the close-up needs to frame a group. */
  closeUpHalfWidth(group: string): number {
    return this.group(group).halfWidth;
  }

  focusTop(view: DetailView, group: string): Point {
    const { centre, tallest, members } = this.group(group);
    const pivot = this.toLocal(view.pivot);
    if (!tallest) return this.projector(view, pivot)(centre[0], centre[1], 0);
    const [x, y] = members.size === 1 ? tallest.centroid : centre;
    const reach = this.reachFrom(this.group(group), tallest);
    return this.projector(view, pivot)(x, y, tallest.height * riseAt(view.grow, reach));
  }

  /** Draws the scene around `group`, cross-fading from the handover's group while one is under way. */
  draw(target: CanvasRenderingContext2D, view: DetailView, opacity: number, group: string, handover?: GroupHandover): void {
    const { width, height } = target.canvas;
    const ratio = target.getTransform().a;
    const pivot = this.toLocal(view.pivot);
    const visibleHalfWidth = width / ratio / 2 / view.metresToPx;
    const coverage = Math.min(this.radius - Math.hypot(...pivot), visibleHalfWidth * COVERAGE_PER_VISIBLE_HALF_WIDTH);
    if (coverage <= 0) return;
    const layers = this.layersFor(group, handover);
    this.preparePatterns(target, ratio);
    const ctx = target;
    ctx.save();
    ctx.globalAlpha = opacity;
    const project = this.projector(view, pivot);
    this.drawGroundDots(ctx, view, pivot, coverage);
    this.drawGround(ctx, project);
    if (layers.area && layers.area.weight > 0) {
      const { id, outline } = layers.area;
      ctx.globalAlpha = opacity * view.grow * layers.area.weight;
      this.drawGroundDots(ctx, view, pivot, coverage, id);
      this.drawArea(ctx, project, outline);
    }
    if (layers.buildings && layers.buildings.weight > 0) {
      ctx.globalAlpha = opacity * layers.buildings.weight;
      this.drawBuildings(ctx, view, pivot, project, layers.buildings.focus, coverage);
    }
    ctx.globalAlpha = opacity;
    this.fadeEdges(ctx, view, coverage, width / ratio, height / ratio);
    ctx.restore();
  }

  /** How strongly to draw a campus outline and the buildings, given the group shown and any handover. */
  private layersFor(group: string, handover?: GroupHandover) {
    const to = this.group(group);
    const from = handover && handover.from !== group ? this.group(handover.from) : undefined;
    const progress = handover?.progress ?? 1;
    const fadingIn = from ? ramp(progress, HANDOVER_FADE_IN_STARTS, 1) : 1;
    const fadingOut = from ? 1 - ramp(progress, 0, HANDOVER_FADE_OUT_ENDS) : 0;
    const areaGroup = to.area ? group : from?.area ? handover!.from : undefined;
    const area = areaGroup === undefined ? undefined : { id: areaGroup, outline: this.areas.get(areaGroup)!, weight: to.area ? fadingIn : fadingOut };
    const buildingFocus = to.area ? (from && !from.area ? from : undefined) : to;
    const buildings = buildingFocus && { focus: buildingFocus, weight: to.area ? fadingOut : from?.area ? fadingIn : 1 };
    return { area, buildings };
  }

  private drawBuildings(ctx: CanvasRenderingContext2D, view: DetailView, pivot: Point, project: Projector, focus: Group, coverage: number): void {
    const ratio = ctx.getTransform().a;
    const width = ctx.canvas.width / ratio;
    const height = ctx.canvas.height / ratio;
    const isOnScreen = ([x, y]: Point) => x > -80 && x < width + 80 && y > -120 && y < height + 80;
    const isVisible = (b: Building) => focus.members.has(b) || b.size * view.metresToPx >= MIN_BUILDING_PX;
    const isWithin = (b: Building) => Math.hypot(b.centroid[0] - pivot[0], b.centroid[1] - pivot[1]) <= coverage * FADE_END;
    const wallPxPerMetre = view.metresToPx * Math.sin(view.pitch);
    const flat: [Building, number][] = [];
    const raised: [Building, number][] = [];
    for (const building of this.farToNear(view)) {
      if (!isWithin(building) || !isVisible(building) || !isOnScreen(project(building.centroid[0], building.centroid[1], 0))) continue;
      const top = building.height * riseAt(view.grow, this.reachFrom(focus, building));
      if (top <= 0) continue;
      const isFlat = !focus.members.has(building) && top * wallPxPerMetre < FLAT_WALL_PX;
      (isFlat ? flat : raised).push([building, top]);
    }
    this.drawFlatRoofs(ctx, project, flat);
    for (const [building, top] of raised) this.drawBuilding(ctx, project, building, top, focus.members.has(building));
  }

  private toLocal([lon, lat]: LonLat): Point {
    return [(lon - this.origin[0]) * this.metresPerLon, (lat - this.origin[1]) * METRES_PER_DEGREE_LAT];
  }

  private reachFrom({ centre: [cx, cy], rippleReach }: Group, building: Building): number {
    return Math.hypot(building.centroid[0] - cx, building.centroid[1] - cy) / rippleReach;
  }

  private group(id: string): Group {
    const known = this.groups.get(id);
    if (known) return known;
    const area = this.areas.get(id);
    const members = area ? [] : this.buildings.filter((b) => b.group === id);
    if (!area && members.length === 0) throw new Error(`Detail scene has no buildings or area for group "${id}"`);
    const outline = area ?? members.flatMap((b) => b.ring);
    const centre = area ? boundsCentreOf(area) : centroidOf(outline);
    const spread = Math.max(...outline.map(([x, y]) => Math.hypot(x - centre[0], y - centre[1])));
    const tallest = members.reduce<Building | undefined>((a, b) => (!a || b.height > a.height ? b : a), undefined);
    const halfWidth = Math.max(MIN_CLOSE_UP_HALF_WIDTH_M, spread * CLOSE_UP_MARGIN);
    const made = { centre, halfWidth, rippleReach: halfWidth * RIPPLE_REACH_PER_HALF_WIDTH, tallest, members: new Set(members), area };
    this.groups.set(id, made);
    return made;
  }

  private preparePatterns(ctx: CanvasRenderingContext2D, ratio: number): void {
    if (this.patterns?.ratio !== ratio) {
      const { wall, focus, panel } = this.palette;
      this.patterns = { wall: dotPattern(ctx, wall, panel, ratio), focus: dotPattern(ctx, focus, panel, ratio), ratio };
    }
  }

  private projector(view: DetailView, [cx, cy]: Point): Projector {
    const cos = Math.cos(view.yaw);
    const sin = Math.sin(view.yaw);
    const tiltY = Math.cos(view.pitch);
    const tiltZ = Math.sin(view.pitch);
    const k = view.metresToPx;
    const [ax, ay] = view.anchor;
    return (x, y, z) => {
      const xr = (x - cx) * cos - (y - cy) * sin;
      const yr = (x - cx) * sin + (y - cy) * cos;
      return [ax + xr * k, ay - (yr * tiltY + z * tiltZ) * k];
    };
  }

  private farToNear(view: DetailView): Building[] {
    const sin = Math.sin(view.yaw);
    const cos = Math.cos(view.yaw);
    sortInPlace(this.drawOrder, (b) => -(b.centroid[0] * sin + b.centroid[1] * cos));
    return this.drawOrder;
  }

  private drawGroundDots(ctx: CanvasRenderingContext2D, view: DetailView, [px, py]: Point, coverage: number, areaGroup?: string): void {
    const k = view.metresToPx;
    const cos = Math.cos(view.yaw) * k;
    const sin = Math.sin(view.yaw) * k;
    const tiltY = Math.cos(view.pitch);
    const [ax, ay] = view.anchor;
    const size = areaGroup ? AREA_DOT_PX : GROUND_DOT_PX;
    const ratio = ctx.getTransform().a;
    const right = ctx.canvas.width / ratio;
    const bottom = ctx.canvas.height / ratio;
    const fadedOut = (coverage * FADE_END) ** 2;
    ctx.fillStyle = areaGroup ? this.palette.focus : this.palette.ground;
    ctx.beginPath();
    for (const [x, y] of this.groundDotsAt(k, areaGroup)) {
      const dx = x - px;
      const dy = y - py;
      if (dx * dx + dy * dy > fadedOut) continue;
      const sx = ax + dx * cos - dy * sin - size / 2;
      const sy = ay - (dx * sin + dy * cos) * tiltY - size / 2;
      if (sx < -size || sy < -size || sx > right || sy > bottom) continue;
      ctx.rect(sx, sy, size, size);
    }
    ctx.fill();
  }

  private groundDotsAt(metresToPx: number, areaGroup?: string): Point[] {
    const stride = Math.max(1, Math.ceil(MIN_GROUND_DOT_GAP_PX / (GROUND_DOT_SPACING_M * metresToPx)));
    const key = `${stride}:${areaGroup ?? ""}`;
    let dots = this.dotsByKey.get(key);
    if (!dots) {
      const grid = groundDots(this.radius, stride * GROUND_DOT_SPACING_M);
      const area = areaGroup === undefined ? undefined : this.areas.get(areaGroup);
      dots = area ? grid.filter((dot) => isInside(dot, area)) : grid;
      this.dotsByKey.set(key, dots);
    }
    return dots;
  }

  private drawGround(ctx: CanvasRenderingContext2D, project: Projector): void {
    ctx.fillStyle = this.palette.green;
    ctx.beginPath();
    for (const area of this.green) {
      area.forEach(([x, y], i) => {
        const [sx, sy] = project(x, y, 0);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      ctx.closePath();
    }
    ctx.fill();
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

  private drawFlatRoofs(ctx: CanvasRenderingContext2D, project: Projector, roofs: [Building, number][]): void {
    ctx.beginPath();
    for (const [{ ring }, top] of roofs) {
      ring.forEach(([x, y], i) => {
        const [sx, sy] = project(x, y, top);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      ctx.closePath();
    }
    ctx.fillStyle = this.palette.roof;
    ctx.fill();
    ctx.strokeStyle = this.palette.edge;
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }

  private drawArea(ctx: CanvasRenderingContext2D, project: Projector, area: Point[]): void {
    this.tracePolygon(ctx, area.map(([x, y]) => project(x, y, 0)));
    ctx.fillStyle = this.palette.area;
    ctx.fill();
    ctx.strokeStyle = this.palette.focus;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  private drawBuilding(ctx: CanvasRenderingContext2D, project: Projector, building: Building, top: number, isFocus: boolean): void {
    if (top <= 0) return;
    const { ring } = building;
    const base = ring.map(([x, y]) => project(x, y, 0));
    const roof = ring.map(([x, y]) => project(x, y, top));
    ctx.beginPath();
    for (let i = 0; i < ring.length; i++) {
      const next = (i + 1) % ring.length;
      const facesViewer = base[next][0] > base[i][0];
      if (!facesViewer) continue;
      ctx.moveTo(base[i][0], base[i][1]);
      ctx.lineTo(base[next][0], base[next][1]);
      ctx.lineTo(roof[next][0], roof[next][1]);
      ctx.lineTo(roof[i][0], roof[i][1]);
      ctx.closePath();
    }
    ctx.fillStyle = isFocus ? this.patterns!.focus : this.patterns!.wall;
    ctx.fill();
    this.tracePolygon(ctx, roof);
    ctx.fillStyle = isFocus ? this.palette.focusRoof : this.palette.roof;
    ctx.fill();
    ctx.strokeStyle = isFocus ? this.palette.focus : this.palette.edge;
    ctx.lineWidth = isFocus ? 1.4 : 0.8;
    ctx.stroke();
  }

  private tracePolygon(ctx: CanvasRenderingContext2D, points: Point[]): void {
    ctx.beginPath();
    points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
  }

  /** Fades the scene's edges into the panel colour with a vignette. */
  private fadeEdges(ctx: CanvasRenderingContext2D, view: DetailView, coverage: number, width: number, height: number): void {
    const reach = coverage * view.metresToPx;
    const [ax, ay] = view.anchor;
    const squash = Math.max(0.35, Math.cos(view.pitch));
    ctx.save();
    ctx.translate(ax, ay);
    ctx.scale(1, squash);
    const fade = ctx.createRadialGradient(0, 0, reach * FADE_START, 0, 0, reach * FADE_END);
    fade.addColorStop(0, `${this.palette.panel}00`);
    fade.addColorStop(1, this.palette.panel);
    ctx.fillStyle = fade;
    ctx.fillRect(-ax, -ay / squash, width, height / squash);
    ctx.restore();
  }
}

export function readDetailPalette(el: HTMLElement): Palette {
  const css = getComputedStyle(el);
  const v = (name: string) => css.getPropertyValue(name).trim();
  const panel = v("--panel");
  if (!/^#[0-9a-f]{6}$/i.test(panel)) throw new Error(`--panel must be a six-digit hex colour for the 3D edge fade, got "${panel}"`);
  return {
    ground: v("--map-dot"),
    road: v("--detail-road"),
    green: v("--detail-green"),
    wall: v("--detail-wall"),
    roof: v("--detail-roof"),
    edge: v("--detail-edge"),
    focus: v("--map-pin"),
    focusRoof: v("--detail-focus-roof"),
    area: v("--accent-soft"),
    panel: v("--panel"),
  };
}
