// Lógica autoritativa de una partida de Barrios — sin dependencia de red ni DOM
'use strict';

const fs = require('fs');
const path = require('path');

const DATA = JSON.parse(fs.readFileSync(path.join(__dirname, 'data/argentina.json'), 'utf8'));
const PROVINCES = DATA.provinces;
const CITIES = DATA.cities;
const BUILDINGS = DATA.buildings;
const CARDS = DATA.cards;

const START_CASH = 260000;
const AUCTION_SECONDS = 32;
const AUCTION_MIN_STEP = 1000;
const ROUND_SECONDS = 300;        // 5 minutos por ronda
const MAX_ROUNDS = 4;             // 4 rondas = partida completa
const UPGRADE_MULT = 0.65;        // costo de mejora = 65% del costo de construcción * (1 + nivel)
const SELL_RETURN = 0.72;         // al vender al banco volvés a recibir 72% del total invertido
const RENT_PERIOD = 5;            // segundos entre acreditaciones de alquiler
const CARD_PERIOD = 35;           // cada cuántos segundos aparece una carta evento
const SEASON_SECONDS = 180;       // cada 3 minutos cambia verano ↔ invierno
const DAY_CYCLE = 720;            // 12 min total: 0..480s día (8 min), 480..720s noche (4 min)

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

// Mapa determinista: la misma semilla genera exactamente el mismo tablero en servidor y cliente
function generateMap(seed = 42, W = 72, H = 56) {
  const rng = mulberry32(seed), N = W * H;
  const cells = new Array(N), grid = new Int32Array(N).fill(-1);
  const wNoise = Array.from({ length: H }, (_, r) => Math.sin(r * 0.21 + seed) * 2.4 + Math.cos(r * 0.08) * 3.1);

  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    const i = r * W + c, nx = c / W, ny = r / H;
    const west = 0.14 + Math.max(0, (ny - 0.5) * 0.16) + wNoise[r] / W;
    let east = 0.87 - Math.pow(Math.max(0, ny - 0.15), 1.45) * 0.42 + Math.sin(r * 0.16) * 0.03;
    if (ny > 0.30 && ny < 0.44) east -= 0.06 * Math.sin(((ny - 0.30) / 0.14) * Math.PI); // Río de la Plata
    if (ny > 0.78) east -= (ny - 0.78) * 0.6;
    if (nx < west || nx > east || ny < 0.03 || ny > 0.965) continue;

    // provincia más cercana según sus centros geográficos en data/argentina.json
    let prov = 0, best = 1e9;
    for (let p = 0; p < PROVINCES.length; p++) {
      const dx = (nx - PROVINCES[p].x) * 0.78, dy = ny - PROVINCES[p].y;
      const d = dx * dx + dy * dy + (Math.sin(c * 0.37 + p) + Math.cos(r * 0.31 - p)) * 0.0005;
      if (d < best) { best = d; prov = p; }
    }
    const border = Math.min(nx - west, east - nx, ny - 0.03, 0.965 - ny);
    const elevation = Math.max(0.05, Math.min(1, 0.16 + Math.max(0, 0.32 - (nx - west)) * 1.9 + rng() * 0.12));
    const river = Math.abs(nx - (0.58 + Math.sin(ny * 10) * 0.05)) < 0.014 && ny < 0.38;
    const coast = border < 0.022 && nx > 0.55;
    cells[i] = { i, c, r, nx, ny, province: prov, city: -1, cityDist: 99, zone: 'rural', elevation, river, coast };
    grid[i] = i;
  }

  // ubicar las ciudades reales en la celda válida más cercana
  const cityCells = CITIES.map((ct, idx) => {
    let bestI = -1, bestD = 1e9;
    for (let i = 0; i < N; i++) if (cells[i]) {
      const d = Math.hypot(cells[i].nx - ct.x, cells[i].ny - ct.y);
      if (d < bestD) { bestD = d; bestI = i; }
    }
    return { idx, i: bestI, radius: ct.radius };
  });

  // asignar zona (centro / residencial / industrial / rural) según distancia a su ciudad
  for (let i = 0; i < N; i++) {
    const cell = cells[i]; if (!cell) continue;
    let bestC = -1, bestD = 99, bestR = 1;
    for (const cc of cityCells) {
      if (cc.i < 0) continue;
      const d = Math.hypot(cell.c - cells[cc.i].c, cell.r - cells[cc.i].r);
      if (d < bestD) { bestD = d; bestC = cc.idx; bestR = cc.radius; }
    }
    cell.city = bestC; cell.cityDist = bestD;
    if (bestD <= bestR * 0.42) cell.zone = 'centro';
    else if (bestD <= bestR * 0.9) cell.zone = ((cell.c * 3 + cell.r * 5) % 7 === 0) ? 'industrial' : 'residencial';
    else if (bestD <= bestR * 1.35 && ((cell.c + cell.r) % 3 === 0)) cell.zone = 'industrial';
    else if (cell.river || cell.coast) cell.zone = 'turistica';
    else cell.zone = 'rural';
    const base = CITIES[bestC]?.basePrice || 14000;
    const zMult = { centro: 2.1, turistica: 1.55, residencial: 1.35, industrial: 1.15, rural: 0.72 }[cell.zone];
    cell.basePrice = Math.round((base * zMult * Math.max(0.45, 1.25 - bestD * 0.045) * (0.9 + rng() * 0.22)) / 500) * 500;
  }

  return { seed, W, H, cells, grid, cityCells };
}

class Game {
  constructor(roomCode, seed = Math.floor(Math.random() * 899999 + 100000)) {
    this.code = roomCode;
    this.map = generateMap(seed);
    const N = this.map.W * this.map.H;
    this.owner = new Array(N).fill(null);        // playerId o null
    this.btype = new Array(N).fill(null);        // clave en BUILDINGS o null
    this.level = new Uint8Array(N);              // 0..3
    this.players = new Map();
    this.idx = PROVINCES.map(() => 1.0);         // índice económico por provincia (0.65 .. 1.65)
    this.idxVel = PROVINCES.map(() => 0);
    this.active = null;                          // remate en curso
    this.queue = [];                             // remates en espera
    this.offers = [];                            // ofertas P2P abiertas
    this.time = 0;                               // segundos transcurridos de partida
    this.round = 1;
    this.roundLeft = ROUND_SECONDS;
    this.rentAcc = 0;
    this.cardAcc = 12;
    this.lastEvent = null;
    this.finished = false;
    this.podium = null;
    this.endLeft = 0;
    this.ownV = 0;
  }

  season() { return Math.floor(this.time / SEASON_SECONDS) % 2 === 0 ? 'verano' : 'invierno'; }
  isNight() { return (this.time % DAY_CYCLE) >= 480; }

  addPlayer(id, name, color) {
    if (this.players.has(id)) return this.players.get(id);
    const p = { id, name: (name || 'Jugador').slice(0, 18), color, cash: START_CASH, score: START_CASH, connected: true, owned: 0, built: 0, income: 0 };
    this.players.set(id, p);
    return p;
  }

  // valor actual de una parcela (suelo + edificio + mejoras)
  cellValue(i) {
    const c = this.map.cells[i]; if (!c) return 0;
    let v = c.basePrice * this.idx[c.province];
    const t = this.btype[i];
    if (t) {
      const b = BUILDINGS[t];
      const l = this.level[i];
      v += b.cost * (1 + l * UPGRADE_MULT * 0.85);
    }
    return Math.round(v);
  }

  // renta cada RENT_PERIOD segundos de una parcela construida
  income(i) {
    const t = this.btype[i]; if (!t || !this.owner[i]) return 0;
    const cell = this.map.cells[i], b = BUILDINGS[t];
    let mult = 1 + this.level[i] * 0.55;
    if (b.ideal.includes(cell.zone)) mult *= 1.32;
    if (this.season() === 'verano' && (t === 'hotel' || cell.zone === 'turistica')) mult *= 1.38;
    if (this.season() === 'invierno' && (t === 'fabrica' || t === 'oficinas')) mult *= 1.22;
    if (cell.river || cell.coast) mult *= 1.12;
    // sinergia con vecinos del mismo dueño o complementarios
    const { W, H, grid } = this.map;
    for (const [dc, dr] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const nc = cell.c + dc, nr = cell.r + dr;
      if (nc < 0 || nc >= W || nr < 0 || nr >= H) continue;
      const j = grid[nr * W + nc]; if (j < 0 || !this.btype[j]) continue;
      if (this.owner[j] === this.owner[i]) mult *= 1.05;
      if ((t === 'hotel' && this.btype[j] === 'bar') || (t === 'bar' && this.btype[j] === 'hotel')) mult *= 1.12;
      if ((t === 'vinedo' && this.btype[j] === 'hotel') || (t === 'casa' && this.btype[j] === 'bar')) mult *= 1.08;
    }
    let inc = Math.round(b.rent * mult * this.idx[cell.province]);
    const night = this.isNight();
    if (!night && (t === 'oficinas' || t === 'campo')) inc *= 1.3;
    if (night && (t === 'bar' || t === 'hotel')) inc *= 1.3;
    const o = this.owner[i];
    if (this.squareBlock(i, o)) inc *= 1.5;                                  // manzana completa 2x2
    const a = this.albumOf(o); inc *= 1 + (a.routes >= 3 ? 0.3 : a.routes === 2 ? 0.15 : 0); // rutas comerciales
    if (a.regions.has(PROVINCES[cell.province].region)) inc *= 1.05;           // álbum completo
    return Math.round(inc);
  }

  squareBlock(i, o) {
    const { W, cells, grid } = this.map, c = cells[i].c, r = cells[i].r;
    for (const dc of [-1, 0]) for (const dr of [-1, 0]) {
      let ok = true;
      for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { 
        const j = grid[(r + dr + y) * W + c + dc + x]; 
        if (c + dc + x < 0 || j == null || j < 0 || this.owner[j] !== o) { ok = false; break; } 
      }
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

  // iniciar o encolar remate de una parcela libre
  startAuction(playerId, cellIndex, openingBid) {
    const p = this.players.get(playerId), c = this.map.cells[cellIndex];
    if (!p || !c || this.finished) return { ok: false, msg: 'Parcela inválida' };
    if (this.owner[cellIndex]) return { ok: false, msg: 'Esa parcela ya tiene dueño' };
    if (this.active?.cell === cellIndex || this.queue.some(q => q.cell === cellIndex)) return { ok: false, msg: 'Ya está en remate' };
    const min = Math.round(c.basePrice * this.idx[c.province]);
    const bid = Math.max(min, Math.round(openingBid || min));
    if (p.cash < bid) return { ok: false, msg: 'No te alcanza el efectivo' };
    const lot = { cell: cellIndex, price: bid, leader: playerId, leaderName: p.name, leaderColor: p.color, left: AUCTION_SECONDS, starter: playerId, bids: 1 };
    if (!this.active) this.active = lot; else this.queue.push(lot);
    return { ok: true, lot, queued: this.active !== lot };
  }

  placeBid(playerId, amount) {
    const p = this.players.get(playerId), a = this.active;
    if (!p || !a) return { ok: false, msg: 'No hay remate activo' };
    const min = a.price + AUCTION_MIN_STEP;
    const bid = Math.round(amount || min);
    if (bid < min) return { ok: false, msg: `La puja mínima es $${min.toLocaleString('es-AR')}` };
    if (p.cash < bid) return { ok: false, msg: 'No te alcanza el efectivo' };
    a.price = bid; a.leader = playerId; a.leaderName = p.name; a.leaderColor = p.color; a.bids++;
    if (a.left < 9) a.left = 9; // extensión anti-sniping
    return { ok: true, lot: a };
  }

  finishAuction() {
    const a = this.active; if (!a) return null;
    this.active = this.queue.shift() || null;
    const winner = this.players.get(a.leader);
    if (winner && winner.cash >= a.price && !this.owner[a.cell]) {
      winner.cash -= a.price;
      this.owner[a.cell] = winner.id;
      this.ownV++;
      return { cell: a.cell, winner: winner.id, winnerName: winner.name, price: a.price };
    }
    return { cell: a.cell, winner: null };
  }

  build(playerId, cellIndex, type) {
    const p = this.players.get(playerId), b = BUILDINGS[type];
    if (!p || !b || this.owner[cellIndex] !== playerId) return { ok: false, msg: 'No sos dueño de esa parcela' };
    if (this.btype[cellIndex]) return { ok: false, msg: 'Ya hay una construcción; podés mejorarla' };
    if (p.cash < b.cost) return { ok: false, msg: 'Efectivo insuficiente' };
    p.cash -= b.cost;
    this.btype[cellIndex] = type;
    this.level[cellIndex] = 0;
    const prov = this.map.cells[cellIndex].province;
    this.idxVel[prov] += 0.012; // construir impulsa la economía local
    return { ok: true, cell: cellIndex, type, level: 0 };
  }

  upgrade(playerId, cellIndex) {
    const p = this.players.get(playerId), t = this.btype[cellIndex];
    if (!p || !t || this.owner[cellIndex] !== playerId) return { ok: false, msg: 'No hay edificio tuyo acá' };
    const l = this.level[cellIndex];
    if (l >= 3) return { ok: false, msg: 'Ya está al nivel máximo (★3)' };
    const cost = Math.round(BUILDINGS[t].cost * UPGRADE_MULT * (l + 1));
    if (p.cash < cost) return { ok: false, msg: 'Efectivo insuficiente' };
    p.cash -= cost;
    this.level[cellIndex] = l + 1;
    return { ok: true, cell: cellIndex, type: t, level: l + 1 };
  }

  sellToBank(playerId, cellIndex) {
    const p = this.players.get(playerId);
    if (!p || this.owner[cellIndex] !== playerId) return { ok: false, msg: 'No sos dueño' };
    const payout = Math.round(this.cellValue(cellIndex) * SELL_RETURN);
    p.cash += payout;
    this.owner[cellIndex] = null; this.btype[cellIndex] = null; this.level[cellIndex] = 0; this.ownV++;
    return { ok: true, cell: cellIndex, payout };
  }

  // comercio directo entre jugadores (P2P)
  createOffer(fromId, toId, cellIndex, price) {
    const from = this.players.get(fromId), to = this.players.get(toId);
    price = Math.round(price);
    if (!from || !to || fromId === toId || this.owner[cellIndex] !== fromId || price < 1000) return { ok: false, msg: 'Oferta inválida' };
    this.offers = this.offers.filter(o => !(o.from === fromId && o.cell === cellIndex));
    const offer = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2,5)}`, from: fromId, fromName: from.name, to: toId, cell: cellIndex, price, ttl: 45 };
    this.offers.push(offer);
    return { ok: true, offer };
  }

  respondOffer(playerId, offerId, accept) {
    const idx = this.offers.findIndex(o => o.id === offerId && o.to === playerId);
    if (idx < 0) return { ok: false, msg: 'La oferta expiró' };
    const [o] = this.offers.splice(idx, 1);
    if (!accept) return { ok: true, accepted: false, offer: o };
    const buyer = this.players.get(playerId), seller = this.players.get(o.from);
    if (!buyer || !seller || this.owner[o.cell] !== o.from) return { ok: false, msg: 'La parcela ya no está disponible' };
    if (buyer.cash < o.price) return { ok: false, msg: 'No te alcanza el efectivo' };
    buyer.cash -= o.price; seller.cash += o.price;
    this.owner[o.cell] = buyer.id; this.ownV++;
    return { ok: true, accepted: true, offer: o };
  }

  // carta evento económica que afecta una provincia o a los jugadores
  triggerEvent() {
    const card = CARDS[Math.floor(Math.random() * CARDS.length)];
    const prov = Math.floor(Math.random() * PROVINCES.length);
    const pName = PROVINCES[prov].name;
    let detail = card.text.replace('{P}', pName);
    if (card.kind === 'boom') this.idx[prov] = Math.min(1.65, +(this.idx[prov] + card.delta).toFixed(3));
    else if (card.kind === 'crisis') this.idx[prov] = Math.max(0.65, +(this.idx[prov] - card.delta).toFixed(3));
    else if (card.kind === 'subsidy') {
      for (const p of this.players.values()) p.cash += card.delta;
    } else if (card.kind === 'tax') {
      for (const p of this.players.values()) {
        const properties = this.ownedBy(p.id).length;
        p.cash = Math.max(0, p.cash - properties * card.delta);
      }
    }
    this.lastEvent = { id: card.id, title: card.title, detail, kind: card.kind, province: prov, at: this.time };
    return this.lastEvent;
  }

  ownedBy(playerId) {
    const list = [];
    for (let i = 0; i < this.owner.length; i++) if (this.owner[i] === playerId) list.push(i);
    return list;
  }

  // tick de 1 segundo
  tick() {
    const events = [];
    if (this.finished) {
      if (this.endLeft > 0 && --this.endLeft === 0) { this.resetMatch(); events.push({ type: 'reset' }); }
      return events;
    }
    this.time++;
    this.roundLeft--;

    // remate activo
    if (this.active) {
      this.active.left--;
      if (this.active.left <= 0) events.push({ type: 'auction_end', ...this.finishAuction() });
    }

    // oferta P2P caducada
    this.offers = this.offers.filter(o => --o.ttl > 0);

    // oscilación suave de los índices provinciales
    for (let p = 0; p < PROVINCES.length; p++) {
      this.idxVel[p] = this.idxVel[p] * 0.85 + (Math.random() - 0.5) * 0.008 + (1.0 - this.idx[p]) * 0.015;
      this.idx[p] = Math.max(0.65, Math.min(1.65, +(this.idx[p] + this.idxVel[p]).toFixed(4)));
    }

    // acreditar rentas
    if (++this.rentAcc >= RENT_PERIOD) {
      this.rentAcc = 0;
      const payouts = {};
      for (let i = 0; i < this.owner.length; i++) {
        const o = this.owner[i]; if (!o || !this.btype[i]) continue;
        const inc = this.income(i);
        const p = this.players.get(o);
        if (p) { p.cash += inc; payouts[o] = (payouts[o] || 0) + inc; }
      }
      if (Object.keys(payouts).length) events.push({ type: 'rent', payouts });
    }

    // carta evento periódica
    if (++this.cardAcc >= CARD_PERIOD) {
      this.cardAcc = 0;
      events.push({ type: 'card', card: this.triggerEvent() });
    }

    // fin de ronda / fin de partida
    if (this.roundLeft <= 0) {
      if (this.round >= MAX_ROUNDS) {
        this.finished = true;
        this.podium = this.ranking();
        this.endLeft = 20;
        events.push({ type: 'game_over', podium: this.podium });
      } else {
        this.round++;
        this.roundLeft = ROUND_SECONDS;
        // bono de fin de ronda equivalente a 2 ciclos de renta
        for (const p of this.players.values()) p.cash += Math.round(p.income * 2);
        events.push({ type: 'round', round: this.round });
      }
    }

    this.recalcScores();
    return events;
  }

  resetMatch() {
    this.map = generateMap(Math.floor(Math.random() * 899999 + 100000));
    const N = this.map.W * this.map.H;
    this.owner = new Array(N).fill(null); this.btype = new Array(N).fill(null); this.level = new Uint8Array(N);
    this.idx = PROVINCES.map(() => 1.0); this.idxVel = PROVINCES.map(() => 0);
    this.active = null; this.queue = []; this.offers = [];
    this.time = 0; this.round = 1; this.roundLeft = ROUND_SECONDS; this.rentAcc = 0; this.cardAcc = 12;
    this.lastEvent = null; this.finished = false; this.podium = null; this.ownV++;
    for (const p of this.players.values()) Object.assign(p, { cash: START_CASH, score: START_CASH, owned: 0, built: 0, income: 0 });
  }

  recalcScores() {
    for (const p of this.players.values()) { p.owned = 0; p.built = 0; p.income = 0; p.score = p.cash; }
    for (let i = 0; i < this.owner.length; i++) {
      const o = this.owner[i]; if (!o) continue;
      const p = this.players.get(o); if (!p) continue;
      p.owned++;
      if (this.btype[i]) { p.built++; p.income += this.income(i); }
      p.score += this.cellValue(i);
    }
  }

  ranking() {
    this.recalcScores();
    return [...this.players.values()].sort((a, b) => b.score - a.score);
  }

  // estado compacto que se transmite a todos los clientes cada segundo
  snapshot() {
    const players = this.ranking().map(({ id, name, color, cash, score, owned, built, income, connected }) => {
      const a = this.albumOf(id);
      return { id, name, color, cash, score, owned, built, income, connected, provs: a.provs.size, regions: a.regions.size, routes: a.routes };
    });
    return { players, idx: this.idx.map(v => Math.round(v * 10000) / 10000), active: this.active, endLeft: this.endLeft, podium: this.podium, season: this.season(), time: this.time, dayPhase: (this.time % DAY_CYCLE) / DAY_CYCLE };
  }

  // estado completo al entrar a la sala
  fullState() {
    const cells = [];
    for (let i = 0; i < this.owner.length; i++) if (this.owner[i] || this.btype[i]) {
      cells.push([i, this.owner[i], this.btype[i], this.level[i]]);
    }
    return {
      code: this.code,
      seed: this.map.seed,
      round: this.round,
      maxRounds: MAX_ROUNDS,
      roundLeft: this.roundLeft,
      lastEvent: this.lastEvent,
      cells,
      ...this.snapshot()
    };
  }
}

module.exports = { Game, generateMap, PROVINCES, CITIES, BUILDINGS, CARDS, START_CASH, UPGRADE_MULT, SELL_RETURN, RENT_PERIOD };
