// Buscar y abrir archivos e imágenes (solo carpetas personales; nunca programas ni scripts).
const fs = require('fs');
const path = require('path');
const { app, shell } = require('electron');

const BLOCKED = /\.(exe|bat|cmd|com|msi|ps1|vbs|vbe|js|jse|wsf|scr|lnk|reg|dll|jar|hta|cpl|msc)$/i;
const IMAGES = /\.(png|jpe?g|gif|webp|bmp|svg|heic)$/i;
const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function roots() {
  const out = [];
  for (const n of ['desktop', 'documents', 'downloads', 'pictures', 'videos', 'music']) {
    try { const p = app.getPath(n); if (p && !out.includes(p)) out.push(p); } catch { /* no existe */ }
  }
  return out;
}

async function findFiles(query = '', type = 'any') {
  const words = norm(String(query)).split(/\s+/).filter(Boolean);
  const found = [];
  let seen = 0;
  async function walk(dir, depth) {
    if (depth > 5 || seen > 30000) return;
    let entries;
    try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      seen++;
      if (e.name.startsWith('.') || e.name === 'node_modules') continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { await walk(full, depth + 1); continue; }
      if (BLOCKED.test(e.name) || (type === 'images' && !IMAGES.test(e.name))) continue;
      const n = norm(e.name);
      if (words.every(w => n.includes(w))) {
        try { const st = await fs.promises.stat(full); found.push({ path: full, name: e.name, modified: st.mtime.toISOString().slice(0, 10), mt: st.mtimeMs }); } catch { /* ignorar */ }
      }
    }
  }
  for (const r of roots()) await walk(r, 0);
  return found.sort((a, b) => b.mt - a.mt).slice(0, 15).map(({ mt, ...x }) => x);
}

async function openFile(p) {
  const full = path.resolve(String(p));
  const inside = roots().some(r => { const rel = path.relative(r, full); return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel)); });
  if (!inside) return 'Solo puedo abrir archivos de Escritorio, Documentos, Descargas, Imágenes, Vídeos y Música.';
  if (!fs.existsSync(full)) return 'Ese archivo no existe.';
  if (BLOCKED.test(full)) return 'Por seguridad no abro programas ni scripts.';
  const err = await shell.openPath(full);
  return err ? 'No se pudo abrir: ' + err : 'Abierto.';
}

module.exports = { findFiles, openFile, roots };
