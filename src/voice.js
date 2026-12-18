// Palabra de activación «JARVIS» (reconocimiento de Windows, sin claves), reconocimiento de voz y síntesis con dispositivos de audio elegibles.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cfg = require('./config');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const tmp = () => path.join(os.tmpdir(), `jarvis-${Date.now()}-${Math.random().toString(36).slice(2)}.wav`);
const recorderLib = () => require('@picovoice/pvrecorder-node').PvRecorder;

function ps(script, env = {}) {
  return new Promise(resolve => {
    const full = '[Console]::OutputEncoding=[Text.Encoding]::UTF8;' + script;
    const p = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', full],
      { env: { ...process.env, ...env }, windowsHide: true });
    let out = '';
    p.stdout.on('data', d => { out += d; });
    p.on('error', () => resolve(''));
    p.on('close', () => resolve(out.trim()));
  });
}

// Estilos de voz: [nombre, tono (1 = normal), efecto]. Valen para cualquier voz de Windows instalada.
const STYLES = {
  normal: ['Normal', 1, ''],
  jarvis: ['J.A.R.V.I.S.', 0.92, 'eco'],
  grave: ['Grave', 0.85, ''],
  muygrave: ['Muy grave', 0.75, ''],
  gigante: ['Gigante', 0.62, 'cueva'],
  suave: ['Algo aguda', 1.1, ''],
  aguda: ['Aguda', 1.22, ''],
  dibujos: ['Dibujos animados', 1.35, ''],
  ardilla: ['Ardilla', 1.55, ''],
  robot: ['Robot', 0.95, 'robot'],
  alien: ['Extraterrestre', 1.25, 'robot'],
  radio: ['Radio antigua', 1, 'radio'],
  telefono: ['Teléfono', 1, 'telefono'],
  eco: ['Con eco', 1, 'eco'],
  cueva: ['Cueva', 0.9, 'cueva'],
};
const style = () => STYLES[cfg.voiceStyle] || STYLES.normal;
const styles = () => Object.entries(STYLES).map(([id, s]) => [id, s[0]]);

// Voces instaladas en Windows.
async function voices() {
  const out = await ps(`Add-Type -AssemblyName System.Speech;
(New-Object System.Speech.Synthesis.SpeechSynthesizer).GetInstalledVoices() | Where-Object {$_.Enabled} |
ForEach-Object {$i=$_.VoiceInfo; "$($i.Name)|$($i.Gender)|$($i.Culture.Name)"}`);
  const genders = { Male: 'hombre', Female: 'mujer' };
  return out.split(/\r?\n/).filter(Boolean).map(l => {
    const [name, gender, lang] = l.split('|');
    return [name, `${name} (${[genders[gender], lang].filter(Boolean).join(', ')})`];
  });
}

// El tono se cambia al reproducir, lo que también altera la velocidad: aquí se compensa.
function sapiRate() {
  const r = cfg.voiceSpeed - 10 * Math.log(style()[1]) / Math.log(3);
  return Math.max(-10, Math.min(10, Math.round(r)));
}

const SYNTH = `Add-Type -AssemblyName System.Speech;
$s=New-Object System.Speech.Synthesis.SpeechSynthesizer;
try{$s.SelectVoiceByHints('NotSet','NotSet',0,[Globalization.CultureInfo]'es-ES')}catch{};
if($env:JARVIS_VOICE){try{$s.SelectVoice($env:JARVIS_VOICE)}catch{}};
$s.Rate=[int]$env:JARVIS_RATE;
$s.SetOutputToWaveFile($env:JARVIS_WAV);$s.Speak($env:JARVIS_TEXT);$s.Dispose()`;

const RECOGNIZE = `Add-Type -AssemblyName System.Speech;
try{$r=New-Object System.Speech.Recognition.SpeechRecognitionEngine([Globalization.CultureInfo]'es-ES')}
catch{$r=New-Object System.Speech.Recognition.SpeechRecognitionEngine};
$r.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar));
$r.SetInputToWaveFile($env:JARVIS_WAV);
$x=$r.Recognize(); if($x){$x.Text}`;

// --- dispositivos ---
function inputDevices() { try { return recorderLib().getAvailableDevices(); } catch { return []; } }
function inputIndex() {
  if (!cfg.inputDevice) return -1;
  const i = inputDevices().indexOf(cfg.inputDevice);
  return i >= 0 ? i : -1;
}

// --- salida: se genera un WAV (voz de Windows o voz natural de Gemini) y la interfaz lo reproduce en el altavoz elegido ---
let speakIssue = '';
const lastSpeakIssue = () => { const i = speakIssue; speakIssue = ''; return i; };

function pcmWav(pcm, rate) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

async function geminiSpeak(text) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 30000);
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.ttsModel)}:generateContent`, {
      method: 'POST', signal: ctl.signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.geminiKey },
      body: JSON.stringify({
        contents: [{ parts: [{ text: 'Habla en español con voz grave, serena y elegante, como una inteligencia artificial británica muy refinada: ' + text }] }],
        generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: cfg.geminiVoice } } } },
      }),
    });
    if (!res.ok) {
      let why = '';
      try { why = ((await res.json()).error || {}).message || ''; } catch { /* sin detalle */ }
      throw new Error(`error ${res.status}${why ? ': ' + why.slice(0, 120) : ''}`);
    }
    const data = await res.json();
    const part = ((((data.candidates || [])[0] || {}).content || {}).parts || []).find(x => x.inlineData && x.inlineData.data);
    if (!part) throw new Error('sin audio en la respuesta');
    return pcmWav(Buffer.from(part.inlineData.data, 'base64'), 24000);   // Gemini devuelve PCM de 16 bits a 24 kHz
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? 'tardó demasiado' : e.message);
  } finally { clearTimeout(t); }
}

async function speak(text, play) {
  const clean = String(text).replace(/```[\s\S]*?```/g, ' El código está en pantalla. ').slice(0, 1500);
  if (cfg.ttsEngine === 'gemini' && cfg.geminiKey) {
    try { await play(await geminiSpeak(clean), { pitch: 1, effect: style()[2] }); return; }
    catch (e) { speakIssue = `La voz de Gemini ha fallado (${e.message}). Uso la voz de Windows.`; }
  }
  const wav = tmp();
  try {
    await ps(SYNTH, { JARVIS_TEXT: clean, JARVIS_WAV: wav, JARVIS_VOICE: cfg.voice, JARVIS_RATE: String(sapiRate()) });
    if (fs.existsSync(wav)) await play(fs.readFileSync(wav), { pitch: style()[1], effect: style()[2] });
  } catch { /* sin audio */ } finally { fs.rmSync(wav, { force: true }); }
}

// --- entrada: graba del micrófono elegido hasta que haya un silencio y lo transcribe ---
function wavBuffer(chunks) {
  const pcm = Buffer.concat(chunks.map(c => Buffer.from(c.buffer, c.byteOffset, c.byteLength)));
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(16000, 24); h.writeUInt32LE(32000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

// Decide, con los volúmenes grabados, si ya se ha hablado y si toca parar. Se recalcula en cada trozo,
// así funciona aunque haya ruido de fondo o se empiece a hablar nada más activar el micrófono.
const FPS = 16000 / 512;
const thresholdOf = levels => {
  const sorted = [...levels].sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.1)];
  return Math.max(300, floor * 2.5, sorted[sorted.length - 1] * 0.15);
};
function detect(levels) {
  if (!levels.length) return { speech: false, stop: false };
  const threshold = thresholdOf(levels);
  let loud = 0, last = -1;
  levels.forEach((v, i) => { if (v > threshold) { loud++; last = i; } });
  const speech = loud >= 3;
  const stop = speech ? levels.length - 1 - last >= FPS            // 1 s callado: se envía
    : levels.length > FPS * 6;                                     // 6 s sin decir nada
  return { speech, stop };
}

// Última frase dicha en el búfer (hasta una pausa de ~0.45 s hacia atrás): «Jarvis, abre Google» dicho seguido.
const GAP_FRAMES = Math.round(FPS * 0.45), PAD_FRAMES = 4;
function lastBurst(ring) {
  if (ring.length < 8) return null;
  const thr = thresholdOf(ring.map(r => r.lv));
  let end = -1;
  for (let i = ring.length - 1; i >= 0; i--) if (ring[i].lv > thr) { end = i; break; }
  if (end < 0) return null;
  let start = end, gap = 0;
  for (let i = end; i >= 0; i--) {
    if (ring[i].lv > thr) { gap = 0; start = i; } else if (++gap > GAP_FRAMES) break;
  }
  const a = Math.max(0, start - PAD_FRAMES), b = Math.min(ring.length - 1, end + PAD_FRAMES);
  return { frames: ring.slice(a, b + 1).map(r => r.f), seconds: (end - start + 1) / FPS };
}
const INLINE_MIN = 1.4;   // si la frase dura más que «Jarvis» solo, la orden viene incluida

let issue = '';
const lastIssue = () => { const i = issue; issue = ''; return i; };

let forceStop = null;                                              // 'send': enviar ya lo grabado · 'cancel': descartar
const stopListening = how => { forceStop = how; };

async function listen(opts = {}) {
  issue = ''; forceStop = null;
  const rec = new (recorderLib())(512, inputIndex());
  const chunks = [], levels = [];
  let speech = false;
  rec.start();
  try {
    while (chunks.length < FPS * 20) {
      const f = await rec.read();
      if (forceStop) break;
      chunks.push(Int16Array.from(f));
      if (chunks.length <= 3) continue;                            // chasquido al abrir el micrófono
      let sum = 0;
      for (let i = 0; i < f.length; i++) sum += f[i] * f[i];
      levels.push(Math.sqrt(sum / f.length));
      const d = detect(levels);
      speech = d.speech;
      if (d.stop) break;
    }
  } finally { try { rec.stop(); } catch {} try { rec.release(); } catch {} }
  if (forceStop === 'cancel') return '';
  if (!speech) { if (!opts.followUp) issue = 'No he detectado tu voz. Revisa la «Entrada de audio» en Configuración (que sea tu micrófono) y que el volumen del micrófono no esté muy bajo.'; return ''; }
  return transcribe(chunks, false);
}

// «lead»: el audio empieza por la palabra «Jarvis» y hay que quitarla.
const stripName = t => t.replace(/^\s*(jarvis|yarvis|jarbis|yarbis)\b[\s,.:;!¡¿?-]*/i, '').trim();
async function transcribe(chunks, lead) {
  // Con Gemini, el audio se transcribe en la nube (mucho más preciso que el reconocimiento de Windows).
  if (cfg.provider === 'gemini' && cfg.geminiKey) {
    try {
      const t = lead ? stripName(await geminiTranscribe(wavBuffer(chunks), true)) : await geminiTranscribe(wavBuffer(chunks), false);
      if (!t && !lead) issue = 'Gemini no ha entendido el audio. Habla más cerca del micrófono y haz una pausa después de decir «Jarvis».';
      return t;
    } catch (e) { issue = `Gemini no ha podido transcribir tu voz (${e.message}). Uso el reconocimiento de Windows, que es menos preciso.`; }
  }
  const use = lead ? chunks.slice(Math.round(FPS * 0.6)) : chunks;    // sin la palabra «Jarvis»
  if (!use.length) return '';
  const wav = tmp();
  try {
    fs.writeFileSync(wav, wavBuffer(use));
    const text = await ps(RECOGNIZE, { JARVIS_WAV: wav });
    if (!text && !issue && !lead) issue = 'Windows no ha entendido el audio. Instala el idioma español (Configuración de Windows → Hora e idioma → Voz) o usa Gemini como motor de IA, que entiende mucho mejor.';
    return text;
  } finally { fs.rmSync(wav, { force: true }); }
}
const transcribeWake = frames => { issue = ''; return transcribe(frames, true); };

async function geminiTranscribe(wavBuf, lead) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 20000);
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.geminiModel)}:generateContent`, {
      method: 'POST', signal: ctl.signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.geminiKey },
      body: JSON.stringify({ contents: [{ parts: [
        { text: (lead ? 'Este audio empieza con el nombre del asistente, «Jarvis», seguido de una orden. ' : '') + 'Transcribe literalmente lo que se dice en este audio (español). Responde SOLO con la transcripción, sin comillas ni comentarios. Si no hay palabras claras, no respondas nada.' },
        { inline_data: { mime_type: 'audio/wav', data: wavBuf.toString('base64') } },
      ] }] }),
    });
    if (!res.ok) {
      let why = '';
      try { why = ((await res.json()).error || {}).message || ''; } catch { /* sin detalle */ }
      throw new Error(`error ${res.status}${why ? ': ' + why.slice(0, 120) : ''}`);
    }
    const data = await res.json();
    const parts = (((data.candidates || [])[0] || {}).content || {}).parts || [];
    return parts.map(x => x.text || '').join('').replace(/^["«]+|["»]+$/g, '').trim();
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? 'tardó demasiado' : e.message);
  } finally { clearTimeout(t); }
}

// --- palabra de activación: reconocimiento de Windows (System.Speech) con una gramática de una sola palabra ---
// No necesita claves ni internet. El audio del micrófono elegido le llega por stdin.
let restart = false;
const restartWake = () => { restart = true; };

const WAKE_PS = conf => `Add-Type -AssemblyName System.Speech;
Add-Type -TypeDefinition 'using System; using System.IO;
public class StdinStream : Stream {
  public static bool Alive = true;
  Stream s = Console.OpenStandardInput();
  public override int Read(byte[] b, int o, int c) { int n = s.Read(b, o, c); if (n <= 0) Alive = false; return n; }
  public override bool CanRead { get { return true; } }
  public override bool CanSeek { get { return false; } }
  public override bool CanWrite { get { return false; } }
  public override long Length { get { throw new NotSupportedException(); } }
  public override long Position { get { throw new NotSupportedException(); } set { throw new NotSupportedException(); } }
  public override void Flush() { }
  public override long Seek(long o, SeekOrigin t) { throw new NotSupportedException(); }
  public override void SetLength(long v) { throw new NotSupportedException(); }
  public override void Write(byte[] b, int o, int c) { throw new NotSupportedException(); }
}';
try{$r=New-Object System.Speech.Recognition.SpeechRecognitionEngine([Globalization.CultureInfo]'es-ES')}
catch{$r=New-Object System.Speech.Recognition.SpeechRecognitionEngine};
$c=New-Object System.Speech.Recognition.Choices;
foreach($n in 'jarvis','yarvis','jarbis','yarbis'){$c.Add($n);foreach($u in 'despierta','despiértate','wake up','weik ap','ueik ap'){$c.Add("$n $u")}};
$g=New-Object System.Speech.Recognition.GrammarBuilder; $g.Culture=$r.RecognizerInfo.Culture; $g.Append($c);
$g1=New-Object System.Speech.Recognition.Grammar($g);$g1.Name='solo';$r.LoadGrammar($g1);
try{$n=New-Object System.Speech.Recognition.Choices;foreach($w in 'jarvis','yarvis','jarbis','yarbis'){$n.Add($w)};
$g2=New-Object System.Speech.Recognition.GrammarBuilder;$g2.Culture=$r.RecognizerInfo.Culture;$g2.Append($n);$g2.AppendWildcard();
$gw=New-Object System.Speech.Recognition.Grammar($g2);$gw.Name='comodin';$r.LoadGrammar($gw)}catch{};
$f=New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono);
$r.SetInputToAudioStream((New-Object StdinStream),$f);
Register-ObjectEvent $r SpeechRecognized -Action { $min=if($Event.SourceEventArgs.Result.Grammar.Name -eq 'comodin'){${(conf * 0.85).toFixed(2)}}else{${conf}}; if($Event.SourceEventArgs.Result.Confidence -ge $min){$t=$Event.SourceEventArgs.Result.Text;if($t -match 'despiert|wake|weik|ueik'){[Console]::Out.WriteLine('WAKEUP')}else{[Console]::Out.WriteLine('WAKE')};[Console]::Out.Flush()} } | Out-Null;
$r.RecognizeAsync([System.Speech.Recognition.RecognizeMode]::Multiple);
while([StdinStream]::Alive){Start-Sleep -Milliseconds 200}`;

async function waitForWake() {
  const rec = new (recorderLib())(512, inputIndex());
  const p = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', WAKE_PS(cfg.wakeConfidence)], { windowsHide: true });
  let woke = '', dead = false, err = '';
  p.stdout.on('data', d => { const t = String(d); if (t.includes('WAKEUP')) woke = 'wakeup'; else if (t.includes('WAKE')) woke = woke || 'wake'; });
  p.stderr.on('data', d => { err += d; });
  p.on('error', e => { dead = true; err += e.message; });
  p.on('close', () => { dead = true; });
  p.stdin.on('error', () => {});
  const ring = [];
  rec.start();
  restart = false;
  try {
    for (;;) {
      const frame = await rec.read();
      if (restart) return false;                 // se cambió la configuración: reiniciar escucha
      if (woke) return { kind: woke, burst: lastBurst(ring) };   // 'wake' («Jarvis…») o 'wakeup' («Jarvis, despierta / wake up»)
      if (dead) throw new Error('No se pudo iniciar el reconocimiento de la palabra «JARVIS» (¿está instalado el reconocimiento de voz de Windows?) ' + err.slice(0, 200));
      let sum = 0;
      for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i];
      ring.push({ f: Int16Array.from(frame), lv: Math.sqrt(sum / frame.length) });
      if (ring.length > FPS * 10) ring.shift();
      p.stdin.write(Buffer.from(new Uint8Array(frame.buffer, frame.byteOffset, frame.byteLength)));
    }
  } finally {
    try { rec.stop(); } catch {}
    try { rec.release(); } catch {}
    try { p.stdin.end(); } catch {}
    try { p.kill(); } catch {}
  }
}

async function wakeLoop(onWake, onProblem) {
  let lastProblem = '';
  for (;;) {
    try {
      const w = await waitForWake();
      if (w) { lastProblem = ''; await onWake(w.kind, w.burst); }
    } catch (e) {
      if (e.message !== lastProblem) { lastProblem = e.message; if (onProblem) onProblem(e.message); }
      await sleep(10000);
    }
  }
}

module.exports = { speak, listen, stopListening, transcribeWake, lastBurst, INLINE_MIN, lastIssue, lastSpeakIssue, wakeLoop, restartWake, inputDevices, voices, styles, detect };
