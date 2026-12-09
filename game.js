'use strict';
// ─────────────────────────────────────────────────────────────
//  Lógica autoritativa de la partida (v0.3 + día/noche + álbum)
// ─────────────────────────────────────────────────────────────
const crypto = require('crypto');
const { buildMap, PROVINCES } = require('./map');

const CFG = {
  startMoney: 300,
  passiveIncome: 1,
  maxLevel: 3,
  sellRatio: 0.7,
  shareBase: 25,
  coShares: 1000,
  coMax: 400,
  coDividend: 0.12,
  dayCycle: 720, // 12 min total: 0..480s día (8 min), 480..720s noche (4 min)
  zones: ['Rural', 'Urbana', 'Céntrica'],
  landPrice: [120, 420, 1200],
};
const AUCTION_INTERVAL = 6000;
const AUCTION_FIRST_DELAY = 3600;
const AUCTION_IDLE = 10;

const BUILDINGS = {
  campo:    { name: 'Campo',    cost: 220,  inc: 5.5,  zones: [0],    trait: '+12% por cada campo tuyo pegado (máx. +48%). +30% de renta de día.' },
  vinedo:   { name: 'Viñedo',   cost: 420,  inc: 7,    zones: [0],    regions: ['cuyo', 'noa', 'patagonia'], trait: 'Añejamiento: rinde +3% por minuto hasta ×3. Solo Cuyo, NOA o Patagonia.' },
  casa:     { name: 'Casa',     cost: 380,  inc: 9,    zones: [1, 2], trait: 'Estable: no depende del índice de la ciudad.' },
  bar:      { name: 'Bar',      cost: 680,  inc: 15,   zones: [1, 2], trait: '+15% por cada casa, edificio, oficina u hotel vecino. +30% de renta de noche.' },
  fabrica:  { name: 'Fábrica',  cost: 1200, inc: 34,   zones: [0, 1], trait: 'Rinde mucho, pero baja 15% la renta de construcciones ajenas pegadas.' },
  edificio: { name: 'Edificio', cost: 2400, inc: 58,   zones: [2],    trait: 'Solo céntrica. Valoriza la ciudad el doble al construirlo.' },
  oficinas: { name: 'Oficinas', cost: 4200, inc: 95,   zones: [2],    trait: 'Renta × índice² de la ciudad: gana mucho en auge. +30% de renta de día.' },
  hotel:    { name: 'Hotel',    cost: 3200, inc: 62,   zones: [1, 2], tourist: true, trait: 'Solo ciudades turísticas: ×3 en temporada alta, ×0,6 fuera. +30% de noche.' },
  hotel_especial: { name: 'Hotel especial', cost: 250000, inc: 1500, zones: [0, 1, 2], specialOnly: true, auctionKind: 'hotel', trait: 'Construcción premium en una locación turística ganada en subasta.' },
  ferrocarril: { name: 'Vía férrea', cost: 50000, inc: 250, zones: [0, 1, 2], specialOnly: true, auctionKind: 'rail', trait: 'Construcción en un terreno ferroviario ganado en subasta.' },
};

const NEWS = [
  { text: 'Cosecha récord en la pampa húmeda', types: ['campo'], region: 'pampa', mult: 1.45, delta: 0.08, dur: 90 },
  { text: 'Sequía golpea al campo argentino', types: ['campo'], mult: 0.55, delta: -0.07, dur: 90 },
  { text: 'Boom exportador de vinos argentinos', types: ['vinedo'], mult: 1.6, delta: 0.09, dur: 110 },
  { text: 'Finde largo: récord de ocupación hotelera', types: ['hotel', 'hotel_especial', 'bar'], tur: true, mult: 1.5, delta: 0.1, dur: 80 },
  { text: 'Créditos hipotecarios impulsan la construcción', types: ['casa', 'edificio'], mult: 1.35, delta: 0.08, dur: 100 },
  { text: 'Fiebre corporativa en los centros financieros', types: ['oficinas'], mult: 1.5, delta: 0.11, dur: 90 },
  { text: 'Suba de tarifas industriales frena fábricas', types: ['fabrica'], mult: 0.65, delta: -0.06, dur: 85 },
  { text: 'Noche porteña y gastronómica en auge', types: ['bar'], mult: 1.4, delta: 0.06, dur: 75 },
];

const COLORS = ['#ef476f', '#118ab2', '#06d6a0', '#f77f00', '#8338ec', '#e63946', '#2a9d8f', '#d62828', '#3a86ff', '#fb5607'];
const PEOPLE = new Set(['casa', 'edificio', 'oficinas', 'hotel', 'hotel_especial']);
const FILL_TO_END = 0.85;
const EXTRA_SECONDS = 600;

function makeAuctions(map, startTime = 0) {
  return map.specialLots.map((lot, index) => ({
    ...lot,
    reserve: lot.kind === 'hotel' ? 25000 : 10000,
    bid: 0,
    leader: null,
    winner: null,
    winningBid: 0,
    bidCount: 0,
    opensAt: startTime + AUCTION_FIRST_DELAY + index * AUCTION_INTERVAL,
    endsAt: null,
    status: 'upcoming',
  }));
}

class Game {
  constructor(saved) {
    this.map = buildMap();
    const N = this.map.cells.length, C = this.map.cities.length;
    this.owner = new Array(N).fill(null);
    this.btype = new Array(N).fill(null);
    this.level = new Uint8Array(N);
    this.builtAt = new Float64Array(N);
    this.idx = new Array(C).fill(1.0);
    this.idxVel = new Array(C).fill(0);
    this.history = Array.from({ length: C }, () => [1.0]);
    this.coHist = {};
    this.players = new Map();
    this.tokens = new Map();
    this.googleMap = new Map();
    this.active = [];
    this.offers = [];
    this.events = [];
    this.dirty = new Set();
    this.auctions = makeAuctions(this.map);
    this.specialByCell = new Map(this.auctions.map(auction => [auction.cell, auction]));
    this.time = 0;
    this.started = false;
    this.nextNews = 45;
    this.endLeft = null;
    this.podium = null;
    this.ownV = 0;

    if (saved) this.load(saved);
  }

  season() { return Math.floor(this.time / 180) % 2 === 0 ? 'verano' : 'invierno'; }
  isNight() { return (this.time % CFG.dayCycle) >= 480; }
  dayPhase() { return (this.time % CFG.dayCycle) / CFG.dayCycle; }

  cityF(k) { return 0.6 + 0.4 * this.map.cities[k].w; }
  landPrice(i) {
    const c = this.map.cells[i], auction = this.specialByCell.get(i);
    if (auction) return auction.winningBid || auction.bid || auction.reserve;
    return CFG.landPrice[c.zone] * (c.zone ? this.cityF(c.city) : 1) * this.idx[c.city];
  }
  buildCost(i, t) { const c = this.map.cells[i]; return BUILDINGS[t].cost * this.cityF(c.city) * this.idx[c.city]; }
  upgradeCost(i) { return this.buildCost(i, this.btype[i]) * 0.5 * (this.level[i] + 1); }
  value(i) { return this.landPrice(i) + (this.btype[i] ? this.buildCost(i, this.btype[i]) * (1 + 0.5 * this.level[i]) : 0); }
  nextBid(auction) {
    return auction.bid ? auction.bid + Math.max(1000, Math.ceil(auction.bid * 0.05 / 1000) * 1000) : auction.reserve;
  }

  neighbors(i) {
    const { W, H, cells, grid } = this.map, { c, r } = cells[i], out = [];
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      const cc = c + dc, rr = r + dr;
      if (cc < 0 || rr < 0 || cc >= W || rr >= H) continue;
      const j = grid[rr * W + cc];
      if (j >= 0) out.push(j);
    }
    return out;
  }

  squareBlock(i, o) {
    const { W, H, cells, grid } = this.map, { c, r } = cells[i];
    for (const dc of [-1, 0]) for (const dr of [-1, 0]) {
      let ok = true;
      for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const cc = c + dc + x, rr = r + dr + y;
        if (cc < 0 || rr < 0 || cc >= W || rr >= H) { ok = false; break; }
        const j = grid[rr * W + cc];
        if (j < 0 || this.owner[j] !== o) { ok = false; break; }
      }
      if (ok) return true;
    }
    return false;
  }

  albumOf(id) {
    const key = this.ownV + '|' + Math.floor(this.time);
    this._alb = this._alb || new Map();
    let a = this._alb.get(id);
    if (a && a.key === key) return a;
    const provs = new Set(), cities = new Set();
    for (let i = 0; i < this.owner.length; i++) {
      if (this.owner[i] !== id) continue;
      const c = this.map.cells[i];
      provs.add(c.province);
      if (this.btype[i]) cities.add(c.city);
    }
    const regions = [];
    for (const reg of new Set(PROVINCES.map(p => p.region))) {
      if (PROVINCES.every((p, n) => p.region !== reg || provs.has(n))) regions.push(reg);
    }
    a = { key, album: [...provs], regions, routes: cities.size };
    this._alb.set(id, a);
    return a;
  }

  cellIncome(i) {
    const t = this.btype[i], owner = this.owner[i];
    if (!t || !owner) return 0;
    const cell = this.map.cells[i], k = cell.city, idx = this.idx[k];
    let inc = BUILDINGS[t].inc * this.cityF(k) * (1 + 0.4 * this.level[i]);
    if (t !== 'casa') inc *= idx;
    if (t === 'oficinas') inc *= idx;

    const nb = this.neighbors(i);
    if (t === 'campo') {
      let n = 0; for (const j of nb) if (this.btype[j] === 'campo' && this.owner[j] === owner) n++;
      inc *= 1 + 0.12 * Math.min(4, n);
    }
    if (t === 'vinedo') inc *= Math.min(3, 1 + 0.03 * Math.max(0, this.time - this.builtAt[i]) / 60);
    if (t === 'bar') {
      let n = 0; for (const j of nb) if (PEOPLE.has(this.btype[j])) n++;
      inc *= 1 + 0.15 * n;
    }
    if (t === 'hotel') inc *= this.map.cities[k].season === this.season() ? 3 : 0.6;
    for (const j of nb) if (this.btype[j] === 'fabrica' && this.owner[j] !== owner) inc *= 0.85;

    let reg = cell.region; if (reg === 'andes') reg = cell.lat < -39 ? 'patagonia' : 'cuyo';
    const ct = this.map.cities[k];
    for (const e of this.active) {
      if ((!e.types || e.types.includes(t)) && (!e.region || e.region.split(',').includes(reg)) && (!e.tur || ct.tur || t === 'hotel_especial') && (!e.ids || e.ids.includes(ct.id))) inc *= e.mult;
    }

    // Bonus día / noche
    const night = this.isNight();
    if (!night && (t === 'oficinas' || t === 'campo')) inc *= 1.3;
    if (night && (t === 'bar' || t === 'hotel' || t === 'hotel_especial')) inc *= 1.3;

    // Bonus manzana 2x2, rutas comerciales y álbum de provincias
    if (this.squareBlock(i, owner)) inc *= 1.5;
    const a = this.albumOf(owner);
    inc *= 1 + (a.routes >= 3 ? 0.3 : a.routes === 2 ? 0.15 : 0);
    if (a.regions.includes(PROVINCES[cell.province].region)) inc *= 1.05;

    return inc;
  }

  bumpCity(k, delta) {
    this.idx[k] = Math.max(0.4, Math.min(2.5, +(this.idx[k] + delta).toFixed(4)));
  }

  // ── Jugadores y sesión ──
  makePlayer(name, googleSub = null, googleEmail = null) {
    const id = 'p_' + crypto.randomBytes(4).toString('hex');
    const token = crypto.randomBytes(16).toString('hex');
    const color = COLORS[this.players.size % COLORS.length];
    const pl = {
      id, token, googleSub, googleEmail, name: (name || 'Inmobiliaria').slice(0, 18), color,
      money: CFG.startMoney, shares: {}, stocks: {}, stockMult: 1, online: true,
      parcels: 0, income: 0, worth: CFG.startMoney, price: 10, float: 0,
    };
    this.players.set(id, pl);
    this.tokens.set(token, id);
    if (googleSub) this.googleMap.set(googleSub, id);
    this.coHist[id] = [pl.price];
    return pl;
  }

  resume(token) { const id = this.tokens.get(token); return id ? this.players.get(id) : null; }
  joinGoogle(sub, name, email) {
    const ex = this.googleMap.get(sub);
    if (ex && this.players.has(ex)) {
      const player = this.players.get(ex);
      if (email) player.googleEmail = email;
      return player;
    }
    return this.makePlayer(name, sub, email);
  }
  joinGuest(name) { return this.makePlayer(name || 'Inmobiliaria #' + (this.players.size + 1)); }
  leave(id) { const p = this.players.get(id); if (p) p.online = false; }

  start(pl) {
    if (!pl.isAdmin) return 'No tenés permiso para iniciar la partida';
    if (this.started) return 'La partida ya comenzó';
    this.started = true;
    return null;
  }

  // ── Acciones ──
  buy(pl, i) {
    const c = this.map.cells[i];
    if (!c) return 'Parcela inválida';
    if (this.specialByCell.has(i)) return 'Esta locación se adjudica por subasta';
    if (this.owner[i]) return 'Ya tiene dueño';
    const cost = this.landPrice(i);
    if (pl.money < cost) return 'No te alcanza la plata';
    pl.money -= cost;
    this.owner[i] = pl.id;
    this.ownV++;
    this.bumpCity(c.city, 0.008 / Math.max(1, this.map.cities[c.city].w));
    this.dirty.add(i);
    return null;
  }

  sell(pl, i) {
    if (this.owner[i] !== pl.id) return 'No es tuya';
    if (this.specialByCell.has(i)) return 'Las locaciones especiales no se venden al banco';
    const payout = this.value(i) * CFG.sellRatio;
    pl.money += payout;
    this.owner[i] = null; this.btype[i] = null; this.level[i] = 0; this.builtAt[i] = 0;
    this.ownV++;
    this.bumpCity(this.map.cells[i].city, -0.006);
    this.dirty.add(i);
    return null;
  }

  build(pl, i, t) {
    const B = BUILDINGS[t], c = this.map.cells[i];
    if (!c || !B) return 'Construcción inválida';
    if (this.owner[i] !== pl.id) return 'No es tuya';
    if (this.btype[i]) return 'Ya hay algo construido';
    const auction = this.specialByCell.get(i);
    if (B.specialOnly && (!auction || auction.kind !== B.auctionKind || auction.status !== 'closed')) return 'Solo se construye en el terreno correspondiente ganado en subasta';
    if (auction && (!B.specialOnly || auction.kind !== B.auctionKind || auction.status !== 'closed')) return 'En esta locación solo se permite su construcción especial';
    let reg = c.region; if (reg === 'andes') reg = c.lat < -39 ? 'patagonia' : 'cuyo';
    if (!B.zones.includes(c.zone)) return 'No se puede construir en esta zona';
    if (B.regions && !B.regions.includes(reg)) return 'Solo en Cuyo, NOA o Patagonia';
    if (B.tourist && !B.specialOnly && !this.map.cities[c.city].tur) return 'Solo en ciudades turísticas';
    const cost = this.buildCost(i, t);
    if (pl.money < cost) return 'No te alcanza la plata';
    pl.money -= cost;
    this.btype[i] = t; this.level[i] = 0; this.builtAt[i] = this.time;
    this.ownV++;
    this.bumpCity(c.city, (t === 'edificio' ? 0.024 : t === 'fabrica' ? -0.008 : 0.012) / Math.max(1, this.map.cities[c.city].w));
    this.dirty.add(i);
    return null;
  }

  bid(pl, id) {
    const auction = this.auctions.find(item => item.id === id);
    if (!auction || auction.status !== 'open') return 'La subasta no está abierta';
    const amount = this.nextBid(auction);
    if (pl.money < amount) return 'No te alcanza la plata para esa puja';
    const previous = this.players.get(auction.leader);
    if (previous) previous.money += auction.bid;
    pl.money -= amount;
    auction.bid = amount;
    auction.leader = pl.id;
    auction.bidCount = (auction.bidCount || 0) + 1;
    auction.endsAt = this.time + AUCTION_IDLE;
    return null;
  }

  reconcileAuctionCells() {
    const reserved = new Set();
    for (const auction of this.auctions) {
      const currentCell = this.map.cells[auction.cell];
      const occupied = !currentCell || reserved.has(auction.cell) || (this.owner[auction.cell] && auction.status !== 'closed');
      if (occupied) {
        let replacement = -1, bestDistance = Infinity;
        for (const urbanOnly of [auction.kind === 'rail', false]) {
          for (let i = 0; i < this.map.cells.length; i++) {
            const cell = this.map.cells[i];
            if (reserved.has(i) || this.owner[i] || (urbanOnly && !cell.zone)) continue;
            const dx = (cell.lon - auction.lon) * Math.cos(auction.lat * Math.PI / 180);
            const distance = (cell.lat - auction.lat) ** 2 + dx ** 2;
            if (distance < bestDistance) { replacement = i; bestDistance = distance; }
          }
          if (replacement >= 0) break;
        }
        if (replacement < 0) throw new Error(`No hay una parcela libre para la subasta ${auction.id}`);
        auction.cell = replacement;
      }
      reserved.add(auction.cell);
    }
  }

  upgrade(pl, i) {
    if (this.owner[i] !== pl.id || !this.btype[i]) return 'No hay edificio tuyo acá';
    if (this.level[i] >= CFG.maxLevel) return 'Nivel máximo alcanzado';
    const cost = this.upgradeCost(i);
    if (pl.money < cost) return 'No te alcanza la plata';
    pl.money -= cost;
    this.level[i]++;
    this.dirty.add(i);
    return null;
  }

  demolish(pl, i) {
    if (this.owner[i] !== pl.id || !this.btype[i]) return 'Nada que demoler';
    this.btype[i] = null; this.level[i] = 0; this.builtAt[i] = 0;
    this.ownV++;
    this.dirty.add(i);
    return null;
  }

  fund(pl, k, qty) {
    qty = Math.trunc(Number(qty));
    if (!this.map.cities[k] || !qty) return 'Operación inválida';
    const p = CFG.shareBase * this.idx[k];
    if (qty > 0) {
      const cost = p * qty;
      if (pl.money < cost) return 'No te alcanza la plata';
      pl.money -= cost;
      pl.shares[k] = (pl.shares[k] || 0) + qty;
      this.bumpCity(k, 0.0018 * qty / Math.max(1, this.map.cities[k].w));
    } else {
      const sell = -qty, have = pl.shares[k] || 0;
      if (have < sell) return 'No tenés tantas acciones';
      pl.shares[k] = have - sell;
      if (!pl.shares[k]) delete pl.shares[k];
      pl.money += p * sell * 0.98;
      this.bumpCity(k, -0.0018 * sell / Math.max(1, this.map.cities[k].w));
    }
    return null;
  }

  trade(pl, coId, qty) {
    qty = Math.trunc(Number(qty));
    const co = this.players.get(coId);
    if (!co || co.id === pl.id || !qty) return 'Operación inválida';
    const have = pl.stocks[coId] || 0;
    if (qty > 0) {
      if (have + qty > CFG.coMax) return `Máximo ${CFG.coMax} acciones por inmobiliaria`;
      if (co.float + qty > CFG.coShares - 100) return 'No quedan acciones disponibles';
      const cost = co.price * qty;
      if (pl.money < cost) return 'No te alcanza la plata';
      pl.money -= cost;
      pl.stocks[coId] = have + qty;
      co.stockMult = Math.min(2.4, co.stockMult * (1 + 0.0012 * qty));
    } else {
      const sell = -qty;
      if (have < sell) return 'No tenés tantas acciones';
      pl.stocks[coId] = have - sell;
      if (!pl.stocks[coId]) delete pl.stocks[coId];
      pl.money += co.price * sell * 0.98;
      co.stockMult = Math.max(0.45, co.stockMult * (1 - 0.0012 * sell));
    }
    this.recalc();
    return null;
  }

  rename(pl, name) {
    const n = String(name || '').trim().slice(0, 18);
    if (!n) return 'Nombre inválido';
    pl.name = n;
    return null;
  }

  offer(pl, { kind, cell, to, price }) {
    price = Math.round(Number(price));
    const target = this.players.get(to);
    if (!target || target.id === pl.id || !this.map.cells[cell] || price < 1) return 'Oferta inválida';
    if (kind === 'sell' && this.owner[cell] !== pl.id) return 'No sos dueño de esa parcela';
    if (kind === 'buy' && this.owner[cell] !== target.id) return 'Esa parcela ya cambió de dueño';
    const id = crypto.randomBytes(4).toString('hex');
    const off = { id, kind, cell, from: pl.id, to: target.id, price, ttl: 60 };
    this.offers.push(off);
    const c = this.map.cells[cell], ct = this.map.cities[c.city].name;
    const label = this.btype[cell] ? `${BUILDINGS[this.btype[cell]].name} en ${ct}` : `parcela en ${ct}`;
    this.events.push({ t: 'offer', to: target.id, fromName: pl.name, label, offer: off });
    return null;
  }

  reply(pl, offerId, accept) {
    const idx = this.offers.findIndex(o => o.id === offerId && o.to === pl.id);
    if (idx < 0) return 'La oferta ya venció';
    const [o] = this.offers.splice(idx, 1);
    const other = this.players.get(o.from);
    if (!accept || !other) return null;
    const seller = o.kind === 'sell' ? other : pl;
    const buyer = o.kind === 'sell' ? pl : other;
    if (this.owner[o.cell] !== seller.id) return 'La parcela ya no está disponible';
    if (buyer.money < o.price) return 'No alcanza la plata para completar';
    buyer.money -= o.price; seller.money += o.price;
    this.owner[o.cell] = buyer.id;
    this.ownV++;
    this.dirty.add(o.cell);
    this.events.push({ t: 'toast', to: other.id, text: `${pl.name} aceptó tu oferta por $${o.price.toLocaleString('es-AR')}` });
    return null;
  }

  // ── Simulación por segundo ──
  tick() {
    if (!this.started || this.podium) return;
    this.time++;

    // Vencimiento de noticias y ofertas
    this.active = this.active.filter(e => --e.left > 0);
    this.offers = this.offers.filter(o => --o.ttl > 0);
    for (const auction of this.auctions) {
      if (auction.status === 'upcoming' && this.time >= auction.opensAt) {
        auction.status = 'open';
      }
      if (auction.status === 'open' && auction.endsAt !== null && this.time >= auction.endsAt) {
        const winner = this.players.get(auction.leader);
        if (!winner) continue;
        auction.status = 'closed';
        auction.winner = winner.id;
        auction.winningBid = auction.bid;
        this.owner[auction.cell] = winner.id;
        this.ownV++;
        this.dirty.add(auction.cell);
        this.events.push({ t: 'toast', text: `${winner.name} ganó ${auction.name} por $${auction.winningBid.toLocaleString('es-AR')}` });
      }
    }

    // Oscilación de índices por ciudad
    for (let k = 0; k < this.idx.length; k++) {
      this.idxVel[k] = this.idxVel[k] * 0.88 + (Math.random() - 0.5) * 0.005 + (1.0 - this.idx[k]) * 0.008;
      this.bumpCity(k, this.idxVel[k]);
      if (this.time % 2 === 0) {
        this.history[k].push(this.idx[k]);
        if (this.history[k].length > 600) this.history[k].shift();
      }
    }

    // Noticias económicas
    if (--this.nextNews <= 0) {
      this.nextNews = 55 + Math.floor(Math.random() * 45);
      const n = NEWS[Math.floor(Math.random() * NEWS.length)];
      this.active.push({ ...n, left: n.dur });
      for (let k = 0; k < this.map.cities.length; k++) {
        const ct = this.map.cities[k];
        if (n.tur && !ct.tur) continue;
        this.bumpCity(k, n.delta * (0.6 + Math.random() * 0.8));
      }
      this.events.push({ t: 'news', text: n.text, pct: Math.round(n.delta * 100), up: n.delta > 0 });
    }

    // Ingreso pasivo y rentas
    for (const p of this.players.values()) {
      p.income = p.online ? CFG.passiveIncome : 0;
      if (p.online) p.money += CFG.passiveIncome;
    }
    for (let i = 0; i < this.owner.length; i++) {
      const o = this.owner[i]; if (!o || !this.btype[i]) continue;
      const p = this.players.get(o); if (!p) continue;
      const inc = this.cellIncome(i);
      p.money += inc;
      p.income += inc;
    }

    // Dividendos de acciones de inmobiliarias
    for (const holder of this.players.values()) {
      for (const [coId, qty] of Object.entries(holder.stocks)) {
        const co = this.players.get(coId); if (!co) continue;
        const net = Math.max(0, co.income - (co.online ? CFG.passiveIncome : 0));
        holder.money += net * CFG.coDividend * (qty / CFG.coShares);
      }
    }

    this.recalc();

    if (this.time % 2 === 0) {
      for (const p of this.players.values()) {
        const h = this.coHist[p.id] || (this.coHist[p.id] = []);
        h.push(p.price);
        if (h.length > 300) h.shift();
      }
    }

    // Fin de partida cuando se llena el mapa
    const ownedCount = this.owner.filter(Boolean).length;
    if (this.endLeft === null && ownedCount >= this.owner.length * FILL_TO_END) this.endLeft = EXTRA_SECONDS;
    if (this.endLeft !== null && --this.endLeft <= 0) {
      this.podium = [...this.players.values()].sort((a, b) => b.worth - a.worth).slice(0, 3).map(p => ({ name: p.name, worth: p.worth }));
    }
  }

  recalc() {
    for (const p of this.players.values()) { p.parcels = 0; p.worth = p.money; p.float = 0; }
    for (const auction of this.auctions) {
      if (auction.status === 'open' && auction.leader) {
        const leader = this.players.get(auction.leader);
        if (leader) leader.worth += auction.bid;
      }
    }
    for (let i = 0; i < this.owner.length; i++) {
      const o = this.owner[i]; if (!o) continue;
      const p = this.players.get(o); if (!p) continue;
      p.parcels++;
      p.worth += this.value(i);
    }
    for (const p of this.players.values()) {
      for (const [k, qty] of Object.entries(p.shares)) p.worth += qty * CFG.shareBase * this.idx[+k];
      for (const [coId, qty] of Object.entries(p.stocks)) {
        const co = this.players.get(coId);
        if (co) { p.worth += qty * co.price; co.float += qty; }
      }
    }
    for (const p of this.players.values()) {
      p.stockMult = 1 + (p.stockMult - 1) * 0.998;
      const base = Math.max(5, (p.worth + p.income * 45) / CFG.coShares);
      p.price = +(base * p.stockMult).toFixed(2);
    }
  }

  takeChanges() {
    const out = [];
    for (const i of this.dirty) out.push([i, this.owner[i], this.btype[i], this.level[i], this.builtAt[i]]);
    this.dirty.clear();
    return out;
  }

  snapshot() {
    this.recalc();
    const players = [...this.players.values()].map(p => {
      const a = this.albumOf(p.id);
      return {
        id: p.id, name: p.name, color: p.color, money: p.money, income: p.income, worth: p.worth,
        parcels: p.parcels, online: p.online, shares: p.shares, stocks: p.stocks,
        price: p.price, float: p.float, album: a.album, regions: a.regions, routes: a.routes,
      };
    });
    return {
      players,
      idx: this.idx,
      active: this.active,
      auctions: this.auctions,
      season: this.season(),
      time: this.time,
      dayPhase: this.dayPhase(),
      endLeft: this.endLeft,
      podium: this.podium,
      started: this.started,
    };
  }

  initFor(pl) {
    const owned = [];
    for (let i = 0; i < this.owner.length; i++) if (this.owner[i] || this.btype[i]) owned.push([i, this.owner[i], this.btype[i], this.level[i], this.builtAt[i]]);
    const { W, H, cells, cities } = this.map;
    const mapPack = {
      W, H,
      c: cells.map(x => x.c), r: cells.map(x => x.r), h: cells.map(x => x.h),
      lat: cells.map(x => x.lat), zone: cells.map(x => x.zone),
      city: cells.map(x => x.city), region: cells.map(x => x.region),
      province: cells.map(x => x.province), provinces: PROVINCES,
    };
    return {
      t: 'init', you: pl.id, token: pl.token, isAdmin: !!pl.isAdmin,
      map: mapPack, cities, buildings: BUILDINGS, cfg: CFG,
      history: this.history, coHist: this.coHist, owned,
      ...this.snapshot(),
    };
  }

  save() {
    const owned = [];
    for (let i = 0; i < this.owner.length; i++) if (this.owner[i]) owned.push([i, this.owner[i], this.btype[i], this.level[i], this.builtAt[i]]);
    const players = [...this.players.values()].map(({ online, ...rest }) => rest);
    return { time: this.time, started: this.started, idx: this.idx, players, owned, auctions: this.auctions };
  }

  load(s) {
    if (!s) return;
    this.time = s.time || 0;
    this.started = s.started === undefined ? false : !!s.started;
    if (Array.isArray(s.idx) && s.idx.length === this.idx.length) this.idx = s.idx;
    for (const p of (s.players || [])) {
      p.online = false; p.stocks = p.stocks || {}; p.shares = p.shares || {}; p.stockMult = p.stockMult || 1;
      this.players.set(p.id, p);
      this.tokens.set(p.token, p.id);
      if (p.googleSub) this.googleMap.set(p.googleSub, p.id);
      this.coHist[p.id] = [p.price || 10];
    }
    for (const [i, o, b, l, ba] of (s.owned || [])) {
      if (i < this.owner.length && this.players.has(o)) {
        this.owner[i] = o; this.btype[i] = b || null; this.level[i] = l || 0; this.builtAt[i] = ba || 0;
      }
    }
    if (Array.isArray(s.auctions) && s.auctions.length === this.auctions.length) {
      this.auctions = this.auctions.map((auction, i) => ({ ...auction, ...s.auctions[i] }));
      if (s.started === undefined) this.auctions.forEach((auction, i) => {
        if (auction.status === 'upcoming') auction.opensAt = Math.max(auction.opensAt, AUCTION_FIRST_DELAY + i * AUCTION_INTERVAL);
      });
    } else {
      this.auctions = makeAuctions(this.map);
    }
    this.reconcileAuctionCells();
    this.specialByCell = new Map(this.auctions.map(auction => [auction.cell, auction]));
    this.ownV++;
    this.recalc();
  }

  reset(pl) {
    if (!pl || !pl.isAdmin) return 'Solo el administrador puede iniciar una partida nueva';
    const N = this.map.cells.length, C = this.map.cities.length;
    this.owner = new Array(N).fill(null); this.btype = new Array(N).fill(null);
    this.level = new Uint8Array(N); this.builtAt = new Float64Array(N);
    this.idx = new Array(C).fill(1.0); this.idxVel = new Array(C).fill(0);
    this.history = Array.from({ length: C }, () => [1.0]);
    this.active = []; this.offers = []; this.dirty.clear();
    this.auctions = makeAuctions(this.map);
    this.specialByCell = new Map(this.auctions.map(auction => [auction.cell, auction]));
    this.time = 0; this.started = false; this.endLeft = null; this.podium = null; this.ownV++;
    for (const p of this.players.values()) {
      Object.assign(p, { money: CFG.startMoney, shares: {}, stocks: {}, stockMult: 1, parcels: 0, income: 0, worth: CFG.startMoney, price: 10, float: 0 });
      this.coHist[p.id] = [10];
    }
    return null;
  }
}

module.exports = { Game };
