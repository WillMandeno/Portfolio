const SHOWN_MS = 1800;

/** Writes text to the clipboard, falling back to a hidden text box where the clipboard API is missing. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const box = document.createElement("textarea");
    box.value = text;
    box.setAttribute("readonly", "");
    box.style.cssText = "position:fixed;opacity:0;pointer-events:none";
    document.body.append(box);
    box.select();
    const copied = document.execCommand("copy");
    box.remove();
    return copied;
  }
}

/**
 * Email addresses that copy themselves when clicked and say so, since many visitors have no mail
 * app set up for a mailto link. If copying is refused, the mail app is opened instead.
 */
export function startCopyEmail(buttons: HTMLButtonElement[], announcer: HTMLElement): void {
  for (const button of buttons) {
    let timer = 0;
    button.addEventListener("click", async () => {
      const email = button.dataset.email!;
      if (!(await copyText(email))) {
        window.location.href = `mailto:${email}`;
        return;
      }
      button.classList.add("is-copied");
      announcer.textContent = `Copied ${email}`;
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        button.classList.remove("is-copied");
        announcer.textContent = "";
      }, SHOWN_MS);
    });
  }
}
