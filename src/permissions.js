// Permisos: las acciones delicadas piden confirmación al usuario con un aviso en pantalla (nunca por voz).
const { randomUUID } = require('crypto');
const cfg = require('./config');

// Estas acciones preguntan SIEMPRE; el resto permite elegir «Permitir esta sesión».
const ALWAYS_ASK = new Set(['write_file', 'move_path', 'delete_path', 'run_command']);
const TIMEOUT_MS = 90000;

let asker = null;
const pending = new Map();
const granted = new Set();

const setAsker = fn => { asker = fn; };
const reply = (id, choice) => {
  const done = pending.get(String(id));
  if (done) { pending.delete(String(id)); done(['once', 'session'].includes(choice) ? choice : 'deny'); }
};

// Devuelve true solo si el usuario lo permite. Sin respuesta en 90 s, se deniega.
async function request(tool, text, risk = 'normal') {
  if (!cfg.askPermission) return true;                    // el usuario ha elegido que JARVIS actúe sin preguntar
  if (!ALWAYS_ASK.has(tool) && granted.has(tool)) return true;
  if (!asker) return false;
  const id = randomUUID();
  const choice = await new Promise(resolve => {
    const t = setTimeout(() => { pending.delete(id); resolve('deny'); }, TIMEOUT_MS);
    pending.set(id, c => { clearTimeout(t); resolve(c); });
    Promise.resolve(asker({ id, tool, text: String(text).slice(0, 2000), risk, canSession: !ALWAYS_ASK.has(tool) }))
      .catch(() => reply(id, 'deny'));
  });
  if (choice === 'session' && !ALWAYS_ASK.has(tool)) granted.add(tool);
  return choice !== 'deny';
}

module.exports = { setAsker, reply, request };
