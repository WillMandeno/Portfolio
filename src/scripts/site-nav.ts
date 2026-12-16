import { jumpTarget, jumpTo } from "./section-jump";

interface SiteNavElements {
  nav: HTMLElement;
  toggle: HTMLButtonElement;
  links: HTMLAnchorElement[];
  scrollCue: HTMLAnchorElement;
}

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

function targetOf(link: HTMLAnchorElement): HTMLElement {
  const target = document.getElementById(link.hash.slice(1));
  if (!target) throw new Error(`Nav link "${link.textContent}" points to missing section ${link.hash}`);
  return target;
}

export function startSiteNav({ nav, toggle, links, scrollCue }: SiteNavElements): void {
  const targets = links.map(targetOf);

  const setOpen = (open: boolean) => {
    nav.classList.toggle("is-open", open);
    toggle.setAttribute("aria-expanded", String(open));
  };

  const markCurrent = (current: HTMLElement | undefined) => {
    links.forEach((link, i) => {
      if (targets[i] === current) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    });
    if (current?.dataset.accent) nav.dataset.accent = current.dataset.accent;
    else delete nav.dataset.accent;
    nav.classList.toggle("is-over-section", current?.dataset.section !== undefined);
  };

  const inView = new Set<Element>();
  const followReadingLine = () => {
    const current = targets.find((target) => inView.has(target));
    const heading = jumpTarget();
    if (heading && current !== heading) return;
    markCurrent(current);
  };
  const readingLine = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => (entry.isIntersecting ? inView.add(entry.target) : inView.delete(entry.target)));
      followReadingLine();
    },
    { rootMargin: "-30% 0px -70% 0px" },
  );
  targets.forEach((target) => readingLine.observe(target));

  const jumpToSection = (target: HTMLElement) => {
    markCurrent(target);
    jumpTo(target, reducedMotion.matches ? "auto" : "smooth");
  };

  links.forEach((link, i) =>
    link.addEventListener("click", (event) => {
      event.preventDefault();
      setOpen(false);
      jumpToSection(targets[i]);
    }),
  );
  scrollCue.addEventListener("click", (event) => {
    event.preventDefault();
    jumpToSection(targetOf(scrollCue));
  });

  toggle.addEventListener("click", () => setOpen(!nav.classList.contains("is-open")));
  document.addEventListener("click", (event) => {
    if (!nav.contains(event.target as Node)) setOpen(false);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && nav.classList.contains("is-open")) {
      setOpen(false);
      toggle.focus();
    }
  });
}
