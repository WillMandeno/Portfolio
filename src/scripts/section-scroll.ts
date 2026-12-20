/** A pause this long between wheel events ends a gesture. */
const QUIET_MS = 180;
/** Never move more often than this, so one swipe can't skip two sections. */
const MIN_STEP_MS = 350;
/**
 * Trackpad momentum keeps sending wheel events that steadily weaken. A delta this many
 * times above the weakest one since the swipe peaked means a new swipe has started.
 */
const RISE = 2;
const MIN_RISE_DELTA = 8;
/** How long a smooth scroll to the next section can take. */
const SETTLE_MS = 1000;

const wideLayout = window.matchMedia("(min-width: 900px)");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

function canScrollInside(target: EventTarget | null, deltaY: number): boolean {
  if (!(target instanceof Element)) return false;
  const region = target.closest<HTMLElement>("[data-scroll-region]");
  if (!region) return false;
  const atTop = region.scrollTop <= 0;
  const atBottom = region.scrollTop + region.clientHeight >= region.scrollHeight - 1;
  return deltaY < 0 ? !atTop : !atBottom;
}

function nearestBlock(blocks: HTMLElement[]): number {
  const distances = blocks.map((block) => Math.abs(block.getBoundingClientRect().top));
  return distances.indexOf(Math.min(...distances));
}

export function scrollOneBlockPerGesture(blocks: HTMLElement[]): void {
  let lastEventAt = -Infinity;
  let lastStepAt = -Infinity;
  let lastDirection = 0;
  let target = 0;
  let gestureUsed = false;
  let peak = 0;
  let trough = Infinity;
  let pending: number | undefined;

  const step = (direction: number) => {
    const now = performance.now();
    // Mid-slide, count from the section the page is heading to.
    const current = now - lastStepAt < SETTLE_MS ? target : nearestBlock(blocks);
    const next = Math.min(blocks.length - 1, Math.max(0, current + direction));
    if (next === current) return;
    lastStepAt = now;
    target = next;
    blocks[next].scrollIntoView({ behavior: reducedMotion.matches ? "auto" : "smooth" });
  };

  const startGesture = () => {
    gestureUsed = false;
    peak = 0;
    trough = Infinity;
  };

  window.addEventListener(
    "wheel",
    (event) => {
      const isVerticalScroll = Math.abs(event.deltaY) > Math.abs(event.deltaX);
      if (!wideLayout.matches || event.ctrlKey || !isVerticalScroll) return;
      if (canScrollInside(event.target, event.deltaY)) return;
      event.preventDefault();
      if (document.querySelector("dialog[open]")) return;

      const now = performance.now();
      const size = Math.abs(event.deltaY);
      const direction = Math.sign(event.deltaY);
      const paused = now - lastEventAt > QUIET_MS;
      const reversed = direction !== lastDirection;
      const swipedAgain = gestureUsed && trough < peak && size > Math.max(MIN_RISE_DELTA, trough * RISE);
      if (paused || reversed || swipedAgain) startGesture();
      lastEventAt = now;
      lastDirection = direction;
      if (size >= peak) {
        peak = size;
        trough = size;
      } else {
        trough = Math.min(trough, size);
      }

      if (gestureUsed) return;
      gestureUsed = true;
      // A gesture that lands too soon after the last move still counts: it moves once that time is up.
      const wait = MIN_STEP_MS - (now - lastStepAt);
      if (wait <= 0) step(direction);
      else if (pending === undefined) {
        pending = window.setTimeout(() => {
          pending = undefined;
          step(direction);
        }, wait);
      }
    },
    { passive: false },
  );
}
