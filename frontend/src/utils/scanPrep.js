// Gets a photo ready for text recognition, in the browser, before it is uploaded: the right size, grey, and with its contrast
// stretched. Phone photos arrive huge (slow to upload and to read) or small and dim (misread dots, "+" and digits); a card
// photographed on a table is neither sharp nor well lit. Falls back to the original image if anything goes wrong.

const MIN_SIDE = 1800; // text this small on a card needs about this many pixels along the long side
const MAX_SIDE = 2600;
const MAX_ENLARGE = 3;

/** How much to scale an image of this size so its long side is between MIN_SIDE and MAX_SIDE (1 = leave it). */
export const planScale = (width, height) => {
  const longSide = Math.max(width, height);
  if (!longSide) return 1;
  if (longSide < MIN_SIDE) return Math.min(MAX_ENLARGE, MIN_SIDE / longSide);
  if (longSide > MAX_SIDE) return MAX_SIDE / longSide;
  return 1;
};

/** Turns RGBA pixels grey and stretches them so the darkest 1% become black and the lightest 1% white (in place). */
export const greyAndStretch = (rgba) => {
  const hist = new Uint32Array(256);
  const total = rgba.length / 4;
  for (let i = 0; i < rgba.length; i += 4) {
    const g = Math.round(0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]);
    rgba[i] = rgba[i + 1] = rgba[i + 2] = g;
    hist[g] += 1;
  }
  let lo = 0; let hi = 255; let seen = 0;
  const cut = total * 0.01;
  for (let v = 0; v < 256; v++) { seen += hist[v]; if (seen > cut) { lo = v; break; } }
  seen = 0;
  for (let v = 255; v >= 0; v--) { seen += hist[v]; if (seen > cut) { hi = v; break; } }
  if (hi - lo < 16) return rgba; // flat image: stretching would only make noise
  const range = hi - lo;
  for (let i = 0; i < rgba.length; i += 4) {
    const v = Math.max(0, Math.min(255, Math.round(((rgba[i] - lo) * 255) / range)));
    rgba[i] = rgba[i + 1] = rgba[i + 2] = v;
  }
  return rgba;
};

const loadImage = (src, timeoutMs) => new Promise((resolve, reject) => {
  const img = new Image();
  const timer = setTimeout(() => reject(new Error('The image took too long to open.')), timeoutMs); // a scan never waits on this step for ever
  img.onload = () => { clearTimeout(timer); resolve(img); };
  img.onerror = () => { clearTimeout(timer); reject(new Error('The image could not be opened.')); };
  img.src = src;
});

/** @param {string} dataUrl an image as a data URL (from a file or the camera) @returns {Promise<string>} the prepared image, or the original on any failure */
export const prepareScanImage = async (dataUrl, { timeoutMs = 10000 } = {}) => {
  try {
    const img = await loadImage(dataUrl, timeoutMs);
    const scale = planScale(img.naturalWidth || img.width, img.naturalHeight || img.height);
    const width = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return dataUrl;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, width, height); // a browser draws a phone photo upright, whatever its camera orientation tag says
    const pixels = ctx.getImageData(0, 0, width, height);
    greyAndStretch(pixels.data);
    ctx.putImageData(pixels, 0, 0);
    return canvas.toDataURL('image/jpeg', 0.92);
  } catch {
    return dataUrl;
  }
};

export default prepareScanImage;
