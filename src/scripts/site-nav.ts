import { followReadingLine } from "./reading-line";
import { jumpTo } from "./section-jump";

interface SiteNavElements {
  nav: HTMLElement;
  toggle: HTMLButtonElement;
  links: HTMLAnchorElement[];
  scrollCue: HTMLAnchorElement;
  /** Every screen-tall block, in page order, for the page keys. */
  screens: HTMLElement[];
}

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const wideLayout = window.matchMedia("(min-width: 900px)");

/** Whether a key press belongs to a control (typing, or Space pressing a button). */
function isForControl(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || target.closest("a, button, input, textarea, select, summary") !== null);
}

function targetOf(link: HTMLAnchorElement): HTMLElement {
  const target = document.getElementById(link.hash.slice(1));
  if (!target) throw new Error(`Nav link "${link.textContent}" points to missing section ${link.hash}`);
  return target;
}

export function startSiteNav({ nav, toggle, links, scrollCue, screens }: SiteNavElements): void {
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

  followReadingLine(targets, markCurrent);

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

  // On wide screens Space, Shift+Space, Page Down and Page Up glide to the next or previous
  // screen's start instead of moving a screen's height and landing part-way through one.
  document.addEventListener("keydown", (event) => {
    if (!wideLayout.matches || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const space = event.key === " ";
    const forward = event.key === "PageDown" || (space && !event.shiftKey);
    const back = event.key === "PageUp" || (space && event.shiftKey);
    if (!forward && !back) return;
    if (isForControl(event.target) || document.querySelector("dialog[open]")) return;
    const tops = screens.map((screen) => screen.getBoundingClientRect().top);
    let next = -1;
    if (forward) next = tops.findIndex((top) => top > 2);
    else for (let i = tops.length - 1; i >= 0 && next === -1; i--) if (tops[i] < -2) next = i;
    if (next === -1) return;
    event.preventDefault();
    jumpToSection(screens[next]);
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
