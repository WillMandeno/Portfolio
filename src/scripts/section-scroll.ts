/**
 * On wide screens the browser snaps one section per swipe (scroll-snap-stop in the CSS), so a
 * fling can never skip a section, and a mouse wheel click moves one section.
 *
 * For a trackpad the browser's own choice of section isn't always the one you meant: it can
 * snap back a slow drag, or snap back a drag that crossed the halfway line because the fingers
 * eased back a little before letting go. So the section is chosen from where the page was when
 * the fingers let go:
 * - past the halfway line, the new section, whichever way the fingers last moved;
 * - pulled a fair way towards the next section, in the direction of the last movement, the
 *   next section;
 * - anything less, a nudge or a drag that was reversed, the section it started on.
 *
 * The browser's snap is watched as it starts: the moment it heads away from that section it is
 * turned towards it, so the page never visibly goes the wrong way and back.
 *
 * A mouse wheel click is different: it is one deliberate step, so it always moves a section.
 */

/** How far, as a share of the screen height, a drag must pull the page to move on. */
const MOVE_ON_SHARE = 0.2;
/** A gap this long since the last wheel event means the fingers have stopped moving the page. */
const FINGERS_STOPPED_MS = 40;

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

function clamp(index: number, blocks: HTMLElement[]): number {
  return Math.min(blocks.length - 1, Math.max(0, index));
}

export function finishSmallSwipes(blocks: HTMLElement[]): void {
  // Without scrollend the browser's own snapping still works, as it chooses.
  if (!("onscrollend" in window)) return;

  // The section the page last came to rest on.
  let settled = nearestBlock(blocks);
  // How far the page had been pulled from that section by the fingers, and which way the last
  // wheel event pointed.
  let pulled = 0;
  let lastDirection = 0;
  let clicked = false;
  let lastY = window.scrollY;
  let lastWheelAt = -Infinity;
  let lastScrollTop = window.scrollY;
  let movingOnOurOwn = false;

  window.addEventListener(
    "wheel",
    (event) => {
      const isVerticalScroll = Math.abs(event.deltaY) > Math.abs(event.deltaX);
      if (!wideLayout.matches || event.ctrlKey || !isVerticalScroll || movingOnOurOwn) return;
      if (canScrollInside(event.target, event.deltaY)) return;
      const direction = Math.sign(event.deltaY);
      // Once the page moves against the fingers, the browser is snapping it: that isn't
      // where the fingers left it, so keep the last position they did.
      const pageMoved = Math.sign(window.scrollY - lastY);
      lastY = window.scrollY;
      lastDirection = direction;
      lastWheelAt = performance.now();
      clicked = isWheelClick(event);
      if (pageMoved === 0 || pageMoved === direction) {
        pulled = -blocks[settled].getBoundingClientRect().top;
      }
    },
    { passive: true },
  );

  function chooseSection(current: number, direction: number, wasPulled: number, wasClick: boolean): number {
    if (wasClick) return current === settled ? clamp(settled + direction, blocks) : current;
    const share = wasPulled / window.innerHeight;
    const pulledWay = Math.sign(share);
    if (Math.abs(share) >= 0.5) return clamp(settled + pulledWay, blocks);
    if (pulledWay === direction && Math.abs(share) >= MOVE_ON_SHARE) return clamp(settled + pulledWay, blocks);
    return settled;
  }

  function goTo(target: number): void {
    movingOnOurOwn = true;
    blocks[target].scrollIntoView({ behavior: reducedMotion.matches ? "auto" : "smooth" });
  }

  // Catch the browser's snap as it begins. The fingers have stopped (no wheel event for a
  // moment) or the page is moving against them, so the browser is moving it on its own.
  window.addEventListener(
    "scroll",
    () => {
      const moved = Math.sign(window.scrollY - lastScrollTop);
      lastScrollTop = window.scrollY;
      if (movingOnOurOwn || lastDirection === 0 || moved === 0) return;
      const fingersStopped = performance.now() - lastWheelAt > FINGERS_STOPPED_MS;
      if (!fingersStopped && moved !== -lastDirection) return;
      const target = chooseSection(nearestBlock(blocks), lastDirection, pulled, clicked);
      const towardsTarget = Math.sign(blocks[target].getBoundingClientRect().top);
      if (towardsTarget !== 0 && towardsTarget !== moved) goTo(target);
    },
    { passive: true },
  );

  window.addEventListener("scrollend", () => {
    const current = nearestBlock(blocks);
    const direction = lastDirection;
    const target = direction === 0 || movingOnOurOwn ? current : chooseSection(current, direction, pulled, clicked);
    pulled = 0;
    lastDirection = 0;
    clicked = false;
    lastY = window.scrollY;
    movingOnOurOwn = false;
    settled = current;
    if (target !== current) goTo(target);
  });
}
