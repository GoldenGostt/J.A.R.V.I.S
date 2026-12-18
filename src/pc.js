// Control del PC con permiso: explorar, leer, crear, copiar, mover y borrar archivos, y ejecutar comandos.
// Lo delicado pide confirmación en pantalla (src/permissions.js). Lo que nunca se hace: tocar Windows, Program Files,
// la configuración de JARVIS, la raíz de un disco ni las carpetas personales enteras.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { shell } = require('electron');
const cfg = require('./config');
const perms = require('./permissions');
const files = require('./files');
const { DENIED } = require('./system');

const MAX_READ = 20000, MAX_WRITE = 1000000, MAX_CMD = 1500, CMD_TIMEOUT = 30000;
const SCRIPT = /\.(exe|bat|cmd|com|msi|ps1|vbs|vbe|js|jse|wsf|scr|lnk|reg|dll|jar|hta|cpl|msc)$/i;

const inside = (root, p) => { const rel = path.relative(root, p); return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel)); };
function abs(p) {
  const s = String(p || '').trim().replace(/^"|"$/g, '');
  if (!path.isAbsolute(s)) throw new Error('Necesito una ruta completa (por ejemplo C:\\Users\\…\\archivo.txt).');
  return path.resolve(s);
}
const systemDirs = () => [process.env.SystemRoot, process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.ProgramData,
  process.env.APPDATA && path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup')].filter(Boolean).map(d => path.resolve(d));
const isSystem = p => path.parse(p).root === p || systemDirs().some(d => inside(d, p));
const isOwnConfig = p => inside(path.resolve(cfg.dir), p);
const isWholeFolder = p => [os.homedir(), ...files.roots()].some(r => path.resolve(r) === p);
const personal = p => files.roots().some(r => inside(path.resolve(r), p));
const cloud = () => cfg.provider !== 'ollama';

function guard(p, { write = false } = {}) {
  if (isOwnConfig(p)) throw new Error('Esa carpeta es la configuración de JARVIS y no la toco.');
  if (write && (isSystem(p) || isWholeFolder(p))) throw new Error('Por seguridad no modifico carpetas del sistema, raíces de disco ni tus carpetas personales completas.');
}
const ask = async (tool, text, risk) => perms.request(tool, text, risk);
const wrap = fn => async (...a) => { try { return await fn(...a); } catch (e) { return 'Error: ' + e.message; } };

const listDir = wrap(async dir => {
  const p = abs(dir); guard(p);
  if (!personal(p) && !(await ask('list_dir', `Ver el contenido de la carpeta:\n${p}`))) return DENIED;
  const entries = await fs.promises.readdir(p, { withFileTypes: true });
  const out = [];
  for (const e of entries.slice(0, 200)) {
    try { const st = await fs.promises.stat(path.join(p, e.name)); out.push({ name: e.name, type: e.isDirectory() ? 'carpeta' : 'archivo', bytes: e.isDirectory() ? undefined : st.size, modified: st.mtime.toISOString().slice(0, 10) }); }
    catch { out.push({ name: e.name, type: e.isDirectory() ? 'carpeta' : 'archivo' }); }
  }
  return entries.length > 200 ? { first_200_of: entries.length, entries: out } : out;
});

const readFile = wrap(async file => {
  const p = abs(file); guard(p);
  const st = await fs.promises.stat(p);
  if (!st.isFile()) return 'Eso no es un archivo.';
  const dest = cloud() ? '\nSu contenido se enviará al servicio de IA que usa JARVIS.' : '';
  if (!(await ask('read_file', `Leer el contenido del archivo:\n${p}${dest}`))) return DENIED;
  const fh = await fs.promises.open(p, 'r');
  try {
    const buf = Buffer.alloc(Math.min(st.size, 200000));
    await fh.read(buf, 0, buf.length, 0);
    if (buf.includes(0)) return 'Es un archivo binario; no puedo leerlo como texto.';
    const text = buf.toString('utf8');
    return text.length > MAX_READ ? text.slice(0, MAX_READ) + '\n[…recortado]' : text;
  } finally { await fh.close(); }
});

const writeFile = wrap(async (file, content, overwrite) => {
  const p = abs(file); guard(p, { write: true });
  const text = String(content ?? '');
  if (text.length > MAX_WRITE) return 'El contenido es demasiado grande.';
  const exists = fs.existsSync(p);
  if (exists && !overwrite) return 'Ese archivo ya existe. Si el usuario quiere reemplazarlo, repite la llamada con overwrite=true.';
  const risky = exists || SCRIPT.test(p);
  const what = exists ? 'SOBRESCRIBIR' : 'Crear';
  if (!(await ask('write_file', `${what} el archivo:\n${p}\n(${text.length} caracteres${SCRIPT.test(p) ? ', es un programa o script' : ''})`, risky ? 'high' : 'normal'))) return DENIED;
  await fs.promises.mkdir(path.dirname(p), { recursive: true });
  await fs.promises.writeFile(p, text, 'utf8');
  return 'Archivo guardado.';
});

const createFolder = wrap(async dir => {
  const p = abs(dir); guard(p, { write: true });
  if (fs.existsSync(p)) return 'Esa carpeta ya existe.';
  if (!(await ask('create_folder', `Crear la carpeta:\n${p}`))) return DENIED;
  await fs.promises.mkdir(p, { recursive: true });
  return 'Carpeta creada.';
});

const movePath = wrap(async (from, to) => {
  const a = abs(from), b = abs(to); guard(a, { write: true }); guard(b, { write: true });
  if (!fs.existsSync(a)) return 'El origen no existe.';
  if (fs.existsSync(b)) return 'El destino ya existe; no sobrescribo.';
  if (!(await ask('move_path', `Mover o renombrar:\n${a}\n→ ${b}`, 'high'))) return DENIED;
  await fs.promises.mkdir(path.dirname(b), { recursive: true });
  try { await fs.promises.rename(a, b); }
  catch (e) {
    if (e.code !== 'EXDEV') throw e;
    await fs.promises.cp(a, b, { recursive: true, errorOnExist: true, force: false });
    await fs.promises.rm(a, { recursive: true });
  }
  return 'Hecho.';
});

const copyPath = wrap(async (from, to) => {
  const a = abs(from), b = abs(to); guard(a); guard(b, { write: true });
  if (!fs.existsSync(a)) return 'El origen no existe.';
  if (fs.existsSync(b)) return 'El destino ya existe; no sobrescribo.';
  if (!(await ask('copy_path', `Copiar:\n${a}\n→ ${b}`))) return DENIED;
  await fs.promises.mkdir(path.dirname(b), { recursive: true });
  await fs.promises.cp(a, b, { recursive: true, errorOnExist: true, force: false });
  return 'Copiado.';
});

const deletePath = wrap(async target => {
  const p = abs(target); guard(p, { write: true });
  if (!fs.existsSync(p)) return 'Eso no existe.';
  if (!(await ask('delete_path', `ENVIAR A LA PAPELERA:\n${p}`, 'high'))) return DENIED;
  await shell.trashItem(p);
  return 'Enviado a la Papelera.';
});

const runCommand = wrap(async command => {
  const c = String(command || '').trim();
  if (!c) return 'Falta el comando.';
  if (c.length > MAX_CMD) return 'El comando es demasiado largo; divídelo en pasos.';
  if (!(await ask('run_command', `Ejecutar en PowerShell:\n\n${c}`, 'high'))) return DENIED;
  const encoded = Buffer.from('[Console]::OutputEncoding=[Text.Encoding]::UTF8;' + c, 'utf16le').toString('base64');
  return new Promise(resolve => {
    const p = spawn('powershell', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', timedOut = false;
    const t = setTimeout(() => { timedOut = true; p.kill(); }, CMD_TIMEOUT);
    const add = d => { if (out.length < 6000) out += d; };
    p.stdout.on('data', add); p.stderr.on('data', add);
    p.on('error', e => { clearTimeout(t); resolve('Error: ' + e.message); });
    p.on('close', code => {
      clearTimeout(t);
      resolve({ exitCode: code, timedOut: timedOut || undefined, output: out.trim().slice(0, 4000) || '(sin salida)' });
    });
  });
});

module.exports = { listDir, readFile, writeFile, createFolder, movePath, copyPath, deletePath, runCommand };
