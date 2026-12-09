'use strict';
// ─────────────────────────────────────────────────────────────
//  Genera el mapa de Argentina en parcelas cuadradas
//  (contorno real: Natural Earth 1:50m, incluye Malvinas)
// ─────────────────────────────────────────────────────────────
const POLYS = require('./argentina.json');

// Tamaño de parcela. Más chico = más parcelas (más pesado para la compu).
// 0.16° ≈ 18 km → unas 9.000 parcelas.
const LAT_STEP = Number(process.env.LAT_STEP) || 0.16;
const LON_STEP = LAT_STEP / Math.cos(35 * Math.PI / 180);
const LON0 = -73.8, LON1 = -53.4, LAT0 = -55.2, LAT1 = -21.6;

// Ciudades: w = peso (tamaño/importancia), tur = ciudad turística, season = temporada alta
const CITIES = [
  { id: 'caba', name: 'Buenos Aires', lat: -34.60, lon: -58.38, w: 3.8 },
  { id: 'cordoba', name: 'Córdoba', lat: -31.42, lon: -64.18, w: 1.9 },
  { id: 'rosario', name: 'Rosario', lat: -32.95, lon: -60.65, w: 1.8 },
  { id: 'mendoza', name: 'Mendoza', lat: -32.89, lon: -68.84, w: 1.6, tur: true, season: 'invierno' },
  { id: 'laplata', name: 'La Plata', lat: -34.92, lon: -57.95, w: 1.1 },
  { id: 'mdp', name: 'Mar del Plata', lat: -38.00, lon: -57.55, w: 1.3, tur: true, season: 'verano' },
  { id: 'tucuman', name: 'Tucumán', lat: -26.82, lon: -65.22, w: 1.3 },
  { id: 'salta', name: 'Salta', lat: -24.78, lon: -65.41, w: 1.1, tur: true, season: 'invierno' },
  { id: 'santafe', name: 'Santa Fe', lat: -31.63, lon: -60.70, w: 1.1 },
  { id: 'sanjuan', name: 'San Juan', lat: -31.54, lon: -68.53, w: 0.9 },
  { id: 'corrientes', name: 'Corrientes', lat: -27.47, lon: -58.83, w: 1.0 },
  { id: 'sde', name: 'Santiago del Estero', lat: -27.79, lon: -64.26, w: 0.9 },
  { id: 'neuquen', name: 'Neuquén', lat: -38.95, lon: -68.06, w: 1.0 },
  { id: 'posadas', name: 'Posadas', lat: -27.37, lon: -55.90, w: 0.9 },
  { id: 'jujuy', name: 'Jujuy', lat: -24.19, lon: -65.30, w: 0.8, tur: true, season: 'invierno' },
  { id: 'bahia', name: 'Bahía Blanca', lat: -38.72, lon: -62.27, w: 1.0 },
  { id: 'formosa', name: 'Formosa', lat: -26.18, lon: -58.18, w: 0.6 },
  { id: 'sanluis', name: 'San Luis', lat: -33.30, lon: -66.34, w: 0.7 },
  { id: 'catamarca', name: 'Catamarca', lat: -28.47, lon: -65.78, w: 0.6 },
  { id: 'larioja', name: 'La Rioja', lat: -29.41, lon: -66.86, w: 0.6 },
  { id: 'riocuarto', name: 'Río Cuarto', lat: -33.12, lon: -64.35, w: 0.7 },
  { id: 'santarosa', name: 'Santa Rosa', lat: -36.62, lon: -64.29, w: 0.6 },
  { id: 'concordia', name: 'Concordia', lat: -31.39, lon: -58.02, w: 0.6 },
  { id: 'tandil', name: 'Tandil', lat: -37.32, lon: -59.13, w: 0.6, tur: true, season: 'verano' },
  { id: 'sanrafael', name: 'San Rafael', lat: -34.62, lon: -68.33, w: 0.5 },
  { id: 'viedma', name: 'Viedma', lat: -40.81, lon: -62.99, w: 0.5 },
  { id: 'bariloche', name: 'Bariloche', lat: -41.13, lon: -71.31, w: 0.9, tur: true, season: 'invierno' },
  { id: 'madryn', name: 'Puerto Madryn', lat: -42.77, lon: -65.04, w: 0.7, tur: true, season: 'verano' },
  { id: 'comodoro', name: 'Comodoro Rivadavia', lat: -45.86, lon: -67.48, w: 0.8 },
  { id: 'calafate', name: 'El Calafate', lat: -50.34, lon: -72.26, w: 0.5, tur: true, season: 'verano' },
  { id: 'gallegos', name: 'Río Gallegos', lat: -51.62, lon: -69.22, w: 0.6 },
  { id: 'ushuaia', name: 'Ushuaia', lat: -54.80, lon: -68.30, w: 0.6, tur: true, season: 'invierno' },
  { id: 'iguazu', name: 'Puerto Iguazú', lat: -25.60, lon: -54.57, w: 0.5, tur: true, season: 'verano' },
  { id: 'malvinas', name: 'Puerto Argentino', lat: -51.70, lon: -57.85, w: 0.4 },
];

const SPECIAL_LOCATIONS = [
  { id: 'iguazu-falls', name: 'Cataratas del Iguazú', province: 'Misiones', lat: -25.695, lon: -54.436 },
  { id: 'salinas-grandes', name: 'Salinas Grandes', province: 'Salta y Jujuy', lat: -23.75, lon: -66.03 },
  { id: 'humahuaca', name: 'Quebrada de Humahuaca', province: 'Jujuy', lat: -23.20, lon: -65.35 },
  { id: 'hornocal', name: 'Serranía de Hornocal', province: 'Jujuy', lat: -23.20, lon: -65.47 },
  { id: 'piedra-pomez', name: 'Campo de Piedra Pómez', province: 'Catamarca', lat: -26.65, lon: -67.51 },
  { id: 'talampaya', name: 'Parque Nacional Talampaya', province: 'La Rioja', lat: -29.80, lon: -67.80 },
  { id: 'ischigualasto', name: 'Parque Provincial Ischigualasto', province: 'San Juan', lat: -30.15, lon: -67.85 },
  { id: 'banado-estrella', name: 'Bañado La Estrella', province: 'Formosa', lat: -24.65, lon: -60.25 },
  { id: 'esteros-ibera', name: 'Esteros del Iberá', province: 'Corrientes', lat: -28.50, lon: -57.20 },
  { id: 'aconcagua', name: 'Parque Provincial Aconcagua', province: 'Mendoza', lat: -32.65, lon: -70.01 },
  { id: 'payunia', name: 'Reserva Provincial La Payunia', province: 'Mendoza', lat: -36.00, lon: -68.50 },
  { id: 'mina-clavero', name: 'Río Mina Clavero', province: 'Córdoba', lat: -31.72, lon: -65.00 },
  { id: 'sierra-ventana', name: 'Sierra de la Ventana', province: 'Buenos Aires', lat: -38.12, lon: -61.80 },
  { id: 'nahuel-huapi', name: 'Parque Nacional Nahuel Huapi', province: 'Río Negro y Neuquén', lat: -40.82, lon: -71.60 },
  { id: 'siete-lagos', name: 'Camino de los Siete Lagos', province: 'Neuquén', lat: -40.40, lon: -71.50 },
  { id: 'alerces', name: 'Parque Nacional Los Alerces', province: 'Chubut', lat: -42.80, lon: -71.70 },
  { id: 'peninsula-valdes', name: 'Península Valdés', province: 'Chubut', lat: -42.50, lon: -63.90 },
];

// Provincias: [nombre, región, puntos de referencia lat,lon]. Los límites salen del punto más cercano (aproximados).
const PROV_DATA = [
  ['Buenos Aires','pampa','-34.92,-57.95;-38.72,-62.27;-38,-57.55;-37.32,-59.13;-34.59,-60.95;-36,-62.7;-34.4,-59.2;-39,-61.5'],
  ['CABA','pampa','-34.60,-58.38'],
  ['Córdoba','pampa','-31.42,-64.18;-33.12,-64.35;-30,-63.5;-32.5,-62.5'],
  ['Santa Fe','pampa','-31.6,-61;-32.95,-60.65;-29.15,-59.65;-31.25,-61.5'],
  ['La Pampa','pampa','-36.62,-64.29;-35.66,-63.76;-37,-66.5;-37.8,-65'],
  ['Entre Ríos','nea','-31.39,-58.02;-33,-58.5;-31.8,-59.8'],
  ['Corrientes','nea','-27.55,-58.6;-28.5,-57.9;-29.7,-57.1'],
  ['Misiones','nea','-27.37,-55.9;-25.6,-54.57'],
  ['Chaco','nea','-27.3,-59.8;-26.8,-60.45'],
  ['Formosa','nea','-26.18,-58.18;-25.2,-59.9;-24.5,-61.5'],
  ['Santiago del Estero','noa','-27.79,-64.26;-29,-63.5;-26,-62.5'],
  ['Tucumán','noa','-26.82,-65.22'],
  ['Salta','noa','-24.78,-65.41;-23.13,-64.33;-22.5,-63.8;-24.2,-66.3'],
  ['Jujuy','noa','-24.19,-65.3;-22.1,-65.6'],
  ['Catamarca','noa','-28.47,-65.78;-27.65,-67'],
  ['La Rioja','noa','-29.41,-66.86;-29.2,-67.5'],
  ['San Juan','cuyo','-31.54,-68.53;-30.24,-68.74'],
  ['Mendoza','cuyo','-32.89,-68.84;-34.62,-68.33;-35.5,-69.5;-33.5,-67.5'],
  ['San Luis','cuyo','-33.3,-66.34;-33.68,-65.46'],
  ['Neuquén','patagonia','-38.95,-68.4;-39,-70.05;-40.15,-71.35'],
  ['Río Negro','patagonia','-40.81,-62.99;-41.13,-71.31;-39.5,-66.8;-40.85,-68.1'],
  ['Chubut','patagonia','-42.77,-65.04;-45.86,-67.48;-42.9,-71.3;-43.5,-69.5'],
  ['Santa Cruz','patagonia','-51.62,-69.22;-50.34,-72.26;-47.8,-68.9;-47.5,-70.9'],
  ['Tierra del Fuego','patagonia','-54.8,-68.3;-53.8,-67.7;-51.7,-57.85'],
];
const PROVINCES = PROV_DATA.map(([name, region]) => ({ name, region }));
const PROV_PTS = []; PROV_DATA.forEach(([, , pts], p) => pts.split(';').forEach(s => { const [la, lo] = s.split(',').map(Number); PROV_PTS.push([la, lo, p]); }));
function provinceOf(lat, lon) {
  let best = 0, bd = Infinity;
  for (const [la, lo, p] of PROV_PTS) { const d = (lat - la) ** 2 + ((lon - lo) * 0.82) ** 2; if (d < bd) { bd = d; best = p; } }
  return best;
}

function inRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function isLand(lon, lat) {
  for (const poly of POLYS) {
    if (inRing(lon, lat, poly[0])) {
      let hole = false; for (let k = 1; k < poly.length; k++) if (inRing(lon, lat, poly[k])) hole = true;
      if (!hole) return true;
    }
  }
  return false;
}
function region(lat, lon) {
  if (lat < -39) return 'patagonia';
  if (lon < -66 && lat >= -37.5) return 'cuyo';
  if (lat > -28.5 && lon < -63) return 'noa';
  if (lat > -30.5 && lon >= -63) return 'nea';
  return 'pampa';
}
function hash(a, b) { let h = (a * 374761393 + b * 668265263) >>> 0; h = (h ^ (h >>> 13)) * 1274126177 >>> 0; return (h & 0xffff) / 0xffff; }

function nearestFreeCell(cells, used, lat, lon, urbanOnly = false) {
  let best = -1, bestDistance = Infinity;
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];
    if (used.has(i) || (urbanOnly && !cell.zone)) continue;
    const dx = (cell.lon - lon) * Math.cos(lat * Math.PI / 180);
    const distance = (cell.lat - lat) ** 2 + dx ** 2;
    if (distance < bestDistance) { best = i; bestDistance = distance; }
  }
  return best;
}

function buildMap() {
  const W = Math.ceil((LON1 - LON0) / LON_STEP), H = Math.ceil((LAT1 - LAT0) / LAT_STEP);
  const toCR = (lat, lon) => [Math.floor((lon - LON0) / LON_STEP), Math.floor((LAT1 - lat) / LAT_STEP)];
  const grid = new Int32Array(W * H).fill(-1);
  const cityCells = CITIES.map(ct => { const [c, r] = toCR(ct.lat, ct.lon); return { ...ct, c, r, rU: 1.2 + 1.6 * ct.w, rC: Math.max(1.05, 0.42 * (1.2 + 1.6 * ct.w)) }; });
  const forceLand = new Set(cityCells.map(ct => ct.r * W + ct.c));

  const cells = [];
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      const lon = LON0 + (c + 0.5) * LON_STEP, lat = LAT1 - (r + 0.5) * LAT_STEP;
      if (!forceLand.has(r * W + c) && !isLand(lon, lat)) continue;
      grid[r * W + c] = cells.length;
      cells.push({ c, r, lat, lon });
    }
  }
  // Cordillera: las primeras columnas de tierra desde el oeste en cada fila
  for (let r = 0; r < H; r++) {
    let west = -1;
    for (let c = 0; c < W; c++) if (grid[r * W + c] >= 0) { west = c; break; }
    if (west < 0) continue;
    const lat = LAT1 - (r + 0.5) * LAT_STEP;
    const width = lat > -40 ? 4 : lat > -48 ? 3 : 2;
    for (let c = west; c < west + width + 1; c++) {
      const i = grid[r * W + c]; if (i < 0) continue;
      const cell = cells[i]; if (cell.lon > -66) continue;
      const k = 1 - (c - west) / (width + 1);
      cell.mountain = k;
    }
  }
  // Ciudad, zona, región y altura de cada parcela
  for (const cell of cells) {
    let best = null, bestRatio = Infinity;
    for (let k = 0; k < cityCells.length; k++) {
      const ct = cityCells[k];
      const d = Math.hypot(cell.c - ct.c, cell.r - ct.r);
      const ratio = d / ct.rU;
      if (ratio < bestRatio) { bestRatio = ratio; best = { k, d }; }
    }
    const ct = cityCells[best.k];
    cell.city = best.k; cell.province = provinceOf(cell.lat, cell.lon);
    cell.zone = best.d <= ct.rC ? 2 : best.d <= ct.rU ? 1 : 0; // 0 rural · 1 urbano · 2 centro
    cell.region = cell.mountain && cell.zone === 0 ? 'andes' : region(cell.lat, cell.lon);
    const n = hash(cell.c, cell.r);
    cell.h = cell.region === 'andes' ? 0.5 + cell.mountain * (cell.lat > -45 ? 2.6 : 1.6) * (0.6 + 0.6 * n) : 0.25 + n * 0.12 + (cell.zone ? 0.05 : 0);
    cell.h = Math.round(cell.h * 100) / 100;
  }
  const cityList = cityCells.map(({ id, name, w, tur, season, c, r }, k) => ({
    id, name, w, tur: !!tur, season: season || null, c, r,
    cells: cells.filter(x => x.city === k && x.zone > 0).length,
  }));
  const usedCells = new Set();
  const specialLots = SPECIAL_LOCATIONS.map(location => {
    const cell = nearestFreeCell(cells, usedCells, location.lat, location.lon);
    usedCells.add(cell);
    return { ...location, kind: 'hotel', cell };
  });
  for (const city of cityCells) {
    const cell = nearestFreeCell(cells, usedCells, city.lat, city.lon, true);
    usedCells.add(cell);
    specialLots.push({
      id: `rail-${city.id}`, kind: 'rail', name: `Vía férrea · ${city.name}`,
      province: PROVINCES[provinceOf(city.lat, city.lon)].name,
      lat: city.lat, lon: city.lon, cell,
    });
  }
  return { W, H, cells, grid, cities: cityList, specialLots };
}

module.exports = { buildMap, PROVINCES };

if (require.main === module) {
  const m = buildMap();
  console.log('grilla', m.W, 'x', m.H, '→ parcelas de tierra:', m.cells.length);
  for (const c of m.cities) console.log(c.name.padEnd(20), 'casillas urbanas:', c.cells);
}
