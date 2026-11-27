// Minimal EXIF reader/writer for JPEG photos: GPS position and capture time.
//
// Phones write where and when a photo was taken into its EXIF block. Comparing
// that with the report's GPS fix and time is one of the verification signals.
// The browser's canvas re-encode (used to shrink photos) drops EXIF, so the
// app keeps the original APP1 segment (a few KB) and sends it alongside.
// EXIF can be edited by a determined faker, so it only adds or removes some
// confidence; it never verifies a report on its own.

const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };

/** Returns the raw APP1 (Exif) segment of a JPEG, including its FFE1 marker, or null. */
export function extractApp1(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    if (marker === 0xda || marker === 0xd9) return null; // image data / end
    const len = (b[i + 2] << 8) | b[i + 3];
    if (marker === 0xe1 && b[i + 4] === 0x45 && b[i + 5] === 0x78 && b[i + 6] === 0x69 && b[i + 7] === 0x66) {
      return b.slice(i, i + 2 + len);
    }
    i += 2 + len;
  }
  return null;
}

function reader(view, little) {
  return {
    u16: (o) => view.getUint16(o, little),
    u32: (o) => view.getUint32(o, little),
  };
}

function readIfd(view, tiff, offset, little) {
  const r = reader(view, little);
  const count = r.u16(tiff + offset);
  const tags = {};
  for (let k = 0; k < count; k++) {
    const e = tiff + offset + 2 + k * 12;
    const tag = r.u16(e);
    const type = r.u16(e + 2);
    const n = r.u32(e + 4);
    const size = (TYPE_SIZE[type] ?? 1) * n;
    const valOff = size > 4 ? tiff + r.u32(e + 8) : e + 8;
    tags[tag] = { type, n, valOff };
  }
  return tags;
}

function readValue(view, t, little) {
  if (!t) return undefined;
  const r = reader(view, little);
  if (t.type === 2) {
    let s = '';
    for (let k = 0; k < t.n; k++) {
      const c = view.getUint8(t.valOff + k);
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    return s;
  }
  if (t.type === 5) {
    const out = [];
    for (let k = 0; k < t.n; k++) out.push(r.u32(t.valOff + k * 8) / (r.u32(t.valOff + k * 8 + 4) || 1));
    return out;
  }
  if (t.type === 3) return r.u16(t.valOff);
  if (t.type === 4) return r.u32(t.valOff);
  return undefined;
}

const dms = (v) => (Array.isArray(v) ? v[0] + (v[1] ?? 0) / 60 + (v[2] ?? 0) / 3600 : undefined);

/** "2026:11:27 16:30:05" + "+08:00" -> epoch ms. Without an offset, Malaysia time (UTC+8) is assumed. */
function parseExifDate(s, offset) {
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(s ?? '');
  if (!m) return undefined;
  const off = /^([+-])(\d{2}):(\d{2})$/.exec(offset ?? '') ?? ['', '+', '08', '00'];
  const sign = off[1] === '-' ? -1 : 1;
  const utc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  return utc - sign * (+off[2] * 60 + +off[3]) * 60000;
}

/**
 * Parses an APP1 segment (or a whole JPEG) and returns
 * { lat?, lng?, takenAt? (epoch ms), hasGps, hasTime }.
 */
export function parseExif(input) {
  let seg = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (seg[0] === 0xff && seg[1] === 0xd8) seg = extractApp1(seg);
  if (!seg || seg.length < 18) return { hasGps: false, hasTime: false };
  const view = new DataView(seg.buffer, seg.byteOffset, seg.byteLength);
  const tiff = 10; // FFE1 + length(2) + "Exif\0\0"(6)
  const little = view.getUint16(tiff) === 0x4949;
  try {
    const ifd0 = readIfd(view, tiff, reader(view, little).u32(tiff + 4), little);
    const out = { hasGps: false, hasTime: false };
    const exifPtr = readValue(view, ifd0[0x8769], little);
    if (exifPtr) {
      const ex = readIfd(view, tiff, exifPtr, little);
      const t = parseExifDate(readValue(view, ex[0x9003], little), readValue(view, ex[0x9011], little));
      if (t) Object.assign(out, { takenAt: t, hasTime: true });
    }
    if (!out.hasTime) {
      const t = parseExifDate(readValue(view, ifd0[0x0132], little));
      if (t) Object.assign(out, { takenAt: t, hasTime: true });
    }
    const gpsPtr = readValue(view, ifd0[0x8825], little);
    if (gpsPtr) {
      const g = readIfd(view, tiff, gpsPtr, little);
      const lat = dms(readValue(view, g[2], little));
      const lng = dms(readValue(view, g[4], little));
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        out.lat = readValue(view, g[1], little) === 'S' ? -lat : lat;
        out.lng = readValue(view, g[3], little) === 'W' ? -lng : lng;
        out.hasGps = true;
      }
    }
    return out;
  } catch {
    return { hasGps: false, hasTime: false };
  }
}

/**
 * Builds a small APP1 segment with GPS and capture time (big-endian).
 * Used by tests and the simulation to stand in for phone photos.
 */
export function buildApp1({ lat, lng, takenAt, offset = '+08:00' } = {}) {
  const entries0 = [];
  const exifEntries = [];
  const gpsEntries = [];
  const data = []; // [{ bytes }] appended after the IFDs
  if (takenAt != null) {
    const sign = offset.startsWith('-') ? -1 : 1;
    const [hh, mm] = offset.slice(1).split(':').map(Number);
    const local = new Date(takenAt + sign * (hh * 60 + mm) * 60000);
    const p = (n) => String(n).padStart(2, '0');
    const s = `${local.getUTCFullYear()}:${p(local.getUTCMonth() + 1)}:${p(local.getUTCDate())} ${p(local.getUTCHours())}:${p(local.getUTCMinutes())}:${p(local.getUTCSeconds())}`;
    exifEntries.push({ tag: 0x9003, type: 2, str: s });
    exifEntries.push({ tag: 0x9011, type: 2, str: offset });
  }
  if (lat != null && lng != null) {
    const toDms = (v) => {
      const a = Math.abs(v);
      const d = Math.floor(a);
      const m = Math.floor((a - d) * 60);
      const s = Math.round(((a - d) * 60 - m) * 60 * 10000);
      return [
        [d, 1],
        [m, 1],
        [s, 10000],
      ];
    };
    gpsEntries.push({ tag: 1, type: 2, str: lat < 0 ? 'S' : 'N' });
    gpsEntries.push({ tag: 2, type: 5, rats: toDms(lat) });
    gpsEntries.push({ tag: 3, type: 2, str: lng < 0 ? 'W' : 'E' });
    gpsEntries.push({ tag: 4, type: 5, rats: toDms(lng) });
  }
  if (exifEntries.length) entries0.push({ tag: 0x8769, type: 4, ptr: 'exif' });
  if (gpsEntries.length) entries0.push({ tag: 0x8825, type: 4, ptr: 'gps' });

  // Layout: header(8) | IFD0 | ExifIFD | GPSIFD | data
  const ifdSize = (n) => 2 + n * 12 + 4;
  const off0 = 8;
  const offExif = off0 + ifdSize(entries0.length);
  const offGps = offExif + (exifEntries.length ? ifdSize(exifEntries.length) : 0);
  let dataOff = offGps + (gpsEntries.length ? ifdSize(gpsEntries.length) : 0);
  const buf = new Uint8Array(dataOff + 512);
  const v = new DataView(buf.buffer);
  v.setUint16(0, 0x4d4d);
  v.setUint16(2, 42);
  v.setUint32(4, off0);

  const writeIfd = (at, entries) => {
    v.setUint16(at, entries.length);
    entries.forEach((e, k) => {
      const p = at + 2 + k * 12;
      v.setUint16(p, e.tag);
      v.setUint16(p + 2, e.type);
      if (e.ptr) {
        v.setUint32(p + 4, 1);
        v.setUint32(p + 8, e.ptr === 'exif' ? offExif : offGps);
      } else if (e.str !== undefined) {
        const bytes = [...e.str].map((c) => c.charCodeAt(0)).concat(0);
        v.setUint32(p + 4, bytes.length);
        if (bytes.length <= 4) bytes.forEach((b, j) => v.setUint8(p + 8 + j, b));
        else {
          v.setUint32(p + 8, dataOff);
          bytes.forEach((b, j) => v.setUint8(dataOff + j, b));
          dataOff += bytes.length + (bytes.length % 2);
        }
      } else if (e.rats) {
        v.setUint32(p + 4, e.rats.length);
        v.setUint32(p + 8, dataOff);
        e.rats.forEach(([num, den], j) => {
          v.setUint32(dataOff + j * 8, num);
          v.setUint32(dataOff + j * 8 + 4, den);
        });
        dataOff += e.rats.length * 8;
      }
    });
    v.setUint32(at + 2 + entries.length * 12, 0);
  };
  writeIfd(off0, entries0);
  if (exifEntries.length) writeIfd(offExif, exifEntries);
  if (gpsEntries.length) writeIfd(offGps, gpsEntries);

  const tiff = buf.slice(0, dataOff);
  const len = tiff.length + 8; // length field counts itself + "Exif\0\0"
  const seg = new Uint8Array(len + 2);
  seg.set([0xff, 0xe1, len >> 8, len & 0xff, 0x45, 0x78, 0x69, 0x66, 0, 0]);
  seg.set(tiff, 10);
  return seg;
}
