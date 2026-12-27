export interface PhotoViewerElements {
  viewer: HTMLDialogElement;
  shade: HTMLElement;
  image: HTMLImageElement;
  close: HTMLButtonElement;
  previous: HTMLButtonElement;
  next: HTMLButtonElement;
}

/** A swipe sideways further than this share of the screen width, or flicked, moves photo. */
const SWIPE_SHARE = 0.18;
/** A swipe down further than this many pixels, or flicked, closes the viewer. */
const CLOSE_DRAG_PX = 110;
/** Pixels per millisecond that count as a flick. */
const FLICK_SPEED = 0.45;
/** Movement before a press counts as a drag rather than a tap. */
const DRAG_START_PX = 8;

const EASE_OUT = "cubic-bezier(0.2, 0.8, 0.2, 1)";
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

interface Drag {
  pointer: number;
  x: number;
  y: number;
  axis?: "x" | "y" | "none";
  dx: number;
  dy: number;
  /** The last two samples, for the speed when let go. */
  samples: { t: number; x: number; y: number }[];
}

/**
 * Opens any `.photo-open` button's photo in the viewer, stepping through the other photos in
 * its strip with the arrows, the arrow keys or a swipe. The photo grows out of its thumbnail,
 * swipes follow the finger, and a swipe down closes.
 */
export function startPhotoViewer({ viewer, shade, image, close, previous, next }: PhotoViewerElements): void {
  let photos: HTMLImageElement[] = [];
  let index = 0;
  let busy = false;
  let drag: Drag | undefined;
  let swallowClick = false;
  const controls = [previous, next, close];

  /** Runs an animation and leaves the element in its final state, without a lingering animation. */
  const run = async (element: HTMLElement, frames: Keyframe[], duration: number, easing = EASE_OUT) => {
    if (reducedMotion.matches) duration = 0;
    const animation = element.animate(frames, { duration, easing, fill: "forwards" });
    await animation.finished.catch(() => undefined);
    const last = frames[frames.length - 1];
    element.style.transform = String(last.transform ?? "");
    element.style.opacity = last.opacity === undefined ? "" : String(last.opacity);
    animation.cancel();
  };

  const isOnScreen = (element: Element) => {
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.bottom > 0 && rect.top < window.innerHeight && rect.right > 0 && rect.left < window.innerWidth;
  };

  /** Sizes the viewer photo to fit its space, from the photo's own shape, before anything loads. */
  const fit = () => {
    const photo = photos[index];
    if (!photo) return;
    const width = Number(photo.getAttribute("width")) || photo.naturalWidth || 1;
    const height = Number(photo.getAttribute("height")) || photo.naturalHeight || 1;
    const space = image.parentElement!.getBoundingClientRect();
    const scale = Math.min(space.width / width, space.height / height);
    image.style.width = `${Math.floor(width * scale)}px`;
    image.style.height = `${Math.floor(height * scale)}px`;
  };

  /** Shows a photo: its loaded thumbnail straight away, then the full size once that has arrived. */
  const load = (at: number) => {
    index = (at + photos.length) % photos.length;
    const photo = photos[index];
    fit();
    const full = photo.dataset.full ?? photo.src;
    image.src = photo.complete && photo.naturalWidth > 0 ? photo.currentSrc || photo.src : full;
    if (image.src !== full) {
      const sharp = new Image();
      sharp.onload = () => {
        if (photos[index] === photo && viewer.open) image.src = full;
      };
      sharp.src = full;
    }
    const isSingle = photos.length < 2;
    previous.hidden = isSingle;
    next.hidden = isSingle;
  };

  /** The transform and clip that make the viewer photo sit exactly over a thumbnail. */
  const overThumbnail = (thumb: Element) => {
    const from = thumb.getBoundingClientRect();
    const to = image.getBoundingClientRect();
    // Scale to cover the thumbnail, then clip away what its crop hides.
    const scale = Math.max(from.width / to.width, from.height / to.height);
    const clipX = (to.width - from.width / scale) / 2;
    const clipY = (to.height - from.height / scale) / 2;
    const dx = from.left + from.width / 2 - (to.left + to.width / 2);
    const dy = from.top + from.height / 2 - (to.top + to.height / 2);
    return {
      transform: `translate(${dx}px, ${dy}px) scale(${scale})`,
      clipPath: `inset(${clipY}px ${clipX}px round ${8 / scale}px)`,
    };
  };

  const open = async (opener: HTMLButtonElement) => {
    const strip = opener.closest(".photos")!;
    photos = [...strip.querySelectorAll<HTMLImageElement>(".photo-open img")];
    const thumb = opener.querySelector("img")!;
    load(photos.indexOf(thumb));
    image.style.transform = "";
    image.style.opacity = "";
    viewer.showModal();
    fit();
    busy = true;
    const start = overThumbnail(thumb);
    await Promise.all([
      run(image, [{ ...start, opacity: 1 }, { transform: "none", clipPath: "inset(0px 0px round 12px)", opacity: 1 }], 380),
      run(shade, [{ opacity: 0 }, { opacity: 1 }], 300, "ease-out"),
      ...controls.map((control) => run(control, [{ opacity: 0 }, { opacity: 1 }], 300, "ease-out")),
    ]);
    image.style.clipPath = "";
    busy = false;
  };

  const shut = async () => {
    if (!viewer.open || busy) return;
    busy = true;
    const thumb = photos[index];
    const back = thumb && isOnScreen(thumb) ? overThumbnail(thumb) : undefined;
    const current = image.style.transform || "none";
    const fades = [
      run(shade, [{ opacity: getComputedStyle(shade).opacity }, { opacity: 0 }], 260, "ease-in"),
      ...controls.map((control) => run(control, [{ opacity: 1 }, { opacity: 0 }], 200, "ease-in")),
    ];
    if (back) {
      await Promise.all([
        run(image, [{ transform: current, clipPath: "inset(0px 0px round 12px)" }, { ...back }], 300),
        ...fades,
      ]);
    } else {
      await Promise.all([run(image, [{ transform: current, opacity: 1 }, { transform: `${current} scale(0.94)`, opacity: 0 }], 220, "ease-in"), ...fades]);
    }
    viewer.close();
    busy = false;
  };

  /** Moves to the next (1) or previous (-1) photo, sliding out from where the photo is now. */
  const step = async (direction: number, fromX = 0) => {
    if (busy || photos.length < 2) return;
    busy = true;
    const width = window.innerWidth;
    await run(image, [{ transform: `translateX(${fromX}px)`, opacity: 1 }, { transform: `translateX(${-direction * width * 0.6}px)`, opacity: 0 }], fromX ? 180 : 200, "ease-in");
    load(index + direction);
    await run(image, [{ transform: `translateX(${direction * width * 0.3}px)`, opacity: 0 }, { transform: "none", opacity: 1 }], 260);
    busy = false;
  };

  const settleBack = async () => {
    busy = true;
    await Promise.all([
      run(image, [{ transform: image.style.transform || "none" }, { transform: "none" }], 220),
      run(shade, [{ opacity: getComputedStyle(shade).opacity }, { opacity: 1 }], 220),
    ]);
    busy = false;
  };

  document.addEventListener("click", (event) => {
    const opener = event.target instanceof Element ? event.target.closest<HTMLButtonElement>(".photo-open") : null;
    if (opener) open(opener);
  });

  // Drags and swipes, with a finger or a mouse.
  viewer.addEventListener("pointerdown", (event) => {
    swallowClick = false;
    if (busy || event.button !== 0 || (event.target as Element).closest(".viewer-button")) return;
    drag = { pointer: event.pointerId, x: event.clientX, y: event.clientY, dx: 0, dy: 0, samples: [] };
  });

  viewer.addEventListener("pointermove", (event) => {
    if (!drag || event.pointerId !== drag.pointer) return;
    drag.dx = event.clientX - drag.x;
    drag.dy = event.clientY - drag.y;
    drag.samples = [...drag.samples.slice(-1), { t: event.timeStamp, x: event.clientX, y: event.clientY }];
    if (!drag.axis) {
      if (Math.hypot(drag.dx, drag.dy) < DRAG_START_PX) return;
      const sideways = Math.abs(drag.dx) > Math.abs(drag.dy);
      drag.axis = sideways ? (photos.length > 1 ? "x" : "none") : drag.dy > 0 ? "y" : "none";
      swallowClick = true;
      // Keep following the drag if it leaves the window. Can fail if the pointer is already gone.
      try {
        viewer.setPointerCapture(drag.pointer);
      } catch {}
    }
    if (drag.axis === "x") {
      image.style.transform = `translateX(${drag.dx}px)`;
    } else if (drag.axis === "y") {
      const pull = Math.max(0, drag.dy);
      image.style.transform = `translateY(${pull}px) scale(${1 - Math.min(pull / window.innerHeight, 0.25)})`;
      shade.style.opacity = String(1 - Math.min(pull / (window.innerHeight * 0.6), 0.7));
    }
  });

  const endDrag = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.pointer) return;
    const { axis, dx, dy, samples } = drag;
    drag = undefined;
    const [a, b] = samples.length === 2 ? samples : [undefined, undefined];
    const elapsed = a && b ? Math.max(1, b.t - a.t) : 1;
    const speedX = a && b ? (b.x - a.x) / elapsed : 0;
    const speedY = a && b ? (b.y - a.y) / elapsed : 0;
    if (axis === "x") {
      const far = Math.abs(dx) > window.innerWidth * SWIPE_SHARE;
      const flicked = Math.abs(speedX) > FLICK_SPEED && Math.sign(speedX) === Math.sign(dx);
      if (far || flicked) step(dx < 0 ? 1 : -1, dx);
      else settleBack();
    } else if (axis === "y") {
      if (dy > CLOSE_DRAG_PX || speedY > FLICK_SPEED) shut();
      else settleBack();
    }
  };
  viewer.addEventListener("pointerup", endDrag);
  viewer.addEventListener("pointercancel", endDrag);

  viewer.addEventListener("click", (event) => {
    if (swallowClick) return void (swallowClick = false);
    if (event.target === viewer || event.target === shade || event.target === viewer.querySelector(".viewer-stage")) shut();
  });
  viewer.addEventListener("keydown", (event) => {
    if (event.key === "ArrowLeft") step(-1);
    if (event.key === "ArrowRight") step(1);
  });
  // Escape: close with the same animation.
  viewer.addEventListener("cancel", (event) => {
    event.preventDefault();
    shut();
  });
  viewer.addEventListener("close", () => {
    image.removeAttribute("src");
    for (const element of [image, shade, ...controls]) element.style.cssText = "";
  });
  window.addEventListener("resize", () => {
    if (viewer.open) fit();
  });
  close.addEventListener("click", () => shut());
  previous.addEventListener("click", () => step(-1));
  next.addEventListener("click", () => step(1));
}
