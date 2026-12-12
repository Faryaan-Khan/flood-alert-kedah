// Base map: OpenFreeMap "liberty" vector style (OpenStreetMap data, free, no
// API key), recoloured into a calmer day palette and a night palette. Keeping
// one source style means labels, POI icons and 3D buildings stay identical in
// both themes; only colours change.
export const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';

const PALETTE = {
  light: {
    land: '#f4f2ee',
    park: '#d9ecd0',
    wood: '#cfe5c4',
    water: '#aad3f2',
    waterLabel: '#3f7fb5',
    residential: 'rgba(236,232,225,0.6)',
    landuse: '#ece8e1',
    hospital: '#f7e3e3',
    school: '#efeadb',
    building: '#e6e2db',
    buildingTop: '#e9e5de',
    roadMinor: '#ffffff',
    roadMid: '#ffffff',
    roadMajor: '#fff6dc',
    roadMotorway: '#ffe7a8',
    casing: '#dcd7cf',
    casingMajor: '#e7cf96',
    rail: '#c9c4bc',
    boundary: '#b9b3aa',
    text: '#4a4f57',
    textStrong: '#1d2026',
    halo: 'rgba(255,255,255,0.92)',
    poiText: '#5a6068',
    aeroway: '#ebe8e2',
    sand: '#f3ecd6',
    shadedOpacity: 0.25,
    iconOpacity: 1,
  },
  dark: {
    land: '#0b0e13',
    park: '#0f1d17',
    wood: '#0e1a15',
    water: '#0d2236',
    waterLabel: '#5e95c4',
    residential: 'rgba(20,24,31,0.6)',
    landuse: '#11151c',
    hospital: '#1d1418',
    school: '#16161a',
    building: '#161b23',
    buildingTop: '#1a2029',
    roadMinor: '#1c232d',
    roadMid: '#242d39',
    roadMajor: '#2c3644',
    roadMotorway: '#3a3a2c',
    casing: '#0b0e13',
    casingMajor: '#151a21',
    rail: '#2a313b',
    boundary: '#3a424d',
    text: '#9aa3ae',
    textStrong: '#e4e8ed',
    halo: 'rgba(11,14,19,0.92)',
    poiText: '#aab3be',
    aeroway: '#13171d',
    sand: '#16150f',
    shadedOpacity: 0,
    iconOpacity: 0.88,
  },
};

let cached = null;
async function baseStyle() {
  cached ??= fetch(STYLE_URL).then((r) => {
    if (!r.ok) throw new Error(`Map style ${r.status}`);
    return r.json();
  });
  try {
    return structuredClone(await cached);
  } catch (e) {
    cached = null;
    throw e;
  }
}

function roadColor(id, p) {
  if (id.includes('casing')) return /motorway|trunk|primary|secondary/.test(id) ? p.casingMajor : p.casing;
  if (/rail|transit/.test(id)) return p.rail;
  if (id.includes('motorway')) return p.roadMotorway;
  if (/trunk|primary/.test(id)) return p.roadMajor;
  if (/secondary|tertiary|link/.test(id)) return p.roadMid;
  return p.roadMinor;
}

function recolour(layer, p) {
  const { id, type } = layer;
  const paint = (layer.paint ??= {});
  if (type === 'background') paint['background-color'] = p.land;
  else if (id === 'natural_earth') paint['raster-opacity'] = p.shadedOpacity;
  else if (id === 'park') {
    paint['fill-color'] = p.park;
    paint['fill-outline-color'] = p.park;
  } else if (id === 'park_outline') paint['line-color'] = p.park;
  else if (id === 'landcover_wood' || id === 'landcover_grass') {
    paint['fill-color'] = p.wood;
    paint['fill-opacity'] = 0.5;
  } else if (id === 'landcover_sand') paint['fill-color'] = p.sand;
  else if (id === 'landuse_residential') paint['fill-color'] = p.residential;
  else if (id === 'landuse_hospital') paint['fill-color'] = p.hospital;
  else if (id === 'landuse_school') paint['fill-color'] = p.school;
  else if (id.startsWith('landuse_') || id.startsWith('landcover_')) {
    if (type === 'fill' && !paint['fill-pattern']) paint['fill-color'] = p.landuse;
  } else if (id === 'water') paint['fill-color'] = p.water;
  else if (id.startsWith('waterway')) {
    if (type === 'line') paint['line-color'] = p.water;
    else paint['text-color'] = p.waterLabel;
  } else if (id.startsWith('aeroway')) {
    if (type === 'fill') paint['fill-color'] = p.aeroway;
    else if (type === 'line') paint['line-color'] = p.aeroway;
  } else if (id === 'building') {
    paint['fill-color'] = p.building;
    paint['fill-outline-color'] = p.building;
  } else if (id === 'building-3d') {
    paint['fill-extrusion-color'] = p.buildingTop;
    paint['fill-extrusion-opacity'] = 0.75;
  } else if (id.startsWith('boundary')) paint['line-color'] = p.boundary;
  else if (type === 'line' && /^(road|tunnel|bridge)_/.test(id)) paint['line-color'] = roadColor(id, p);
  else if (id === 'road_area_pattern') layer.layout = { ...layer.layout, visibility: 'none' };

  if (type === 'symbol') {
    const isPoi = id.startsWith('poi');
    const isPlace = id.startsWith('label_');
    const isWater = id.startsWith('water');
    paint['text-color'] = isWater ? p.waterLabel : isPoi ? p.poiText : isPlace ? p.textStrong : p.text;
    paint['text-halo-color'] = p.halo;
    paint['text-halo-width'] = 1.4;
    paint['text-halo-blur'] = 0.4;
    if (layer.layout?.['icon-image']) paint['icon-opacity'] = p.iconOpacity;
    // Upright sans-serif labels read cleaner than the default italics.
    if (!isWater && layer.layout?.['text-font']?.[0] === 'Noto Sans Italic') layer.layout['text-font'] = ['Noto Sans Regular'];
  }
}

/** Liberty, recoloured for the given theme ('light' | 'dark'). */
export async function themedStyle(theme) {
  const style = await baseStyle();
  const p = PALETTE[theme] ?? PALETTE.light;
  for (const layer of style.layers) recolour(layer, p);
  return style;
}

export const mapPalette = (theme) => PALETTE[theme] ?? PALETTE.light;
