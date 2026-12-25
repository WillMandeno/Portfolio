let target: HTMLElement | undefined;

/** The section a menu jump is heading to, until the visitor scrolls, taps, clicks or presses a key. */
export function jumpTarget(): HTMLElement | undefined {
  return target;
}

export function jumpTo(section: HTMLElement, behavior: ScrollBehavior): void {
  target = section;
  section.scrollIntoView({ behavior });
}

function endJump(): void {
  target = undefined;
}

for (const type of ["wheel", "touchstart", "keydown", "pointerdown"]) {
  window.addEventListener(type, endJump, { passive: true, capture: true });
}

/** On wide screens, opening an item glides its section into place, filling the screen. */
export function alignSectionOnOpen(triggers: HTMLButtonElement[]): void {
  const wideLayout = window.matchMedia("(min-width: 900px)");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  for (const trigger of triggers) {
    trigger.addEventListener("click", () => {
      const section = trigger.closest<HTMLElement>("[data-section]");
      if (!wideLayout.matches || !section || Math.abs(section.getBoundingClientRect().top) < 1) return;
      jumpTo(section, reducedMotion.matches ? "auto" : "smooth");
    });
  }
}
