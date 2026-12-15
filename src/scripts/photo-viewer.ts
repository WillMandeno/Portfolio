export interface PhotoViewerElements {
  viewer: HTMLDialogElement;
  image: HTMLImageElement;
  close: HTMLButtonElement;
  previous: HTMLButtonElement;
  next: HTMLButtonElement;
}

/** Opens any `.photo-open` button's photo in the viewer, stepping through the other photos in its strip. */
export function startPhotoViewer({ viewer, image, close, previous, next }: PhotoViewerElements): void {
  let photos: HTMLImageElement[] = [];
  let index = 0;

  const show = (at: number) => {
    index = (at + photos.length) % photos.length;
    const photo = photos[index];
    image.src = photo.dataset.full ?? photo.src;
    image.alt = photo.alt;
    const isSingle = photos.length < 2;
    previous.hidden = isSingle;
    next.hidden = isSingle;
  };

  document.addEventListener("click", (event) => {
    const opener = event.target instanceof Element ? event.target.closest<HTMLButtonElement>(".photo-open") : null;
    if (!opener) return;
    const strip = opener.closest(".photos")!;
    photos = [...strip.querySelectorAll<HTMLImageElement>(".photo-open img")];
    show(photos.indexOf(opener.querySelector("img")!));
    viewer.showModal();
  });

  viewer.addEventListener("click", (event) => {
    if (event.target === viewer) viewer.close();
  });
  viewer.addEventListener("keydown", (event) => {
    if (event.key === "ArrowLeft") show(index - 1);
    if (event.key === "ArrowRight") show(index + 1);
  });
  viewer.addEventListener("close", () => image.removeAttribute("src"));
  close.addEventListener("click", () => viewer.close());
  previous.addEventListener("click", () => show(index - 1));
  next.addEventListener("click", () => show(index + 1));
}
