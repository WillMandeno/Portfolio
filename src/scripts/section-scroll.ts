/**
 * On wide screens the browser snaps one section per swipe (scroll-snap-stop in the CSS), so a
 * fling can never skip a section. A gentle swipe that doesn't travel far enough snaps back to
 * where it started; this moves it on to the next section instead.
 */

/** Wheel events further apart than this belong to different gestures. */
const GESTURE_GAP_MS = 400;
/** Ignore tiny nudges smaller than this many pixels in total. */
const MIN_GESTURE = 24;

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

export function finishSmallSwipes(blocks: HTMLElement[]): void {
  // Without scrollend the browser's own snapping still works; small swipes just snap back.
  if (!("onscrollend" in window)) return;

  // The section the page last came to rest on. Read at rest, not when a wheel event arrives:
  // the browser may already have scrolled by then.
  let settled = nearestBlock(blocks);
  let total = 0;
  let lastWheelAt = -Infinity;
  let movingOnOurOwn = false;

  window.addEventListener(
    "wheel",
    (event) => {
      const isVerticalScroll = Math.abs(event.deltaY) > Math.abs(event.deltaX);
      if (!wideLayout.matches || event.ctrlKey || !isVerticalScroll) return;
      if (canScrollInside(event.target, event.deltaY)) return;
      const now = performance.now();
      if (now - lastWheelAt > GESTURE_GAP_MS || Math.sign(event.deltaY) !== Math.sign(total)) total = 0;
      lastWheelAt = now;
      total += event.deltaY;
    },
    { passive: true },
  );

  window.addEventListener("scrollend", () => {
    const current = nearestBlock(blocks);
    const swiped = total;
    total = 0;
    const snappedBack = !movingOnOurOwn && current === settled && Math.abs(swiped) >= MIN_GESTURE;
    movingOnOurOwn = false;
    settled = current;
    if (!snappedBack) return;
    const next = Math.min(blocks.length - 1, Math.max(0, current + Math.sign(swiped)));
    if (next === current) return;
    movingOnOurOwn = true;
    blocks[next].scrollIntoView({ behavior: reducedMotion.matches ? "auto" : "smooth" });
  });
}
