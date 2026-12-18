const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const TEMPLATE = `# Configuración de JARVIS (también se cambia desde el botón Configuración de la aplicación).
GEMINI_API_KEY=
ANTHROPIC_API_KEY=
# Motor de IA: gemini (gratis, en la nube), ollama (gratis, local) o claude (de pago)
JARVIS_PROVIDER=gemini
GEMINI_MODEL=gemini-3.5-flash-lite
OLLAMA_MODEL=qwen2.5:7b
JARVIS_MODEL=claude-sonnet-5-5
JARVIS_INPUT_DEVICE=
JARVIS_OUTPUT_DEVICE=
`;

const dir = app.getPath('userData');
const envPath = path.join(dir, '.env');
if (!fs.existsSync(envPath)) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(envPath, TEMPLATE); }
require('dotenv').config({ path: envPath, override: true });

const clean = v => String(v).replace(/[\r\n"]/g, '').trim();

// Guarda valores en el archivo de configuración y en el entorno actual.
function set(values) {
  let text = fs.readFileSync(envPath, 'utf8');
  for (const [k, v] of Object.entries(values)) {
    const val = clean(v);
    process.env[k] = val;
    const re = new RegExp('^' + k + '=.*$', 'm');
    text = re.test(text) ? text.replace(re, () => `${k}="${val}"`) : text.trimEnd() + `\n${k}="${val}"\n`;
  }
  fs.writeFileSync(envPath, text);
}

module.exports = {
  dir, envPath, set,
  get apiKey() { return process.env.ANTHROPIC_API_KEY || ''; },
  get provider() { return process.env.JARVIS_PROVIDER || 'gemini'; },
  get geminiKey() { return process.env.GEMINI_API_KEY || ''; },
  get geminiModel() { return process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'; },
  get ollamaModel() { return process.env.OLLAMA_MODEL || 'qwen2.5:7b'; },
  get model() { return process.env.JARVIS_MODEL || 'claude-sonnet-5-5'; },
  // Confianza mínima (0-1) para aceptar «JARVIS». Súbela si se activa solo; bájala si no te oye.
  get wakeConfidence() { const v = Number(process.env.JARVIS_WAKE_CONFIDENCE); return v > 0 && v <= 1 ? v : 0.7; },
  // Permisos: por defecto JARVIS actúa sin preguntar; con JARVIS_ASK=1 pide confirmación en pantalla.
  get askPermission() { return process.env.JARVIS_ASK === '1'; },
  get chatPos() { return ['izquierda', 'abajo'].includes(process.env.JARVIS_CHAT) ? process.env.JARVIS_CHAT : 'derecha'; },
  // Motor de voz: windows (sin internet) o gemini (voz natural; necesita la clave de Gemini).
  get ttsEngine() { return process.env.JARVIS_TTS === 'gemini' ? 'gemini' : 'windows'; },
  get geminiVoice() { return process.env.JARVIS_GEMINI_VOICE || 'Charon'; },
  get ttsModel() { return process.env.JARVIS_TTS_MODEL || 'gemini-2.5-flash-preview-tts'; },
  get voice() { return process.env.JARVIS_VOICE || ''; },
  get voiceStyle() { return process.env.JARVIS_VOICE_STYLE || 'normal'; },
  get voiceSpeed() { return Number(process.env.JARVIS_VOICE_SPEED) || 0; },
  get inputDevice() { return process.env.JARVIS_INPUT_DEVICE || ''; },
  get outputDevice() { return process.env.JARVIS_OUTPUT_DEVICE || ''; },
  newsRefreshMs: 300000,
  newsFeeds: [
    'https://feeds.bbci.co.uk/mundo/rss.xml',
    'https://e00-elmundo.uecdn.es/elmundo/rss/portada.xml',
    'https://feeds.bbci.co.uk/news/world/rss.xml',
  ],
  // Solo estas aplicaciones puede abrir JARVIS. Añade las tuyas.
  allowedApps: {
    'bloc de notas': 'notepad.exe',
    'calculadora': 'calc.exe',
    'explorador': 'explorer.exe',
    'navegador': 'msedge.exe',
    'paint': 'mspaint.exe',
    'configuración': 'ms-settings:',
  },
};
