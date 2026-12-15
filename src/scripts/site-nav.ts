interface SiteNavElements {
  nav: HTMLElement;
  toggle: HTMLButtonElement;
  links: HTMLAnchorElement[];
}

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

function targetOf(link: HTMLAnchorElement): HTMLElement {
  const target = document.getElementById(link.hash.slice(1));
  if (!target) throw new Error(`Nav link "${link.textContent}" points to missing section ${link.hash}`);
  return target;
}

export function startSiteNav({ nav, toggle, links }: SiteNavElements): void {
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
  const readingLine = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => (entry.isIntersecting ? inView.add(entry.target) : inView.delete(entry.target)));
      markCurrent(targets.find((target) => inView.has(target)));
    },
    { rootMargin: "-30% 0px -70% 0px" },
  );
  targets.forEach((target) => readingLine.observe(target));

  links.forEach((link, i) =>
    link.addEventListener("click", (event) => {
      event.preventDefault();
      setOpen(false);
      targets[i].scrollIntoView({ behavior: reducedMotion.matches ? "auto" : "smooth" });
    }),
  );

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
