// Control de Windows: abrir aplicaciones. Las de la lista permitida se abren sin preguntar; el resto pide permiso.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const cfg = require('./config');
const perms = require('./permissions');

const DENIED = 'El usuario ha denegado el permiso. No lo repitas sin que él lo pida.';
const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// El destino viaja en una variable de entorno, así que no hay forma de inyectar órdenes.
function launch(target) {
  return new Promise(resolve => {
    const p = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command',
      'try{Start-Process -FilePath $env:JARVIS_TARGET -ErrorAction Stop}catch{[Console]::Error.WriteLine($_.Exception.Message);exit 1}'],
    { env: { ...process.env, JARVIS_TARGET: target }, windowsHide: true });
    let err = '';
    p.stderr.on('data', d => { err += d; });
    p.on('error', e => resolve('No se pudo abrir: ' + e.message));
    p.on('close', code => resolve(code ? 'No se pudo abrir: ' + err.trim().slice(0, 200) : 'Abierto.'));
  });
}

// Busca la aplicación por nombre entre los accesos del menú Inicio.
async function findStartMenu(name) {
  const base = ['ProgramData', 'APPDATA'].map(v => process.env[v] && path.join(process.env[v], 'Microsoft', 'Windows', 'Start Menu', 'Programs')).filter(Boolean);
  const words = norm(name).split(/\s+/).filter(Boolean);
  const hits = [];
  async function walk(dir, depth) {
    if (depth > 3) return;
    let entries;
    try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { await walk(full, depth + 1); continue; }
      if (!/\.lnk$/i.test(e.name)) continue;
      const label = e.name.replace(/\.lnk$/i, ''), n = norm(label);
      if (/uninstall|desinstal/.test(n)) continue;
      if (words.every(w => n.includes(w))) hits.push({ name: label, path: full });
    }
  }
  for (const d of base) await walk(d, 0);
  return hits.sort((a, b) => a.name.length - b.name.length)[0] || null;
}

async function openApp(name) {
  const raw = String(name || '').trim();
  if (!raw || /[\r\n]/.test(raw)) return 'Dime qué aplicación quieres abrir.';
  const known = cfg.allowedApps[raw.toLowerCase()];
  const done = r => (r === 'Abierto.' ? `Abriendo ${raw}.` : r);
  if (known) return done(await launch(known));
  let target = raw, label = raw;
  if (path.isAbsolute(raw)) { if (!fs.existsSync(raw)) return 'Esa ruta no existe.'; }
  else if (!/^[a-z][a-z0-9+.-]*:/i.test(raw)) {
    const hit = await findStartMenu(raw);
    if (hit) { target = hit.path; label = `${hit.name}\n${hit.path}`; }
  }
  if (!(await perms.request('open_app', `Abrir el programa:\n${label}`))) return DENIED;
  return done(await launch(target));
}

module.exports = { openApp, DENIED };
