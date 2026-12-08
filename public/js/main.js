// ─────────────────────────────────────────────────────────────
//  Cliente: conexión online + interfaz
// ─────────────────────────────────────────────────────────────
import { World } from './world.js';

const $ = s => document.querySelector(s);
const fmt = n => '$' + Math.floor(n).toLocaleString('es-AR');
const fmt2 = n => '$' + n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ICON = { campo: '🌾', vinedo: '🍇', casa: '🏠', bar: '🍺', fabrica: '🏭', edificio: '🏢', oficinas: '🏙️', hotel: '🏨' };
const REGION = { pampa: 'Región pampeana', nea: 'Litoral / NEA', noa: 'Noroeste', cuyo: 'Cuyo', patagonia: 'Patagonia', andes: 'Cordillera' };
const PEOPLE = new Set(['casa', 'edificio', 'oficinas', 'hotel']);

const S = {
  ws: null, you: null, token: localStorage.getItem('barrios_token'), name: localStorage.getItem('barrios_name') || '', joined: false, ready: false,
  map: null, cities: [], B: {}, cfg: {}, owner: [], btype: [], level: [], builtAt: [], grid: null,
  players: new Map(), idx: [], history: [], agro: 1, season: 'verano', time: 0,
  sel: null, selCity: null, pendingOffer: null,
};

const world = new World($('#scene'));
window.__world = world; window.__S = S;
world.onSelect = i => { S.sel = i; S.selCity = null; world.select(i); lastKey = ''; renderDetail(); };

// ── red ──
function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  S.ws = new WebSocket(`${proto}://${location.host}`);
  S.ws.onopen = () => { $('#connDot').classList.add('on'); if (S.joined) join(); };
  S.ws.onclose = () => { $('#connDot').classList.remove('on'); setTimeout(connect, 1500); };
  S.ws.onmessage = e => handle(JSON.parse(e.data));
}
const send = m => S.ws?.readyState === 1 && S.ws.send(JSON.stringify(m));
const join = () => send({ t: 'join', token: S.token, name: S.name });

function handle(m) {
  switch (m.t) {
    case 'init': return init(m);
    case 'cells': for (const c of m.cells) applyCell(c, true); drawMinimap(); lastKey = ''; renderDetail(); break;
    case 'state': applyState(m); break;
    case 'news': showNews(m); break;
    case 'toast': toast(m.text); break;
    case 'error': toast(m.text, true); break;
    case 'offer': showOffer(m); break;
  }
}

function init(m) {
  S.you = m.you; S.token = m.token; localStorage.setItem('barrios_token', m.token);
  if (!S.ready) {
    S.map = m.map; S.cities = m.cities; S.B = m.buildings; S.cfg = m.cfg; S.history = m.history;
    const N = m.map.c.length;
    S.owner = new Array(N).fill(null); S.btype = new Array(N).fill(null); S.level = new Array(N).fill(0); S.builtAt = new Array(N).fill(0);
    S.grid = new Int32Array(m.map.W * m.map.H).fill(-1);
    for (let i = 0; i < N; i++) S.grid[m.map.r[i] * m.map.W + m.map.c[i]] = i;
    applyState(m);
    world.build(m.map, m.cities, m.buildings);
    for (const c of m.owned) applyCell(c, false);
    setupMinimap(); S.ready = true;
  } else applyState(m);
  $('#join').classList.add('hidden'); $('#hud').classList.remove('hidden');
}

function applyCell([i, owner, type, level, builtAt], live) {
  S.owner[i] = owner; S.btype[i] = type; S.level[i] = level; S.builtAt[i] = builtAt || 0;
  world.updateCell(i, owner, type, level, live && owner === S.you);
}

let lastColors = '';
function applyState(m) {
  S.players = new Map(m.players.map(p => [p.id, p]));
  S.idx = m.idx; S.agro = m.agro; S.season = m.season; S.time = m.time;
  if (S.history.length) m.idx.forEach((v, k) => { const h = S.history[k]; h.push(v); if (h.length > 180) h.shift(); });
  const colors = Object.fromEntries(m.players.map(p => [p.id, p.color])), ck = JSON.stringify(colors);
  world.setPlayerColors(colors); if (ck !== lastColors && S.ready) { lastColors = ck; world.recolorAll(); }
  const me = S.players.get(S.you);
  if (me) { $('#money').textContent = fmt(me.money); $('#income').textContent = `+${fmt2(me.income)}/s`; $('#youName').textContent = me.name; }
  $('#season').textContent = S.season === 'verano' ? '☀️ Verano' : '❄️ Invierno';
  if (S.ready) { renderPlayers(); renderTicker(); renderDetail(); if (m.time % 5 === 0) drawMinimap(); }
}

// ── fórmulas espejo del servidor (para mostrar) ──
const cityF = k => 0.6 + 0.4 * S.cities[k].w;
const landPrice = i => { const z = S.map.zone[i], k = S.map.city[i]; return S.cfg.landPrice[z] * (z ? cityF(k) : 1) * S.idx[k]; };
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
function income(i, t = S.btype[i], level = S.level[i], owner = S.owner[i]) {
  if (!t) return 0;
  const k = S.map.city[i], idx = S.idx[k];
  let inc = S.B[t].inc * cityF(k) * (1 + 0.4 * level);
  if (t !== 'casa') inc *= idx; if (t === 'oficinas') inc *= idx;
  const nb = neighbors(i);
  if (t === 'campo') { let n = 0; for (const j of nb) if (S.btype[j] === 'campo' && S.owner[j] === owner) n++; inc *= (1 + 0.12 * Math.min(4, n)) * S.agro; }
  if (t === 'vinedo') inc *= Math.min(3, 1 + 0.03 * Math.max(0, S.time - (S.btype[i] ? S.builtAt[i] : S.time)) / 60);
  if (t === 'bar') { let n = 0; for (const j of nb) if (PEOPLE.has(S.btype[j])) n++; inc *= 1 + 0.15 * n; }
  if (t === 'hotel') inc *= S.cities[k].season === S.season ? 3 : 0.6;
  for (const j of nb) if (S.btype[j] === 'fabrica' && S.owner[j] !== owner) inc *= 0.85;
  return inc;
}
function canBuild(i, t) {
  const B = S.B[t], z = S.map.zone[i], city = S.cities[S.map.city[i]];
  let reg = S.map.region[i]; if (reg === 'andes') reg = S.map.lat[i] < -39 ? 'patagonia' : 'cuyo';
  if (!B.zones.includes(z)) return 'Solo zona ' + B.zones.map(x => S.cfg.zones[x].toLowerCase()).join(' o ');
  if (B.regions && !B.regions.includes(reg)) return 'Solo Cuyo, NOA o Patagonia';
  if (B.tourist && !city.tur) return 'Solo ciudades turísticas';
  return null;
}
const change = k => { const h = S.history[k]; if (!h || h.length < 2) return 0; const a = h[Math.max(0, h.length - 60)]; return (h[h.length - 1] - a) / a; };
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

function renderTicker() {
  const el = $('#ticker');
  if (!el.children.length) {
    const order = S.cities.map((c, k) => k).sort((a, b) => S.cities[b].w - S.cities[a].w);
    el.innerHTML = order.map(k => `<div class="tick" data-k="${k}">${S.cities[k].tur ? '<span class="sw tur"></span>' : '<span class="sw"></span>'}${esc(S.cities[k].name)}<span class="chg"></span></div>`).join('');
    el.querySelectorAll('.tick').forEach(t => t.onclick = () => openCity(+t.dataset.k));
  }
  for (const t of el.children) {
    const k = +t.dataset.k, c = change(k), s = t.querySelector('.chg');
    s.textContent = `${S.idx[k].toFixed(2)} ${c >= 0 ? '▲' : '▼'}${(Math.abs(c) * 100).toFixed(1)}%`;
    s.className = 'chg ' + (c >= 0 ? 'up' : 'down');
    t.classList.toggle('sel', S.selCity === k);
  }
}
function openCity(k) {
  S.selCity = k; S.sel = null; world.select(null); lastKey = '';
  const ct = S.cities[k]; world.jumpTo(ct.c - S.map.W / 2 + 0.5, ct.r - S.map.H / 2 + 0.5);
  renderDetail();
}

let lastKey = '';
function renderDetail() {
  const el = $('#detail'), me = S.players.get(S.you);
  if (!me || (S.sel === null && S.selCity === null)) { el.classList.add('hidden'); lastKey = ''; return; }
  el.classList.remove('hidden');
  const key = detailKey(me);
  const typing = el.contains(document.activeElement) && document.activeElement.tagName !== 'BUTTON';
  if (key === lastKey || typing) return updateLive(me);
  lastKey = key;
  if (S.selCity !== null) return renderCity(el, me);

  const i = S.sel, t = S.btype[i], owner = S.owner[i] && S.players.get(S.owner[i]), mine = S.owner[i] === S.you;
  const z = S.map.zone[i], k = S.map.city[i], v = value(i);
  const title = t ? `${ICON[t]} ${S.B[t].name}` : 'Parcela vacía';
  const stars = t ? ` <span class="stars">${'★'.repeat(S.level[i])}${'☆'.repeat(S.cfg.maxLevel - S.level[i])}</span>` : '';
  let actions = '';
  if (!S.owner[i]) {
    actions = `<button class="btn primary big" data-a="buy" ${me.money < v ? 'disabled' : ''}>Comprar · ${fmt(v)}</button>`;
  } else if (mine) {
    if (!t) {
      actions += `<div class="label-sm">Construir</div><div class="build-grid">` + Object.keys(S.B).map(bt => {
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
    actions += `<button class="btn danger" data-a="sell">Vender al banco · ${fmt(v * S.cfg.sellRatio)}</button>`;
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
    <div class="detail-sub">${esc(where(i))} · ${REGION[S.map.region[i]]}<br>Zona ${S.cfg.zones[z].toLowerCase()} · índice ${esc(S.cities[k].name)} <b data-live="idx">${S.idx[k].toFixed(2)}</b></div>
    <div class="stats">
      <div class="stat"><b data-live="value">${fmt(v)}</b><span>Valor</span></div>
      <div class="stat"><b data-live="inc">${fmt2(income(i))}/s</b><span>Renta</span></div>
      <div class="stat wide"><span>Dueño</span><b class="owner-chip">${owner ? `<span class="pawn" style="background:${owner.color}"></span>${esc(owner.name)}${mine ? ' (vos)' : ''}` : 'Libre'}</b></div>
    </div>
    <div class="actions">${actions}</div>`;
  el.querySelectorAll('[data-a]').forEach(b => b.onclick = () => act(b.dataset.a, i));
  el.querySelectorAll('[data-b]').forEach(b => b.onclick = () => send({ t: 'build', cell: i, type: b.dataset.b }));
}

function detailKey(me) {
  if (S.selCity !== null) { const p = S.cfg.shareBase * S.idx[S.selCity], have = me.shares[S.selCity] || 0; return ['c', S.selCity, have, ...[1, 10, 100].map(n => me.money >= p * n)].join('|'); }
  const i = S.sel, v = value(i);
  const costs = [v, S.btype[i] ? upgradeCost(i) : 0, ...Object.keys(S.B).map(b => buildCost(i, b))];
  return ['p', i, S.owner[i], S.btype[i], S.level[i], S.players.size, Math.round(Math.log(v) * 25), ...costs.map(c => me.money >= c)].join('|');
}
function updateLive(me) {
  const el = $('#detail'), set = (k, t) => { const n = el.querySelector(`[data-live=${k}]`); if (n) n.textContent = t; };
  if (S.selCity !== null) {
    const k = S.selCity, p = S.cfg.shareBase * S.idx[k], c = change(k);
    set('price', fmt2(p)); set('hold', fmt((me.shares[k] || 0) * p)); set('chg', `${c >= 0 ? '+' : ''}${(c * 100).toFixed(1)}%`);
    const sp = $('#spark'); if (sp) drawSpark(sp, S.history[k]); return;
  }
  const i = S.sel; set('value', fmt(value(i))); set('inc', fmt2(income(i)) + '/s'); set('idx', S.idx[S.map.city[i]].toFixed(2));
}

function renderCity(el, me) {
  const k = S.selCity, ct = S.cities[k], p = S.cfg.shareBase * S.idx[k], have = me.shares[k] || 0, c = change(k);
  el.innerHTML = `
    <div class="detail-title">${esc(ct.name)}</div>
    <div class="detail-sub">${ct.cells} parcelas urbanas${ct.tur ? ` · turística (temporada alta en ${ct.season})` : ''}<br>Comprar cuotas sube el índice; vender lo baja.</div>
    <canvas class="spark" id="spark" width="560" height="140"></canvas>
    <div class="stats">
      <div class="stat"><b data-live="price">${fmt2(p)}</b><span>Precio cuota</span></div>
      <div class="stat"><b data-live="chg" class="chg ${c >= 0 ? 'up' : 'down'}">${c >= 0 ? '+' : ''}${(c * 100).toFixed(1)}%</b><span>Último minuto</span></div>
      <div class="stat"><b>${have}</b><span>Tus cuotas</span></div>
      <div class="stat"><b data-live="hold">${fmt(have * p)}</b><span>Tu posición</span></div>
    </div>
    <div class="actions">
      <div class="row">${[1, 10, 100].map(n => `<button class="btn" data-q="${n}" ${me.money < p * n ? 'disabled' : ''}>+${n}</button>`).join('')}</div>
      <div class="row">${[1, 10, 100].map(n => `<button class="btn danger" data-q="-${n}" ${have < n ? 'disabled' : ''}>−${n}</button>`).join('')}</div>
      ${have ? `<button class="btn danger" data-q="-${have}">Vender todo</button>` : ''}
    </div>`;
  el.querySelectorAll('[data-q]').forEach(b => b.onclick = () => send({ t: 'fund', city: k, qty: +b.dataset.q }));
  drawSpark($('#spark'), S.history[k]);
}
function drawSpark(cv, h) {
  const g = cv.getContext('2d'), W = cv.width, H = cv.height; g.clearRect(0, 0, W, H);
  if (!h || h.length < 2) return;
  const min = Math.min(...h), max = Math.max(...h), span = max - min || 0.01;
  const pts = h.map((v, i) => [i / (h.length - 1) * W, H - 10 - (v - min) / span * (H - 20)]);
  const up = h[h.length - 1] >= h[0];
  g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.lineTo(W, H); g.lineTo(0, H); g.closePath();
  g.fillStyle = up ? 'rgba(22,163,74,.15)' : 'rgba(220,38,38,.15)'; g.fill();
  g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.strokeStyle = up ? '#16a34a' : '#dc2626'; g.lineWidth = 3; g.stroke();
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
const MM = 2; // px por parcela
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

// ── entrada ──
$('#nameInput').value = S.name;
function doJoin() {
  S.name = $('#nameInput').value.trim() || 'Inmobiliaria ' + Math.floor(Math.random() * 900 + 100);
  localStorage.setItem('barrios_name', S.name);
  S.joined = true; $('#joinStatus').textContent = 'Cargando Argentina…'; join();
}
$('#joinBtn').onclick = doJoin;
$('#nameInput').addEventListener('keydown', e => e.key === 'Enter' && doJoin());
addEventListener('keydown', e => { if (e.key === 'Escape') { S.sel = S.selCity = null; world.select(null); renderDetail(); } });
$('#myBtn').onclick = () => { // saltar a una parcela tuya
  const mine = []; for (let i = 0; i < S.owner.length; i++) if (S.owner[i] === S.you) mine.push(i);
  if (!mine.length) return toast('Todavía no tenés parcelas');
  S.myIdx = ((S.myIdx ?? -1) + 1) % mine.length; world.focusCell(mine[S.myIdx]); world.onSelect(mine[S.myIdx]);
};

connect();
