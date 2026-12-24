/**
 * Wide screens show one section at a time.
 *
 * The browser's own scroll snapping can't be told what a trackpad gesture meant: it snaps in
 * the direction of the last flick, so a drag past halfway that eases back as the fingers lift
 * goes back to where it began. Correcting that afterwards shows as the page going one way and
 * then the other. So wheel and trackpad scrolling is handled here, with one decision per
 * gesture, and the browser's snapping is left for everything else (keys, the scrollbar, links).
 *
 * A trackpad gesture moves the page with the fingers, but no further than the next section
 * either way; momentum carries it on until it reaches that section and stops there. Once the
 * gesture ends the page settles:
 * - past halfway: on the new section;
 * - pulled a fifth of the way or more, still heading there: on the new section;
 * - anything less, a nudge or a drag that was reversed: back where it started.
 *
 * A mouse wheel click moves one section; a quick run of clicks still moves only one.
 */

/** No wheel event for this long ends a trackpad gesture, momentum included. */
const GESTURE_GAP_MS = 150;
/** A pause this long between wheel clicks starts a new step. */
const CLICK_GAP_MS = 200;
/** How far, as a share of the screen height, a drag must pull the page to move on. */
const MOVE_ON_SHARE = 0.2;
/**
 * While the page is held at the next section, momentum keeps arriving, always fading. A wheel
 * event this many times bigger than the one before it, and at least NEW_SWIPE_MIN_PX, is the
 * fingers starting a new swipe instead.
 */
const NEW_SWIPE_RISE = 2;
const NEW_SWIPE_MIN_PX = 20;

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

/** Whether the wheel should scroll something inside the page (an open list) instead. */
function canScrollInside(target: EventTarget | null, deltaY: number): boolean {
  if (!(target instanceof Element)) return false;
  const region = target.closest<HTMLElement>("[data-scroll-region]");
  if (!region) return false;
  const atTop = region.scrollTop <= 0;
  const atBottom = region.scrollTop + region.clientHeight >= region.scrollHeight - 1;
  return deltaY < 0 ? !atTop : !atBottom;
}

const easeOut = (t: number): number => 1 - (1 - t) ** 3;

export function snapSections(blocks: HTMLElement[]): void {
  const html = document.documentElement;

  /** The section the current trackpad gesture started from, or -1 between gestures. */
  let origin = -1;
  /** The section the page is settling on, or -1 when it isn't moving on its own. */
  let settlingOn = -1;
  let lastDirection = 0;
  let lastSize = 0;
  let lastClickAt = -Infinity;
  let gestureTimer = 0;
  let frame = 0;

  const clampIndex = (index: number): number => Math.min(blocks.length - 1, Math.max(0, index));
  const maxScroll = (): number => html.scrollHeight - window.innerHeight;
  const topOf = (index: number): number =>
    Math.min(maxScroll(), Math.round(blocks[index].getBoundingClientRect().top + window.scrollY));

  function nearestBlock(): number {
    const distances = blocks.map((block) => Math.abs(block.getBoundingClientRect().top));
    return distances.indexOf(Math.min(...distances));
  }

  function jumpTo(y: number): void {
    window.scrollTo({ top: y, behavior: "instant" });
  }

  /** The section to count from: the one being settled on, or else the nearest. */
  function currentSection(): number {
    return settlingOn !== -1 ? settlingOn : nearestBlock();
  }

  function stopSettling(): void {
    cancelAnimationFrame(frame);
    settlingOn = -1;
  }

  function takeOver(): void {
    // The browser's snapping would pull the page back while it is being moved here.
    html.style.scrollSnapType = "none";
  }

  function handBack(): void {
    // The browser's snapping again looks after keys, the scrollbar and links.
    html.style.scrollSnapType = "";
  }

  function settleOn(index: number): void {
    stopSettling();
    settlingOn = index;
    const from = window.scrollY;
    const to = topOf(index);
    const distance = to - from;
    const finish = (): void => {
      settlingOn = -1;
      handBack();
    };
    if (distance === 0 || reducedMotion.matches) {
      jumpTo(to);
      finish();
      return;
    }
    const duration = Math.min(550, Math.max(250, Math.abs(distance) * 0.6));
    const start = performance.now();
    const step = (now: number): void => {
      const t = Math.min(1, (now - start) / duration);
      jumpTo(from + distance * easeOut(t));
      if (t < 1) frame = requestAnimationFrame(step);
      else finish();
    };
    frame = requestAnimationFrame(step);
  }

  /** Where a trackpad gesture should come to rest, from where the page was let go. */
  function chooseSection(): number {
    const share = (window.scrollY - topOf(origin)) / window.innerHeight;
    const way = Math.sign(share);
    const farEnough =
      Math.abs(share) >= 0.5 || (way === lastDirection && Math.abs(share) >= MOVE_ON_SHARE);
    return farEnough ? clampIndex(origin + way) : origin;
  }

  function endGesture(): void {
    if (origin === -1) return;
    const target = chooseSection();
    origin = -1;
    settleOn(target);
  }

  function onWheelClick(direction: number, now: number): void {
    const newStep = now - lastClickAt > CLICK_GAP_MS;
    lastClickAt = now;
    if (!newStep) return;
    clearTimeout(gestureTimer);
    origin = -1;
    takeOver();
    settleOn(clampIndex(currentSection() + direction));
  }

  function onTrackpad(deltaY: number, direction: number): void {
    const size = Math.abs(deltaY);
    if (origin === -1) {
      // A new gesture: count from the section the page is on or heading to.
      origin = currentSection();
      stopSettling();
      takeOver();
      lastSize = 0;
    }

    const heldAtNext =
      (direction > 0 && window.scrollY >= topOf(clampIndex(origin + 1))) ||
      (direction < 0 && window.scrollY <= topOf(clampIndex(origin - 1)));
    if (heldAtNext && size >= NEW_SWIPE_MIN_PX && size > lastSize * NEW_SWIPE_RISE) {
      // Fresh fingers, not fading momentum: carry on from the section the page reached.
      origin = nearestBlock();
    }

    // Follow the fingers, but no further than the next section either way.
    const min = topOf(clampIndex(origin - 1));
    const max = topOf(clampIndex(origin + 1));
    jumpTo(Math.min(max, Math.max(min, window.scrollY + deltaY)));

    lastDirection = direction;
    lastSize = size;
    clearTimeout(gestureTimer);
    gestureTimer = window.setTimeout(endGesture, GESTURE_GAP_MS);
  }

  window.addEventListener(
    "wheel",
    (event) => {
      const isVerticalScroll = Math.abs(event.deltaY) > Math.abs(event.deltaX);
      if (!wideLayout.matches || event.ctrlKey || !isVerticalScroll) return;
      if (document.querySelector("dialog[open]")) return;
      if (canScrollInside(event.target, event.deltaY)) return;
      event.preventDefault();
      const direction = Math.sign(event.deltaY);
      if (isWheelClick(event)) onWheelClick(direction, performance.now());
      else onTrackpad(event.deltaY, direction);
    },
    { passive: false },
  );
}
