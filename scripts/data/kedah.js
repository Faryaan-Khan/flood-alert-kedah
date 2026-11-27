// Kedah's 12 administrative districts with an approximate centre point (the
// district's main town). Coordinates are approximate and only used to pre-fill
// the district from GPS and to centre the map.
export const districts = [
  { id: 'kota-setar', name: 'Kota Setar', state: 'Kedah', lat: 6.121, lng: 100.368 },
  { id: 'kubang-pasu', name: 'Kubang Pasu', state: 'Kedah', lat: 6.268, lng: 100.421 },
  { id: 'padang-terap', name: 'Padang Terap', state: 'Kedah', lat: 6.255, lng: 100.611 },
  { id: 'pokok-sena', name: 'Pokok Sena', state: 'Kedah', lat: 6.172, lng: 100.522 },
  { id: 'pendang', name: 'Pendang', state: 'Kedah', lat: 5.996, lng: 100.477 },
  { id: 'yan', name: 'Yan', state: 'Kedah', lat: 5.800, lng: 100.375 },
  { id: 'kuala-muda', name: 'Kuala Muda', state: 'Kedah', lat: 5.647, lng: 100.488 },
  { id: 'sik', name: 'Sik', state: 'Kedah', lat: 5.815, lng: 100.738 },
  { id: 'baling', name: 'Baling', state: 'Kedah', lat: 5.677, lng: 100.917 },
  { id: 'kulim', name: 'Kulim', state: 'Kedah', lat: 5.365, lng: 100.562 },
  { id: 'bandar-baharu', name: 'Bandar Baharu', state: 'Kedah', lat: 5.212, lng: 100.493 },
  { id: 'langkawi', name: 'Langkawi', state: 'Kedah', lat: 6.317, lng: 99.850 },
];

// SAMPLE DATA ONLY. These are not real relief centres (PPS). Names, positions
// and capacities are placeholders until the team confirms real centres from
// official sources (e.g. NADMA / JKM). Every record carries sample: true and
// the UI labels them as sample data.
const offsets = [
  [0.012, -0.010],
  [-0.015, 0.014],
];
export const reliefCentres = districts.flatMap((d, i) =>
  offsets.map(([dLat, dLng], j) => ({
    id: `sample-${d.id}-${j + 1}`,
    name: `SAMPLE Relief Centre ${d.name} ${j === 0 ? 'A' : 'B'}`,
    district: d.id,
    lat: +(d.lat + dLat).toFixed(5),
    lng: +(d.lng + dLng).toFixed(5),
    capacity: 150 + ((i * 37 + j * 53) % 250),
    occupancy: 0,
    status: 'open',
    sample: true,
  })),
);
