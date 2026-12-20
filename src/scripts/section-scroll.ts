/** A pause this long between wheel events ends a gesture. */
const QUIET_MS = 180;
/** After a move, only a clearly new swipe moves again within this time. */
const LOCK_MS = 700;
/** Never move more often than this. */
const MIN_STEP_MS = 350;
/**
 * Trackpad momentum keeps sending wheel events that fade out. A new swipe shows up as the
 * average of the last WINDOW deltas jumping to RISE times the average of the WINDOW before,
 * once the previous swipe has faded to under half its peak.
 */
const WINDOW = 4;
const RISE = 1.8;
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

const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

export function scrollOneBlockPerGesture(blocks: HTMLElement[]): void {
  let lastEventAt = -Infinity;
  let lastStepAt = -Infinity;
  let lastDirection = 0;
  let target = 0;
  let armed = false;
  let sizes: number[] = [];
  let peak = 0;
  let faded = false;

  const resetTrend = (startFaded: boolean) => {
    sizes = [];
    peak = 0;
    faded = startFaded;
  };

  const step = (direction: number, now: number) => {
    // Mid-slide, count from the section the page is heading to.
    const current = now - lastStepAt < SETTLE_MS ? target : nearestBlock(blocks);
    const next = Math.min(blocks.length - 1, Math.max(0, current + direction));
    if (next === current) return;
    lastStepAt = now;
    target = next;
    blocks[next].scrollIntoView({ behavior: reducedMotion.matches ? "auto" : "smooth" });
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
      const unlocked = now - lastStepAt >= LOCK_MS;
      lastEventAt = now;
      lastDirection = direction;
      // A pause during the lock counts as the last swipe having faded, so the next ramp-up is a new swipe.
      // After the lock, the pause itself starts a new swipe, which must fade before another can count.
      if (paused || reversed) resetTrend(paused && !unlocked);

      sizes.push(size);
      if (sizes.length > 2 * WINDOW) sizes.shift();
      const recent = average(sizes.slice(-WINDOW));
      peak = Math.max(peak, recent);
      if (recent < peak / 2) faded = true;
      const swipedAgain =
        faded &&
        sizes.length === 2 * WINDOW &&
        recent >= MIN_RISE_DELTA &&
        recent > average(sizes.slice(0, WINDOW)) * RISE;
      if (swipedAgain) resetTrend(false);

      if (swipedAgain || ((paused || reversed) && unlocked) || (reversed && size >= MIN_RISE_DELTA)) armed = true;
      if (!armed || now - lastStepAt < MIN_STEP_MS) return;
      armed = false;
      step(direction, now);
    },
    { passive: false },
  );
}
