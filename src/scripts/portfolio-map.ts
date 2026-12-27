import { detailScenes, items, places, viewForPlace, type Item, type ListEntry, type Photo, type PlaceId, type SceneId, type Stat } from "../data/portfolio";
import { DetailScene, readDetailPalette, type DetailView } from "./detail-scene";
import { createGlobe, type Globe } from "./globe";
import type { GlobeDots } from "../lib/sphere-points";
import { PlaceMap, cameraPath, type Camera, type CameraPath, type Extent, type LandShape, type MapScene, type Tilt } from "./place-map";
import { followReadingLine } from "./reading-line";

const MS_PER_PATH_LENGTH = 380;
const FLIGHT_MIN_MS = 500;
const FLIGHT_MAX_MS = 2600;
const LEAVE_3D_MS = 1000;
const ARRIVE_3D_MS = 1400;
const NEARLY_THERE = 0.9;
const PATH_SAMPLES = 120;
const MIN_PATH_LENGTH = 0.01;
const EARTH_RADIUS_M = 6378137;
const DETAIL_ZOOM_RANGE = 24;
const DETAIL_PITCH = 1.05;
const DETAIL_YAW = -0.5;
const SPIN_RADIANS_PER_MS = 0.00006;
const CALLOUT_GAP = 88;
const EDGE = 20;
const CALLOUT_BESIDE_WIDTH = 210;
const BESIDE_ANCHOR_FROM_TOP = 0.5;
const REGION_CARD_TOP = EDGE * 3;
const BUILDING_ANCHOR_FROM_TOP = 0.62;
/** How long a route takes to draw itself, and a ripple to spread from the pin, on arrival. */
const ARRIVAL_MS = 1300;
const ROUTE_DRAW_SHARE = 0.75;
const SVG_NS = "http://www.w3.org/2000/svg";

const wideLayout = window.matchMedia("(min-width: 900px)");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

export interface PortfolioMapElements {
  panel: HTMLElement;
  frame: HTMLElement;
  canvas: HTMLCanvasElement;
  callouts: HTMLElement;
  feature: HTMLElement;
  reset: HTMLButtonElement;
  triggers: HTMLButtonElement[];
  sections: HTMLElement[];
  land: LandShape;
  /** On phones, a small globe stands in for the flat map at places without 3D buildings. */
  globe: HTMLCanvasElement;
  globeDots: GlobeDots;
}

function tween(duration: number, step: (t: number) => void, done?: () => void): () => void {
  if (reducedMotion.matches) {
    step(1);
    done?.();
    return () => {};
  }
  let frame = 0;
  const start = performance.now();
  const tick = (now: number) => {
    const t = Math.min(1, (now - start) / duration);
    step(t);
    if (t < 1) frame = requestAnimationFrame(tick);
    else done?.();
  };
  frame = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(frame);
}

const easeOut = (t: number) => 1 - (1 - t) ** 3;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = className;
  if (text) el.textContent = text;
  return el;
}

function storyBlock(item: Item): HTMLElement {
  const block = element("div", "story");
  block.append(...item.story.map((paragraph) => element("p", "", paragraph)));
  return block;
}

function entryList(entries: ListEntry[]): HTMLElement {
  const list = element("ul", "entries");
  for (const { title, detail } of entries) {
    const row = element("li", "");
    row.append(element("span", "entry-title", title));
    if (detail) row.append(element("span", "entry-detail", detail));
    list.append(row);
  }
  return list;
}

function statBlock(stat: Stat): HTMLElement {
  const block = element("div", "stat");
  block.append(element("p", "stat-label", stat.label), element("p", "stat-value", stat.value));
  if (stat.grades) {
    const table = element("table", "grades");
    table.setAttribute("aria-label", stat.grades.label);
    const body = element("tbody", "");
    for (const { grade, subject } of stat.grades.rows) {
      const row = element("tr", "");
      row.append(element("td", "grade-subject", subject), element("td", "grade-mark", grade));
      body.append(row);
    }
    table.append(body);
    block.append(table);
  }
  return block;
}

function photoStrip(photos: Photo[]): HTMLElement {
  const strip = element("div", "photos");
  for (const { src, full, width, height } of photos) {
    const opener = element("button", "photo-open");
    opener.type = "button";
    opener.setAttribute("aria-label", "Open photo");
    opener.style.setProperty("--ratio", String(width / height));
    const img = element("img", "");
    Object.assign(img, { src, alt: "", width, height, loading: "lazy", decoding: "async" });
    if (full) img.dataset.full = full;
    opener.append(img);
    strip.append(opener);
  }
  return strip;
}

function externalArrow(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "link-arrow");
  svg.setAttribute("viewBox", "0 0 12 12");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", "M2.5 9.5 L9.5 2.5 M4 2.5 H9.5 V8");
  svg.append(path);
  return svg;
}

function featureHeading(item: Item): HTMLElement {
  const heading = element("div", "feature-heading");
  heading.append(
    metaLine(item, "feature-meta"),
    element("p", "feature-heading-title", item.title),
  );
  if (item.role) heading.append(element("p", "feature-role", item.role));
  return heading;
}

function featureContent(item: Item | undefined): HTMLElement[] {
  if (!item) return [];
  const content: HTMLElement[] = [featureHeading(item)];
  if (item.photos) content.push(photoStrip(item.photos));
  content.push(element("p", "feature-summary", item.summary));
  if (item.stat) content.push(statBlock(item.stat));
  content.push(storyBlock(item));
  if (item.listLabel) content.push(element("p", "entries-label", item.listLabel));
  if (item.list) content.push(entryList(item.list));
  if (item.link) {
    const link = element("a", "feature-link", item.link.label);
    link.append(externalArrow());
    link.href = item.link.href;
    link.target = "_blank";
    link.rel = "noopener";
    content.push(link);
  }
  return content;
}

function metaLine(item: Item, className: string): HTMLElement {
  const line = element("p", className);
  line.append(element("span", "meta-when", item.when), element("span", "meta-place", places[item.place].name));
  return line;
}

function titleCallout(item: Item): HTMLElement {
  const card = element("div", "callout-title-card");
  card.append(metaLine(item, "callout-meta"), element("p", "callout-title", item.title));
  if (item.role) card.append(element("p", "callout-role", item.role));
  return card;
}

function easeInOut(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function phase(t: number, start: number, end: number): number {
  return easeInOut(Math.min(1, Math.max(0, (t - start) / (end - start))));
}

function unwound(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

interface DetailShot {
  place: PlaceId;
  sceneId: SceneId;
  scene: DetailScene;
  group: string;
  tilt: Tilt;
  view: DetailView;
  mix: number;
}

function placeBeside(card: HTMLElement, pin: [number, number], frame: { right: number; top: number; bottom: number }): void {
  const top = Math.max(frame.top, Math.min(frame.bottom - card.offsetHeight, pin[1] - card.offsetHeight / 2));
  card.style.left = `${frame.right + EDGE}px`;
  card.style.top = `${top}px`;
}

/** Right-angled lines from each pin to the card: straight up when under it, otherwise up then across. */
function spanLines(pins: [number, number][], card: HTMLElement): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "callout-lines");
  const left = card.offsetLeft;
  const right = left + card.offsetWidth;
  const bottom = card.offsetTop + card.offsetHeight;
  const middle = card.offsetTop + card.offsetHeight / 2;
  for (const [x, y] of pins) {
    const path = document.createElementNS(SVG_NS, "path");
    const isUnderCard = x >= left && x <= right;
    path.setAttribute("d", isUnderCard ? `M ${x} ${y} L ${x} ${bottom}` : `M ${x} ${y} L ${x} ${middle} L ${x < left ? left : right} ${middle}`);
    svg.append(path);
  }
  return svg;
}

function leaderLine(pin: [number, number], card: HTMLElement, side: 1 | -1): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "callout-lines");
  const edgeX = side > 0 ? card.offsetLeft : card.offsetLeft + card.offsetWidth;
  const y = card.offsetTop + card.offsetHeight / 2;
  const elbowX = pin[0] + side * CALLOUT_GAP * 0.45;
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", `M ${pin[0]} ${pin[1]} L ${elbowX} ${y} L ${edgeX} ${y}`);
  svg.append(path);
  return svg;
}

function downloadScenes(): void {
  for (const download of Object.values(detailScenes)) download();
}

export function startPortfolioMap({ panel, frame, canvas, callouts, feature, reset, triggers, sections, land, globe: globeCanvas, globeDots }: PortfolioMapElements): void {
  const map = new PlaceMap(canvas, land);
  const itemsById = new Map(items.map((item) => [item.id, item]));
  let camera: Camera;
  let selected: Item | undefined;
  let hover: Item | undefined;
  let cancelFlight = () => {};
  let inFlight = false;
  /** The arrival animation playing for the selected item, from 0 to 1. */
  let arrival: { item: Item; t: number } | undefined;
  let stopArrival = () => {};
  let sceneSwitch: { sceneId: SceneId; fromPlace: PlaceId; fromGroup: string; fromAnchor: [number, number]; progress: number } | undefined;
  let stopSpin = () => {};
  let calloutItem: Item | undefined;
  let featureItem: Item | undefined;
  const loadingScenes = new Map<SceneId, Promise<DetailScene>>();
  const readyScenes = new Map<SceneId, DetailScene>();
  const scenesInOldColours = new Set<SceneId>();
  let detailPalette = readDetailPalette(canvas);
  const yaws = new Map<SceneId, number>();
  const panelHeights = new Map<string, number>();
  let drawnPlace: PlaceId | undefined;

  const panelHeightOf = (item: Item) => {
    const known = panelHeights.get(item.id);
    if (known !== undefined) return known;
    const probe = element("div", "map-feature");
    probe.style.visibility = "hidden";
    probe.setAttribute("aria-hidden", "true");
    probe.append(...featureContent(item));
    feature.after(probe);
    const height = probe.offsetHeight;
    probe.remove();
    panelHeights.set(item.id, height);
    return height;
  };
  /** The map height above the tallest panel of any item at this place, so every item there frames it the same way. */
  const roomAbovePanels = (place: PlaceId) => {
    const tallest = Math.max(...items.filter((item) => item.place === place).map(panelHeightOf));
    return Math.max(map.height * 0.25, map.height - tallest - EDGE);
  };

  const fullExtent = (): Extent => [[EDGE * 2, EDGE * 2], [map.width - EDGE * 2, map.height - EDGE * 2]];
  const focusExtent = (place: PlaceId): Extent =>
    wideLayout.matches ? [[EDGE * 2, EDGE * 6], [map.width * 0.4, roomAbovePanels(place)]] : fullExtent();
  const regionCard = (item: Item) => {
    const card = titleCallout(item);
    card.classList.add("is-compact");
    return card;
  };
  const regionCardBottom = (item: Item) => {
    const card = regionCard(item);
    card.style.visibility = "hidden";
    callouts.append(card);
    const height = card.offsetHeight;
    card.remove();
    return REGION_CARD_TOP + height;
  };
  const regionExtent = (item: Item): Extent => {
    if (!wideLayout.matches) return fullExtent();
    const top = regionCardBottom(item) + EDGE * 2;
    return [[EDGE * 2, top], [map.width - EDGE * 2, Math.max(top + EDGE, roomAbovePanels(item.place))]];
  };

  const hasCalloutBeside = () => wideLayout.matches;
  const besideFrame = (place: PlaceId) => {
    const right = hasCalloutBeside() ? map.width - CALLOUT_BESIDE_WIDTH - EDGE * 2 : map.width - EDGE;
    return { left: EDGE, right, top: EDGE * 3, bottom: wideLayout.matches ? roomAbovePanels(place) : map.height - EDGE };
  };
  const closeUpAnchor = (place: PlaceId, scene: DetailScene, group: string): [number, number] => {
    const { left, right, top, bottom } = besideFrame(place);
    const fromTop = hasCalloutBeside() || scene.hasArea(group) ? BESIDE_ANCHOR_FROM_TOP : BUILDING_ANCHOR_FROM_TOP;
    return [hasCalloutBeside() ? (left + right) / 2 : map.width / 2, top + (bottom - top) * fromTop];
  };
  const metresPerRadian = (place: PlaceId) => EARTH_RADIUS_M * Math.cos((places[place].coords[1] * Math.PI) / 180);
  const overviewCamera = () => map.cameraFor("overview", fullExtent());
  const readySceneOf = (place: PlaceId) => {
    const detail = places[place].detail;
    const scene = detail && readyScenes.get(detail.scene);
    return detail && scene ? { sceneId: detail.scene, group: detail.group, scene } : undefined;
  };
  const closeUpScale = (place: PlaceId, scene: DetailScene, group: string) => {
    const halfWidth = scene.closeUpHalfWidth(group);
    const { left, right, top, bottom } = besideFrame(place);
    const across = (right - left) / 2 / halfWidth;
    const down = (bottom - top) / 2 / (halfWidth * Math.cos(DETAIL_PITCH));
    return Math.min(across, down) * metresPerRadian(place);
  };

  const targetCamera = (): Camera => {
    if (!selected) return overviewCamera();
    const { place } = selected;
    const detail = readySceneOf(place);
    if (detail) return map.cameraAt(detail.scene.centreOf(detail.group), closeUpAnchor(place, detail.scene, detail.group), closeUpScale(place, detail.scene, detail.group));
    return map.cameraFor(viewForPlace[place], places[place].spans ? regionExtent(selected) : focusExtent(place));
  };

  /** 0 far out, 1 at the place's 3D close-up, measured on the zoom scale. */
  const closeness = (place: PlaceId, scene: DetailScene, group: string, scale = camera.scale): number => {
    const progress = Math.log(scale / closeUpScale(place, scene, group)) / Math.log(DETAIL_ZOOM_RANGE) + 1;
    return Math.min(1, Math.max(0, progress));
  };

  const closenessAlong = (place: PlaceId | undefined): ((scale: number) => number) | undefined => {
    const detail = place && readySceneOf(place);
    return detail ? (scale) => closeness(place!, detail.scene, detail.group, scale) : undefined;
  };

  const isOnCanvas = ([x, y]: [number, number]) => x >= 0 && x <= map.width && y >= 0 && y <= map.height;

  const switchWithin = (sceneId: SceneId, place: PlaceId) =>
    sceneSwitch?.sceneId === sceneId && place === selected?.place ? sceneSwitch : undefined;

  const anchorFor = (place: PlaceId, sceneId: SceneId, scene: DetailScene, group: string): [number, number] => {
    const moving = switchWithin(sceneId, place);
    if (!moving) return map.screenPoint(camera, scene.centreOf(group));
    const target = closeUpAnchor(place, scene, group);
    const [fx, fy] = moving.fromAnchor;
    return [fx + (target[0] - fx) * moving.progress, fy + (target[1] - fy) * moving.progress];
  };

  const detailShot = (place: PlaceId, sceneId: SceneId, scene: DetailScene, group: string, near: number): DetailShot => {
    const anchor = anchorFor(place, sceneId, scene, group);
    const turn = phase(near, 0.2, 1);
    const yaw = (yaws.get(sceneId) ?? DETAIL_YAW) * turn;
    const pitch = DETAIL_PITCH * turn;
    const pivot = map.groundAt(camera, anchor);
    return {
      place,
      sceneId,
      scene,
      group,
      tilt: { anchor, yaw, pitch },
      view: { anchor, pivot, metresToPx: camera.scale / metresPerRadian(place), yaw, pitch, grow: phase(near, 0.4, 1) },
      mix: phase(near, 0.15, 0.7),
    };
  };

  const shotOf = (place: PlaceId | undefined): DetailShot | undefined => {
    const detail = place && readySceneOf(place);
    if (!place || !detail) return undefined;
    const moving = switchWithin(detail.sceneId, place);
    const near = Math.max(closeness(place, detail.scene, detail.group), moving ? closeness(moving.fromPlace, detail.scene, moving.fromGroup) : 0);
    const focus = map.screenPoint(camera, detail.scene.centreOf(detail.group));
    return near > 0 && isOnCanvas(focus) ? detailShot(place, detail.sceneId, detail.scene, detail.group, near) : undefined;
  };

  const detailInView = (): DetailShot | undefined => {
    for (const place of new Set([selected?.place, drawnPlace])) {
      const shot = shotOf(place);
      if (shot) return shot;
    }
    return undefined;
  };

  const repaintScene = (sceneId: SceneId) => {
    if (!scenesInOldColours.delete(sceneId)) return;
    readyScenes.get(sceneId)!.setPalette(detailPalette);
  };

  const repaintScenesOutOfView = (inView: SceneId | undefined) => {
    for (const sceneId of scenesInOldColours) if (sceneId !== inView) repaintScene(sceneId);
  };

  const render = () => {
    const shot = detailInView();
    repaintScenesOutOfView(shot?.sceneId);
    drawnPlace = shot?.place;
    frame.classList.toggle("has-detail", Boolean(shot));
    const arriving = arrival && arrival.item === selected ? arrival.t : undefined;
    const routeDrawn = arriving !== undefined ? easeOut(Math.min(1, arriving / ROUTE_DRAW_SHARE)) : inFlight ? 0 : 1;
    const scene: MapScene = {
      camera,
      route: selected?.route,
      routeDrawn,
      pulse: arriving,
      focus: selected?.place,
      hover: inFlight ? undefined : hover?.place,
    };
    if (shot) {
      const moving = switchWithin(shot.sceneId, shot.place);
      const handover = moving && { from: moving.fromGroup, progress: moving.progress };
      Object.assign(scene, { tilt: shot.tilt, detail: { scene: shot.scene, view: shot.view, mix: shot.mix, group: shot.group, handover } });
    }
    map.render(scene);
  };

  const sceneFor = (place: PlaceId): Promise<DetailScene> | undefined => {
    const detail = places[place].detail;
    if (!detail) return undefined;
    if (!loadingScenes.has(detail.scene)) {
      const ready = detailScenes[detail.scene]().then((data) => {
        const scene = new DetailScene(data, detailPalette);
        readyScenes.set(detail.scene, scene);
        return scene;
      });
      loadingScenes.set(detail.scene, ready);
    }
    return loadingScenes.get(detail.scene);
  };

  const useMapAccentOf = (section: string) => {
    if (frame.dataset.accent === section) return;
    // Set on the map's own parts too, not only inherited from the frame: in the phone sheet the
    // frame is display: contents, and WebKit (Safari, in-app browsers) can then leave its
    // children on the previous section's colours.
    for (const part of [frame, canvas, callouts, reset, globeCanvas]) part.dataset.accent = section;
    map.refreshPalette();
    miniGlobe?.refreshPalette();
    detailPalette = readDetailPalette(canvas);
    for (const sceneId of readyScenes.keys()) scenesInOldColours.add(sceneId);
    render();
  };

  const followPageAccent = () => {
    const section = document.body.dataset.accent;
    if (section) useMapAccentOf(section);
  };

  const pinFor = (item: Item): [number, number] => {
    const shot = detailInView();
    return shot?.place === item.place ? shot.scene.focusTop(shot.view, shot.group) : map.project(item.place);
  };

  const spin = () => {
    stopSpin();
    const shot = detailInView();
    if (reducedMotion.matches || !shot) return;
    let last = performance.now();
    let frameId = 0;
    const tick = (now: number) => {
      yaws.set(shot.sceneId, (yaws.get(shot.sceneId) ?? DETAIL_YAW) - (now - last) * SPIN_RADIANS_PER_MS);
      last = now;
      render();
      frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);
    stopSpin = () => cancelAnimationFrame(frameId);
  };

  const hideCallouts = () => {
    calloutItem = undefined;
    callouts.classList.remove("is-visible");
    callouts.replaceChildren();
  };

  const placeFeature = (item: Item | undefined) => {
    featureItem = item;
    feature.classList.remove("is-visible", "is-closing");
    if (item) feature.dataset.accent = item.section;
    else delete feature.dataset.accent;
    feature.replaceChildren(...featureContent(item));
  };

  const closeFeature = () => {
    feature.classList.add("is-closing");
    feature.classList.remove("is-visible");
    const leaving = [...feature.getAnimations(), ...panel.getAnimations()];
    Promise.allSettled(leaving.map((animation) => animation.finished)).then(() => {
      if (!selected && feature.classList.contains("is-closing")) placeFeature(undefined);
    });
  };

  const revealFeature = (item: Item) =>
    requestAnimationFrame(() => {
      if (selected === item) feature.classList.add("is-visible");
    });

  const appendBeside = (card: HTMLElement, pin: [number, number], place: PlaceId) => {
    card.style.maxWidth = `${CALLOUT_BESIDE_WIDTH}px`;
    card.classList.add("is-compact");
    callouts.append(card);
    placeBeside(card, pin, besideFrame(place));
  };

  const drawCallouts = (item: Item) => {
    callouts.replaceChildren();
    const spans = places[item.place].spans;
    if (spans) {
      const card = regionCard(item);
      callouts.append(card);
      card.style.left = `${(map.width - card.offsetWidth) / 2}px`;
      card.style.top = `${REGION_CARD_TOP}px`;
      callouts.prepend(spanLines(spans.map((place) => map.project(place)), card));
      return;
    }
    const card = titleCallout(item);
    const pin = pinFor(item);
    const shot = detailInView();
    if (shot?.place === item.place && hasCalloutBeside()) {
      appendBeside(card, pin, item.place);
      callouts.prepend(leaderLine(pin, card, 1));
      return;
    }
    callouts.append(card);
    const side: 1 | -1 = pin[0] < map.width / 2 ? 1 : -1;
    const preferredLeft = side > 0 ? pin[0] + CALLOUT_GAP : pin[0] - CALLOUT_GAP - card.offsetWidth;
    const left = Math.min(map.width - card.offsetWidth - EDGE, Math.max(EDGE, preferredLeft));
    const top = Math.max(EDGE * 3, pin[1] - card.offsetHeight - CALLOUT_GAP * 0.4);
    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
    callouts.prepend(leaderLine(pin, card, side));
  };

  const showCallouts = (item: Item) => {
    hideCallouts();
    if (!wideLayout.matches) return;
    calloutItem = item;
    drawCallouts(item);
    requestAnimationFrame(() => callouts.classList.add("is-visible"));
  };

  const followCallouts = () => {
    if (calloutItem) drawCallouts(calloutItem);
  };

  /** Draws the item's route out from its start, and sends a ripple out from its pin. */
  const playArrival = (item: Item) => {
    stopArrival();
    arrival = { item, t: 0 };
    stopArrival = tween(
      ARRIVAL_MS,
      (t) => {
        arrival = { item, t };
        if (!inFlight) render();
      },
      () => {
        arrival = undefined;
        if (!inFlight) render();
      },
    );
  };

  const arriveAt = (item: Item | undefined) => {
    if (!item) return;
    playArrival(item);
    const detail = places[item.place].detail;
    if (detail) repaintScene(detail.scene);
    if (featureItem !== item) placeFeature(item);
    showCallouts(item);
    revealFeature(item);
  };

  const settleOn = (item: Item | undefined) => {
    if (!item) {
      hideCallouts();
      return followPageAccent();
    }
    spin();
  };

  /** Where along the path the departing 3D has flattened, and where the arriving 3D begins. */
  const flatStretch = (path: CameraPath, leaving?: (scale: number) => number, arriving?: (scale: number) => number): [number, number] => {
    const at = (i: number) => path.at(i / PATH_SAMPLES).scale;
    let out = 0;
    let into = 1;
    if (leaving) {
      out = 1;
      for (let i = 0; i <= PATH_SAMPLES; i++) if (leaving(at(i)) === 0) {
        out = i / PATH_SAMPLES;
        break;
      }
    }
    if (arriving) {
      into = 0;
      for (let i = PATH_SAMPLES; i >= 0; i--) if (arriving(at(i)) === 0) {
        into = i / PATH_SAMPLES;
        break;
      }
    }
    return [out, into];
  };

  /** Flight timing that gives leaving and arriving 3D a fixed time, however far the trip. */
  const timeline = (path: CameraPath, leaving?: (scale: number) => number, arriving?: (scale: number) => number) => {
    const clampTravel = (ms: number) => Math.min(FLIGHT_MAX_MS, Math.max(FLIGHT_MIN_MS, ms));
    const [out, into] = flatStretch(path, leaving, arriving);
    if (out >= into) return { duration: Math.max(ARRIVE_3D_MS, clampTravel(path.length * MS_PER_PATH_LENGTH)), progress: easeInOut };
    const leave = leaving ? LEAVE_3D_MS : 0;
    const travel = clampTravel((into - out) * path.length * MS_PER_PATH_LENGTH);
    const arrive = arriving ? ARRIVE_3D_MS : 0;
    const duration = leave + travel + arrive;
    const progress = (t: number) => {
      const ms = easeInOut(t) * duration;
      if (ms < leave) return (out * ms) / leave;
      if (ms < leave + travel) return out + ((into - out) * (ms - leave)) / travel;
      return arrive === 0 ? into : into + ((1 - into) * (ms - leave - travel)) / arrive;
    };
    return { duration, progress };
  };

  const flyTo = (to: Camera, nearlyThere: () => void, done: () => void) => {
    cancelFlight();
    inFlight = true;
    if (map.width === 0) return;
    const path = cameraPath(camera, to, map.width);
    if (path.length < MIN_PATH_LENGTH) {
      inFlight = false;
      sceneSwitch = undefined;
      camera = to;
      render();
      nearlyThere();
      return done();
    }
    const { duration, progress } = timeline(path, closenessAlong(drawnPlace), closenessAlong(selected?.place));
    let isNearlyThere = false;
    const stop = tween(
      duration,
      (t) => {
        camera = path.at(progress(t));
        if (sceneSwitch) sceneSwitch.progress = easeInOut(t);
        render();
        if (!isNearlyThere && easeInOut(t) >= NEARLY_THERE) {
          isNearlyThere = true;
          nearlyThere();
        }
        followCallouts();
      },
      () => {
        inFlight = false;
        sceneSwitch = undefined;
        render();
        done();
      },
    );
    cancelFlight = () => {
      stop();
      inFlight = false;
    };
  };

  const unwindYaws = () => {
    for (const [sceneId, yaw] of yaws) yaws.set(sceneId, unwound(yaw));
  };

  const flyToTarget = () => {
    stopSpin();
    hideCallouts();
    unwindYaws();
    const landing = selected;
    const leaving = shotOf(drawnPlace);
    sceneSwitch = undefined;
    const land = () => flyTo(targetCamera(), () => arriveAt(landing), () => settleOn(landing));
    const scene = landing && sceneFor(landing.place);
    if (!scene) return land();
    cancelFlight();
    inFlight = true;
    scene.then(() => {
      if (selected !== landing) return;
      const landing3D = places[landing.place].detail!;
      if (leaving?.sceneId !== landing3D.scene) yaws.set(landing3D.scene, DETAIL_YAW);
      else if (leaving.group !== landing3D.group) {
        sceneSwitch = { sceneId: leaving.sceneId, fromPlace: leaving.place, fromGroup: leaving.group, fromAnchor: leaving.view.anchor, progress: 0 };
      }
      land();
    });
  };

  const isInFamily = (item: Item) => Boolean(selected) && (selected!.id === item.parent || selected!.parent === item.parent);

  const markSelection = () => {
    for (const trigger of triggers) {
      const item = itemFor(trigger);
      const row = trigger.closest("li")!;
      const isSelected = item.id === selected?.id;
      trigger.setAttribute("aria-expanded", String(isSelected));
      row.toggleAttribute("data-selected", isSelected);
      if (item.parent) row.classList.toggle("is-open", isInFamily(item));
    }
    reset.hidden = !selected;
  };

  const triggerFor = (item: Item) => triggers.find((trigger) => trigger.dataset.item === item.id)!;

  let backButton: CloseWatcher | undefined;

  const closeOnBackButton = () => {
    if (!("CloseWatcher" in window) || backButton) return;
    backButton = new CloseWatcher();
    backButton.addEventListener("close", () => {
      backButton = undefined;
      if (selected) select(undefined);
    });
  };

  const releaseBackButton = () => {
    backButton?.destroy();
    backButton = undefined;
  };

  const closeSheet = () => {
    releaseBackButton();
    if (wideLayout.matches) return document.body.classList.remove("sheet-open", "sheet-closing");
    document.body.classList.add("sheet-closing");
    // Catch up with whatever the reading line saw while the sheet covered the page.
    followPage();
    Promise.allSettled(panel.getAnimations().map((animation) => animation.finished)).then(() => {
      if (document.body.classList.contains("sheet-closing")) document.body.classList.remove("sheet-open", "sheet-closing");
    });
  };

  const openSheet = () => {
    document.body.classList.remove("sheet-closing");
    document.body.classList.add("sheet-open");
    closeOnBackButton();
  };

  const isSheetShowing = () => document.body.classList.contains("sheet-open") && !document.body.classList.contains("sheet-closing");

  const updateSheet = (closing?: Item) => {
    const isOpen = Boolean(selected) && !wideLayout.matches;
    const wasOpen = isSheetShowing();
    if (isOpen) openSheet();
    else if (wasOpen) closeSheet();
    if (isOpen && !wasOpen) reset.focus();
    if (!isOpen && wasOpen && closing) triggerFor(closing).focus();
  };

  /** A move to another place where a 3D scene is left or reached, so the flight outlasts the panel sliding out. */
  const isLongMove = (from: Item | undefined, to: Item) =>
    from !== undefined && from.place !== to.place && Boolean(places[from.place].detail || places[to.place].detail);

  const isFeatureClosing = () => feature.classList.contains("is-closing");

  /**
   * On a phone the map is a short strip, and close in on a place without 3D buildings it is just a
   * field of dots. A small globe, turned to the place and labelled, says where it is instead.
   */
  let miniGlobe: Globe | undefined;
  const showOnGlobe = (item: Item) => {
    const place = places[item.place];
    const usesGlobe = !place.detail;
    // Left as it is while the sheet closes, so the strip doesn't swap as it slides away.
    document.body.classList.toggle("sheet-globe", usesGlobe);
    if (!usesGlobe || wideLayout.matches) return;
    miniGlobe ??= createGlobe(globeCanvas, globeDots, { zoom: 1.3, tilt: 1 });
    const pinned = place.spans ?? [item.place];
    miniGlobe.show(
      pinned.map((id) => ({ label: places[id].name.toUpperCase(), coords: places[id].coords })),
      place.coords,
    );
  };

  const select = (item: Item | undefined) => {
    const previous = selected;
    selected = item?.id === selected?.id ? undefined : item;
    if (selected) useMapAccentOf(selected.section);
    if (selected) showOnGlobe(selected);
    markSelection();
    updateSheet(previous);
    if (!selected || (wideLayout.matches && (isLongMove(previous, selected) || isFeatureClosing()))) closeFeature();
    else placeFeature(selected);
    flyToTarget();
  };

  const itemFor = (trigger: HTMLButtonElement): Item => {
    const item = itemsById.get(trigger.dataset.item!);
    if (!item) throw new Error(`No portfolio item with id "${trigger.dataset.item}"`);
    return item;
  };

  const setHover = (item: Item | undefined) => {
    hover = item;
    render();
  };

  for (const trigger of triggers) {
    const item = itemFor(trigger);
    trigger.addEventListener("click", () => select(item));
    trigger.addEventListener("pointerenter", () => setHover(item));
    trigger.addEventListener("pointerleave", () => setHover(undefined));
    trigger.addEventListener("focus", () => setHover(item));
    trigger.addEventListener("blur", () => setHover(undefined));
  }
  reset.addEventListener("click", () => select(undefined));
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && selected) select(undefined);
  });

  const layout = () => {
    const wasHidden = map.width === 0;
    panelHeights.clear();
    map.resize();
    stopSpin();
    if (wasHidden) camera = overviewCamera();
    if (inFlight) return flyToTarget();
    camera = targetCamera();
    render();
    arriveAt(selected);
    settleOn(selected);
  };
  layout();
  new ResizeObserver(layout).observe(canvas);
  wideLayout.addEventListener("change", () => {
    updateSheet();
    layout();
  });

  let readingSection: string | undefined;
  const followPage = () => {
    if (!readingSection) return;
    document.body.dataset.accent = readingSection;
    if (selected && selected.section !== readingSection) select(undefined);
    useMapAccentOf(readingSection);
  };
  followReadingLine(sections, (current) => {
    if (!current) return;
    readingSection = current.dataset.section!;
    // The phone sheet covers the page, so the page can't be what's being read. Its opening can
    // also resize the screen (an in-app browser's toolbar sliding in or out), which would
    // otherwise close the item just tapped and recolour the map.
    if (!isSheetShowing()) followPage();
  });
  window.addEventListener("load", downloadScenes, { once: true });
}
