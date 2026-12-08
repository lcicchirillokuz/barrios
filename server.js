'use strict';
// Servidor: sirve la carpeta public/ y maneja el juego online por WebSocket.
// Uso:  npm install   y   npm start   → abrir http://localhost:3000
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const { Game } = require('./game');

const PORT = process.env.PORT || 3000;
const PUB = path.join(__dirname, 'public');
const THREE_DIR = path.join(__dirname, 'node_modules', 'three');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  // Three.js se sirve desde node_modules (no depende de internet)
  const root = p.startsWith('/vendor/three/') ? THREE_DIR : PUB;
  if (root === THREE_DIR) p = p.slice('/vendor/three'.length);
  const file = path.join(root, path.normalize(p));
  if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('No encontrado'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});

// Partida guardada en data/partida.json (se guarda cada 15 s y al cerrar)
const SAVE = path.join(__dirname, 'data', 'partida.json');
let saved = null;
try { saved = JSON.parse(fs.readFileSync(SAVE, 'utf8')); } catch {}
const game = new Game(saved);
function saveGame() {
  try { fs.mkdirSync(path.dirname(SAVE), { recursive: true }); fs.writeFileSync(SAVE + '.tmp', JSON.stringify(game.save())); fs.renameSync(SAVE + '.tmp', SAVE); }
  catch (e) { console.error('No pude guardar la partida:', e.message); }
}
setInterval(saveGame, 15000);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { saveGame(); process.exit(0); });
const wss = new WebSocketServer({ server });
const sockets = new Map(); // ws -> playerId

function send(ws, msg) { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); }
function sendTo(playerId, msg) { for (const [ws, id] of sockets) if (id === playerId) send(ws, msg); }
function broadcast(msg) { const s = JSON.stringify(msg); for (const ws of sockets.keys()) if (ws.readyState === 1) ws.send(s); }

wss.on('connection', ws => {
  sockets.set(ws, null);
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'join') {
      const pl = game.join(m.token, m.name);
      sockets.set(ws, pl.id);
      send(ws, game.initFor(pl));
      return;
    }
    const pl = game.players.get(sockets.get(ws));
    if (!pl) return;
    let err = null;
    const i = Number(m.cell);
    switch (m.t) {
      case 'buy': err = game.buy(pl, i); break;
      case 'sell': err = game.sell(pl, i); break;
      case 'build': err = game.build(pl, i, m.type); break;
      case 'upgrade': err = game.upgrade(pl, i); break;
      case 'demolish': err = game.demolish(pl, i); break;
      case 'fund': err = game.fund(pl, Number(m.city), m.qty); break;
      case 'offer': err = game.offer(pl, { ...m, cell: i }); if (!err) send(ws, { t: 'toast', text: 'Oferta enviada' }); break;
      case 'reply': err = game.reply(pl, m.offerId, m.accept); break;
      default: return;
    }
    if (err) send(ws, { t: 'error', text: err });
    else send(ws, { t: 'ok', action: m.t, cell: i });
    pushState();
  });
  ws.on('close', () => {
    const id = sockets.get(ws); sockets.delete(ws);
    if (id && ![...sockets.values()].includes(id)) game.leave(id);
  });
});

function flushEvents() {
  for (const e of game.events) {
    if (e.to) sendTo(e.to, e); else broadcast(e);
  }
  game.events.length = 0;
}
function pushState() {
  flushEvents();
  const cells = game.takeChanges(); if (cells.length) broadcast({ t: 'cells', cells });
  broadcast({ t: 'state', ...game.snapshot() });
}

setInterval(() => { game.tick(); pushState(); }, 1000);

server.listen(PORT, () => console.log(`🏙️  Juego corriendo en http://localhost:${PORT}`));
