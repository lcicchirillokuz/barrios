'use strict';
// ─────────────────────────────────────────────────────────────
//  Reglas del juego (corren en el servidor y las comparten todos)
//  Todo lo que define el balance está en las constantes de arriba.
// ─────────────────────────────────────────────────────────────
const { buildMap, PROVINCES } = require('./map');

const START_MONEY = Number(process.env.START_MONEY) || 300;
const BASE_INCOME = 1;            // $1 por segundo mientras estás conectado
const SELL_RATIO = 0.9;           // el banco paga el 90% del valor
const SHARE_BASE = 50;            // cuota del fondo de una ciudad = 50 × índice
const MAX_LEVEL = 3;
const FILL_TO_END = 1;            // fracción del mapa con dueño que dispara el final (1 = 100%)
const EXTRA_SECONDS = 600;        // tiempo extra antes del podio
const SHARE_IMPACT = 0.0006;      // cuánto mueve el precio cada cuota
const SHARE_FEE = 0.02;           // comisión al vender cuotas
const COSTA = ['caba', 'laplata', 'mdp', 'bahia', 'viedma', 'madryn', 'comodoro', 'gallegos', 'ushuaia', 'malvinas'];
const EVENTS = [
  ['Boom turístico', null, null, 2, { tur: true }], ['Fiebre del litio y Vaca Muerta', null, 'noa,patagonia', 1.4],
  ['Súper Clásico', ['bar'], null, 2], ['Fiesta de la Vendimia', ['vinedo'], null, 2],
  ['Sudestada', null, null, 0.75, { ids: COSTA }], ['Inflación: la plata quieta pierde valor', null, null, 1, { inflation: true }],
  ['Cosecha récord', ['campo'], null, 1.4], ['Sequía', ['campo','vinedo'], null, 0.6],
  ['Furor por el vino argentino', ['vinedo'], null, 1.6], ['Boom de alquileres', ['casa','edificio'], null, 1.4],
  ['Congelan alquileres', ['casa','edificio'], null, 0.7], ['Mundial: bares llenos', ['bar'], null, 1.7],
  ['Crisis de consumo', ['bar','hotel'], null, 0.65], ['Reactivación industrial', ['fabrica'], null, 1.4],
  ['Paro industrial', ['fabrica'], null, 0.6], ['Vuelta a la oficina', ['oficinas'], null, 1.4],
  ['Moda del trabajo remoto', ['oficinas'], null, 0.7], ['Récord de turistas', ['hotel'], null, 1.4],
  ['La Patagonia está de moda', null, 'patagonia', 1.35], ['Inundaciones en el Litoral', null, 'nea', 0.7],
  ['Auge en la región pampeana', null, 'pampa', 1.25], ['Temporal en Cuyo', null, 'cuyo', 0.7],
];
const SEASON_SECONDS = 180;       // cada 3 minutos cambia verano ↔ invierno
const ZONE_NAMES = ['Rural', 'Urbana', 'Céntrica'];
const LAND_PRICE = [40, 140, 380]; // precio base del terreno por zona

// Construcciones. zones: dónde se pueden hacer (0 rural, 1 urbana, 2 céntrica)
const BUILDINGS = {
  campo:    { name: 'Campo',     cost: 300,  inc: 0.55, zones: [0],       trait: 'Escala: +12% por cada campo tuyo pegado (máx. +48%). Sensible al clima.' },
  vinedo:   { name: 'Viñedo',    cost: 900,  inc: 1.6,  zones: [0],       regions: ['cuyo', 'noa', 'patagonia'], trait: 'Añejamiento: rinde +3% por minuto desde que lo construís, hasta ×3. Solo en Cuyo, NOA y Patagonia.' },
  casa:     { name: 'Casa',      cost: 350,  inc: 1.1,  zones: [1, 2],    trait: 'Estable: su alquiler no depende del mercado de la ciudad.' },
  bar:      { name: 'Bar',       cost: 800,  inc: 1.8,  zones: [1, 2],    trait: 'Clientela: +15% por cada casa, edificio, oficina u hotel vecino (de cualquiera).' },
  fabrica:  { name: 'Fábrica',   cost: 2200, inc: 6,  zones: [0, 1],    trait: 'Industria: rinde mucho pero le baja 15% la renta a construcciones ajenas pegadas.' },
  edificio: { name: 'Edificio',  cost: 3200, inc: 9,  zones: [2],       trait: 'Densidad: solo en zona céntrica. Valoriza la ciudad el doble al construirlo.' },
  oficinas: { name: 'Oficinas',  cost: 5200, inc: 13,   zones: [2],       trait: 'Especulativa: renta × índice² de la ciudad. Gana mucho en auge, sufre en crisis.' },
  hotel:    { name: 'Hotel',     cost: 2600, inc: 4,    zones: [0, 1, 2], tourist: true, trait: 'Turismo: solo en ciudades turísticas. ×3 en temporada alta, ×0.6 fuera de temporada.' },
};
const PEOPLE = new Set(['casa', 'edificio', 'oficinas', 'hotel']);

// Bolsa: cada inmobiliaria cotiza 1000 acciones. Su precio sale de sus activos y su renta,
// más la presión de compra/venta de los demás jugadores.
const CO_SHARES = 1000;
const CO_PE = 120;              // la renta por segundo × 120 se suma al valor de la empresa
const CO_IMPACT = 0.0012;       // cada acción comprada sube el "humor" del mercado 0,12%
const CO_DIVIDEND = 0.12;       // los accionistas cobran el 12% de la renta (proporcional), lo paga el banco
const CO_MAX_PER_PLAYER = 400;  // nadie puede tener más del 40% de otra inmobiliaria

const PALETTE = ['#e63946', '#2a9d8f', '#f4a261', '#457b9d', '#9b5de5', '#ef476f', '#06d6a0', '#ffb703', '#3a86ff', '#8d6e63', '#1d3557', '#ff006e'];

const NEWS_CITY_UP = ['Llega una automotriz a {c}', 'Nuevo aeropuerto internacional en {c}', '{c} es elegida capital del turismo', 'Boom de startups en {c}', 'Inauguran un megaparque en {c}', 'Bajan impuestos municipales en {c}'];
const NEWS_CITY_DOWN = ['Paro de transporte en {c}', 'Inundaciones en {c}', 'Cierra la fábrica más grande de {c}', 'Crisis de inseguridad en {c}', 'Corte de luz de 3 días en {c}', 'Suben fuerte las tasas en {c}'];

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const r2 = x => Math.round(x * 100) / 100;

class Game {
  constructor(save) {
    this.map = buildMap();
    const { cells, cities } = this.map;
    this.N = cells.length;
    this.owner = new Array(this.N).fill(null);
    this.btype = new Array(this.N).fill(null);
    this.level = new Uint8Array(this.N);
    this.builtAt = new Float64Array(this.N);
    this.idx = cities.map(() => 1);
    this.boost = cities.map(() => 0);
    this.history = cities.map(() => [1]);
    this.coHist = new Map();      // playerId -> historial del precio de su acción
    this.coTrend = {}; this.mood = {};
    this.prem = new Map();        // playerId -> prima de mercado (presión de compra/venta)
    this.byGoogle = new Map();    // google sub -> playerId
    this.active = [];             // eventos en curso
    this.trend = cities.map(() => 0); this.trendLeft = cities.map(() => 0);
    this.heat = cities.map(() => 0); this.bubble = cities.map(() => 0);
    this.endLeft = null; this.podium = null;
    this.players = new Map(); this.byToken = new Map();
    this.owned = new Map();       // playerId -> Set(cellIndex)
    this.offers = new Map();
    this.seq = 1; this.time = 0; this.nextNews = 40;
    this.events = []; this.changed = new Set();
    if (save) this.load(save);
  }

  // ── geografía ──
  neighbors(i) {
    const { cells, grid, W, H } = this.map, { c, r } = cells[i], out = [];
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue; const cc = c + dc, rr = r + dr;
      if (cc < 0 || rr < 0 || cc >= W || rr >= H) continue;
      const j = grid[rr * W + cc]; if (j >= 0) out.push(j);
    }
    return out;
  }
  season() { return Math.floor(this.time / SEASON_SECONDS) % 2 === 0 ? 'verano' : 'invierno'; }
  cityF(k) { return 0.6 + 0.4 * this.map.cities[k].w; }

  // ── precios ──
  landPrice(i) { const cell = this.map.cells[i]; return LAND_PRICE[cell.zone] * (cell.zone ? this.cityF(cell.city) : 1) * this.idx[cell.city]; }
  buildCost(i, type) { const k = this.map.cells[i].city; return BUILDINGS[type].cost * this.cityF(k) * this.idx[k]; }
  upgradeCost(i) { return this.buildCost(i, this.btype[i]) * 0.5 * (this.level[i] + 1); }
  value(i) {
    let v = this.landPrice(i);
    if (this.btype[i]) v += this.buildCost(i, this.btype[i]) * (1 + 0.5 * this.level[i]);
    return v;
  }
  canBuild(i, type) {
    const B = BUILDINGS[type], cell = this.map.cells[i], city = this.map.cities[cell.city];
    if (!B) return 'Tipo inválido';
    if (!B.zones.includes(cell.zone)) return `${B.name}: solo en zona ${B.zones.map(z => ZONE_NAMES[z].toLowerCase()).join(' o ')}`;
    if (B.regions && !B.regions.includes(cell.region === 'andes' ? (cell.lat < -39 ? 'patagonia' : 'cuyo') : cell.region)) return `${B.name}: solo en Cuyo, NOA o Patagonia`;
    if (B.tourist && !city.tur) return `${B.name}: solo en ciudades turísticas`;
    return null;
  }

  income(i) {
    const t = this.btype[i]; if (!t) return 0;
    const B = BUILDINGS[t], cell = this.map.cells[i], k = cell.city, idx = this.idx[k];
    let inc = B.inc * this.cityF(k) * (1 + 0.4 * this.level[i]);
    if (t !== 'casa') inc *= idx;
    if (t === 'oficinas') inc *= idx;
    const nb = this.neighbors(i);
    if (t === 'campo') { let n = 0; for (const j of nb) if (this.btype[j] === 'campo' && this.owner[j] === this.owner[i]) n++; inc *= 1 + 0.12 * Math.min(4, n); }
    if (t === 'vinedo') inc *= Math.min(3, 1 + 0.03 * (this.time - this.builtAt[i]) / 60);
    if (t === 'bar') { let n = 0; for (const j of nb) if (PEOPLE.has(this.btype[j])) n++; inc *= 1 + 0.15 * n; }
    if (t === 'hotel') inc *= this.map.cities[k].season === this.season() ? 3 : 0.6;
    for (const j of nb) if (this.btype[j] === 'fabrica' && this.owner[j] !== this.owner[i]) inc *= 0.85;
    const reg = cell.region === 'andes' ? (cell.lat < -39 ? 'patagonia' : 'cuyo') : cell.region;
    const ct = this.map.cities[k];
    for (const e of this.active) if ((!e.types || e.types.includes(t)) && (!e.region || e.region.split(',').includes(reg)) && (!e.tur || ct.tur) && (!e.ids || e.ids.includes(ct.id))) inc *= e.mult;
    const o = this.owner[i];
    if (this.squareBlock(i, o)) inc *= 1.5;                                  // manzana completa 2x2
    const a = this.albumOf(o); inc *= 1 + (a.routes >= 3 ? 0.3 : a.routes === 2 ? 0.15 : 0); // rutas comerciales
    if (a.regions.has(PROVINCES[cell.province].region)) inc *= 1.05;           // álbum completo
    return inc;
  }
  squareBlock(i, o) {
    const { W, cells, grid } = this.map, c = cells[i].c, r = cells[i].r;
    for (const dc of [-1, 0]) for (const dr of [-1, 0]) {
      let ok = true;
      for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const j = grid[(r + dr + y) * W + c + dc + x]; if (c + dc + x < 0 || j == null || j < 0 || this.owner[j] !== o) { ok = false; break; } }
      if (ok) return true;
    }
    return false;
  }
  // álbum de provincias y rutas comerciales de un jugador (se recalcula como mucho una vez por segundo)
  albumOf(id) {
    const key = this.ownV + '|' + this.time; this._alb = this._alb || new Map();
    let a = this._alb.get(id); if (a && a.key === key) return a;
    const provs = new Set(), cities = new Set();
    for (const i of this.ownedBy(id)) { const c = this.map.cells[i]; provs.add(c.province); if (this.btype[i]) cities.add(c.city); }
    const regions = new Set();
    for (const reg of new Set(PROVINCES.map(p => p.region))) if (PROVINCES.every((p, n) => p.region !== reg || provs.has(n))) regions.add(reg);
    a = { key, provs, regions, routes: cities.size }; this._alb.set(id, a); return a;
  }
  playerIncome(pl) {
    let inc = pl.online ? BASE_INCOME : 0;
    for (const i of this.ownedBy(pl.id)) inc += this.income(i);
    return inc;
  }
  propIncome(pl) { let inc = 0; for (const i of this.ownedBy(pl.id)) inc += this.income(i); return inc; }
  assets(pl) {
    let w = pl.money;
    for (const i of this.ownedBy(pl.id)) w += this.value(i) * SELL_RATIO;
    for (const [k, n] of Object.entries(pl.shares)) w += n * SHARE_BASE * this.idx[k];
    return w;
  }
  coPrice(id) {
    const pl = this.players.get(id); if (!pl) return 0;
    const base = (this.assets(pl) + CO_PE * this.propIncome(pl)) / CO_SHARES;
    return Math.max(0.5, base * (1 + (this.prem.get(id) || 0)) * (this.mood[id] || 1));
  }
  float(id) { let n = 0; for (const p of this.players.values()) n += (p.stocks && p.stocks[id]) || 0; return n; }
  worth(pl) {
    let w = this.assets(pl);
    for (const [id, n] of Object.entries(pl.stocks || {})) w += n * this.coPrice(id);
    return w;
  }
  ownedBy(id) { let s = this.owned.get(id); if (!s) this.owned.set(id, s = new Set()); return s; }
  setOwner(i, id) {
    if (this.owner[i]) this.ownedBy(this.owner[i]).delete(i);
    this.owner[i] = id; if (id) this.ownedBy(id).add(i);
    this.changed.add(i); this.ownV = (this.ownV || 0) + 1;
  }
  bump(k, pct) { const next = clamp(this.idx[k] * (1 + pct), 0.1, 8); this.heat[k] += Math.log(next / this.idx[k]); this.idx[k] = next; }
  cityBumpFor(i, base) { const z = this.map.cells[i].zone; return base * (z === 2 ? 1 : z === 1 ? 0.6 : 0.2) / Math.sqrt(this.map.cities[this.map.cells[i].city].w); }

  // ── jugadores ──
  newToken() { return require('crypto').randomBytes(18).toString('base64url'); }
  resume(token) { const id = token && this.byToken.get(String(token)); return (id && this.players.get(id)) || null; }
  createPlayer(name, extra = {}) {
    name = String(name || '').trim().slice(0, 18) || 'Inmobiliaria ' + (this.seq + 100);
    const id = 'p' + (this.seq++), token = this.newToken();
    const pl = { id, token, name, color: PALETTE[this.players.size % PALETTE.length], money: START_MONEY, shares: {}, stocks: {}, online: true, ...extra };
    this.players.set(id, pl); this.byToken.set(token, id);
    this.coHist.set(id, []);
    this.toast(`${name} abrió su inmobiliaria y empezó a cotizar en la bolsa`);
    return pl;
  }
  joinGuest(name) { return this.createPlayer(name); }
  joinGoogle(sub, name) {
    const id = this.byGoogle.get(sub);
    if (id && this.players.has(id)) return this.players.get(id);
    const pl = this.createPlayer(name, { google: sub });
    this.byGoogle.set(sub, pl.id);
    return pl;
  }
  rename(pl, name) { name = String(name || '').trim().slice(0, 18); if (!name) return 'Nombre inválido'; pl.name = name; return null; }
  leave(id) { const pl = this.players.get(id); if (pl) pl.online = false; }
  toast(text, to = null) { this.events.push({ t: 'toast', text, to }); }
  where(i) { const cell = this.map.cells[i]; const city = this.map.cities[cell.city].name; return cell.zone === 2 ? `el centro de ${city}` : cell.zone === 1 ? city : `el campo cerca de ${city}`; }

  // ── acciones (devuelven un error o null) ──
  buy(pl, i) {
    if (!(i >= 0 && i < this.N)) return 'Parcela inválida';
    if (this.owner[i]) return 'Ya tiene dueño. Hacele una oferta.';
    const v = this.value(i); if (pl.money < v) return 'No te alcanza la plata';
    pl.money -= v; this.setOwner(i, pl.id);
    this.bump(this.map.cells[i].city, this.cityBumpFor(i, 0.012));
    return null;
  }
  sell(pl, i) {
    if (this.owner[i] !== pl.id) return 'No es tuya';
    pl.money += this.value(i) * SELL_RATIO; this.setOwner(i, null);
    const b = this.cityBumpFor(i, 0.012);
    this.bump(this.map.cells[i].city, 1 / (1 + b) - 1);
    return null;
  }
  build(pl, i, type) {
    if (this.owner[i] !== pl.id) return 'No es tuya';
    if (this.btype[i]) return 'Ya hay una construcción';
    const err = this.canBuild(i, type); if (err) return err;
    const c = this.buildCost(i, type); if (pl.money < c) return 'No te alcanza la plata';
    pl.money -= c; this.btype[i] = type; this.level[i] = 0; this.builtAt[i] = this.time; this.changed.add(i);
    const k = this.map.cells[i].city;
    this.bump(k, this.cityBumpFor(i, type === 'edificio' ? 0.03 : type === 'fabrica' ? -0.005 : 0.012));
    if (['edificio', 'oficinas', 'hotel', 'fabrica'].includes(type)) this.toast(`${pl.name} construyó ${BUILDINGS[type].name.toLowerCase()} en ${this.where(i)}`);
    return null;
  }
  upgrade(pl, i) {
    if (this.owner[i] !== pl.id) return 'No es tuya';
    if (!this.btype[i]) return 'Primero construí algo';
    if (this.level[i] >= MAX_LEVEL) return 'Ya está al máximo';
    const c = this.upgradeCost(i); if (pl.money < c) return 'No te alcanza la plata';
    pl.money -= c; this.level[i]++; this.changed.add(i);
    this.bump(this.map.cells[i].city, this.cityBumpFor(i, 0.006));
    return null;
  }
  demolish(pl, i) {
    if (this.owner[i] !== pl.id) return 'No es tuya';
    if (!this.btype[i]) return 'No hay nada para demoler';
    this.btype[i] = null; this.level[i] = 0; this.changed.add(i); return null;
  }
  fund(pl, k, qty) {
    if (!this.map.cities[k]) return 'Ciudad inválida';
    qty = Math.trunc(qty); if (!qty || Math.abs(qty) > 1000) return 'Cantidad inválida';
    // El precio se mueve mientras operás: se cobra el promedio exacto del recorrido
    const a = SHARE_IMPACT / Math.sqrt(this.map.cities[k].w), p0 = this.idx[k], p1 = p0 * Math.exp(a * qty);
    const total = SHARE_BASE * (p1 - p0) / a, have = pl.shares[k] || 0;
    if (qty > 0 && pl.money < total) return 'No te alcanza la plata (el precio sube al comprar)';
    if (qty < 0 && have < -qty) return 'No tenés tantas cuotas';
    if (p1 > 8 || p1 < 0.1) return 'El mercado no aguanta una operación tan grande';
    pl.money -= qty > 0 ? total : total * (1 - SHARE_FEE);
    pl.shares[k] = have + qty; if (!pl.shares[k]) delete pl.shares[k];
    this.idx[k] = p1; this.heat[k] += a * qty;
    return null;
  }

  // ── bolsa: comprar/vender acciones de otra inmobiliaria ──
  trade(pl, co, qty) {
    const target = this.players.get(co);
    if (!target) return 'Esa inmobiliaria no existe';
    if (target.id === pl.id) return 'No podés operar acciones de tu propia inmobiliaria';
    qty = Math.trunc(qty); if (!qty || Math.abs(qty) > CO_SHARES) return 'Cantidad inválida';
    pl.stocks = pl.stocks || {};
    const have = pl.stocks[co] || 0, price = this.coPrice(co);
    const prem = this.prem.get(co) || 0;
    // precio promedio exacto del recorrido: comprar y vender al toque no da ganancia
    const next = prem + CO_IMPACT * qty;
    if (next < -0.6 || next > 2) return 'El mercado no aguanta una operación tan grande';
    const total = price * qty * (1 + CO_IMPACT * qty / (2 * (1 + prem)));
    if (qty > 0) {
      if (have + qty > CO_MAX_PER_PLAYER) return `Máximo ${CO_MAX_PER_PLAYER} acciones por inmobiliaria`;
      if (this.float(co) + qty > CO_SHARES - 100) return 'No quedan acciones disponibles';
      if (pl.money < total) return 'No te alcanza la plata';
    } else if (have < -qty) return 'No tenés tantas acciones';
    pl.money -= qty > 0 ? total : total * (1 - SHARE_FEE);
    pl.stocks[co] = have + qty; if (!pl.stocks[co]) delete pl.stocks[co];
    this.prem.set(co, clamp(prem + CO_IMPACT * qty, -0.6, 2));
    if (Math.abs(qty) >= 50) this.toast(`${pl.name} ${qty > 0 ? 'compró' : 'vendió'} ${Math.abs(qty)} acciones de ${target.name}`);
    if (qty > 0) this.toast(`${pl.name} invirtió en tu inmobiliaria (${qty} acciones)`, target.id);
    return null;
  }

  // ── ofertas entre jugadores ──
  offer(pl, { to, cell, price, kind }) {
    const target = this.players.get(to); price = Math.round(Number(price));
    if (!(cell >= 0 && cell < this.N) || !target || !(price > 0)) return 'Oferta inválida';
    if (target.id === pl.id) return 'No podés ofertarte a vos mismo';
    if (kind === 'sell' && this.owner[cell] !== pl.id) return 'No es tuya';
    if (kind === 'buy' && this.owner[cell] !== target.id) return 'Ese jugador no es el dueño';
    if (kind === 'buy' && pl.money < price) return 'No te alcanza la plata';
    const o = { id: 'o' + (this.seq++), from: pl.id, to: target.id, cell, price, kind, expires: Date.now() + 60000 };
    this.offers.set(o.id, o);
    const what = this.btype[cell] ? BUILDINGS[this.btype[cell]].name.toLowerCase() : 'parcela';
    this.events.push({ t: 'offer', to: target.id, offer: o, fromName: pl.name, label: `${what} en ${this.where(cell)}` });
    return null;
  }
  reply(pl, offerId, accept) {
    const o = this.offers.get(offerId); if (!o || o.to !== pl.id) return 'La oferta ya no existe';
    this.offers.delete(offerId);
    const from = this.players.get(o.from);
    if (!accept) { this.toast(`${pl.name} rechazó tu oferta`, o.from); return null; }
    const seller = o.kind === 'sell' ? from : pl, buyer = o.kind === 'sell' ? pl : from;
    if (this.owner[o.cell] !== seller.id) return 'La parcela cambió de dueño';
    if (buyer.money < o.price) return `${buyer.name} no tiene la plata`;
    buyer.money -= o.price; seller.money += o.price; this.setOwner(o.cell, buyer.id);
    this.toast(`${buyer.name} le compró a ${seller.name} en ${this.where(o.cell)} por $${o.price.toLocaleString('es-AR')}`);
    return null;
  }

  // ── paso del tiempo (1 vez por segundo) ──
  tick() {
    if (this.podium) return;
    this.time++;
    this.checkEnd();
    const prevSeason = this.season();
    const incs = new Map();
    for (const pl of this.players.values()) { const inc = this.playerIncome(pl); incs.set(pl.id, inc); pl.money += inc; }
    // dividendos: los accionistas cobran parte de la renta de las inmobiliarias en las que invirtieron
    for (const pl of this.players.values()) for (const [co, n] of Object.entries(pl.stocks || {})) {
      const owner = this.players.get(co); if (!owner) continue;
      pl.money += (incs.get(co) - (owner.online ? BASE_INCOME : 0)) * CO_DIVIDEND * n / CO_SHARES;
    }
    for (const [id, p] of this.prem) this.prem.set(id, p * 0.998);
    for (const id of this.players.keys()) { // humor del mercado: tendencias largas
      let c = this.coTrend[id];
      if (!c || --c.left <= 0) c = this.coTrend[id] = { left: 300 + Math.floor(Math.random() * 600), rate: (Math.random() < 0.5 ? -1 : 1) * (0.06 + Math.random() * 0.1) / 600 };
      const v = this.mood[id] || 1;
      this.mood[id] = clamp(v * (1 + c.rate) + (1 - v) * 0.0004, 0.5, 1.8);
    }
    if (this.time % 2 === 0) for (const id of this.players.keys()) {
      let h = this.coHist.get(id); if (!h) this.coHist.set(id, h = []);
      h.push(Math.round(this.coPrice(id) * 100) / 100); if (h.length > 300) h.shift();
    }

    // mercado por ciudad: el "valor justo" sube con la demanda de los jugadores
    const { cities } = this.map, ownedU = cities.map(() => 0), built = cities.map(() => 0), holders = cities.map(() => 0);
    for (let i = 0; i < this.N; i++) if (this.owner[i]) {
      const cell = this.map.cells[i]; if (cell.zone > 0) ownedU[cell.city]++;
      if (this.btype[i]) built[cell.city] += this.btype[i] === 'edificio' || this.btype[i] === 'oficinas' ? 2 : 1;
    }
    for (const pl of this.players.values()) for (const [k, n] of Object.entries(pl.shares)) holders[k] += n;
    cities.forEach((ct, k) => {
      const cellsU = Math.max(1, ct.cells);
      const target = 1 + 0.7 * ownedU[k] / cellsU + 0.35 * Math.min(2, built[k] / cellsU) + 0.0006 * holders[k] / Math.sqrt(ct.w) + this.boost[k];
      if (--this.trendLeft[k] <= 0) { // tendencia de 5 a 15 minutos, 6% a 16% cada 10 min
        this.trendLeft[k] = 300 + Math.floor(Math.random() * 600);
        this.trend[k] = (Math.random() < 0.5 ? -1 : 1) * (0.06 + Math.random() * 0.1) / 600;
      }
      let move = this.trend[k];
      this.heat[k] *= 0.995;
      if (this.bubble[k] === 0 && this.heat[k] > 0.15) {
        this.bubble[k] = 300;
        this.events.push({ t: 'news', up: true, pct: 0, text: `Fiebre inversora en ${ct.name}: ¿es una burbuja?` });
      }
      if (this.bubble[k] > 0) {
        this.bubble[k]--;
        move = this.bubble[k] > 120 ? 0.0005 : -0.0025; // 3 min sube, 2 min se desploma
        if (this.bubble[k] === 120) this.events.push({ t: 'news', up: false, pct: -26, text: `Explotó la burbuja en ${ct.name}` });
        if (this.bubble[k] === 0) this.heat[k] = 0;
      }
      this.idx[k] = clamp(this.idx[k] * (1 + move) + (target - this.idx[k]) * 0.0004 + this.boost[k] * 0.001, 0.1, 8);
      this.boost[k] *= 0.998;
      const h = this.history[k]; h.push(Math.round(this.idx[k] * 1000) / 1000); if (h.length > 600) h.shift();
    });
    this.active = this.active.filter(e => --e.left > 0);
    if (this.time % 30 === 0 && this.active.some(e => e.inflation)) for (const p of this.players.values()) p.money *= 0.997;

    if (--this.nextNews <= 0) {
      this.nextNews = 60 + Math.floor(Math.random() * 60);
      if (Math.random() < 0.5 && this.active.length < 3) {
        const [name, types, region, mult, extra] = EVENTS[Math.floor(Math.random() * EVENTS.length)];
        if (!this.active.some(e => e.name === name)) {
          const left = 240 + Math.floor(Math.random() * 180), pct = Math.round((mult - 1) * 100);
          this.active.push({ name, types, region, mult, left, ...extra });
          this.events.push({ t: 'news', up: mult > 1, pct, text: `${name}: cambia la renta por ${Math.round(left / 60)} min` });
        }
      } else {
        const k = Math.floor(Math.random() * cities.length), up = Math.random() < 0.5;
        const pct = (0.04 + Math.random() * 0.08) * (up ? 1 : -1);
        this.boost[k] += pct; this.idx[k] *= 1 + pct / 3;
        const list = up ? NEWS_CITY_UP : NEWS_CITY_DOWN;
        this.events.push({ t: 'news', city: k, up, pct: Math.round(pct * 100), text: list[Math.floor(Math.random() * list.length)].replace('{c}', cities[k].name) });
      }
    }
    if (this.season() !== prevSeason || this.time === 1) this.events.push({ t: 'news', up: true, pct: 0, text: this.season() === 'verano' ? 'Arranca el verano: temporada alta en la costa y el sur' : 'Llegan las vacaciones de invierno: temporada alta en la nieve y el norte' });

    const now = Date.now();
    for (const [id, o] of this.offers) if (o.expires < now) this.offers.delete(id);
  }

  checkEnd() {
    if (this.endLeft === null) {
      let n = 0; for (const s of this.owned.values()) n += s.size;
      if (n < this.N * FILL_TO_END) return;
      this.endLeft = EXTRA_SECONDS; this.toast('¡Mapa lleno! Arranca el tiempo extra');
    } else if (--this.endLeft <= 0) {
      this.podium = [...this.players.values()].map(p => ({ name: p.name, worth: Math.round(this.worth(p)) })).sort((a, b) => b.worth - a.worth).slice(0, 3);
    }
  }
  reset() { // partida nueva, mismos jugadores
    const old = [...this.players.values()], seq = this.seq, fresh = new Game();
    Object.assign(this, fresh, { map: this.map, seq });
    for (const p of old) { this.players.set(p.id, { ...p, money: START_MONEY, shares: {}, stocks: {} }); this.byToken.set(p.token, p.id); if (p.google) this.byGoogle.set(p.google, p.id); }
  }

  // ── mensajes a los clientes ──
  cellState(i) { return [i, this.owner[i], this.btype[i], this.level[i], this.builtAt[i]]; }
  takeChanges() { const out = [...this.changed].map(i => this.cellState(i)); this.changed.clear(); return out; }
  initFor(pl) {
    const { W, H, cells, cities } = this.map;
    const owned = []; for (let i = 0; i < this.N; i++) if (this.owner[i] || this.btype[i]) owned.push(this.cellState(i));
    return {
      t: 'init', you: pl.id, token: pl.token,
      map: { W, H, c: cells.map(x => x.c), r: cells.map(x => x.r), city: cells.map(x => x.city), zone: cells.map(x => x.zone), region: cells.map(x => x.region), province: cells.map(x => x.province), provinces: PROVINCES, h: cells.map(x => x.h), lat: cells.map(x => Math.round(x.lat * 100) / 100) },
      cities, buildings: BUILDINGS, cfg: { coShares: CO_SHARES, coMax: CO_MAX_PER_PLAYER, coImpact: CO_IMPACT, coDividend: CO_DIVIDEND, maxLevel: MAX_LEVEL, sellRatio: SELL_RATIO, shareBase: SHARE_BASE, landPrice: LAND_PRICE, zones: ZONE_NAMES, seasonSeconds: SEASON_SECONDS },
      history: this.history, coHist: Object.fromEntries(this.coHist), owned, ...this.snapshot(),
    };
  }
  snapshot() {
    const players = [...this.players.values()].map(pl => ({
      id: pl.id, name: pl.name, color: pl.color, online: pl.online, money: r2(pl.money),
      income: r2(this.playerIncome(pl)), worth: Math.round(this.worth(pl)), shares: pl.shares, stocks: pl.stocks || {}, parcels: this.ownedBy(pl.id).size,
      album: [...this.albumOf(pl.id).provs], regions: [...this.albumOf(pl.id).regions], routes: this.albumOf(pl.id).routes, price: r2(this.coPrice(pl.id)), float: this.float(pl.id),
    }));
    return { players, idx: this.idx.map(v => Math.round(v * 10000) / 10000), active: this.active, endLeft: this.endLeft, podium: this.podium, season: this.season(), time: this.time };
  }

  // ── guardar / cargar partida ──
  save() {
    const cells = []; for (let i = 0; i < this.N; i++) if (this.owner[i] || this.btype[i]) cells.push([i, this.owner[i], this.btype[i], this.level[i], this.builtAt[i]]);
    return { v: 5, N: this.N, seq: this.seq, time: this.time, active: this.active, trend: this.trend, trendLeft: this.trendLeft, heat: this.heat, bubble: this.bubble, endLeft: this.endLeft, podium: this.podium, coTrend: this.coTrend, mood: this.mood, idx: this.idx, boost: this.boost, history: this.history, prem: Object.fromEntries(this.prem), coHist: Object.fromEntries(this.coHist), players: [...this.players.values()].map(p => ({ ...p, online: false })), cells };
  }
  load(s) {
    // v2 → v3: los campos nuevos quedan con su valor inicial. Nunca se pisa una partida que no se entiende.
    if (![2, 3, 4, 5].includes(s.v) || s.N !== this.N) throw new Error('Partida incompatible con este mapa');
    for (const f of ['active', 'trend', 'trendLeft', 'heat', 'bubble', 'endLeft', 'podium', 'coTrend', 'mood']) if (s[f] !== undefined) this[f] = s[f];
    this.seq = s.seq; this.time = s.time; this.idx = s.idx; this.boost = s.boost;
    if (s.history && s.history.length === this.history.length) this.history = s.history;
    for (const [id, v] of Object.entries(s.prem || {})) this.prem.set(id, v);
    for (const [id, h] of Object.entries(s.coHist || {})) this.coHist.set(id, h);
    for (const p of s.players) {
      p.stocks = p.stocks || {}; this.players.set(p.id, p); this.byToken.set(p.token, p.id);
      if (p.google) this.byGoogle.set(p.google, p.id);
    }
    for (const [i, o, t, l, b] of s.cells) { this.setOwner(i, o); this.btype[i] = t; this.level[i] = l; this.builtAt[i] = b; }
    this.changed.clear();
    console.log(`Partida cargada: ${this.players.size} jugadores, ${s.cells.length} parcelas con dueño.`);
  }
}

module.exports = { Game, BUILDINGS };
