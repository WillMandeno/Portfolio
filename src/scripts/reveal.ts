/** Each row waits this much longer than the one above it, up to MAX_STAGGERED rows. */
const STAGGER_MS = 55;
const MAX_STAGGERED = 9;
const SETTLED_MS = 1200 + MAX_STAGGERED * STAGGER_MS;

/**
 * Fades each section's heading and rows up into place, one after another, the first time the
 * section comes into view. Content stays visible without JavaScript or with reduced motion.
 */
export function revealSections(blocks: HTMLElement[]): void {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) return;
  for (const block of blocks) {
    const parts = block.querySelectorAll<HTMLElement>("h2, .contact-links > li, .build-link, .items > .item:not(.item-child), .contact-globe");
    parts.forEach((part, i) => part.style.setProperty("--reveal-delay", `${Math.min(i, MAX_STAGGERED) * STAGGER_MS}ms`));
    block.classList.add("reveal-ready");
  }
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const block = entry.target as HTMLElement;
        block.classList.add("is-revealed");
        observer.unobserve(block);
        // Once in place, drop the reveal styles so their delays never slow the rows' own transitions.
        setTimeout(() => block.classList.remove("reveal-ready", "is-revealed"), SETTLED_MS);
      }
    },
    { rootMargin: "0px 0px -12% 0px" },
  );
  for (const block of blocks) observer.observe(block);
}
