// Cliente principal: WebSocket, estado local, HUD y acciones del jugador
import { World } from './world.js';

const $ = (q, el = document) => el.querySelector(q);
const money = n => '$' + Math.round(n || 0).toLocaleString('es-AR');

const S = {
  me: null, room: null, data: null, map: null,
  owner: [], btype: [], level: [], idx: [],
  players: [], active: null, selected: -1,
  season: 'verano', dayPhase: 0, round: 1, maxRounds: 4, roundLeft: 300,
  offers: [],
};

// Audio mínimo generado por Web Audio API (sin archivos externos)
const audio = (() => {
  let ctx, muted = false;
  const play = (freqs, dur = 0.09, type = 'triangle', vol = 0.08) => {
    if (muted) return;
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      const now = ctx.currentTime;
      freqs.forEach((f, idx) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = type; o.frequency.value = f;
        g.gain.setValueAtTime(vol, now + idx * dur * 0.7);
        g.gain.exponentialRampToValueAtTime(0.0005, now + idx * dur * 0.7 + dur);
        o.connect(g); g.connect(ctx.destination);
        o.start(now + idx * dur * 0.7); o.stop(now + idx * dur * 0.7 + dur + 0.02);
      });
    } catch {}
  };
  return {
    bid: () => play([520, 680], 0.07),
    win: () => play([523, 659, 784, 1046], 0.11),
    coin: () => play([880, 1175], 0.07, 'sine', 0.06),
    build: () => play([330, 440, 554], 0.08),
    card: () => play([392, 349, 440], 0.12),
    toggle: () => { muted = !muted; return muted; }
  };
})();

const world = new World($('#scene'));

// ------------ Reconstrucción determinista del mapa idéntica a game.js ------------
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function generateMap(seed, DATA, W = 72, H = 56) {
  const { provinces: PROVINCES, cities: CITIES } = DATA;
  const rng = mulberry32(seed), N = W * H, cells = new Array(N), grid = new Int32Array(N).fill(-1);
  const wNoise = Array.from({ length: H }, (_, r) => Math.sin(r * 0.21 + seed) * 2.4 + Math.cos(r * 0.08) * 3.1);
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    const i = r * W + c, nx = c / W, ny = r / H;
    const west = 0.14 + Math.max(0, (ny - 0.5) * 0.16) + wNoise[r] / W;
    let east = 0.87 - Math.pow(Math.max(0, ny - 0.15), 1.45) * 0.42 + Math.sin(r * 0.16) * 0.03;
    if (ny > 0.30 && ny < 0.44) east -= 0.06 * Math.sin(((ny - 0.30) / 0.14) * Math.PI);
    if (ny > 0.78) east -= (ny - 0.78) * 0.6;
    if (nx < west || nx > east || ny < 0.03 || ny > 0.965) continue;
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
  const cityCells = CITIES.map((ct, idx) => {
    let bestI = -1, bestD = 1e9;
    for (let i = 0; i < N; i++) if (cells[i]) { const d = Math.hypot(cells[i].nx - ct.x, cells[i].ny - ct.y); if (d < bestD) { bestD = d; bestI = i; } }
    return { idx, i: bestI, radius: ct.radius };
  });
  for (let i = 0; i < N; i++) {
    const cell = cells[i]; if (!cell) continue;
    let bestC = -1, bestD = 99, bestR = 1;
    for (const cc of cityCells) { if (cc.i < 0) continue; const d = Math.hypot(cell.c - cells[cc.i].c, cell.r - cells[cc.i].r); if (d < bestD) { bestD = d; bestC = cc.idx; bestR = cc.radius; } }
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

// ------------ Cálculos locales idénticos al servidor ------------
function cellPrice(i) { const c = S.map.cells[i]; return c ? Math.round(c.basePrice * (S.idx[c.province] || 1)) : 0; }
function cellValue(i) {
  let v = cellPrice(i); const t = S.btype[i];
  if (t) v += S.data.buildings[t].cost * (1 + (S.level[i] || 0) * 0.65 * 0.85);
  return Math.round(v);
}
function squareBlock(i, o) {
  const { W, cells, grid } = S.map, c = cells[i].c, r = cells[i].r;
  for (const dc of [-1, 0]) for (const dr of [-1, 0]) {
    let ok = true;
    for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { 
      const j = grid[(r + dr + y) * W + c + dc + x]; 
      if (c + dc + x < 0 || j == null || j < 0 || S.owner[j] !== o) { ok = false; break; } 
    }
    if (ok) return true;
  }
  return false;
}
function income(i, type = S.btype[i], lvl = S.level[i] || 0, owner = S.owner[i]) {
  if (!type || !owner) return 0;
  const cell = S.map.cells[i], b = S.data.buildings[type];
  let mult = 1 + lvl * 0.55;
  if (b.ideal.includes(cell.zone)) mult *= 1.32;
  if (S.season === 'verano' && (type === 'hotel' || cell.zone === 'turistica')) mult *= 1.38;
  if (S.season === 'invierno' && (type === 'fabrica' || type === 'oficinas')) mult *= 1.22;
  if (cell.river || cell.coast) mult *= 1.12;
  const { W, H, grid } = S.map;
  for (const [dc, dr] of [[1,0],[-1,0],[0,1],[0,-1]]) {
    const nc = cell.c + dc, nr = cell.r + dr;
    if (nc < 0 || nc >= W || nr < 0 || nr >= H) continue;
    const j = grid[nr * W + nc]; if (j < 0 || !S.btype[j]) continue;
    if (S.owner[j] === owner) mult *= 1.05;
    if ((type === 'hotel' && S.btype[j] === 'bar') || (type === 'bar' && S.btype[j] === 'hotel')) mult *= 1.12;
    if ((type === 'vinedo' && S.btype[j] === 'hotel') || (type === 'casa' && S.btype[j] === 'bar')) mult *= 1.08;
  }
  let inc = Math.round(b.rent * mult * (S.idx[cell.province] || 1));
  const night = (S.dayPhase || 0) >= (480 / 720);
  if (!night && (type === 'oficinas' || type === 'campo')) inc *= 1.3;
  if (night && (type === 'bar' || type === 'hotel')) inc *= 1.3;
  if (squareBlock(i, owner)) inc *= 1.5;
  const provs = new Set(), cities = new Set();
  for (let k = 0; k < S.owner.length; k++) if (S.owner[k] === owner) { const c = S.map.cells[k]; provs.add(c.province); if (S.btype[k]) cities.add(c.city); }
  inc *= 1 + (cities.size >= 3 ? 0.3 : cities.size === 2 ? 0.15 : 0);
  if (S.data.provinces.every((p, n) => p.region !== S.data.provinces[cell.province].region || provs.has(n))) inc *= 1.05;
  return Math.round(inc);
}

// ------------ Conexión WebSocket ------------
let ws;
function send(msg) { if (ws?.readyState === 1) ws.send(JSON.stringify(msg)); }

function connect(name, room) {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}`);
  ws.onopen = () => send({ type: 'join', name, room });
  ws.onmessage = e => onMessage(JSON.parse(e.data));
  ws.onclose = () => {
    $('#netStatus').textContent = 'Reconectando…';
    setTimeout(() => connect(name, S.room || room), 1500);
  };
}

function applyState(m) {
  S.room = m.code; S.round = m.round; S.maxRounds = m.maxRounds; S.roundLeft = m.roundLeft;
  S.season = m.season; S.dayPhase = m.dayPhase ?? 0; S.idx = m.idx; S.players = m.players; S.active = m.active;
  if (world.setDayPhase) world.setDayPhase(S.dayPhase);
  S.map = generateMap(m.seed, S.data);
  const N = S.map.W * S.map.H;
  S.owner = new Array(N).fill(null); S.btype = new Array(N).fill(null); S.level = new Array(N).fill(0);
  for (const [i, o, t, l] of m.cells) { S.owner[i] = o; S.btype[i] = t; S.level[i] = l; }
  world.build(S.map, S.data);
  world.setPlayerColors(S.players);
  for (const [i, o, t, l] of m.cells) world.updateCell(i, o, t, l);
  $('#lobby').classList.add('hidden');
  $('#hud').classList.remove('hidden');
  $('#roomCode').textContent = m.code;
  $('#netStatus').textContent = 'En línea';
  if (m.lastEvent) showEvent(m.lastEvent);
  if (S.selected < 0) {
    // enfocar una parcela libre céntrica al entrar
    const center = S.map.cells.find(c => c && c.city === 0 && c.zone === 'centro') || S.map.cells.find(Boolean);
    if (center) { selectCell(center.i); world.focusCell(center.i, 30); }
  } else renderInspector();
  renderTop(); renderPlayers(); renderAuction(); renderAlbum();
}

function onMessage(m) {
  if (m.type === 'welcome') {
    S.me = m.id; S.data = m.data;
    applyState(m.state);
  } else if (m.type === 'state') {
    applyState(m.state);
  } else if (m.type === 'tick') {
    S.players = m.players; S.idx = m.idx; S.active = m.active; S.season = m.season;
    S.dayPhase = m.dayPhase ?? S.dayPhase;
    if (world.setDayPhase) world.setDayPhase(S.dayPhase);
    S.roundLeft = Math.max(0, S.roundLeft - 1);
    world.setPlayerColors(S.players);
    for (const ev of m.events) {
      if (ev.type === 'auction_end') {
        if (ev.winner) {
          S.owner[ev.cell] = ev.winner;
          world.updateCell(ev.cell, ev.winner, null, 0, true, ev.winner === S.me);
          if (ev.winner === S.me) { audio.win(); toast(`¡Ganaste el remate por ${money(ev.price)}!`); }
          else toast(`${ev.winnerName} ganó una parcela por ${money(ev.price)}`);
        } else toast('Remate desierto');
        if (S.selected === ev.cell) renderInspector();
      } else if (ev.type === 'rent' && ev.payouts[S.me]) {
        audio.coin();
        toast(`+${money(ev.payouts[S.me])} por alquileres`, 'good');
      } else if (ev.type === 'card') {
        audio.card(); showEvent(ev.card);
      } else if (ev.type === 'round') {
        S.round = ev.round; S.roundLeft = 300;
        toast(`Ronda ${ev.round}/${S.maxRounds} · Bono de ronda acreditado`, 'good');
      } else if (ev.type === 'game_over') {
        showPodium(ev.podium);
      } else if (ev.type === 'reset') {
        $('#podium').classList.add('hidden');
        toast('Nueva partida iniciada');
      }
    }
    if (m.podium) showPodium(m.podium, m.endLeft);
    renderTop(); renderPlayers(); renderAuction(); renderAlbum();
    if (S.selected >= 0) renderInspector();
  } else if (m.type === 'auction') {
    S.active = m.lot; audio.bid();
    if (m.reason === 'start') {
      const c = S.map.cells[m.lot.cell];
      toast(`${m.lot.leaderName} abrió remate en ${S.data.cities[c.city]?.name || S.data.provinces[c.province].name}`);
      world.focusCell(m.lot.cell, 24);
      selectCell(m.lot.cell);
    }
    renderAuction();
  } else if (m.type === 'cell_update') {
    S.owner[m.cell] = m.owner; S.btype[m.cell] = m.btype; S.level[m.cell] = m.level;
    world.updateCell(m.cell, m.owner, m.btype, m.level, true, m.owner === S.me && !!m.btype);
    if (m.owner === S.me && m.btype) audio.build();
    if (S.selected === m.cell) renderInspector();
  } else if (m.type === 'offer') {
    S.offers.push(m.offer); renderOffers();
  } else if (m.type === 'offer_done') {
    S.offers = S.offers.filter(o => o.id !== m.offer.id); renderOffers();
    toast(m.accepted ? 'Trato cerrado entre jugadores' : 'Oferta rechazada');
  } else if (m.type === 'chat') {
    addChat(m);
  } else if (m.type === 'err') {
    toast(m.msg, 'bad');
  }
}

// ------------ Renderizado del HUD ------------
function me() { return S.players.find(p => p.id === S.me); }

function renderTop() {
  const m = me();
  if (m) {
    $('#myCash').textContent = money(m.cash);
    $('#myIncome').textContent = `+${money(m.income)} / 5s`;
    $('#myScore').textContent = money(m.score);
  }
  $('#round').textContent = `Ronda ${S.round}/${S.maxRounds}`;
  const mm = String(Math.floor(S.roundLeft / 60)).padStart(2, '0'), ss = String(S.roundLeft % 60).padStart(2, '0');
  $('#clock').textContent = `${mm}:${ss}`;
  const isNight = (S.dayPhase || 0) >= (480 / 720);
  $('#season').textContent = (S.season === 'verano' ? '☀️ Verano' : '❄️ Invierno') + (isNight ? ' · 🌙 Noche' : ' · 🌤️ Día');
}

function renderPlayers() {
  $('#playersList').innerHTML = S.players.map((p, idx) => `
    <div class="prow ${p.id === S.me ? 'me' : ''}" data-p="${p.id}">
      <span class="dot" style="background:${p.color}"></span>
      <span class="pname">${idx === 0 ? '👑 ' : ''}${esc(p.name)}${p.connected ? '' : ' (off)'}</span>
      <span class="pscore">${money(p.score)}</span>
    </div>`).join('');
}

function renderAuction() {
  const box = $('#auctionBox'), a = S.active;
  if (!a) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  const c = S.map.cells[a.cell], prov = S.data.provinces[c.province], city = S.data.cities[c.city];
  $('#aucPlace').textContent = `${city ? city.name + ' · ' : ''}${prov.name} (${c.zone})`;
  $('#aucTimer').textContent = `${a.left}s`;
  $('#aucTimer').classList.toggle('urgent', a.left <= 6);
  $('#aucPrice').textContent = money(a.price);
  $('#aucLeader').innerHTML = `<span class="dot" style="background:${a.leaderColor}"></span> ${esc(a.leaderName)}`;
  const step = 1000;
  $('#btnBid1').textContent = `+${money(step)}`;
  $('#btnBid5').textContent = `+${money(step * 5)}`;
  $('#btnBid1').onclick = () => send({ type: 'bid', amount: a.price + step });
  $('#btnBid5').onclick = () => send({ type: 'bid', amount: a.price + step * 5 });
}

function renderAlbum() {
  const m = me(); if (!m || !S.data) return;
  const owned = new Set(), built = new Set();
  for (let i = 0; i < S.owner.length; i++) if (S.owner[i] === S.me) { owned.add(S.map.cells[i].province); if (S.btype[i]) built.add(S.map.cells[i].province); }
  $('#albumMeta').textContent = `${owned.size}/${S.data.provinces.length} · ${m.routes || 0} rutas`;
  $('#albumGrid').innerHTML = S.data.provinces.map((p, idx) => {
    const v = Math.round(((S.idx[idx] || 1) - 1) * 100);
    const cls = built.has(idx) ? 'built' : owned.has(idx) ? 'owned' : '';
    return `<div class="pchip ${cls}" title="${p.name} · índice ${v >= 0 ? '+' : ''}${v}%"><span>${p.code}</span><b>${v >= 0 ? '+' : ''}${v}%</b></div>`;
  }).join('');
}

function selectCell(i) {
  S.selected = i;
  world.selectCell(i);
  renderInspector();
}

function renderInspector() {
  const el = $('#inspector');
  if (S.selected < 0 || !S.map.cells[S.selected]) { el.innerHTML = '<div class="muted">Tocá cualquier parcela del mapa para inspeccionar, rematar o construir.</div>'; return; }
  const i = S.selected, c = S.map.cells[i], prov = S.data.provinces[c.province], city = S.data.cities[c.city];
  const ownerId = S.owner[i], owner = S.players.find(p => p.id === ownerId);
  const price = cellPrice(i), t = S.btype[i], lvl = S.level[i] || 0;
  const idxPct = Math.round(((S.idx[c.province] || 1) - 1) * 100);

  let html = `
    <div class="ins-head">
      <div>
        <div class="ins-title">${city ? city.name : prov.name}</div>
        <div class="ins-sub">${prov.name} · Zona <b>${c.zone}</b>${c.river ? ' · Río' : ''}${c.coast ? ' · Costa' : ''}</div>
      </div>
      <span class="pill ${idxPct >= 0 ? 'up' : 'dn'}">${idxPct >= 0 ? '+' : ''}${idxPct}%</span>
    </div>
    <div class="kv">
      <div><span>Valor suelo</span><b>${money(price)}</b></div>
      <div><span>Dueño</span><b>${owner ? `<span class="dot" style="background:${owner.color}"></span>${esc(owner.name)}` : 'Libre (Estado)'}</b></div>
    </div>`;

  if (!ownerId) {
    html += `
      <div class="ins-actions">
        <button class="btn primary wide" id="actStartAuc">🔨 Iniciar remate (${money(price)})</button>
      </div>`;
  } else if (ownerId === S.me) {
    if (!t) {
      html += `<div class="sec-label">Construir en esta parcela</div><div class="build-grid">` +
        Object.entries(S.data.buildings).map(([k, b]) => {
          const est = income(i, k, 0, S.me);
          const ideal = b.ideal.includes(c.zone);
          return `<button class="bcard ${ideal ? 'ideal' : ''}" data-b="${k}">
            <div class="bname">${b.icon} ${b.name}${ideal ? ' ★' : ''}</div>
            <div class="bmeta">${money(b.cost)} · <span>+${money(est)}/5s</span></div>
          </button>`;
        }).join('') + `</div>`;
    } else {
      const b = S.data.buildings[t], inc = income(i);
      const upCost = Math.round(b.cost * 0.65 * (lvl + 1));
      const nextInc = lvl < 3 ? income(i, t, lvl + 1, S.me) : inc;
      html += `
        <div class="built-box">
          <div><b>${b.icon} ${b.name}</b> · Nivel ★${lvl}/3</div>
          <div class="good">Renta actual: +${money(inc)} cada 5s${squareBlock(i, S.me) ? ' · <b>Manzana 2×2 (×1.5)</b>' : ''}</div>
        </div>
        <div class="ins-actions">
          ${lvl < 3 ? `<button class="btn primary" id="actUp">⬆️ Mejorar (${money(upCost)} → +${money(nextInc)}/5s)</button>` : '<span class="muted">Nivel máximo alcanzado</span>'}
          <button class="btn ghost" id="actSell">Vender al banco (${money(Math.round(cellValue(i) * 0.72))})</button>
        </div>`;
    }
    const rivals = S.players.filter(p => p.id !== S.me);
    if (rivals.length) {
      html += `<div class="offer-row">
        <select id="offTo">${rivals.map(r => `<option value="${r.id}">${esc(r.name)}</option>`).join('')}</select>
        <input id="offPrice" type="number" step="1000" value="${Math.round(cellValue(i) * 1.15)}"/>
        <button class="btn" id="actOffer">Ofrecer</button>
      </div>`;
    }
  } else {
    html += `<div class="muted" style="margin-top:8px">${t ? `${S.data.buildings[t].icon} ${S.data.buildings[t].name} ★${lvl} · Renta +${money(income(i))}/5s` : 'Terreno sin construir'}</div>`;
  }

  el.innerHTML = html;
  $('#actStartAuc', el)?.addEventListener('click', () => send({ type: 'start_auction', cell: i, bid: price }));
  el.querySelectorAll('[data-b]').forEach(btn => btn.addEventListener('click', () => send({ type: 'build', cell: i, building: btn.dataset.b })));
  $('#actUp', el)?.addEventListener('click', () => send({ type: 'upgrade', cell: i }));
  $('#actSell', el)?.addEventListener('click', () => send({ type: 'sell', cell: i }));
  $('#actOffer', el)?.addEventListener('click', () => send({ type: 'offer', to: $('#offTo', el).value, cell: i, price: +$('#offPrice', el).value }));
}

function renderOffers() {
  const box = $('#offersBox');
  if (!S.offers.length) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  box.innerHTML = S.offers.map(o => {
    const c = S.map.cells[o.cell], name = S.data.cities[c.city]?.name || S.data.provinces[c.province].name;
    return `<div class="offer-card">
      <div><b>${esc(o.fromName)}</b> te ofrece parcela en <b>${name}</b> por <b>${money(o.price)}</b></div>
      <div class="ins-actions">
        <button class="btn primary" data-acc="${o.id}">Aceptar</button>
        <button class="btn ghost" data-rej="${o.id}">Rechazar</button>
      </div>
    </div>`;
  }).join('');
  box.querySelectorAll('[data-acc]').forEach(b => b.onclick = () => send({ type: 'offer_reply', id: b.dataset.acc, accept: true }));
  box.querySelectorAll('[data-rej]').forEach(b => b.onclick = () => send({ type: 'offer_reply', id: b.dataset.rej, accept: false }));
}

function showEvent(card) {
  const el = $('#eventBanner');
  el.className = `event-banner ${card.kind}`;
  el.innerHTML = `<b>📰 ${esc(card.title)}:</b> ${esc(card.detail)}`;
  el.classList.remove('hidden');
  clearTimeout(showEvent.t);
  showEvent.t = setTimeout(() => el.classList.add('hidden'), 11000);
}

function showPodium(podium, endLeft = 20) {
  $('#podium').classList.remove('hidden');
  $('#podiumSub').textContent = `Nueva partida en ${endLeft}s…`;
  $('#podiumList').innerHTML = podium.map((p, idx) => `
    <div class="pod-row"><span>${['🥇','🥈','🥉'][idx] || `#${idx+1}`}</span><span class="dot" style="background:${p.color}"></span><b>${esc(p.name)}</b><span>${money(p.score)}</span></div>`).join('');
}

function addChat(m) {
  const log = $('#chatLog');
  const d = document.createElement('div');
  d.innerHTML = `<span class="dot" style="background:${m.color}"></span><b>${esc(m.name)}:</b> ${esc(m.text)}`;
  log.appendChild(d); log.scrollTop = log.scrollHeight;
  while (log.children.length > 40) log.firstChild.remove();
}

function toast(msg, cls = '') {
  const box = $('#toasts'), d = document.createElement('div');
  d.className = `toast ${cls}`; d.textContent = msg;
  box.appendChild(d);
  setTimeout(() => d.classList.add('out'), 3400);
  setTimeout(() => d.remove(), 3900);
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));

// ------------ Eventos de entrada ------------
world.onSelect = i => selectCell(i);
world.onHover = i => {
  const tip = $('#hoverTip');
  if (i < 0 || !S.map?.cells[i]) { tip.classList.add('hidden'); return; }
  const c = S.map.cells[i], city = S.data.cities[c.city]?.name, prov = S.data.provinces[c.province].name;
  const o = S.players.find(p => p.id === S.owner[i]), t = S.btype[i];
  tip.classList.remove('hidden');
  tip.textContent = `${city ? city + ' · ' : ''}${prov} (${c.zone}) · ${t ? S.data.buildings[t].name + ' ★' + (S.level[i]||0) : money(cellPrice(i))}${o ? ' · ' + o.name : ''}`;
};

$('#joinForm').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('#inName').value.trim() || 'Jugador';
  const room = $('#inRoom').value.trim().toUpperCase();
  localStorage.setItem('barrios_name', name);
  connect(name, room);
});
$('#inName').value = localStorage.getItem('barrios_name') || '';

$('#chatForm').addEventListener('submit', e => {
  e.preventDefault();
  const inp = $('#chatInput'); if (!inp.value.trim()) return;
  send({ type: 'chat', text: inp.value.trim() }); inp.value = '';
});

$('#btnResetCam').onclick = () => world.resetCamera();
$('#btnMute').onclick = e => { e.target.textContent = audio.toggle() ? '🔇' : '🔊'; };
$('#btnCopyRoom').onclick = () => { navigator.clipboard?.writeText(S.room); toast(`Código ${S.room} copiado`); };
$('#btnGoAuction').onclick = () => { if (S.active) { selectCell(S.active.cell); world.focusCell(S.active.cell, 24); } };

// Atajos de teclado: Espacio = pujar +$1000, R = iniciar remate en parcela libre seleccionada
window.addEventListener('keydown', e => {
  if (document.activeElement.tagName === 'INPUT') return;
  if (e.code === 'Space' && S.active) { e.preventDefault(); send({ type: 'bid', amount: S.active.price + 1000 }); }
  if (e.key.toLowerCase() === 'r' && S.selected >= 0 && !S.owner[S.selected]) send({ type: 'start_auction', cell: S.selected, bid: cellPrice(S.selected) });
});
