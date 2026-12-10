import { items, places, viewForPlace, type Item, type ListEntry, type Photo, type Stat, type ViewId } from "../data/portfolio";
import { PlaceMap, blendCameras, type Camera, type Extent, type LandShape } from "./place-map";

const FLY_MS = 900;
const CALLOUT_GAP = 88;
const EDGE = 20;
const SVG_NS = "http://www.w3.org/2000/svg";

const wideLayout = window.matchMedia("(min-width: 900px)");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

export interface PortfolioMapElements {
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

function featureContent(item: Item | undefined): HTMLElement[] {
  if (!item) return [element("p", "feature-meta", "Where it happened"), element("p", "feature-title", "Pick anything on the left.")];
  const content: HTMLElement[] = [element("p", "feature-summary", item.summary), storyBlock(item)];
  if (item.list) content.push(entryList(item.list));
  if (item.stat) content.unshift(statBlock(item.stat));
  if (item.photos) content.unshift(photoStrip(item.photos));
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

function waypointBetween(from: Camera, to: Camera): ViewId | undefined {
  const degreesApart = Math.hypot(to.center[0] - from.center[0], to.center[1] - from.center[1]);
  if (degreesApart > 40) return "region";
  if (degreesApart > 10) return "overview";
  return undefined;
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

export function startPortfolioMap({ canvas, callouts, feature, reset, triggers, sections, land }: PortfolioMapElements): void {
  const map = new PlaceMap(canvas, land);
  const itemsById = new Map(items.map((item) => [item.id, item]));
  let camera: Camera;
  let selected: Item | undefined;
  let hover: Item | undefined;
  let cancelFlight = () => {};

  const fullExtent = (): Extent => [[EDGE * 2, EDGE * 2], [map.width - EDGE * 2, map.height - EDGE * 2]];
  const spaceAboveFeature = () => Math.max(map.height * 0.25, map.height - feature.offsetHeight - EDGE);
  const focusExtent = (): Extent =>
    wideLayout.matches ? [[EDGE * 2, EDGE * 6], [map.width * 0.4, spaceAboveFeature()]] : fullExtent();
  const targetCamera = (): Camera =>
    selected ? map.cameraFor(viewForPlace[selected.place], focusExtent()) : map.cameraFor("overview", fullExtent());

  const render = () =>
    map.render({ camera, route: selected?.route, focus: selected?.place, hover: hover?.place });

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
    const pin = map.project(item.place);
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

  const flyToTarget = () => {
    cancelFlight();
    hideCallouts();
    const from = camera;
    const to = targetCamera();
    const landing = selected;
    const arrive = () => {
      if (landing) showCallouts(landing);
    };
    const flyLeg = (a: Camera, b: Camera, duration: number, done: () => void) => {
      cancelFlight = tween(
        duration,
        (t) => {
          camera = blendCameras(a, b, t);
          render();
        },
        done,
      );
    };
    const waypoint = waypointBetween(from, to);
    if (!waypoint) return flyLeg(from, to, FLY_MS, arrive);
    const middle = map.cameraFor(waypoint, fullExtent());
    flyLeg(from, middle, FLY_MS * 0.8, () => flyLeg(middle, to, FLY_MS * 0.8, arrive));
  };

  const markSelection = () => {
    for (const trigger of triggers) {
      const isSelected = trigger.dataset.item === selected?.id;
      trigger.setAttribute("aria-expanded", String(isSelected));
      trigger.closest("li")!.toggleAttribute("data-selected", isSelected);
    }
    reset.hidden = !selected;
  };

  const select = (item: Item | undefined) => {
    selected = item?.id === selected?.id ? undefined : item;
    markSelection();
    showFeature(selected);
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
    map.resize();
    cancelFlight();
    camera = targetCamera();
    render();
    if (selected) showCallouts(selected);
    else hideCallouts();
  };
  layout();
  showFeature(undefined);
  new ResizeObserver(layout).observe(canvas);
  wideLayout.addEventListener("change", layout);

  const sectionWatcher = new IntersectionObserver(
    (entries) => {
      const entering = entries.find((entry) => entry.isIntersecting);
      if (entering && selected && selected.section !== (entering.target as HTMLElement).dataset.section) select(undefined);
    },
    { threshold: 0.6 },
  );
  sections.forEach((section) => sectionWatcher.observe(section));
}
