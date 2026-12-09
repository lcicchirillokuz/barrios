// ─────────────────────────────────────────────────────────────
//  Cliente: conexión online + interfaz (v0.3 + día/noche + álbum)
// ─────────────────────────────────────────────────────────────
import { World } from './world.js';

console.info('[client] init-diagnostic=1');
const $ = s => document.querySelector(s);
const fmt = n => '$' + Math.floor(n).toLocaleString('es-AR');
const fmt2 = n => '$' + n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const AUCTION_FIRST_DELAY = 3600;
const AUCTION_INTERVAL = 6000;
const ICON = { campo: '🌾', vinedo: '🍇', casa: '🏠', bar: '🍺', fabrica: '🏭', edificio: '🏢', oficinas: '🏙️', hotel: '🏨', hotel_especial: '🏨', ferrocarril: '🚂' };
const REGION = { pampa: 'Región pampeana', nea: 'Litoral / NEA', noa: 'Noroeste', cuyo: 'Cuyo', patagonia: 'Patagonia', andes: 'Cordillera' };
const PEOPLE = new Set(['casa', 'edificio', 'oficinas', 'hotel', 'hotel_especial']);

const S = {
  ws: null, you: null, token: localStorage.getItem('barrios_token'), name: localStorage.getItem('barrios_name') || '', joined: false, ready: false, started: false, isAdmin: false, adminConfigured: false,
  map: null, cities: [], B: {}, cfg: {}, owner: [], btype: [], level: [], builtAt: [], grid: null,
  players: new Map(), idx: [], history: [], active: [], auctions: [], season: 'verano', time: 0, dayPhase: 0,
  sel: null, selCity: null, pendingOffer: null,
  view: null, selCo: null, tab: 'cities', coHist: {}, googleId: null, credential: null,
};

const world = new World($('#scene'));
window.__world = world; window.__S = S;
world.onSelect = i => { S.sel = i; S.selCity = null; S.view = null; S.selCo = null; world.select(i); lastKey = ''; renderDetail(); };

// ── red ──
function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  S.ws = new WebSocket(`${proto}://${location.host}`);
  S.ws.onopen = () => { $('#connDot').classList.add('on'); if (S.joined) join(); };
  S.ws.onclose = () => { $('#connDot').classList.remove('on'); setTimeout(connect, 1500); };
  S.ws.onmessage = e => handle(JSON.parse(e.data));
}
const send = m => S.ws?.readyState === 1 && S.ws.send(JSON.stringify(m));
const join = () => send({ t: 'join', token: S.token, credential: S.credential, name: S.name });
setInterval(() => send({ t: 'ping' }), 25000);
setInterval(() => { if (S.joined) fetch('/health').catch(() => {}); }, 240000);

function handle(m) {
  switch (m.t) {
    case 'init':
      console.info('[init-received]', JSON.stringify({
        diagnosticId: m.diagnosticId || null,
        adminConfigured: m.adminConfigured === true,
        adminConfiguredFieldPresent: Object.prototype.hasOwnProperty.call(m, 'adminConfigured'),
        fresh: !!m.fresh,
      }));
      if (m.fresh) return location.reload();
      return init(m);
    case 'cells': for (const c of m.cells) applyCell(c, true); drawMinimap(); lastKey = ''; renderDetail(); break;
    case 'state': applyState(m); break;
    case 'news': showNews(m); break;
    case 'toast': toast(m.text); break;
    case 'error': toast(m.text, true); break;
    case 'offer': showOffer(m); break;
    case 'auth': authFailed(m.text); break;
  }
}

function init(m) {
  S.you = m.you; S.token = m.token; S.credential = null; S.isAdmin = !!m.isAdmin; S.adminConfigured = !!m.adminConfigured; localStorage.setItem('barrios_token', m.token);
  if (!S.ready) {
    S.map = m.map; S.provinces = m.map.provinces; S.cities = m.cities; S.B = m.buildings; S.cfg = m.cfg; S.history = m.history; S.coHist = m.coHist || {};
    const N = m.map.c.length;
    S.owner = new Array(N).fill(null); S.btype = new Array(N).fill(null); S.level = new Array(N).fill(0); S.builtAt = new Array(N).fill(0);
    S.grid = new Int32Array(m.map.W * m.map.H).fill(-1);
    for (let i = 0; i < N; i++) S.grid[m.map.r[i] * m.map.W + m.map.c[i]] = i;
    applyState(m);
    world.build(m.map, m.cities, m.buildings, m.auctions);
    for (const c of m.owned) applyCell(c, false);
    setupMinimap(); S.ready = true;
  } else applyState(m);
  $('#join').classList.add('hidden'); $('#hud').classList.remove('hidden');
}

function applyCell([i, owner, type, level, builtAt], live) {
  S.owner[i] = owner; S.btype[i] = type; S.level[i] = level; S.builtAt[i] = builtAt || 0;
  world.updateCell(i, owner, type, level, live && owner === S.you, live);
}

let lastColors = '';
function applyState(m) {
  const previousAuctions = S.auctions;
  S.players = new Map(m.players.map(p => [p.id, p]));
  S.idx = m.idx; S.active = m.active; S.auctions = m.auctions || []; S.started = !!m.started; showEnd(m); showStartState();
  if (S.ready) for (const auction of S.auctions) {
    const previous = previousAuctions.find(item => item.id === auction.id);
    if (previous?.status === 'upcoming' && auction.status === 'open') showAuctionNotice(auction);
  }
  S.season = m.season; S.time = m.time;
  if (typeof m.dayPhase === 'number') { S.dayPhase = m.dayPhase; world.setDayPhase(m.dayPhase); }
  if (S.history.length) m.idx.forEach((v, k) => { const h = S.history[k]; h.push(v); if (h.length > 600) h.shift(); });
  if (S.ready && m.time % 2 === 0) for (const p of m.players) { const h = S.coHist[p.id] || (S.coHist[p.id] = []); h.push(p.price); if (h.length > 300) h.shift(); }
  const colors = Object.fromEntries(m.players.map(p => [p.id, p.color])), ck = JSON.stringify(colors);
  world.setPlayerColors(colors); if (ck !== lastColors && S.ready) { lastColors = ck; world.recolorAll(); }
  const me = S.players.get(S.you);
  if (me) { $('#money').textContent = fmt(me.money); $('#income').textContent = `+${fmt2(me.income)}/s`; $('#youName').textContent = me.name; }
  const night = (S.dayPhase || 0) >= (480 / 720);
  $('#season').textContent = `${night ? '🌙 Noche' : '🌤️ Día'} · ${S.season === 'verano' ? '☀️ Verano' : '❄️ Invierno'}`;
  if (S.ready) { renderPlayers(); renderTicker(); renderDetail(); if (m.time % 5 === 0) drawMinimap(); }
}

function showEnd({ endLeft, podium }) {
  let el = $('#end');
  if (!el) { el = document.createElement('div'); el.id = 'end'; document.body.appendChild(el); }
  if (podium) {
    if (el.className === 'overlay') return;
    el.className = 'overlay'; el.style.cssText = 'z-index:50';
    el.innerHTML = `<div class="card offer-card"><h3>Fin de la partida</h3>${podium.map((p, n) => `<p>${['🥇', '🥈', '🥉'][n]} ${esc(p.name)} · <b>${fmt(p.worth)}</b></p>`).join('')}<button class="btn primary big">Partida nueva</button></div>`;
    el.querySelector('button').onclick = () => send({ t: 'reset' });
  } else if (endLeft != null) {
    el.className = 'card'; el.style.cssText = 'position:fixed;top:70px;left:50%;transform:translateX(-50%);padding:8px 14px;font-weight:700;z-index:20';
    el.textContent = `⏳ Termina en ${Math.floor(endLeft / 60)}:${String(endLeft % 60).padStart(2, '0')}`;
  } else el.className = 'hidden';
}
function showStartState() {
  const overlay = $('#startOverlay');
  if (!overlay || S.started) { overlay?.classList.add('hidden'); return; }
  overlay.classList.remove('hidden');
  $('#startTitle').textContent = 'La partida todavía no comenzó';
  $('#startText').textContent = S.isAdmin
    ? 'Cuando estés listo, iniciá la partida. El reloj y la primera subasta empezarán a avanzar.'
    : S.adminConfigured
      ? 'Esperando a que el administrador inicie la partida.'
      : 'Falta configurar ADMIN_EMAIL en el servidor; contactá al administrador del juego.';
  $('#startBtn').classList.toggle('hidden', !S.isAdmin);
}
function showAuctionNotice(auction) {
  const notice = $('#auctionNotice');
  if (!notice) return;
  $('#auctionNoticeName').textContent = auction.name;
  notice.classList.remove('hidden');
  $('#auctionJoinBtn').onclick = () => {
    notice.classList.add('hidden');
    S.view = 'auctions'; S.selCo = null; S.sel = S.selCity = null; world.select(null);
    world.jumpTo(S.map.c[auction.cell] - S.map.W / 2 + 0.5, S.map.r[auction.cell] - S.map.H / 2 + 0.5);
    lastKey = ''; renderDetail();
  };
}
function hideAuctionNotice() { $('#auctionNotice')?.classList.add('hidden'); }

// ── fórmulas espejo del servidor (para mostrar) ──
const isNight = () => (S.dayPhase || 0) >= (480 / 720);
const cityF = k => 0.6 + 0.4 * S.cities[k].w;
const landPrice = i => {
  const auction = S.auctions.find(item => item.cell === i);
  if (auction) return auction.winningBid || auction.bid || auction.reserve;
  const z = S.map.zone[i], k = S.map.city[i]; return S.cfg.landPrice[z] * (z ? cityF(k) : 1) * S.idx[k];
};
const buildCost = (i, t) => { const k = S.map.city[i]; return S.B[t].cost * cityF(k) * S.idx[k]; };
const upgradeCost = i => buildCost(i, S.btype[i]) * 0.5 * (S.level[i] + 1);
const value = i => landPrice(i) + (S.btype[i] ? buildCost(i, S.btype[i]) * (1 + 0.5 * S.level[i]) : 0);
function neighbors(i) {
  const { W, H, c, r } = S.map, out = [];
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
    if (!dr && !dc) continue; const cc = c[i] + dc, rr = r[i] + dr;
    if (cc < 0 || rr < 0 || cc >= W || rr >= H) continue; const j = S.grid[rr * W + cc]; if (j >= 0) out.push(j);
  }
  return out;
}
function squareBlock(i, o) {
  const { W, H, c, r } = S.map;
  for (const dc of [-1, 0]) for (const dr of [-1, 0]) {
    let ok = true;
    for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const cc = c[i] + dc + x, rr = r[i] + dr + y;
      if (cc < 0 || rr < 0 || cc >= W || rr >= H) { ok = false; break; }
      const j = S.grid[rr * W + cc];
      if (j == null || j < 0 || S.owner[j] !== o) { ok = false; break; }
    }
    if (ok) return true;
  }
  return false;
}
function income(i, t = S.btype[i], level = S.level[i], owner = S.owner[i]) {
  if (!t) return 0;
  const k = S.map.city[i], idx = S.idx[k];
  let inc = S.B[t].inc * cityF(k) * (1 + 0.4 * level);
  if (t !== 'casa') inc *= idx; if (t === 'oficinas') inc *= idx;
  const nb = neighbors(i);
  if (t === 'campo') { let n = 0; for (const j of nb) if (S.btype[j] === 'campo' && S.owner[j] === owner) n++; inc *= 1 + 0.12 * Math.min(4, n); }
  if (t === 'vinedo') inc *= Math.min(3, 1 + 0.03 * Math.max(0, S.time - (S.btype[i] ? S.builtAt[i] : S.time)) / 60);
  if (t === 'bar') { let n = 0; for (const j of nb) if (PEOPLE.has(S.btype[j])) n++; inc *= 1 + 0.15 * n; }
  if (t === 'hotel') inc *= S.cities[k].season === S.season ? 3 : 0.6;
  for (const j of nb) if (S.btype[j] === 'fabrica' && S.owner[j] !== owner) inc *= 0.85;
  let reg = S.map.region[i]; if (reg === 'andes') reg = S.map.lat[i] < -39 ? 'patagonia' : 'cuyo';
  const ct = S.cities[k];
  for (const e of S.active) if ((!e.types || e.types.includes(t)) && (!e.region || e.region.split(',').includes(reg)) && (!e.tur || ct.tur || t === 'hotel_especial') && (!e.ids || e.ids.includes(ct.id))) inc *= e.mult;
  const night = isNight();
  if (!night && (t === 'oficinas' || t === 'campo')) inc *= 1.3;
  if (night && (t === 'bar' || t === 'hotel' || t === 'hotel_especial')) inc *= 1.3;
  if (squareBlock(i, owner)) inc *= 1.5;
  const a = S.players.get(owner) || {};
  inc *= 1 + ((a.routes || 0) >= 3 ? 0.3 : a.routes === 2 ? 0.15 : 0);
  if ((a.regions || []).includes(S.provinces[S.map.province[i]].region)) inc *= 1.05;
  return inc;
}
function canBuild(i, t) {
  const B = S.B[t], z = S.map.zone[i], city = S.cities[S.map.city[i]];
  const auction = S.auctions.find(item => item.cell === i);
  if (B.specialOnly && (!auction || auction.kind !== B.auctionKind || auction.status !== 'closed')) return 'Solo en el terreno correspondiente ganado en subasta';
  if (auction && (!B.specialOnly || auction.kind !== B.auctionKind)) return 'Solo se permite la construcción especial de esta locación';
  let reg = S.map.region[i]; if (reg === 'andes') reg = S.map.lat[i] < -39 ? 'patagonia' : 'cuyo';
  if (!B.zones.includes(z)) return 'Solo zona ' + B.zones.map(x => S.cfg.zones[x].toLowerCase()).join(' o ');
  if (B.regions && !B.regions.includes(reg)) return 'Solo Cuyo, NOA o Patagonia';
  if (B.tourist && !city.tur) return 'Solo ciudades turísticas';
  return null;
}
const change = k => { const h = S.history[k]; if (!h || h.length < 2) return 0; const a = h[Math.max(0, h.length - 600)]; return (h[h.length - 1] - a) / a; };
const where = i => { const z = S.map.zone[i], n = S.cities[S.map.city[i]].name; return z === 2 ? `Centro de ${n}` : z === 1 ? n : `Campo · cerca de ${n}`; };

// ── paneles ──
function renderPlayers() {
  const list = [...S.players.values()].sort((a, b) => b.worth - a.worth);
  $('#playerList').innerHTML = list.map(p => `
    <li class="${p.id === S.you ? 'me' : ''} ${p.online ? '' : 'off'}">
      <span class="pawn" style="background:${p.color}"></span>
      <span>${esc(p.name)} <small>${p.parcels} parc.</small></span><span class="worth">${fmt(p.worth)}</span>
    </li>`).join('');
}

const coChange = id => { const h = S.coHist[id]; if (!h || h.length < 2) return 0; const a = h[Math.max(0, h.length - 300)]; return (h[h.length - 1] - a) / a; };
function renderTicker() {
  const el = $('#ticker');
  const coKey = [...S.players.keys()].join();
  if (el.dataset.co !== coKey) { el.innerHTML = ''; el.dataset.co = coKey; }
  if (!el.children.length) {
    for (const p of S.players.values()) {
      const d = document.createElement('div'); d.className = 'tick co'; d.dataset.co = p.id;
      d.innerHTML = `<span class="sw" style="background:${p.color}"></span>${esc(p.name)}<span class="chg"></span>`;
      d.onclick = () => openCo(p.id); el.appendChild(d);
    }
    const order = S.cities.map((c, k) => k).sort((a, b) => S.cities[b].w - S.cities[a].w);
    el.insertAdjacentHTML('beforeend', order.map(k => `<div class="tick" data-k="${k}">${S.cities[k].tur ? '<span class="sw tur"></span>' : '<span class="sw"></span>'}${esc(S.cities[k].name)}<span class="chg"></span></div>`).join(''));
    el.querySelectorAll('.tick[data-k]').forEach(t => t.onclick = () => openCity(+t.dataset.k));
  }
  for (const t of el.children) {
    if (t.dataset.co) {
      const p = S.players.get(t.dataset.co), c = coChange(t.dataset.co), s = t.querySelector('.chg'); if (!p) continue;
      s.textContent = `${fmt2(p.price)} ${c >= 0 ? '▲' : '▼'}${(Math.abs(c) * 100).toFixed(1)}%`; s.className = 'chg ' + (c >= 0 ? 'up' : 'down');
      t.classList.toggle('sel', S.selCo === t.dataset.co); continue;
    }
    const k = +t.dataset.k, c = change(k), s = t.querySelector('.chg');
    s.textContent = `${S.idx[k].toFixed(2)} ${c >= 0 ? '▲' : '▼'}${(Math.abs(c) * 100).toFixed(1)}%`;
    s.className = 'chg ' + (c >= 0 ? 'up' : 'down');
    t.classList.toggle('sel', S.selCity === k);
  }
}
function openCo(id) { S.selCo = id; S.view = 'bolsa'; S.sel = S.selCity = null; world.select(null); lastKey = ''; renderDetail(); }
function openBolsa() { S.view = 'bolsa'; S.selCo = null; S.sel = S.selCity = null; world.select(null); lastKey = ''; renderDetail(); }
function openCity(k) {
  S.selCity = k; S.sel = null; S.view = null; S.selCo = null; world.select(null); lastKey = '';
  const ct = S.cities[k]; world.jumpTo(ct.c - S.map.W / 2 + 0.5, ct.r - S.map.H / 2 + 0.5);
  renderDetail();
}

let lastKey = '';
function renderDetail() {
  const el = $('#detail'), me = S.players.get(S.you);
  if (!me || (S.sel === null && S.selCity === null && !S.view)) { el.classList.add('hidden'); lastKey = ''; return; }
  el.classList.remove('hidden');
  const key = detailKey(me);
  const typing = el.contains(document.activeElement) && document.activeElement.tagName !== 'BUTTON';
  if (key === lastKey || typing) return updateLive(me);
  lastKey = key;
  if (S.view === 'album') return renderAlbum(el, me);
  if (S.view === 'auctions') return renderAuctions(el, me);
  if (S.view === 'bolsa') return S.selCo ? renderCo(el, me) : renderBolsa(el, me);
  if (S.selCity !== null) return renderCity(el, me);

  const i = S.sel, t = S.btype[i], owner = S.owner[i] && S.players.get(S.owner[i]), mine = S.owner[i] === S.you;
  const special = S.auctions.find(item => item.cell === i);
  const z = S.map.zone[i], k = S.map.city[i], v = value(i);
  const title = special ? `${t ? `${ICON[t]} ${S.B[t].name} · ` : ''}${special.name}` : t ? `${ICON[t]} ${S.B[t].name}` : 'Parcela vacía';
  const stars = t ? ` <span class="stars">${'★'.repeat(S.level[i])}${'☆'.repeat(S.cfg.maxLevel - S.level[i])}</span>` : '';
  let actions = '';
  if (special && !S.owner[i]) {
    const status = special.status === 'upcoming'
      ? `La subasta abre en ${Math.max(0, special.opensAt - S.time)} s`
      : `Subasta abierta · ${special.bid ? `puja actual ${fmt(special.bid)}` : `oferta inicial ${fmt(special.reserve)}`}`;
    actions = `<div class="trait">${esc(special.province)}<br>${status}</div><button class="btn primary" data-open-auctions>Ver subastas y pujar</button>`;
  } else if (special && mine) {
    if (!t) {
      const specialType = special.kind === 'hotel' ? 'hotel_especial' : 'ferrocarril';
      const cost = buildCost(i, specialType);
      actions += `<div class="label-sm">Construcción exclusiva</div>
        <button class="btn primary" data-b="${specialType}" ${me.money < cost ? 'disabled' : ''}>
          ${ICON[specialType]} ${S.B[specialType].name} · ${fmt(cost)} · +${fmt2(income(i, specialType, 0, S.you))}/s
        </button>`;
    } else {
      actions += `<div class="trait">${esc(S.B[t].trait)}</div>`;
      if (S.level[i] < S.cfg.maxLevel) actions += `<button class="btn" data-a="upgrade" ${me.money < upgradeCost(i) ? 'disabled' : ''}>Mejorar · ${fmt(upgradeCost(i))} (+40% renta)</button>`;
      actions += `<button class="btn" data-a="demolish">Demoler</button>`;
    }
    const others = [...S.players.values()].filter(x => x.id !== S.you);
    if (others.length) actions += `<div class="sep"></div><div class="label-sm">Ofrecer a otro jugador</div>
      <div class="row"><select id="offTo">${others.map(o => `<option value="${o.id}">${esc(o.name)}</option>`).join('')}</select>
      <input id="offPrice" type="number" min="1" value="${Math.round(v)}" /></div><button class="btn" data-a="offer-sell">Enviar oferta</button>`;
  } else if (!S.owner[i]) {
    actions = `<button class="btn primary big" data-a="buy" ${me.money < v ? 'disabled' : ''}>Comprar · ${fmt(v)}</button>`;
  } else if (mine) {
    if (!t) {
      actions += `<div class="label-sm">Construir</div><div class="build-grid">` + Object.keys(S.B).filter(bt => !S.B[bt].specialOnly).map(bt => {
        const err = canBuild(i, bt), cost = buildCost(i, bt);
        return `<button class="bopt" data-b="${bt}" ${err || me.money < cost ? 'disabled' : ''} title="${esc(S.B[bt].trait)}">
          <span class="bi">${ICON[bt]}</span><b>${S.B[bt].name}</b>
          <span>${err ? esc(err) : `${fmt(cost)} · +${fmt2(income(i, bt, 0, S.you))}/s`}</span></button>`;
      }).join('') + `</div><div class="hint">Pasá el mouse por cada opción para ver su cualidad.</div>`;
    } else {
      actions += `<div class="trait">${esc(S.B[t].trait)}</div>`;
      if (S.level[i] < S.cfg.maxLevel) actions += `<button class="btn" data-a="upgrade" ${me.money < upgradeCost(i) ? 'disabled' : ''}>Mejorar · ${fmt(upgradeCost(i))} (+40% renta)</button>`;
      actions += `<button class="btn" data-a="demolish">Demoler</button>`;
    }
    if (!special) actions += `<button class="btn danger" data-a="sell">Vender al banco · ${fmt(v * S.cfg.sellRatio)}</button>`;
    const others = [...S.players.values()].filter(x => x.id !== S.you);
    if (others.length) actions += `<div class="sep"></div><div class="label-sm">Ofrecer a otro jugador</div>
      <div class="row"><select id="offTo">${others.map(o => `<option value="${o.id}">${esc(o.name)}</option>`).join('')}</select>
      <input id="offPrice" type="number" min="1" value="${Math.round(v)}" /></div><button class="btn" data-a="offer-sell">Enviar oferta</button>`;
  } else {
    actions = (t ? `<div class="trait">${esc(S.B[t].trait)}</div>` : '') + `<div class="label-sm">Ofertarle a ${esc(owner.name)}</div>
      <input id="offPrice" type="number" min="1" value="${Math.round(v * 1.15)}" /><button class="btn primary" data-a="offer-buy">Hacer oferta</button>`;
  }
  el.innerHTML = `
    <div class="detail-title">${title}${stars}</div>
    <div class="detail-sub">${special ? `${esc(special.province)} · ` : ''}${esc(where(i))} · ${REGION[S.map.region[i]]}<br>Zona ${S.cfg.zones[z].toLowerCase()} · índice ${esc(S.cities[k].name)} <b data-live="idx">${S.idx[k].toFixed(2)}</b></div>
    <div class="stats">
      <div class="stat"><b data-live="value">${fmt(v)}</b><span>Valor</span></div>
      <div class="stat"><b data-live="inc">${fmt2(income(i))}/s</b><span>Renta</span></div>
      <div class="stat wide"><span>Dueño</span><b class="owner-chip">${owner ? `<span class="pawn" style="background:${owner.color}"></span>${esc(owner.name)}${mine ? ' (vos)' : ''}` : 'Libre'}</b></div>
    </div>
    <div class="actions">${actions}</div>`;
  el.querySelectorAll('[data-a]').forEach(b => b.onclick = () => act(b.dataset.a, i));
  el.querySelectorAll('[data-b]').forEach(b => b.onclick = () => send({ t: 'build', cell: i, type: b.dataset.b }));
  el.querySelectorAll('[data-open-auctions]').forEach(b => b.onclick = () => { S.view = 'auctions'; lastKey = ''; renderDetail(); });
}

function detailKey(me) {
  if (S.view === 'album') return 'a|' + (me.album || []).join() + '|' + me.routes;
  if (S.view === 'auctions') return ['au', ...S.auctions.map(a => [a.id, a.status, a.bid, a.bidCount, a.leader, a.winner, a.endsAt, S.owner[a.cell], S.btype[a.cell]].join(':')), ...S.auctions.map(a => me.money >= (a.bid ? a.bid + Math.max(1000, Math.ceil(a.bid * 0.05 / 1000) * 1000) : a.reserve) ? 1 : 0)].join('|');
  if (S.view === 'bolsa') {
    if (!S.selCo) return ['b', S.tab, [...S.players.keys()].join(), JSON.stringify(me.shares), JSON.stringify(me.stocks)].join('|');
    const p = S.players.get(S.selCo); if (!p) return 'gone';
    const have = (me.stocks || {})[S.selCo] || 0;
    return ['co', S.selCo, have, p.float, p.name, ...[1, 10, 50].map(n => me.money >= p.price * n)].join('|');
  }
  if (S.selCity !== null) { const p = S.cfg.shareBase * S.idx[S.selCity], have = me.shares[S.selCity] || 0; return ['c', S.selCity, have, ...[1, 10, 100].map(n => me.money >= p * n)].join('|'); }
  const i = S.sel, v = value(i);
  const costs = [v, S.btype[i] ? upgradeCost(i) : 0, ...Object.keys(S.B).map(b => buildCost(i, b))];
  return ['p', i, S.owner[i], S.btype[i], S.level[i], S.players.size, Math.round(Math.log(v) * 25), ...costs.map(c => me.money >= c)].join('|');
}
function updateLive(me) {
  const el = $('#detail'), set = (k, t) => { const n = el.querySelector(`[data-live=${k}]`); if (n) n.textContent = t; };
  if (S.view === 'album') return;
  if (S.view === 'auctions') {
    for (const node of el.querySelectorAll('[data-countdown]')) {
      const auction = S.auctions.find(item => item.id === node.dataset.countdown);
      if (!auction) continue;
      const seconds = auction.status === 'upcoming' ? auction.opensAt - S.time : auction.endsAt === null ? null : auction.endsAt - S.time;
      node.textContent = seconds === null ? 'esperando puja' : `${Math.floor(Math.max(0, seconds) / 60)}:${String(Math.max(0, seconds) % 60).padStart(2, '0')}`;
    }
    for (const button of el.querySelectorAll('[data-bid]')) button.disabled = me.money < Number(button.dataset.amount);
    for (const button of el.querySelectorAll('[data-build-special]')) button.disabled = me.money < Number(button.dataset.amount);
    return;
  }
  if (S.view === 'bolsa') {
    if (!S.selCo) {
      const summary = marketSummary(S.tab);
      set('market-average', summary.average); set('market-leader', summary.label);
      el.querySelectorAll('tr[data-row]').forEach(tr => {
        const [kind, id] = tr.dataset.row.split(':'), [pc, ch] = rowVals(kind, id);
        tr.children[1].textContent = pc; tr.children[2].textContent = ch.t; tr.children[2].className = 'chg ' + ch.c;
      });
      return;
    }
    const p = S.players.get(S.selCo); if (!p) return; const c = coChange(S.selCo), have = (me.stocks || {})[S.selCo] || 0;
    set('price', fmt2(p.price)); set('chg', `${c >= 0 ? '+' : ''}${(c * 100).toFixed(1)}%`); set('hold', fmt(have * p.price));
    set('div', fmt2(Math.max(0, p.income - (p.online ? 1 : 0)) * S.cfg.coDividend * have / S.cfg.coShares) + '/s');
    const history = S.coHist[S.selCo] || [], range = historyRange(history);
    set('chart-range', `Mín. ${fmt2(range.min)} · Máx. ${fmt2(range.max)}`);
    const sp = $('#spark'); if (sp) drawSpark(sp, history); return;
  }
  if (S.selCity !== null) {
    const k = S.selCity, p = S.cfg.shareBase * S.idx[k], c = change(k);
    set('price', fmt2(p)); set('hold', fmt((me.shares[k] || 0) * p)); set('chg', `${c >= 0 ? '+' : ''}${(c * 100).toFixed(1)}%`);
    const history = S.history[k] || [], range = historyRange(history);
    set('chart-range', `Mín. ${range.min.toFixed(2)} · Máx. ${range.max.toFixed(2)}`);
    const sp = $('#spark'); if (sp) drawSpark(sp, history, value => value.toFixed(2)); return;
  }
  const i = S.sel; set('value', fmt(value(i))); set('inc', fmt2(income(i)) + '/s'); set('idx', S.idx[S.map.city[i]].toFixed(2));
}

function renderAlbum(el, me) {
  const have = new Set(me.album || []), done = new Set(me.regions || []), r = me.routes || 0;
  const regs = [...new Set(S.provinces.map(p => p.region))];
  el.innerHTML = `<div class="detail-title">🗺️ Álbum de provincias</div>
    <div class="detail-sub">Tené al menos 1 parcela en todas las provincias de una región y toda tu renta de esa región sube un 5%.<br>Rutas comerciales: construcciones en ${r} ciudad${r === 1 ? '' : 'es'} → ${r >= 3 ? '+30%' : r === 2 ? '+15%' : 'sin bono (hacen falta 2)'}.</div>
    ${regs.map(g => { const ps = S.provinces.map((p, n) => [p, n]).filter(([p]) => p.region === g), got = ps.filter(([, n]) => have.has(n)).length;
      return `<div class="label-sm">${esc(REGION[g])} · ${got}/${ps.length}${done.has(g) ? ' · ✅ +5% renta' : ''}</div><div class="trait">${ps.map(([p, n]) => `${have.has(n) ? '✅' : '▫️'} ${esc(p.name)}`).join(' · ')}</div>`; }).join('')}`;
}

function renderAuctions(el, me) {
  const openCount = S.auctions.filter(auction => auction.status === 'open').length;
  const upcoming = S.auctions.filter(auction => auction.status === 'upcoming').length;
  const closed = S.auctions.filter(auction => auction.status === 'closed');
  const soldTotal = closed.reduce((sum, auction) => sum + auction.winningBid, 0);
  const bidTotal = S.auctions.reduce((sum, auction) => sum + (auction.bidCount || 0), 0);
  const cards = S.auctions.map(auction => {
    const owner = S.owner[auction.cell] && S.players.get(S.owner[auction.cell]);
    const leader = S.players.get(auction.leader);
    const building = S.btype[auction.cell];
    const nextBid = auction.bid ? auction.bid + Math.max(1000, Math.ceil(auction.bid * 0.05 / 1000) * 1000) : auction.reserve;
    const costType = auction.kind === 'hotel' ? 'hotel_especial' : 'ferrocarril';
    const buildPrice = buildCost(auction.cell, costType);
    let status;
    if (auction.status === 'upcoming') {
      status = `Abre en <b data-countdown="${esc(auction.id)}"></b>`;
    } else if (auction.status === 'open') {
      status = `${leader ? `Puja ${fmt(auction.bid)} · ${esc(leader.name)}` : `Sin pujas · base ${fmt(auction.reserve)}`} · ${auction.bidCount || 0} oferta${auction.bidCount === 1 ? '' : 's'} · <span data-countdown="${esc(auction.id)}">${auction.endsAt === null ? 'esperando puja' : ''}</span>`;
    } else {
      const winner = S.players.get(auction.winner);
      status = `Adjudicada por ${fmt(auction.winningBid)}${winner ? ` a ${esc(winner.name)}` : ''}${owner && owner.id !== auction.winner ? ` · ahora de ${esc(owner.name)}` : ''}`;
    }
    let actions = `<button class="btn slim" data-jump="${esc(auction.id)}">Ver lugar</button>`;
    if (auction.status === 'open') {
      actions += `<button class="btn primary slim" data-bid="${esc(auction.id)}" data-amount="${nextBid}" ${me.money < nextBid ? 'disabled' : ''}>Pujar · ${fmt(nextBid)}</button>`;
    } else if (auction.status === 'closed' && owner && owner.id === S.you && !building) {
      actions += `<button class="btn primary slim" data-build-special="${esc(auction.id)}" data-amount="${buildPrice}" ${me.money < buildPrice ? 'disabled' : ''}>Construir · ${fmt(buildPrice)}</button>`;
    } else if (building) {
      actions += `<span class="auction-built">${ICON[building]} ${esc(S.B[building].name)}</span>`;
    }
    return `<article class="auction-card"><div class="auction-head"><b>${auction.kind === 'hotel' ? '🏨' : '🚂'} ${esc(auction.name)}</b><small>${esc(auction.province)}</small></div>
      <div class="auction-status">${status}</div><div class="auction-actions">${actions}</div></article>`;
  }).join('');
  el.innerHTML = `<div class="detail-title">🔨 Subastas especiales</div>
    <div class="detail-sub">La primera abre tras ${Math.round(AUCTION_FIRST_DELAY / 60)} minutos de partida; luego se habilita un lote cada ${Math.round(AUCTION_INTERVAL / 60)} minutos. Las pujas suben al menos $1.000 (o 5%); 10 segundos sin ofertas adjudican el lote.</div>
    <div class="stats auction-stats">
      <div class="stat"><b>${openCount}</b><span>Abiertas ahora</span></div>
      <div class="stat"><b>${upcoming}</b><span>Próximas</span></div>
      <div class="stat"><b>${closed.length}</b><span>Adjudicadas</span></div>
      <div class="stat"><b>${fmt(soldTotal)}</b><span>Total adjudicado</span></div>
      <div class="stat wide"><b>${bidTotal}</b><span>Ofertas registradas</span></div>
    </div>
    <div class="auction-list">${cards}</div>`;
  el.querySelectorAll('[data-bid]').forEach(button => button.onclick = () => send({ t: 'bid', auctionId: button.dataset.bid }));
  el.querySelectorAll('[data-build-special]').forEach(button => {
    button.onclick = () => {
      const auction = S.auctions.find(item => item.id === button.dataset.buildSpecial);
      if (auction) send({ t: 'build', cell: auction.cell, type: auction.kind === 'hotel' ? 'hotel_especial' : 'ferrocarril' });
    };
  });
  el.querySelectorAll('[data-jump]').forEach(button => button.onclick = () => {
    const auction = S.auctions.find(item => item.id === button.dataset.jump);
    if (auction) world.jumpTo(S.map.c[auction.cell] - S.map.W / 2 + 0.5, S.map.r[auction.cell] - S.map.H / 2 + 0.5);
  });
}
function renderCity(el, me) {
  const k = S.selCity, ct = S.cities[k], p = S.cfg.shareBase * S.idx[k], have = me.shares[k] || 0, c = change(k);
  const range = historyRange(S.history[k]);
  el.innerHTML = `
    <div class="detail-title">${esc(ct.name)}</div>
    <div class="detail-sub">${ct.cells} parcelas urbanas${ct.tur ? ` · turística (temporada alta en ${ct.season})` : ''}<br>Comprar acciones sube el índice; vender lo baja.</div>
    <div class="chart-heading"><b>Índice de la ciudad</b><span data-live="chart-range">Mín. ${range.min.toFixed(2)} · Máx. ${range.max.toFixed(2)}</span></div>
    <canvas class="spark" id="spark" width="560" height="140"></canvas>
    <div class="stats">
      <div class="stat"><b data-live="price">${fmt2(p)}</b><span>Precio acción</span></div>
      <div class="stat"><b data-live="chg" class="chg ${c >= 0 ? 'up' : 'down'}">${c >= 0 ? '+' : ''}${(c * 100).toFixed(1)}%</b><span>Últimos 10 min</span></div>
      <div class="stat"><b>${have}</b><span>Tus acciones</span></div>
      <div class="stat"><b data-live="hold">${fmt(have * p)}</b><span>Tu posición</span></div>
    </div>
    <div class="actions">
      <div class="row">${[1, 10, 100].map(n => `<button class="btn" data-q="${n}" ${me.money < p * n ? 'disabled' : ''}>+${n}</button>`).join('')}</div>
      <div class="row">${[1, 10, 100].map(n => `<button class="btn danger" data-q="-${n}" ${have < n ? 'disabled' : ''}>−${n}</button>`).join('')}</div>
      ${have ? `<button class="btn danger" data-q="-${have}">Vender todo</button>` : ''}
    </div>`;
  el.querySelectorAll('[data-q]').forEach(b => b.onclick = () => send({ t: 'fund', city: k, qty: +b.dataset.q }));
  drawSpark($('#spark'), S.history[k], value => value.toFixed(2));
}
// ── bolsa de valores ──
function historyRange(history) {
  const values = history && history.length ? history : [0];
  return { min: Math.min(...values), max: Math.max(...values) };
}
function marketSummary(tab) {
  if (tab === 'cities') {
    const leader = S.cities.map((city, index) => ({ name: city.name, change: change(index) })).sort((a, b) => b.change - a.change)[0];
    return {
      average: S.idx.length ? (S.idx.reduce((sum, index) => sum + index, 0) / S.idx.length).toFixed(2) : '—',
      label: leader ? `${leader.name} ${leader.change >= 0 ? '+' : ''}${(leader.change * 100).toFixed(1)}%` : '—',
      metric: 'Índice promedio',
      leader: 'Mayor variación · 10 min',
    };
  }
  const companies = [...S.players.values()];
  const leader = companies.map(player => ({ name: player.name, change: coChange(player.id) })).sort((a, b) => b.change - a.change)[0];
  const average = companies.length ? companies.reduce((sum, player) => sum + player.price, 0) / companies.length : 0;
  return {
    average: fmt2(average),
    label: leader ? `${leader.name} ${leader.change >= 0 ? '+' : ''}${(leader.change * 100).toFixed(1)}%` : '—',
    metric: 'Precio promedio',
    leader: 'Mayor variación · 10 min',
  };
}
function rowVals(kind, id) {
  if (kind === 'c') { const k = +id, c = change(k); return [fmt2(S.cfg.shareBase * S.idx[k]), { t: `${c >= 0 ? '+' : ''}${(c * 100).toFixed(1)}%`, c: c >= 0 ? 'up' : 'down' }]; }
  const p = S.players.get(id), c = coChange(id); return [fmt2(p ? p.price : 0), { t: `${c >= 0 ? '+' : ''}${(c * 100).toFixed(1)}%`, c: c >= 0 ? 'up' : 'down' }];
}
function renderBolsa(el, me) {
  const tab = S.tab;
  const summary = marketSummary(tab);
  let rows = '';
  if (tab === 'cities') {
    const order = S.cities.map((c, k) => k).sort((a, b) => S.idx[b] - S.idx[a]);
    rows = order.map(k => { const [pc, ch] = rowVals('c', k), have = me.shares[k] || 0;
      return `<tr data-row="c:${k}"><td><span class="nm">${S.cities[k].tur ? '🏖️' : '🏙️'} ${esc(S.cities[k].name)}</span>${have ? `<span class="own">tenés ${have}</span>` : ''}</td><td>${pc}</td><td class="chg ${ch.c}">${ch.t}</td></tr>`; }).join('');
  } else {
    const list = [...S.players.values()].sort((a, b) => b.price - a.price);
    rows = list.map(p => { const [pc, ch] = rowVals('p', p.id), have = (me.stocks || {})[p.id] || 0;
      return `<tr data-row="p:${p.id}"><td><span class="nm"><span class="pawn" style="background:${p.color}"></span>${esc(p.name)}${p.id === S.you ? ' (vos)' : ''}</span>${have ? `<span class="own">tenés ${have}</span>` : ''}</td><td>${pc}</td><td class="chg ${ch.c}">${ch.t}</td></tr>`; }).join('');
  }
  el.innerHTML = `
    <div class="detail-title">📈 Bolsa de valores</div>
    <div class="detail-sub">${tab === 'cities' ? 'Acciones de cada ciudad: suben cuando los jugadores compran, construyen e invierten ahí; bajan con ventas, fábricas y malas noticias.' : 'Cada inmobiliaria cotiza 1.000 acciones. Su precio sigue su patrimonio y su renta: cada decisión de su dueño la mueve. Los accionistas cobran dividendos.'}</div>
    <div class="tabs"><button data-tab="cities" class="${tab === 'cities' ? 'on' : ''}">Ciudades</button><button data-tab="cos" class="${tab === 'cos' ? 'on' : ''}">Inmobiliarias</button></div>
    <div class="stats market-summary">
      <div class="stat"><b data-live="market-average">${summary.average}</b><span>${summary.metric}</span></div>
      <div class="stat"><b class="market-leader" data-live="market-leader">${esc(summary.label)}</b><span>${summary.leader}</span></div>
    </div>
    <table class="mkt"><tbody>${rows}</tbody></table>`;
  el.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { S.tab = b.dataset.tab; lastKey = ''; renderDetail(); });
  el.querySelectorAll('tr[data-row]').forEach(tr => tr.onclick = () => { const [kind, id] = tr.dataset.row.split(':'); kind === 'c' ? openCity(+id) : openCo(id); });
}
function renderCo(el, me) {
  const id = S.selCo, p = S.players.get(id); if (!p) { S.selCo = null; return renderBolsa(el, me); }
  const have = (me.stocks || {})[id] || 0, c = coChange(id), mine = id === S.you, left = S.cfg.coShares - 100 - p.float;
  const divs = Math.max(0, p.income - (p.online ? 1 : 0)) * S.cfg.coDividend * have / S.cfg.coShares;
  const range = historyRange(S.coHist[id]);
  el.innerHTML = `
    <span class="back" id="backB">← Bolsa</span>
    <div class="detail-title"><span class="pawn" style="background:${p.color};display:inline-block"></span> ${esc(p.name)}</div>
    <div class="detail-sub">${p.parcels} parcelas · patrimonio ${fmt(p.worth)} · ${p.float} de ${S.cfg.coShares} acciones en manos de otros</div>
    <div class="chart-heading"><b>Precio de la acción</b><span data-live="chart-range">Mín. ${fmt2(range.min)} · Máx. ${fmt2(range.max)}</span></div>
    <canvas class="spark" id="spark" width="560" height="140"></canvas>
    <div class="stats">
      <div class="stat"><b data-live="price">${fmt2(p.price)}</b><span>Precio acción</span></div>
      <div class="stat"><b data-live="chg" class="chg ${c >= 0 ? 'up' : 'down'}">${c >= 0 ? '+' : ''}${(c * 100).toFixed(1)}%</b><span>Últimos 10 min</span></div>
      ${mine ? '' : `<div class="stat"><b>${have}</b><span>Tus acciones</span></div><div class="stat"><b data-live="hold">${fmt(have * p.price)}</b><span>Tu posición</span></div>
      <div class="stat wide"><b data-live="div">${fmt2(divs)}/s</b><span>Tus dividendos (el ${Math.round(S.cfg.coDividend * 100)}% de su renta, proporcional)</span></div>`}
    </div>
    <div class="actions">${mine ? '<div class="trait">Es tu inmobiliaria: su acción sube si construís, comprás y hacés crecer tu renta, y si otros jugadores compran tus acciones.</div>' : `
      <div class="row">${[1, 10, 50].map(n => `<button class="btn" data-s="${n}" ${me.money < p.price * n || have + n > S.cfg.coMax || n > left ? 'disabled' : ''}>+${n}</button>`).join('')}</div>
      <div class="row">${[1, 10, 50].map(n => `<button class="btn danger" data-s="-${n}" ${have < n ? 'disabled' : ''}>−${n}</button>`).join('')}</div>
      ${have ? `<button class="btn danger" data-s="-${have}">Vender todo</button>` : ''}
      <div class="hint">Comprar sube el precio, vender lo baja. Máximo ${S.cfg.coMax} acciones por inmobiliaria.</div>`}
    </div>`;
  $('#backB').onclick = openBolsa;
  el.querySelectorAll('[data-s]').forEach(b => b.onclick = () => send({ t: 'stock', co: id, qty: +b.dataset.s }));
  drawSpark($('#spark'), S.coHist[id]);
}

function drawSpark(cv, h, formatValue = fmt2) {
  const rect = cv.getBoundingClientRect(), W = rect.width || 560, H = rect.height || 145;
  const ratio = Math.min(window.devicePixelRatio || 1, 2), width = Math.round(W * ratio), height = Math.round(H * ratio);
  if (cv.width !== width || cv.height !== height) { cv.width = width; cv.height = height; }
  const g = cv.getContext('2d');
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  g.clearRect(0, 0, W, H);
  if (!h || h.length < 2) return;
  const left = 54, right = 12, top = 12, bottom = 23;
  const plotW = W - left - right, plotH = H - top - bottom;
  const min = Math.min(...h), max = Math.max(...h), rawSpan = max - min || Math.max(Math.abs(max) * 0.02, 0.01);
  const low = min - rawSpan * 0.12, high = max + rawSpan * 0.12, span = high - low;
  const pts = h.map((value, i) => [
    left + i / (h.length - 1) * plotW,
    top + (high - value) / span * plotH,
  ]);
  const rising = h[h.length - 1] >= h[0], color = rising ? '#138a54' : '#d94a4a';
  g.font = '10px Inter, system-ui, sans-serif';
  g.textAlign = 'right'; g.textBaseline = 'middle';
  for (let tick = 0; tick <= 4; tick++) {
    const y = top + plotH * tick / 4, value = high - span * tick / 4;
    g.beginPath(); g.moveTo(left, y); g.lineTo(W - right, y);
    g.strokeStyle = tick === 4 ? 'rgba(31,36,48,.15)' : 'rgba(31,36,48,.08)'; g.lineWidth = 1; g.stroke();
    g.fillStyle = '#7b8290'; g.fillText(formatChartValue(value, formatValue), left - 7, y);
  }
  g.textAlign = 'center'; g.textBaseline = 'top'; g.fillStyle = '#7b8290';
  const minutes = Math.max(1, Math.round((h.length - 1) * 2 / 60));
  for (let tick = 0; tick <= 4; tick++) {
    const x = left + plotW * tick / 4;
    g.beginPath(); g.moveTo(x, top); g.lineTo(x, top + plotH);
    g.strokeStyle = 'rgba(31,36,48,.045)'; g.lineWidth = 1; g.stroke();
    const elapsed = Math.round(minutes * tick / 4);
    g.fillText(tick === 4 ? 'ahora' : `-${minutes - elapsed}m`, x, top + plotH + 6);
  }
  g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y));
  g.lineTo(pts[pts.length - 1][0], top + plotH); g.lineTo(pts[0][0], top + plotH); g.closePath();
  const fill = g.createLinearGradient(0, top, 0, top + plotH);
  fill.addColorStop(0, rising ? 'rgba(19,138,84,.24)' : 'rgba(217,74,74,.22)');
  fill.addColorStop(1, rising ? 'rgba(19,138,84,.015)' : 'rgba(217,74,74,.015)');
  g.fillStyle = fill; g.fill();
  g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y));
  g.strokeStyle = color; g.lineWidth = 2.5; g.lineJoin = 'round'; g.lineCap = 'round'; g.stroke();
  const [lastX, lastY] = pts[pts.length - 1];
  g.beginPath(); g.arc(lastX, lastY, 4, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill();
  g.lineWidth = 2.5; g.strokeStyle = color; g.stroke();
}
function formatChartValue(value, formatter) {
  if (formatter !== fmt2) return formatter(value);
  return value >= 1000 ? `$${(value / 1000).toFixed(1)}k` : value >= 100 ? `$${value.toFixed(0)}` : value >= 10 ? `$${value.toFixed(1)}` : fmt2(value);
}

function act(a, i) {
  switch (a) {
    case 'buy': return send({ t: 'buy', cell: i });
    case 'sell': return send({ t: 'sell', cell: i });
    case 'upgrade': return send({ t: 'upgrade', cell: i });
    case 'demolish': return confirm('¿Demoler la construcción? No se devuelve la plata.') && send({ t: 'demolish', cell: i });
    case 'offer-sell': return send({ t: 'offer', kind: 'sell', cell: i, to: $('#offTo').value, price: +$('#offPrice').value });
    case 'offer-buy': return send({ t: 'offer', kind: 'buy', cell: i, to: S.owner[i], price: +$('#offPrice').value });
  }
}

// ── minimapa ──
const MM = 2;
function setupMinimap() {
  const cv = $('#minimap'); cv.width = S.map.W * MM; cv.height = S.map.H * MM;
  cv.onclick = e => { const r = cv.getBoundingClientRect(); const c = (e.clientX - r.left) / r.width * S.map.W, rr = (e.clientY - r.top) / r.height * S.map.H; world.jumpTo(c - S.map.W / 2, rr - S.map.H / 2); };
  drawMinimap(); setInterval(drawMinimapView, 250);
}
let mmBase = null;
function drawMinimap() {
  if (!S.map) return;
  const cv = $('#minimap'), g = cv.getContext('2d');
  g.clearRect(0, 0, cv.width, cv.height);
  const RC = { pampa: '#bfd98e', nea: '#98d088', noa: '#e2c693', cuyo: '#e9d7aa', patagonia: '#dcd5bd', andes: '#b8b0a5' };
  for (let i = 0; i < S.map.c.length; i++) {
    const o = S.owner[i]; g.fillStyle = o ? (S.players.get(o)?.color || '#888') : S.map.zone[i] ? (S.map.zone[i] === 2 ? '#8a8378' : '#b5ad9f') : RC[S.map.region[i]];
    g.fillRect(S.map.c[i] * MM, S.map.r[i] * MM, MM, MM);
  }
  mmBase = g.getImageData(0, 0, cv.width, cv.height);
  drawMinimapView();
}
function drawMinimapView() {
  if (!mmBase) return;
  const cv = $('#minimap'), g = cv.getContext('2d'); g.putImageData(mmBase, 0, 0);
  const { c, r } = world.viewCenter(); g.strokeStyle = '#1f2430'; g.lineWidth = 2; g.strokeRect(c * MM - 14, r * MM - 12, 28, 24);
}

// ── noticias, toasts y ofertas ──
let newsTimer;
function showNews(m) {
  const el = $('#news');
  el.innerHTML = `<span class="tag">ÚLTIMO MOMENTO</span>${esc(m.text)}${m.pct ? ` <span style="color:${m.up ? '#7ee2a8' : '#ff9b9b'}">${m.up ? '+' : ''}${m.pct}%</span>` : ''}`;
  el.classList.remove('hidden'); el.style.animation = 'none'; el.offsetHeight; el.style.animation = '';
  clearTimeout(newsTimer); newsTimer = setTimeout(() => el.classList.add('hidden'), 7000);
}
function toast(text, err = false) {
  const t = document.createElement('div'); t.className = 'toast' + (err ? ' err' : ''); t.textContent = text;
  $('#toasts').appendChild(t); setTimeout(() => t.remove(), 3500);
  while ($('#toasts').children.length > 4) $('#toasts').firstChild.remove();
}
function showOffer(m) {
  S.pendingOffer = m.offer; const o = m.offer;
  $('#offerText').innerHTML = o.kind === 'sell'
    ? `<b>${esc(m.fromName)}</b> te vende <b>${esc(m.label)}</b> por <b>${fmt(o.price)}</b>.`
    : `<b>${esc(m.fromName)}</b> quiere comprarte <b>${esc(m.label)}</b> por <b>${fmt(o.price)}</b>.`;
  $('#offerModal').classList.remove('hidden');
}
$('#offerYes').onclick = () => { send({ t: 'reply', offerId: S.pendingOffer.id, accept: true }); $('#offerModal').classList.add('hidden'); };
$('#offerNo').onclick = () => { send({ t: 'reply', offerId: S.pendingOffer.id, accept: false }); $('#offerModal').classList.add('hidden'); };

// ── entrada (con Google si el servidor lo pide) ──
$('#nameInput').value = S.name;
function doJoin() {
  S.name = $('#nameInput').value.trim() || S.name || '';
  if (S.name) localStorage.setItem('barrios_name', S.name);
  S.joined = true; $('#joinStatus').textContent = 'Cargando Argentina…'; join();
}
function authFailed(text) {
  S.joined = false; S.token = null; S.credential = null; localStorage.removeItem('barrios_token');
  $('#join').classList.remove('hidden'); $('#hud').classList.add('hidden');
  $('#joinStatus').textContent = text || '';
  if (S.googleId) { $('#googleBox').classList.remove('hidden'); $('#joinBtn').classList.add('hidden'); }
}
function setupGoogle(clientId) {
  S.googleId = clientId;
  $('#googleBox').classList.remove('hidden'); $('#joinBtn').classList.add('hidden');
  const sc = document.createElement('script'); sc.src = 'https://accounts.google.com/gsi/client'; sc.async = true;
  sc.onload = () => {
    google.accounts.id.initialize({ client_id: clientId, callback: r => { S.credential = r.credential; doJoin(); } });
    google.accounts.id.renderButton($('#gbtn'), { theme: 'filled_black', size: 'large', shape: 'pill', text: 'continue_with', locale: 'es' });
  };
  document.head.appendChild(sc);
}
fetch('/config').then(r => r.json()).then(cfg => {
  if (cfg.googleClientId) {
    setupGoogle(cfg.googleClientId);
    if (S.token) { $('#joinStatus').textContent = 'Retomando tu sesión…'; doJoin(); }
  }
}).catch(() => {});
$('#logoutBtn').onclick = () => { localStorage.removeItem('barrios_token'); try { google.accounts.id.disableAutoSelect(); } catch {} location.reload(); };
$('#startBtn').onclick = () => send({ t: 'start' });
$('#auctionNoticeClose').onclick = hideAuctionNotice;
$('#albumBtn')?.addEventListener('click', () => { S.view = S.view === 'album' ? null : 'album'; S.selCo = null; S.sel = S.selCity = null; world.select(null); lastKey = ''; renderDetail(); });
$('#auctionsBtn').onclick = () => { S.view = S.view === 'auctions' ? null : 'auctions'; S.selCo = null; S.sel = S.selCity = null; world.select(null); lastKey = ''; renderDetail(); };
$('#bolsaBtn').onclick = () => (S.view === 'bolsa' ? (S.view = null, S.selCo = null, lastKey = '', renderDetail()) : openBolsa());
$('#joinBtn').onclick = doJoin;
$('#nameInput').addEventListener('keydown', e => e.key === 'Enter' && doJoin());
addEventListener('keydown', e => { if (e.key === 'Escape') { S.sel = S.selCity = S.selCo = S.view = null; world.select(null); renderDetail(); } });
$('#myBtn').onclick = () => {
  const mine = []; for (let i = 0; i < S.owner.length; i++) if (S.owner[i] === S.you) mine.push(i);
  if (!mine.length) return toast('Todavía no tenés parcelas');
  S.myIdx = ((S.myIdx ?? -1) + 1) % mine.length; world.focusCell(mine[S.myIdx]); world.onSelect(mine[S.myIdx]);
};

connect();
