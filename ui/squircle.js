// Avatars cut to the squircle beforehand. A CSS mask gives each avatar a layer of its own, and WebKit
// goes through all of them on each scroll step.
const PATH = 'M50 0C90 0 100 10 100 50S90 100 50 100 0 90 0 50 10 0 50 0Z';
const PATH_SIDE = 100;
// Twice the 48 device pixels of a chat avatar: shrunk by half the edge stays smooth.
const PHOTO_SIDE = 96;

const cuts = new Map();
const originals = new Map();

/** Cut a photo once; a photo from elsewhere cannot be read and keeps the mask. */
export async function cutPhoto(src) {
  if (cuts.has(src)) {
    return;
  }
  cuts.set(src, '');
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    const url = URL.createObjectURL(await squircle(img));
    cuts.set(src, url);
    originals.set(url, src);
  } catch {
    // Left out: shown under the mask.
  }
}

function squircle(img) {
  const canvas = document.createElement('canvas');
  canvas.width = PHOTO_SIDE;
  canvas.height = PHOTO_SIDE;
  const side = Math.min(img.naturalWidth, img.naturalHeight);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.scale(PHOTO_SIDE / PATH_SIDE, PHOTO_SIDE / PATH_SIDE);
  ctx.clip(new Path2D(PATH));
  ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, PATH_SIDE, PATH_SIDE);
  return new Promise((resolve) => canvas.toBlob(resolve));
}

export function cutOf(src) {
  return cuts.get(src) || '';
}

/** A cut photo lives only as long as the page; this one can be stored. */
export function originalOf(url) {
  return originals.get(url);
}

/** The animal's gradient, already in shape. */
export function squircleFill(color) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PATH_SIDE} ${PATH_SIDE}" preserveAspectRatio="none"><linearGradient id="g" x2="0" y2="1"><stop style="stop-color:color-mix(in srgb, ${color} 45%, white)"/><stop offset="1" style="stop-color:${color}"/></linearGradient><path fill="url(#g)" d="${PATH}"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") center / 100% 100% no-repeat`;
}
