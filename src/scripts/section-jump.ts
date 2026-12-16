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
