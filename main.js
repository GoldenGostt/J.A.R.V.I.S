const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, Tray, Menu, ipcMain } = require('electron');

app.setName('JARVIS');
const hidden = process.argv.includes('--hidden'); // arranque con Windows: sin ventana
let win = null, ready = null, tray, busy = false, pendingPlay = null, queue = Promise.resolve();

const send = m => { if (win && !win.isDestroyed()) win.webContents.send('ui', m); };

// La ventana solo existe mientras se usa: en segundo plano no hay ninguna (menos memoria y CPU).
function createWindow(show) {
  win = new BrowserWindow({
    show, width: 1180, height: 760, backgroundColor: '#02070c', autoHideMenuBar: true, title: 'J.A.R.V.I.S. BETA0.1',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'), contextIsolation: true,
      backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required',
    },
  });
  const w = win;
  ready = new Promise(r => w.webContents.once('did-finish-load', () => { send({ type: 'visible', value: w.isVisible() }); r(); }));
  w.loadFile(path.join(__dirname, 'ui', 'index.html'));
  w.on('show', () => send({ type: 'visible', value: true }));
  w.on('restore', () => send({ type: 'visible', value: true }));
  w.on('hide', () => send({ type: 'visible', value: false }));
  w.on('minimize', () => send({ type: 'visible', value: false }));
  w.on('enter-full-screen', () => send({ type: 'fullscreen', value: true }));
  w.on('leave-full-screen', () => send({ type: 'fullscreen', value: false }));
  w.on('closed', () => { if (win === w) { win = null; ready = null; } });
}
async function ensureWin() { if (!win) createWindow(false); await ready; return win; }
async function showWin() { const w = await ensureWin(); w.show(); w.focus(); }
function releaseWin() { if (win && !win.isDestroyed() && !win.isVisible()) win.destroy(); }

function init() {
  const cfg = require('./src/config');
  const store = require('./src/store');
  const news = require('./src/news');
  const brain = require('./src/brain');
  const voice = require('./src/voice');
  const perms = require('./src/permissions');
  const memory = require('./src/memory');

  store.init(cfg.dir);
  memory.init(cfg.dir);
  news.start();

  // La ventana de Configuración solo se abre sola la primera vez (quien ya usaba JARVIS no la vuelve a ver).
  const marker = path.join(cfg.dir, '.autostart');
  const shown = path.join(cfg.dir, '.setup-shown');
  let firstRun = !fs.existsSync(shown) && !fs.existsSync(marker), hinted = false;
  if (!fs.existsSync(shown)) fs.writeFileSync(shown, '1');
  ipcMain.handle('startup', () => { const r = { firstRun, hint: !hinted }; firstRun = false; hinted = true; return r; });
  ipcMain.handle('fullscreen', () => { if (win && !win.isDestroyed()) win.setFullScreen(!win.isFullScreen()); });

  // La primera vez, JARVIS se pone a arrancar con Windows, en segundo plano y sin ventana.
  if (app.isPackaged && !fs.existsSync(marker)) {
    app.setLoginItemSettings({ openAtLogin: true, args: ['--hidden'] });
    fs.writeFileSync(marker, '1');
  }

  if (!hidden) createWindow(true);

  // El audio sale por el altavoz elegido: la interfaz reproduce el WAV y avisa al terminar.
  const play = async (bytes, fx) => {
    await ensureWin();
    return new Promise(resolve => {
      const t = setTimeout(() => { pendingPlay = null; resolve(); }, 120000);
      pendingPlay = () => { clearTimeout(t); pendingPlay = null; resolve(); };
      send({ type: 'play', bytes, sink: cfg.outputDevice, ...fx });
    });
  };
  let gen = 0;                                                       // «Parar» lo incrementa: lo pendiente deja de hablarse
  const say = text => {
    const mine = gen;
    return (queue = queue.then(async () => {
      if (mine !== gen) return;
      await voice.speak(text, (bytes, fx) => (mine === gen ? play(bytes, fx) : Promise.resolve()));
      const problem = voice.lastSpeakIssue();
      if (problem) send({ type: 'msg', who: 'alert', text: problem });
      releaseWin();
    }).catch(() => {}));
  };
  ipcMain.on('played', () => { if (pendingPlay) pendingPlay(); });

  // Permisos: el aviso sale en pantalla y solo se acepta con un clic (no por voz, para que nadie pueda autorizar hablando).
  perms.setAsker(async req => {
    await showWin();
    send({ type: 'permission', ...req });
    say('Necesito tu permiso. Mira la pantalla.');
  });
  ipcMain.on('perm', (_e, id, choice) => perms.reply(id, choice));

  // Una conversación empieza al decir «Jarvis» y sigue sin repetirlo hasta que callas unos segundos, dices «gracias/adiós» o pulsas Parar.
  const END_CONVO = /^(vale[,.\s]*)?((muchas )?gracias|adi[oó]s|hasta luego|eso es todo|nada m[aá]s|ya est[aá]( bien)?|c[aá]llate|det[eé]n(te)?|para( ya)?|cancela)([,.\s]+(jarvis|por todo|por tu ayuda|de momento))?[\s.!]*$/i;
  let convoStop = false;

  async function voiceTurn(kind, burst) {
    if (busy) return; busy = true; convoStop = false;
    const turnGen = gen;
    const talk = t => (turnGen === gen ? say(t) : Promise.resolve());
    const greet = async () => {                                    // «JARVIS, wake up»
      send({ type: 'state', state: 'boot' });
      const h = new Date().getHours();
      const hi = h < 6 ? 'Buenas noches' : h < 13 ? 'Buenos días' : h < 20 ? 'Buenas tardes' : 'Buenas noches';
      const greeting = `${hi}. Todos los sistemas están en línea.`;
      send({ type: 'msg', who: 'jarvis', text: greeting });
      await talk(greeting);
    };
    try {
      for (let first = true; !convoStop; first = false) {
        if (first && kind === 'wakeup') { await showWin(); await greet(); return; }
        let text = '';
        send({ type: 'state', state: 'listening' });
        // «Jarvis, abre Google» dicho de una vez: la orden ya está en el audio de la palabra de activación
        if (first && burst && burst.seconds >= voice.INLINE_MIN) text = await voice.transcribeWake(burst.frames);
        if (!text) text = await voice.listen({ followUp: !first });  // solo «Jarvis»: ahora escucha la orden
        const issue = voice.lastIssue();                           // si algo falla, se dice en pantalla
        if (issue) { await showWin(); send({ type: 'msg', who: 'alert', text: issue }); }
        if (!text || convoStop) return;                            // silencio: la conversación termina
        await showWin();
        if (/wake\s*up|despierta|despi[eé]rtate/i.test(text)) { await greet(); return; }
        send({ type: 'msg', who: 'user', text });
        if (END_CONVO.test(text.trim())) {
          send({ type: 'msg', who: 'jarvis', text: 'Cuando quieras.' });
          send({ type: 'state', state: 'speaking' });
          await talk('Cuando quieras.');
          return;
        }
        send({ type: 'state', state: 'thinking' });
        const reply = await brain.ask(text);
        send({ type: 'msg', who: 'jarvis', text: reply });
        if (convoStop) return;                                     // Parar mientras pensaba: se muestra pero no se dice
        send({ type: 'state', state: 'speaking' });
        await talk(reply);
        if (convoStop) return;
        await new Promise(r => setTimeout(r, 400));                // para que no se oiga a sí mismo
      }
    } finally { send({ type: 'state', state: 'idle' }); busy = false; }
  }

  ipcMain.handle('stop', () => {                                   // botón Parar: calla, cancela lo pendiente y termina la conversación
    convoStop = true; gen++; queue = Promise.resolve();
    voice.stopListening('cancel');
    send({ type: 'stopAudio' });
    if (pendingPlay) pendingPlay();
  });
  ipcMain.handle('sendVoice', () => voice.stopListening('send'));  // botón Enviar voz: no esperar al silencio

  ipcMain.handle('ask', (_e, t) => brain.ask(String(t)));
  ipcMain.handle('memories', () => memory.list());
  ipcMain.handle('memAdd', (_e, t) => { try { return memory.add(String(t)); } catch { return null; } });
  ipcMain.handle('memDel', (_e, id) => memory.remove(id));
  ipcMain.handle('tasks', () => store.listTasks());
  ipcMain.handle('headlines', () => news.latest(8));
  ipcMain.handle('mic', () => { voiceTurn(); });
  ipcMain.handle('status', () => ({
    gemini: !!cfg.geminiKey, anthropic: !!cfg.apiKey, input: cfg.inputDevice, output: cfg.outputDevice,
    provider: cfg.provider, model: cfg.ollamaModel,
    voice: cfg.voice, voiceStyle: cfg.voiceStyle, voiceSpeed: cfg.voiceSpeed, tts: cfg.ttsEngine, geminiVoice: cfg.geminiVoice, ask: cfg.askPermission, chat: cfg.chatPos,
  }));
  ipcMain.handle('devices', async () => ({ inputs: voice.inputDevices(), voices: await voice.voices(), styles: voice.styles() }));
  ipcMain.handle('saveSettings', (_e, v) => {
    const values = { JARVIS_INPUT_DEVICE: v.input || '', JARVIS_OUTPUT_DEVICE: v.output || '' };
    values.JARVIS_VOICE = v.voice || '';
    values.JARVIS_VOICE_STYLE = v.voiceStyle || 'normal';
    values.JARVIS_VOICE_SPEED = v.voiceSpeed || '0';
    values.JARVIS_ASK = v.ask ? '1' : '0';
    values.JARVIS_CHAT = ['izquierda', 'abajo'].includes(v.chat) ? v.chat : 'derecha';
    values.JARVIS_TTS = v.tts === 'gemini' ? 'gemini' : 'windows';
    if (v.geminiVoice) values.JARVIS_GEMINI_VOICE = v.geminiVoice;
    if (v.gemini) values.GEMINI_API_KEY = v.gemini;
    if (v.anthropic) values.ANTHROPIC_API_KEY = v.anthropic;
    if (v.provider) values.JARVIS_PROVIDER = v.provider;
    if (v.model) values.OLLAMA_MODEL = v.model;
    cfg.set(values);
    voice.restartWake();
    return { gemini: !!cfg.geminiKey, anthropic: !!cfg.apiKey };
  });
  ipcMain.handle('testAudio', () => { say('Hola, soy JARVIS. El audio funciona correctamente.'); });

  store.startScheduler(async title => {
    await showWin();
    send({ type: 'msg', who: 'alert', text: `Recordatorio: ${title}` });
    say(`Recordatorio: ${title}`);
  });
  voice.wakeLoop((kind, burst) => voiceTurn(kind, burst), async text => { await showWin(); send({ type: 'msg', who: 'alert', text }); });

  tray = new Tray(path.join(__dirname, 'assets', 'tray.png'));
  tray.setToolTip('J.A.R.V.I.S. BETA0.1');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Mostrar', click: () => showWin() },
    { label: 'Configuración', click: async () => { await showWin(); send({ type: 'openSettings' }); } },
    { label: 'Iniciar con Windows', type: 'checkbox', checked: app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin,
      click: i => app.setLoginItemSettings({ openAtLogin: i.checked, args: ['--hidden'] }) },
    { type: 'separator' },
    { label: 'Salir', click: () => app.quit() },
  ]));
  tray.on('click', () => showWin());
}

if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(init);

app.on('second-instance', () => showWin());
app.on('window-all-closed', () => {}); // no salir: sigue en la bandeja
