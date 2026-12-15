const QUIET_MS = 180;
const STEP_MS = 750;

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
  let lockedUntil = 0;
  window.addEventListener(
    "wheel",
    (event) => {
      const isVerticalScroll = Math.abs(event.deltaY) > Math.abs(event.deltaX);
      if (!wideLayout.matches || event.ctrlKey || !isVerticalScroll) return;
      if (canScrollInside(event.target, event.deltaY)) return;
      event.preventDefault();
      if (document.querySelector("dialog[open]")) return;
      const now = performance.now();
      if (now < lockedUntil) {
        lockedUntil = Math.max(lockedUntil, now + QUIET_MS);
        return;
      }
      const current = nearestBlock(blocks);
      const next = Math.min(blocks.length - 1, Math.max(0, current + Math.sign(event.deltaY)));
      if (next === current) return;
      lockedUntil = now + STEP_MS;
      blocks[next].scrollIntoView({ behavior: reducedMotion.matches ? "auto" : "smooth" });
    },
    { passive: false },
  );
}
