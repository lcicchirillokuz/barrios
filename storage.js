'use strict';
// ─────────────────────────────────────────────────────────────
//  Guardado de la partida.
//  - Si existe la variable DATABASE_URL (Postgres, ej. Neon gratis) guarda ahí:
//    así la partida sobrevive aunque el servidor de Render se duerma o se reinicie.
//  - Si no, guarda en data/partida.json (para jugar en tu compu).
// ─────────────────────────────────────────────────────────────
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, 'data', 'partida.json');
// borra espacios y caracteres invisibles que se cuelan al copiar y pegar
const DB_URL = (process.env.DATABASE_URL || '').replace(/[\s'"\u200B-\u200D\uFEFF]/g, '');
let pool = null;

async function init() {
  if (!DB_URL) { console.log('💾 Guardado local en data/partida.json'); return; }
  if (pool) { try { await pool.end(); } catch {} pool = null; }
  const { Pool } = require('pg');
  const u = new URL(DB_URL); u.searchParams.delete('sslmode'); u.searchParams.delete('channel_binding');
  const host = u.hostname;
  const cfg = { connectionString: u.toString(), ssl: { rejectUnauthorized: false, servername: host }, max: 2, idleTimeoutMillis: 20000 };
  // Algunos servidores (Render) no resuelven bien el DNS de Neon: probamos con DNS públicos.
  try { await require('dns').promises.lookup(host); }
  catch {
    const r = new (require('dns').promises.Resolver)(); r.setServers(['1.1.1.1', '8.8.8.8']);
    const ips = await r.resolve4(host);
    console.log('DNS alternativo para la base:', ips[0]);
    // Conectamos por IP; Neon identifica el proyecto por SNI (servername) y por la opción endpoint.
    u.hostname = ips[0];
    u.searchParams.set('options', 'endpoint=' + host.split('.')[0]);
    cfg.connectionString = u.toString();
  }
  pool = new Pool(cfg);
  pool.on('error', e => console.error('Postgres:', e.message));
  await pool.query('CREATE TABLE IF NOT EXISTS partidas (id TEXT PRIMARY KEY, data JSONB NOT NULL, updated TIMESTAMPTZ NOT NULL DEFAULT now())');
  console.log('💾 Guardado en base de datos Postgres');
}
function disableSaving() { disabled = true; pool = null; }

async function load() {
  if (pool) {
    const r = await pool.query("SELECT data FROM partidas WHERE id = 'main'");
    return r.rows[0]?.data || null;
  }
  try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return null; }
}

let saving = false, disabled = false;
async function save(obj) {
  if (saving || disabled) return; saving = true;
  try {
    const json = JSON.stringify(obj);
    if (pool) {
      await pool.query("INSERT INTO partidas (id, data, updated) VALUES ('main', $1, now()) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated = now()", [json]);
    } else {
      fs.mkdirSync(path.dirname(FILE), { recursive: true });
      fs.writeFileSync(FILE + '.tmp', json); fs.renameSync(FILE + '.tmp', FILE);
    }
  } catch (e) { console.error('No pude guardar la partida:', e.message); }
  finally { saving = false; }
}

module.exports = { init, load, save, disableSaving, usesDb: () => !!pool };
