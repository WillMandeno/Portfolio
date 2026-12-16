import { items, type Item } from "../data/portfolio";

interface GoatCounter {
  count(vars: { path: string; title: string; event: true }): void;
}

declare global {
  interface Window {
    goatcounter?: GoatCounter;
  }
}

function itemWithId(id: string | undefined): Item {
  const item = items.find((candidate) => candidate.id === id);
  if (!item) throw new Error(`No portfolio item with id "${id}"`);
  return item;
}

function openedTrigger(event: Event): HTMLButtonElement | null {
  const trigger = event.target instanceof Element ? event.target.closest<HTMLButtonElement>(".item-trigger") : null;
  return trigger?.getAttribute("aria-expanded") === "false" ? trigger : null;
}

/** Sends a GoatCounter event each time a visitor opens an item, once the counter script has loaded. */
export function countItemOpens(): void {
  document.addEventListener(
    "click",
    (event) => {
      const trigger = openedTrigger(event);
      if (!trigger) return;
      const item = itemWithId(trigger.dataset.item);
      window.goatcounter?.count({ path: `item-${item.id}`, title: [item.title, item.role].filter(Boolean).join(", "), event: true });
    },
    { capture: true },
  );
}
