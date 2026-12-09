'use strict';
// Servidor: sirve index.html, style.css, main.js y world.js, maneja el juego online por WebSocket,
// el inicio de sesión con Google y el guardado de la partida.
// Uso:  npm install   y   npm start   → abrir http://localhost:3000
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { Game } = require('./game');
const storage = require('./storage');

const PORT = process.env.PORT || 3000;
// ID de cliente OAuth de Google (es público, no es secreto). Si está vacío, se juega como invitado.
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID ?? '1027293263973-mhjo6mb56qsisn7r2d4p15pin04a31fl.apps.googleusercontent.com';
const LOGIN_REQUIRED = !!GOOGLE_CLIENT_ID && !GOOGLE_CLIENT_ID.startsWith('__') && process.env.ALLOW_GUESTS !== '1';
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
const ADMIN_ENABLED = !!ADMIN_EMAIL && LOGIN_REQUIRED;
const SERVER_INSTANCE_ID = crypto.randomBytes(6).toString('hex');
console.info(`[startup instance=${SERVER_INSTANCE_ID} pid=${process.pid}] Admin configuration:`, JSON.stringify({
  adminEmailPresent: !!ADMIN_EMAIL,
  loginRequired: LOGIN_REQUIRED,
  adminEnabled: ADMIN_ENABLED,
}));
if (!ADMIN_ENABLED) console.warn('⚠️ Configurá ADMIN_EMAIL y el inicio de sesión con Google para poder iniciar la partida.');

// Todo está en la raíz del proyecto; solo se sirven estos archivos al navegador.
const PUB = __dirname;
const PUBLIC_FILES = new Set(['/index.html', '/style.css', '/main.js', '/world.js']);
const THREE_DIR = path.join(__dirname, 'node_modules', 'three');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/config') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ googleClientId: LOGIN_REQUIRED ? GOOGLE_CLIENT_ID : null }));
  }
  if (p === '/health') { res.writeHead(200); return res.end('ok'); }
  if (p === '/') p = '/index.html';
  // Three.js se sirve desde node_modules (no depende de internet)
  if (!p.startsWith('/vendor/three/') && !PUBLIC_FILES.has(p)) { res.writeHead(404); return res.end('No encontrado'); }
  const root = p.startsWith('/vendor/three/') ? THREE_DIR : PUB;
  if (root === THREE_DIR) p = p.slice('/vendor/three'.length);
  const file = path.join(root, path.normalize(p));
  if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('No encontrado'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

// Verifica el "credential" que devuelve el botón de Google
async function verifyGoogle(credential) {
  if (!credential || typeof credential !== 'string' || credential.length > 4096) return null;
  try {
    const r = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(credential));
    if (!r.ok) return null;
    const info = await r.json();
    if (info.aud !== GOOGLE_CLIENT_ID) return null;
    if (!['accounts.google.com', 'https://accounts.google.com'].includes(info.iss)) return null;
    if (Number(info.exp) * 1000 < Date.now()) return null;
    if (String(info.email_verified).toLowerCase() !== 'true') return null;
    return { sub: info.sub, email: info.email, given: info.given_name || (info.name || '').split(' ')[0] || '' };
  } catch (e) { console.error('Google tokeninfo falló:', e.message); return null; }
}

let game;
const sockets = new Map(); // ws -> playerId
let initDiagnosticSequence = 0;

function send(ws, msg) { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); }
function sendTo(playerId, msg) { for (const [ws, id] of sockets) if (id === playerId) send(ws, msg); }
function broadcast(msg) { const s = JSON.stringify(msg); for (const ws of sockets.keys()) if (ws.readyState === 1) ws.send(s); }

async function handleJoin(ws, m) {
  let pl = null;
  // 1) reconexión con la sesión guardada en el navegador
  if (m.token) pl = game.resume(m.token);
  if (pl && ADMIN_ENABLED && !pl.googleEmail) {
    if (!m.credential) return send(ws, { t: 'auth', ok: false, text: 'Volvé a iniciar sesión con Google para validar tu cuenta.' });
    const g = await verifyGoogle(m.credential);
    if (!g || g.sub !== pl.googleSub) return send(ws, { t: 'auth', ok: false, text: 'Iniciá sesión con la misma cuenta de Google vinculada a esta partida.' });
    pl.googleEmail = g.email;
  }
  // 2) inicio de sesión con Google
  if (!pl && m.credential && LOGIN_REQUIRED) {
    const g = await verifyGoogle(m.credential);
    if (!g) return send(ws, { t: 'auth', ok: false, text: 'No pude verificar tu cuenta de Google. Probá de nuevo.' });
    pl = game.joinGoogle(g.sub, m.name || g.given, g.email);
  }
  // 3) invitado (solo si no hace falta Google, p. ej. jugando en tu compu)
  if (!pl && !LOGIN_REQUIRED) pl = game.joinGuest(m.name);
  if (!pl) return send(ws, { t: 'auth', ok: false, text: 'Iniciá sesión con Google para jugar.' });
  pl.isAdmin = !!(ADMIN_ENABLED && pl.googleEmail && pl.googleEmail.toLowerCase() === ADMIN_EMAIL);
  if (m.name && String(m.name).trim()) pl.name = String(m.name).trim().slice(0, 18);
  pl.online = true;
  sockets.set(ws, pl.id);
  const diagnosticId = `${SERVER_INSTANCE_ID}-${++initDiagnosticSequence}`;
  const initMessage = { ...game.initFor(pl), adminConfigured: ADMIN_ENABLED, diagnosticId };
  console.info(`[join-init instance=${SERVER_INSTANCE_ID} pid=${process.pid}]`, JSON.stringify({
    diagnosticId,
    adminEnabled: ADMIN_ENABLED,
    adminConfigured: initMessage.adminConfigured,
    initType: initMessage.t,
  }));
  send(ws, initMessage);
}

function attach() {
  const wss = new WebSocketServer({ server });
  wss.on('connection', ws => {
    sockets.set(ws, null);
    ws.on('message', async raw => {
      let m; try { m = JSON.parse(raw); } catch { return; }
      if (m.t === 'join') return handleJoin(ws, m);
      if (m.t === 'ping') return;
      const pl = game.players.get(sockets.get(ws));
      if (!pl) return;
      if (game.podium) {
        if (m.t !== 'reset') return;
        game.reset(); await storage.save(game.save());
        for (const [s, id] of sockets) if (id) { const p = game.players.get(id); p.online = true; send(s, { ...game.initFor(p), fresh: true }); }
        return;
      }
      if (!game.started && m.t !== 'start') {
        send(ws, { t: 'error', text: 'La partida todavía no comenzó' });
        return;
      }
      let err = null;
      const i = Number(m.cell);
      switch (m.t) {
        case 'start': err = game.start(pl); break;
        case 'buy': err = game.buy(pl, i); break;
        case 'sell': err = game.sell(pl, i); break;
        case 'build': err = game.build(pl, i, m.type); break;
        case 'bid': err = game.bid(pl, String(m.auctionId)); break;
        case 'upgrade': err = game.upgrade(pl, i); break;
        case 'demolish': err = game.demolish(pl, i); break;
        case 'fund': err = game.fund(pl, Number(m.city), m.qty); break;
        case 'stock': err = game.trade(pl, String(m.co), m.qty); break;
        case 'rename': err = game.rename(pl, m.name); break;
        case 'offer': err = game.offer(pl, { ...m, cell: i }); if (!err) send(ws, { t: 'toast', text: 'Oferta enviada' }); break;
        case 'reply': err = game.reply(pl, m.offerId, m.accept); break;
        default: return;
      }
      if (err) send(ws, { t: 'error', text: err });
      else send(ws, { t: 'ok', action: m.t, ...(m.t === 'bid' ? {} : { cell: i }) });
      pushState();
    });
    ws.on('close', () => {
      const id = sockets.get(ws); sockets.delete(ws);
      if (id && ![...sockets.values()].includes(id)) game.leave(id);
    });
  });
}

function flushEvents() {
  for (const e of game.events) { if (e.to) sendTo(e.to, e); else broadcast(e); }
  game.events.length = 0;
}
function pushState() {
  flushEvents();
  const cells = game.takeChanges(); if (cells.length) broadcast({ t: 'cells', cells });
  broadcast({ t: 'state', ...game.snapshot() });
}

async function main() {
  // Reintentos: a veces el DNS/la base tarda en responder al arrancar.
  let saved = null, ok = false;
  for (let i = 1; i <= 8 && !ok; i++) {
    try { await storage.init(); saved = await storage.load(); ok = true; }
    catch (e) {
      console.error(`Base de datos (intento ${i}/8): ${e.message}`);
      await new Promise(r => setTimeout(r, 4000 * i));
    }
  }
  if (!ok) { storage.disableSaving(); console.error('⚠️ Sin base de datos: la partida NO se va a guardar (para no pisar la guardada).'); }
  game = new Game(saved);
  attach();
  setInterval(() => { game.tick(); pushState(); }, 1000);
  setInterval(() => storage.save(game.save()), storage.usesDb() ? 20000 : 15000);
  let closing = false;
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, async () => {
    if (closing) return; closing = true;
    console.log('Guardando antes de cerrar…');
    await storage.save(game.save());
    process.exit(0);
  });
  server.listen(PORT, () => console.log(`🏙️  Juego corriendo en http://localhost:${PORT}${LOGIN_REQUIRED ? ' (con Google)' : ' (modo invitado)'}`));
}
main();
