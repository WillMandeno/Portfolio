/**
 * On wide screens the browser snaps one section per swipe (scroll-snap-stop in the CSS), so a
 * fling can never skip a section, and a mouse wheel click moves one section.
 *
 * A trackpad drag that the browser judges too short snaps back to where it started. That is
 * right for a nudge, or for a drag that was reversed before letting go, but a deliberate slow
 * drag should still move on. So the decision is made from where the page was when the fingers
 * let go: if it had been pulled a fair way towards the next section, in the direction of the
 * last movement, it moves on; anything less stays put.
 *
 * A mouse wheel click is different: it is one deliberate step, so it always moves a section.
 */

/** How far, as a share of the screen height, a drag must pull the page to move on. */
const MOVE_ON_SHARE = 0.2;

const wideLayout = window.matchMedia("(min-width: 900px)");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

/**
 * Whether a wheel event came from a notched mouse wheel rather than a trackpad. Lines or pages
 * mean a wheel; so does a step of a whole 120-unit notch, which a trackpad (whose wheelDelta is
 * three times its pixel delta) doesn't report.
 */
function isWheelClick(event: WheelEvent): boolean {
  if (event.deltaMode !== WheelEvent.DOM_DELTA_PIXEL) return true;
  const notch = Math.abs((event as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY ?? 0);
  const pixels = Math.abs(event.deltaY);
  return notch > 0 && notch % 120 === 0 && Math.round(pixels * 3) !== notch;
}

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
  // Without scrollend the browser's own snapping still works; slow drags just snap back.
  if (!("onscrollend" in window)) return;

  // The section the page last came to rest on.
  let settled = nearestBlock(blocks);
  // How far the page had been pulled from that section at the last wheel event, and which way
  // the last wheel event pointed.
  let pulled = 0;
  let lastDirection = 0;
  let clicked = false;
  let movingOnOurOwn = false;

  window.addEventListener(
    "wheel",
    (event) => {
      const isVerticalScroll = Math.abs(event.deltaY) > Math.abs(event.deltaX);
      if (!wideLayout.matches || event.ctrlKey || !isVerticalScroll || movingOnOurOwn) return;
      if (canScrollInside(event.target, event.deltaY)) return;
      lastDirection = Math.sign(event.deltaY);
      clicked = isWheelClick(event);
      pulled = blocks[settled].getBoundingClientRect().top * -1;
    },
    { passive: true },
  );

  window.addEventListener("scrollend", () => {
    const current = nearestBlock(blocks);
    const wasPulled = pulled;
    const direction = lastDirection;
    const wasClick = clicked;
    pulled = 0;
    lastDirection = 0;
    clicked = false;
    const draggedFarEnough =
      Math.sign(wasPulled) === direction && Math.abs(wasPulled) >= window.innerHeight * MOVE_ON_SHARE;
    const snappedBack =
      !movingOnOurOwn && current === settled && direction !== 0 && (wasClick || draggedFarEnough);
    movingOnOurOwn = false;
    settled = current;
    if (!snappedBack) return;
    const next = Math.min(blocks.length - 1, Math.max(0, current + direction));
    if (next === current) return;
    movingOnOurOwn = true;
    blocks[next].scrollIntoView({ behavior: reducedMotion.matches ? "auto" : "smooth" });
  });
}
