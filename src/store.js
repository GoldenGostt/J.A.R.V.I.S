// Agenda, diario y planificador de recordatorios (archivo JSON local).
const fs = require('fs');
const path = require('path');

let file;
let data = { tasks: [], diary: [], nextId: 1 };

const p = (n, l = 2) => String(n).padStart(l, '0');
function fmt(d, ms = false) {
  const base = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  if (!ms) return base;
  const off = -d.getTimezoneOffset();
  return `${base}.${p(d.getMilliseconds(), 3)}${off >= 0 ? '+' : '-'}${p(Math.floor(Math.abs(off) / 60))}:${p(Math.abs(off) % 60)}`;
}
const nowStr = () => fmt(new Date(), true);
const save = () => fs.writeFileSync(file, JSON.stringify(data));

function init(dir) {
  file = path.join(dir, 'agenda.json');
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* primera vez */ }
}
function addTask(title, due) {
  const d = new Date(due);
  if (isNaN(d)) throw new Error('Fecha no válida');
  const t = { id: data.nextId++, title, due: fmt(d), done: false, notified: false };
  data.tasks.push(t); save(); schedule(); return t.id;
}
const listTasks = (pendingOnly = true) =>
  data.tasks.filter(t => !pendingOnly || !t.done).sort((a, b) => a.due.localeCompare(b.due))
    .map(({ id, title, due, done }) => ({ id, title, due, done }));
function completeTask(id) { const t = data.tasks.find(x => x.id === id); if (t) { t.done = true; save(); schedule(); } }
function log(kind, text) { data.diary.push({ ts: nowStr(), kind, text }); save(); }
const diaryFor = day => data.diary.filter(e => e.ts.startsWith(day));

// Sin sondeo: un único temporizador se despierta justo cuando vence la próxima tarea.
let timer = null, onDueCb = null;
function schedule() {
  if (!onDueCb) return;
  clearTimeout(timer);
  const pending = data.tasks.filter(t => !t.done && !t.notified);
  if (!pending.length) return;
  const next = Math.min(...pending.map(t => new Date(t.due).getTime()));
  timer = setTimeout(check, Math.min(Math.max(next - Date.now(), 0), 600000));
}
function check() {
  const now = new Date();
  for (const t of data.tasks) {
    if (!t.done && !t.notified && new Date(t.due) <= now) {
      t.notified = true; save(); log('recordatorio', t.title); onDueCb(t.title);
    }
  }
  schedule();
}
function startScheduler(onDue) { onDueCb = onDue; check(); }

module.exports = { init, nowStr, addTask, listTasks, completeTask, log, diaryFor, startScheduler };
