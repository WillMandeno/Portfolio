/**
 * If a visitor sits on the first screen without scrolling, lift the page a little and let it
 * settle back, so the next section peeks in and it's clear there's more below.
 */

/** Wait this long on the first screen before the first nudge. */
const FIRST_DELAY_MS = 3500;
/** Then nudge again this often while they still haven't scrolled. */
const REPEAT_MS = 8000;
const MAX_NUDGES = 3;
/** How far the page lifts, as a share of the screen height. */
const LIFT = 0.08;
const DURATION_MS = 1500;

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

export function startScrollHint(parts: HTMLElement[]): void {
  if (reducedMotion.matches) return;

  let nudges = 0;
  let timer: number | undefined;
  let animations: Animation[] = [];

  const atTop = () => window.scrollY < 4;

  const stop = () => {
    window.clearTimeout(timer);
    animations.forEach((animation) => animation.cancel());
    for (const type of events) window.removeEventListener(type, onActivity, true);
  };

  const nudge = () => {
    if (!atTop()) return stop();
    if (document.hidden) return wait(REPEAT_MS);
    const lift = `translateY(${-Math.round(window.innerHeight * LIFT)}px)`;
    animations = parts.map((part) =>
      part.animate(
        [
          { transform: "translateY(0)", easing: "cubic-bezier(0.3, 0, 0.2, 1)" },
          { transform: lift, offset: 0.4, easing: "linear" },
          { transform: lift, offset: 0.5, easing: "cubic-bezier(0.5, 0, 0.3, 1.25)" },
          { transform: "translateY(0)" },
        ],
        { duration: DURATION_MS },
      ),
    );
    nudges += 1;
    if (nudges < MAX_NUDGES) wait(REPEAT_MS);
    else stop();
  };

  const wait = (ms: number) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(nudge, ms);
  };

  // Scrolling away ends the hint for good; any other input restarts the wait.
  const onActivity = (event: Event) => {
    if (event.type === "scroll" ? !atTop() : event.type === "wheel" || event.type === "touchmove") return stop();
    animations.forEach((animation) => animation.cancel());
    wait(nudges === 0 ? FIRST_DELAY_MS : REPEAT_MS);
  };
  const events = ["scroll", "wheel", "touchmove", "keydown", "pointerdown"];
  for (const type of events) window.addEventListener(type, onActivity, { capture: true, passive: true });

  if (atTop()) wait(FIRST_DELAY_MS);
  else stop();
}
