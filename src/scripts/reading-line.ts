import { jumpTarget } from "./section-jump";

/** Reports which of these sections crosses a line 30% down the screen, holding still while a menu jump heads elsewhere. */
export function followReadingLine(sections: HTMLElement[], onCurrent: (current: HTMLElement | undefined) => void): void {
  const onLine = new Set<Element>();
  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => (entry.isIntersecting ? onLine.add(entry.target) : onLine.delete(entry.target)));
      const current = sections.find((section) => onLine.has(section));
      const heading = jumpTarget();
      if (heading && current !== heading) return;
      onCurrent(current);
    },
    { rootMargin: "-30% 0px -70% 0px" },
  );
  sections.forEach((section) => observer.observe(section));
}
