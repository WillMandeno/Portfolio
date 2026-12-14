import { detailScenes, items, places, viewForPlace, type Item, type ListEntry, type Photo, type PlaceId, type Stat } from "../data/portfolio";
import { DetailScene, readDetailPalette, type DetailView } from "./detail-scene";
import { PlaceMap, cameraPath, type Camera, type Extent, type LandShape, type MapScene, type Tilt } from "./place-map";

const MS_PER_PATH_LENGTH = 380;
const FLIGHT_MIN_MS = 600;
const FLIGHT_MAX_MS = 3200;
const MIN_PATH_LENGTH = 0.01;
const EARTH_RADIUS_M = 6378137;
const DETAIL_PITCH = 1.05;
const DETAIL_YAW = -0.5;
const SPIN_RADIANS_PER_MS = 0.00006;
const CALLOUT_GAP = 88;
const EDGE = 20;
const SVG_NS = "http://www.w3.org/2000/svg";

const wideLayout = window.matchMedia("(min-width: 900px)");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

export interface PortfolioMapElements {
  frame: HTMLElement;
  canvas: HTMLCanvasElement;
  callouts: HTMLElement;
  feature: HTMLElement;
  reset: HTMLButtonElement;
  triggers: HTMLButtonElement[];
  sections: HTMLElement[];
  land: LandShape;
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
    table.append(element("caption", "grades-caption", stat.grades.caption));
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
  for (const { src, alt, width, height } of photos) {
    const img = element("img", "");
    Object.assign(img, { src, alt, width, height, loading: "lazy", decoding: "async" });
    strip.append(img);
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
    element("p", "feature-meta", `${item.when} · ${places[item.place].name}`),
    element("p", "feature-heading-title", item.title),
  );
  if (item.role) heading.append(element("p", "feature-role", item.role));
  return heading;
}

function featureContent(item: Item | undefined): HTMLElement[] {
  if (!item) return [element("p", "feature-meta", "Where it happened"), element("p", "feature-title", "Pick anything on the left.")];
  const content: HTMLElement[] = [featureHeading(item)];
  if (item.photos) content.push(photoStrip(item.photos));
  if (item.stat) content.push(statBlock(item.stat));
  content.push(element("p", "feature-summary", item.summary), storyBlock(item));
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

function titleCallout(item: Item): HTMLElement {
  const card = element("div", "callout-title-card");
  card.append(element("p", "callout-meta", `${item.when} · ${places[item.place].name}`), element("p", "callout-title", item.title));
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
  scene: DetailScene;
  tilt: Tilt;
  view: DetailView;
  mix: number;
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

export function startPortfolioMap({ frame, canvas, callouts, feature, reset, triggers, sections, land }: PortfolioMapElements): void {
  const map = new PlaceMap(canvas, land);
  const itemsById = new Map(items.map((item) => [item.id, item]));
  let camera: Camera;
  let selected: Item | undefined;
  let hover: Item | undefined;
  let cancelFlight = () => {};
  let inFlight = false;
  let stopSpin = () => {};
  const loadingScenes = new Map<PlaceId, Promise<DetailScene>>();
  const readyScenes = new Map<PlaceId, DetailScene>();
  const yaws = new Map<PlaceId, number>();

  const fullExtent = (): Extent => [[EDGE * 2, EDGE * 2], [map.width - EDGE * 2, map.height - EDGE * 2]];
  const spaceAboveFeature = () => Math.max(map.height * 0.25, map.height - feature.offsetHeight - EDGE);
  const focusExtent = (): Extent =>
    wideLayout.matches ? [[EDGE * 2, EDGE * 6], [map.width * 0.4, spaceAboveFeature()]] : fullExtent();

  const closeUpAnchor = (): [number, number] => {
    const top = EDGE * 3;
    const bottom = wideLayout.matches ? spaceAboveFeature() : map.height - EDGE;
    return [map.width / 2, top + (bottom - top) * 0.62];
  };
  const metresPerRadian = (place: PlaceId) => EARTH_RADIUS_M * Math.cos((places[place].coords[1] * Math.PI) / 180);
  const approachScale = (place: PlaceId) => map.cameraFor(viewForPlace[place], focusExtent()).scale;
  const closeUpScale = (place: PlaceId, scene: DetailScene) =>
    ((map.width / 2 - EDGE) / (scene.radius * 0.42)) * metresPerRadian(place);
  const overviewCamera = () => map.cameraFor("overview", fullExtent());

  const targetCamera = (): Camera => {
    if (!selected) return overviewCamera();
    const scene = readyScenes.get(selected.place);
    if (scene) return map.cameraAt(places[selected.place].coords, closeUpAnchor(), closeUpScale(selected.place, scene));
    return map.cameraFor(viewForPlace[selected.place], focusExtent());
  };

  /** 0 at the place's city view, 1 at its 3D close-up, measured on the zoom scale. */
  const closeness = (place: PlaceId, scene: DetailScene): number => {
    const start = approachScale(place);
    const progress = Math.log(camera.scale / start) / Math.log(closeUpScale(place, scene) / start);
    return Math.min(1, Math.max(0, progress));
  };

  const isOnCanvas = ([x, y]: [number, number]) => x >= 0 && x <= map.width && y >= 0 && y <= map.height;

  const detailShot = (place: PlaceId, scene: DetailScene, near: number, anchor: [number, number]): DetailShot => {
    const turn = phase(near, 0.2, 1);
    const yaw = (yaws.get(place) ?? DETAIL_YAW) * turn;
    const pitch = DETAIL_PITCH * turn;
    return {
      place,
      scene,
      tilt: { anchor, yaw, pitch },
      view: { anchor, metresToPx: camera.scale / metresPerRadian(place), yaw, pitch, grow: phase(near, 0.4, 1) },
      mix: phase(near, 0.15, 0.7),
    };
  };

  const detailInView = (): DetailShot | undefined => {
    for (const [place, scene] of readyScenes) {
      const near = closeness(place, scene);
      const anchor = map.screenPoint(camera, places[place].coords);
      if (near > 0 && isOnCanvas(anchor)) return detailShot(place, scene, near, anchor);
    }
    return undefined;
  };

  const render = () => {
    const shot = detailInView();
    frame.classList.toggle("has-detail", Boolean(shot));
    const scene: MapScene = { camera, route: selected?.route, focus: selected?.place, hover: hover?.place };
    if (shot) Object.assign(scene, { tilt: shot.tilt, detail: { scene: shot.scene, view: shot.view, mix: shot.mix } });
    map.render(scene);
  };

  const sceneFor = (place: PlaceId): Promise<DetailScene> | undefined => {
    const load = detailScenes[place];
    if (!load) return undefined;
    if (!loadingScenes.has(place)) {
      const ready = load().then((data) => {
        const scene = new DetailScene(data, readDetailPalette(canvas));
        readyScenes.set(place, scene);
        return scene;
      });
      loadingScenes.set(place, ready);
    }
    return loadingScenes.get(place);
  };

  const pinFor = (item: Item): [number, number] => {
    const shot = detailInView();
    return shot?.place === item.place ? shot.scene.focusTop(shot.view) : map.project(item.place);
  };

  const spin = () => {
    stopSpin();
    const shot = detailInView();
    if (reducedMotion.matches || !shot) return;
    let last = performance.now();
    let frameId = 0;
    const tick = (now: number) => {
      yaws.set(shot.place, (yaws.get(shot.place) ?? DETAIL_YAW) - (now - last) * SPIN_RADIANS_PER_MS);
      last = now;
      render();
      frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);
    stopSpin = () => cancelAnimationFrame(frameId);
  };

  const hideCallouts = () => {
    callouts.classList.remove("is-visible");
    callouts.replaceChildren();
  };

  const showFeature = (item: Item | undefined) => {
    feature.classList.remove("is-visible");
    feature.replaceChildren(...featureContent(item));
    requestAnimationFrame(() => feature.classList.add("is-visible"));
  };

  const showCallouts = (item: Item) => {
    hideCallouts();
    if (!wideLayout.matches) return;
    const pin = pinFor(item);
    const card = titleCallout(item);
    callouts.append(card);
    const side: 1 | -1 = pin[0] < map.width / 2 ? 1 : -1;
    const preferredLeft = side > 0 ? pin[0] + CALLOUT_GAP : pin[0] - CALLOUT_GAP - card.offsetWidth;
    const left = Math.min(map.width - card.offsetWidth - EDGE, Math.max(EDGE, preferredLeft));
    const top = Math.max(EDGE * 3, pin[1] - card.offsetHeight - CALLOUT_GAP * 0.4);
    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
    callouts.prepend(leaderLine(pin, card, side));
    requestAnimationFrame(() => callouts.classList.add("is-visible"));
  };

  const settleOn = (item: Item | undefined) => {
    if (!item) return hideCallouts();
    showCallouts(item);
    spin();
  };

  const flyTo = (to: Camera, done: () => void) => {
    cancelFlight();
    inFlight = true;
    if (map.width === 0) return;
    const path = cameraPath(camera, to, map.width);
    if (path.length < MIN_PATH_LENGTH) {
      inFlight = false;
      camera = to;
      render();
      return done();
    }
    const duration = Math.min(FLIGHT_MAX_MS, Math.max(FLIGHT_MIN_MS, path.length * MS_PER_PATH_LENGTH));
    const stop = tween(
      duration,
      (t) => {
        camera = path.at(easeInOut(t));
        render();
      },
      () => {
        inFlight = false;
        done();
      },
    );
    cancelFlight = () => {
      stop();
      inFlight = false;
    };
  };

  const unwindYaws = () => {
    for (const [place, yaw] of yaws) yaws.set(place, unwound(yaw));
  };

  const flyToTarget = () => {
    stopSpin();
    hideCallouts();
    unwindYaws();
    const landing = selected;
    const scene = landing && sceneFor(landing.place);
    if (!scene) return flyTo(targetCamera(), () => settleOn(landing));
    cancelFlight();
    inFlight = true;
    scene.then(() => {
      if (selected !== landing) return;
      if (detailInView()?.place !== landing.place) yaws.set(landing.place, DETAIL_YAW);
      flyTo(targetCamera(), () => settleOn(landing));
    });
  };

  const markSelection = () => {
    for (const trigger of triggers) {
      const isSelected = trigger.dataset.item === selected?.id;
      trigger.setAttribute("aria-expanded", String(isSelected));
      trigger.closest("li")!.toggleAttribute("data-selected", isSelected);
    }
    reset.hidden = !selected;
  };

  const triggerFor = (item: Item) => triggers.find((trigger) => trigger.dataset.item === item.id)!;

  const updateSheet = (closing?: Item) => {
    const isOpen = Boolean(selected) && !wideLayout.matches;
    const wasOpen = document.body.classList.contains("sheet-open");
    document.body.classList.toggle("sheet-open", isOpen);
    if (isOpen && !wasOpen) reset.focus();
    if (!isOpen && wasOpen && closing) triggerFor(closing).focus();
  };

  const select = (item: Item | undefined) => {
    const previous = selected;
    selected = item?.id === selected?.id ? undefined : item;
    markSelection();
    showFeature(selected);
    updateSheet(previous);
    flyToTarget();
  };

  const itemFor = (trigger: HTMLButtonElement): Item => {
    const item = itemsById.get(trigger.dataset.item!);
    if (!item) throw new Error(`No portfolio item with id "${trigger.dataset.item}"`);
    return item;
  };

  const setHover = (item: Item | undefined) => {
    hover = item;
    if (item) sceneFor(item.place);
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
    map.resize();
    stopSpin();
    if (wasHidden) camera = overviewCamera();
    if (inFlight) return flyToTarget();
    camera = targetCamera();
    render();
    settleOn(selected);
  };
  layout();
  showFeature(undefined);
  new ResizeObserver(layout).observe(canvas);
  wideLayout.addEventListener("change", () => {
    updateSheet();
    layout();
  });

  const sectionWatcher = new IntersectionObserver(
    (entries) => {
      const entering = entries.find((entry) => entry.isIntersecting);
      if (entering && selected && selected.section !== (entering.target as HTMLElement).dataset.section) select(undefined);
    },
    { threshold: 0.6 },
  );
  sections.forEach((section) => sectionWatcher.observe(section));
}
