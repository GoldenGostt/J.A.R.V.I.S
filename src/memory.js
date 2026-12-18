// Registro de recuerdos: lo que JARVIS sabe de ti. Se guarda en recuerdos.json (en %APPDATA%\JARVIS) y se le pasa a la IA en cada conversación.
const fs = require('fs');
const path = require('path');

const MAX_ITEMS = 300, MAX_LEN = 300, PROMPT_CHARS = 4000, MAX_FORGET = 5;
let file;
let data = { nextId: 1, items: [] };

const save = () => fs.writeFileSync(file, JSON.stringify(data));
const norm = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim();
const today = () => new Date().toISOString().slice(0, 10);

function init(dir) {
  file = path.join(dir, 'recuerdos.json');
  try {
    const d = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (d && Array.isArray(d.items)) data = { nextId: d.nextId || d.items.length + 1, items: d.items };
  } catch { /* primera vez */ }
}

function add(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim().slice(0, MAX_LEN);
  if (t.length < 3) throw new Error('El recuerdo está vacío.');
  const n = norm(t), dup = data.items.find(i => norm(i.text) === n);
  if (dup) return { id: dup.id, duplicate: true };
  const item = { id: data.nextId++, text: t, ts: today() };
  data.items.push(item);
  if (data.items.length > MAX_ITEMS) data.items.splice(0, data.items.length - MAX_ITEMS);
  save();
  return { id: item.id, duplicate: false };
}

const list = () => data.items.map(i => ({ ...i }));

function remove(id) {
  const before = data.items.length;
  data.items = data.items.filter(i => i.id !== Number(id));
  if (data.items.length !== before) save();
  return before - data.items.length;
}

// Borra los recuerdos que contengan todas las palabras de la consulta (máx. 5 de una vez).
function forget(query) {
  const words = norm(query).split(' ').filter(w => w.length > 2);
  if (!words.length) return { error: 'Dime qué quieres que olvide, con alguna palabra concreta.' };
  const hits = data.items.filter(i => { const n = norm(i.text); return words.every(w => n.includes(w)); });
  if (!hits.length) return { deleted: [] };
  if (hits.length > MAX_FORGET) return { error: `Coinciden ${hits.length} recuerdos; sé más concreto.` };
  data.items = data.items.filter(i => !hits.includes(i));
  save();
  return { deleted: hits.map(h => h.text) };
}

// Texto para el prompt: los más recientes primero hasta el límite, en orden cronológico.
function forPrompt() {
  if (!data.items.length) return 'Aún no hay recuerdos guardados.';
  const keep = [];
  let used = 0;
  for (let i = data.items.length - 1; i >= 0; i--) {
    const line = `- ${data.items[i].text} (${data.items[i].ts})`;
    if (used + line.length > PROMPT_CHARS) break;
    keep.unshift(line); used += line.length + 1;
  }
  return keep.join('\n');
}

module.exports = { init, add, list, remove, forget, forPrompt };
