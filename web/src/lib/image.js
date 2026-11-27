// Photos are compressed on the phone before upload. Cloud Storage needs the
// paid Blaze plan, so the JPEG is stored as a data URL in Firestore, which caps
// a document at 1 MiB. ~250 KB also keeps uploads fast on weak mobile signal.
export const MAX_PHOTO_CHARS = 380_000; // must stay under the rule limit (400,000)

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read the image'));
    };
    img.src = url;
  });
}

export async function compressPhoto(file, { maxSide = 1280 } = {}) {
  const img = await loadImage(file);
  let side = maxSide;
  for (let attempt = 0; attempt < 6; attempt++) {
    const scale = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * scale);
    const h = Math.round(img.naturalHeight * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d').drawImage(img, 0, 0, w, h);
    for (const quality of [0.75, 0.6, 0.45]) {
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      if (dataUrl.length <= MAX_PHOTO_CHARS) return dataUrl;
    }
    side = Math.round(side * 0.75);
  }
  throw new Error('Photo is too large even after compression');
}
