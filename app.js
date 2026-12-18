/* =====================================================================
   Nap Time vs. Playtime — Playhouse Tiny Tunes (@playhouse1234)
   Cheerful Rooster (PLAY, left)  vs.  Sleepy Teddy Bear (SLEEP, right)
   ===================================================================== */
(() => {
'use strict';

/* ----------------------------------------------------------------------
   CONFIG — tweak these without touching the rest of the code
---------------------------------------------------------------------- */
const CONFIG = {
  chatPower: 2,            // meter points for a chat "P" or "S"
  maxEventPower: 100,      // safety cap for a single gift event
  animalEvery: 4,          // rooster crow / bear grumble every N points in a row for one side
  roundLockMs: 5000,       // meter is locked this long after a round win
  resetEaseMs: 1500,       // how long the meter takes to glide back to 0
  speech: { pitch: 1.45, rate: 1.05, volume: 1 },
  audioDir: './audio/',    // optional kid-voice MP3s: A.mp3 … Z.mp3, play.mp3, sleep.mp3
  customArt: { rooster: './assets/rooster.png', bear: './assets/bear.png' },
  // Gift names (lower-case) that map to a team when a gift event has no explicit team.
  giftMap: {
    'rose':      { team: 'play',  power: 5 },
    'ice cream': { team: 'sleep', power: 5 },
    'icecream':  { team: 'sleep', power: 5 },
  },
};

/* ----------------------------------------------------------------------
   Small helpers / DOM
---------------------------------------------------------------------- */
const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

const stage = $('stage');
const particles = $('particles');
const roosterEl = $('rooster');
const bearEl = $('bear');
const knobEl = $('knob');
const fillEl = $('fill');

/* ----------------------------------------------------------------------
   Game state
---------------------------------------------------------------------- */
let mood = 0;            // target:  -100 (SLEEP) … +100 (PLAY)
let shown = 0;           // eased value used for drawing
let locked = false;
let resetting = false;
let started = false;
let winTimer = null, easeTimer = null;
const wins = { play: 0, sleep: 0 };
const totals = { play: 0, sleep: 0, letters: 0 };   // overall points: never reset by a round win
let streak = { team: null, pts: 0, fired: 0 };

try {
  const saved = JSON.parse(localStorage.getItem('pht-wins') || 'null');
  if (saved) { wins.play = +saved.play || 0; wins.sleep = +saved.sleep || 0; }
} catch (_) {}
function saveWins() { try { localStorage.setItem('pht-wins', JSON.stringify(wins)); } catch (_) {} }
function drawWins() { $('winPlay').textContent = wins.play; $('winSleep').textContent = wins.sleep; }
drawWins();

try {
  const t = JSON.parse(localStorage.getItem('pht-totals') || 'null');
  if (t) { totals.play = +t.play || 0; totals.sleep = +t.sleep || 0; totals.letters = +t.letters || 0; }
} catch (_) {}
function saveTotals() { try { localStorage.setItem('pht-totals', JSON.stringify(totals)); } catch (_) {} }
function setNum(id, val) {
  const el = $(id);
  if (el.textContent === String(val)) return;
  el.textContent = val;
  el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
}
function drawTotals() { setNum('totPlay', totals.play); setNum('totAll', totals.letters); setNum('totSleep', totals.sleep); }
drawTotals();

/* ======================================================================
   AUDIO
   ====================================================================== */
let ctx = null, master = null, noiseBuf = null;
const localBuf = {};     // decoded optional MP3s, keyed by 'A'…'Z', 'play', 'sleep', …

function initAudio() {
  if (ctx) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC({ latencyHint: 'interactive' });
  master = ctx.createGain();
  master.gain.value = 0.85;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.ratio.value = 4;
  master.connect(comp); comp.connect(ctx.destination);
  const len = Math.floor(ctx.sampleRate * 1.2);
  noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
}
const now = () => ctx.currentTime;

const SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function note(name) {                       // 'C5' -> Hz
  const m = /^([A-G])(#?)(\d)$/.exec(name);
  const semi = SEMI[m[1]] + (m[2] ? 1 : 0) + 12 * (+m[3] + 1);
  return 440 * Math.pow(2, (semi - 69) / 12);
}

function env(g, t, attack, peak, decay) {
  g.gain.cancelScheduledValues(t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}
function osc(type, f, t, dur, vol, attack = 0.004) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t);
  env(g, t, attack, vol, dur);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + attack + dur + 0.05);
  return o;
}
function noiseBurst(t, dur, freq, q, vol, type = 'bandpass', sweepTo) {
  const s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
  const g = ctx.createGain(); env(g, t, Math.min(0.02, dur / 3), vol, dur);
  s.connect(f); f.connect(g); g.connect(master);
  s.start(t, Math.random() * 0.3, dur + 0.05);
}

/* instruments ---------------------------------------------------------- */
function marimba(f, t, vol = 0.3, dur = 0.45) {            // xylophone / marimba "ding"
  osc('sine', f, t, dur, vol);
  osc('sine', f * 4, t, 0.09, vol * 0.28, 0.002);
  osc('triangle', f * 2, t, dur * 0.4, vol * 0.18, 0.003);
  noiseBurst(t, 0.03, 3200, 1.2, vol * 0.18);                // little wooden "tok"
}
function musicBox(f, t, vol = 0.22, dur = 1.1) {           // soft music-box tine
  osc('sine', f, t, dur, vol, 0.006);
  osc('sine', f * 2, t, dur * 0.5, vol * 0.3, 0.006);
  osc('sine', f * 5.4, t, 0.18, vol * 0.08, 0.004);
}
function boing(t, vol = 0.2) {                              // cute bounce
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(240, t);
  o.frequency.exponentialRampToValueAtTime(720, t + 0.09);
  o.frequency.exponentialRampToValueAtTime(360, t + 0.24);
  env(g, t, 0.01, vol, 0.24);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.32);
}
function hush(t, vol = 0.09) { noiseBurst(t, 0.85, 3200, 0.7, vol, 'bandpass', 1100); }
function yawn(t, vol = 0.11) {                              // gentle falling "aaah"
  const o = ctx.createOscillator(), g = ctx.createGain(), lp = ctx.createBiquadFilter();
  o.type = 'triangle';
  o.frequency.setValueAtTime(500, t);
  o.frequency.exponentialRampToValueAtTime(250, t + 0.95);
  lp.type = 'lowpass'; lp.frequency.value = 1000;
  const lfo = ctx.createOscillator(), lg = ctx.createGain();
  lfo.frequency.value = 6; lg.gain.value = 9; lfo.connect(lg); lg.connect(o.frequency);
  env(g, t, 0.12, vol, 0.9);
  o.connect(lp); lp.connect(g); g.connect(master);
  o.start(t); lfo.start(t); o.stop(t + 1.2); lfo.stop(t + 1.2);
}
function sparkle(t, n = 5, base = 'C7') {
  for (let i = 0; i < n; i++) marimba(note(base) * Math.pow(2, pick([0, 2, 4, 7, 9]) / 12), t + i * 0.06, 0.1, 0.25);
}

/* sound effects -------------------------------------------------------- */
const PENTA = [0, 2, 4, 7, 9];
function sfxLetter(ch, vol = 0.3) {
  if (!ctx) return;
  const i = ch.charCodeAt(0) - 65;
  const deg = PENTA[i % 5] + 12 * Math.floor((i % 10) / 5);
  marimba(523.25 * Math.pow(2, deg / 12), now(), vol, 0.45);
}
function sfxPlay(power) {
  if (!ctx) return;
  const t = now();
  marimba(note('C6'), t, 0.34); marimba(note('E6'), t + 0.07, 0.3); boing(t + 0.02, 0.2);
  if (power >= 25) {
    ['C5', 'E5', 'G5', 'C6', 'E6', 'G6'].forEach((n, i) => marimba(note(n), t + 0.12 + i * 0.07, 0.28, 0.5));
    boing(t + 0.32, 0.22); sparkle(t + 0.55);
  }
}
function sfxSleep(power) {
  if (!ctx) return;
  const t = now();
  musicBox(note('G5'), t, 0.22); musicBox(note('E5'), t + 0.2, 0.2); hush(t + 0.05);
  if (power >= 5) yawn(t + 0.15);
  if (power >= 25) {
    ['C6', 'A5', 'G5', 'E5', 'C5'].forEach((n, i) => musicBox(note(n), t + 0.45 + i * 0.22, 0.2, 1.4));
    sparkle(t + 1.4, 4, 'C6');
  }
}
function sfxWin(team) {                                      // ~4 second victory jingle
  if (!ctx) return;
  const t = now() + 0.05;
  if (team === 'play') {
    const mel = [[0, 'C5'], [.25, 'E5'], [.5, 'G5'], [.75, 'C6'], [1, 'G5'], [1.25, 'C6'], [1.5, 'E6'], [1.75, 'C6'],
                 [2, 'D6'], [2.25, 'B5'], [2.5, 'G5'], [2.75, 'B5'], [3, 'C6']];
    mel.forEach(([dt, n]) => marimba(note(n), t + dt, 0.3, dt >= 3 ? 1.0 : 0.4));
    [[0, 'C4'], [1, 'G3'], [2, 'F4'], [3, 'C4']].forEach(([dt, n]) => marimba(note(n), t + dt, 0.28, 0.8));
    ['E5', 'G5', 'C6'].forEach((n) => marimba(note(n), t + 3, 0.2, 1.0));
    boing(t + 0.5, 0.16); boing(t + 1.5, 0.16); boing(t + 2.5, 0.18);
    sparkle(t + 3.05, 8, 'C7');
  } else {
    const mel = [[0, 'E5'], [.5, 'G5'], [1, 'C6'], [1.5, 'G5'], [2, 'A5'], [2.5, 'G5'], [3, 'E5']];
    mel.forEach(([dt, n]) => musicBox(note(n), t + dt, 0.26, dt >= 3 ? 1.2 : 0.9));
    ['C5', 'E5', 'G5'].forEach((n) => musicBox(note(n), t + 3, 0.18, 1.2));
    [[0, 'C4'], [1, 'F4'], [2, 'D4']].forEach(([dt, n]) => musicBox(note(n), t + dt, 0.16, 1.0));
    hush(t + 0.1, 0.07); yawn(t + 2.9, 0.1);
    sparkle(t + 3.1, 6, 'C6');
  }
}

/* animal calls: rooster crow for a PLAY streak, sleepy bear grumble for a SLEEP streak */
function crowNote(t, f0, f1, dur, vol) {
  const o = ctx.createOscillator(), g = ctx.createGain(), sum = ctx.createGain();
  o.type = 'sawtooth';
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const a = ctx.createBiquadFilter(), b = ctx.createBiquadFilter();
  a.type = 'bandpass'; a.frequency.value = 1100; a.Q.value = 2.5;
  b.type = 'bandpass'; b.frequency.value = 2400; b.Q.value = 3;
  sum.gain.value = 2.4;
  env(g, t, 0.02, vol, dur);
  o.connect(a); o.connect(b); a.connect(sum); b.connect(sum); sum.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.1);
}
function sfxRooster() {                                     // cock-a-doodle-doo!
  if (!ctx) return;
  const t = now();
  crowNote(t, 520, 700, 0.16, 0.5);
  crowNote(t + 0.2, 760, 880, 0.12, 0.45);
  crowNote(t + 0.34, 880, 1000, 0.14, 0.45);
  crowNote(t + 0.5, 980, 1180, 0.14, 0.45);
  crowNote(t + 0.68, 1250, 760, 0.62, 0.55);
}
function sfxBear() {                                        // sleepy teddy grumble + soft snore breath
  if (!ctx) return;
  const t = now();
  const o = ctx.createOscillator(), g = ctx.createGain(), lp = ctx.createBiquadFilter(), am = ctx.createGain();
  o.type = 'sawtooth';
  o.frequency.setValueAtTime(150, t);
  o.frequency.exponentialRampToValueAtTime(95, t + 0.5);
  o.frequency.exponentialRampToValueAtTime(120, t + 0.8);
  lp.type = 'lowpass'; lp.Q.value = 4;
  lp.frequency.setValueAtTime(700, t);
  lp.frequency.exponentialRampToValueAtTime(350, t + 0.9);
  am.gain.value = 0.6;
  const lfo = ctx.createOscillator(), lg = ctx.createGain();
  lfo.frequency.value = 26; lg.gain.value = 0.4; lfo.connect(lg); lg.connect(am.gain);
  env(g, t, 0.08, 0.55, 0.85);
  o.connect(lp); lp.connect(am); am.connect(g); g.connect(master);
  o.start(t); lfo.start(t); o.stop(t + 1.1); lfo.stop(t + 1.1);
  noiseBurst(t + 0.9, 0.55, 500, 0.8, 0.09, 'bandpass', 250);
  yawn(t + 1.0, 0.07);
}

/* ---- optional local kid-voice MP3s: ./audio/A.mp3 … Z.mp3, play.mp3, sleep.mp3 ---- */
const LOCAL_KEYS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'play', 'sleep', 'super-play', 'super-sleep', 'win-play', 'win-sleep', 'rooster', 'bear'];
function decode(ab) {
  return new Promise((res, rej) => { try { ctx.decodeAudioData(ab, res, rej); } catch (e) { rej(e); } });
}
function loadLocalAudio() {
  if (!ctx) return;
  LOCAL_KEYS.forEach(async (key) => {
    try {
      const r = await fetch(CONFIG.audioDir + key + '.mp3');
      if (!r.ok) return;
      localBuf[key] = await decode(await r.arrayBuffer());
    } catch (_) { /* file not there – that's fine, we fall back to speech */ }
  });
}
function playBuffer(buf, vol = 1) {
  const s = ctx.createBufferSource(); s.buffer = buf;
  const g = ctx.createGain(); g.gain.value = vol;
  s.connect(g); g.connect(master); s.start();
}

/* ---- kid voice via Web Speech API ---- */
const LETTER_SPEECH = {
  A: 'Ay!', B: 'Bee!', C: 'See!', D: 'Dee!', E: 'Ee!', F: 'Eff!', G: 'Jee!', H: 'Aitch!', I: 'Eye!',
  J: 'Jay!', K: 'Kay!', L: 'Ell!', M: 'Em!', N: 'En!', O: 'Oh!', P: 'Playtime!', Q: 'Queue!', R: 'Are!',
  S: 'Sleepy time!', T: 'Tee!', U: 'You!', V: 'Vee!', W: 'Double you!', X: 'Ex!', Y: 'Why!', Z: 'Zee!',
};
const synth = window.speechSynthesis || null;
let voice = null, lastSpeak = 0;
const NOVELTY = /albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|fred|ralph|kathy|junior|eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley/i;
const PREFERRED = ['Samantha', 'Karen', 'Tessa', 'Moira', 'Fiona', 'Google US English', 'Microsoft Aria', 'Microsoft Jenny',
                   'Zira', 'Google UK English Female', 'Victoria', 'Allison', 'Ava', 'Susan'];
function pickVoice() {
  if (!synth) return;
  const en = synth.getVoices().filter((v) => /^en[-_]/i.test(v.lang) && !NOVELTY.test(v.name));
  if (!en.length) return;
  for (const name of PREFERRED) {
    const v = en.find((x) => x.name.indexOf(name) === 0 || x.name.indexOf(name) > -1);
    if (v) { voice = v; return; }
  }
  voice = en.find((v) => /en[-_]US/i.test(v.lang)) || en[0];
}
if (synth) { pickVoice(); synth.onvoiceschanged = pickVoice; }

function speak(text, force) {
  if (!synth || !text) return;
  const t = performance.now();
  if (!force && synth.speaking && t - lastSpeak < 450) return;     // don't pile up during chat floods
  lastSpeak = t;
  const u = new SpeechSynthesisUtterance(text);
  u.pitch = CONFIG.speech.pitch; u.rate = CONFIG.speech.rate; u.volume = CONFIG.speech.volume;
  if (voice) { u.voice = voice; u.lang = voice.lang; } else { u.lang = 'en-US'; }
  if (synth.speaking || synth.pending) { synth.cancel(); setTimeout(() => synth.speak(u), 40); }
  else synth.speak(u);
}
/* local MP3 first (first key found wins), else speech */
function say(keys, text, force) {
  if (ctx) for (const k of keys) { if (localBuf[k]) { playBuffer(localBuf[k]); return; } }
  speak(text, force);
}

/* ---- iOS: make Web Audio play even with the ring/silent switch on ---- */
function makeSilentWav() {
  const sr = 8000, n = sr, b = new ArrayBuffer(44 + n), v = new DataView(b);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
  w(36, 'data'); v.setUint32(40, n, true); new Uint8Array(b, 44).fill(128);
  return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
}
function unlockIOSAudio() {
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (_) {}
  try {
    const a = document.createElement('audio');
    a.src = makeSilentWav(); a.loop = true; a.volume = 0.02;
    a.setAttribute('playsinline', '');
    a.play().catch(() => {});
  } catch (_) {}
}

/* keep the screen awake while streaming */
let wakeLock = null;
async function keepAwake() {
  try { if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen'); } catch (_) {}
}

/* ======================================================================
   PARTICLES & FEEDBACK
   ====================================================================== */
function spawn(cls, text, x, y, o = {}) {
  if (particles.childElementCount > 80) return;
  const el = document.createElement('div');
  el.className = 'p ' + cls;
  el.textContent = text;
  el.style.left = x + '%'; el.style.top = y + '%';
  el.style.setProperty('--dx', (o.dx || 0) + 'cqw');
  el.style.setProperty('--dy', (o.dy === undefined ? -30 : o.dy) + 'cqh');
  el.style.setProperty('--dur', (o.dur || 3) + 's');
  el.style.setProperty('--rot', (o.rot || 0) + 'deg');
  el.style.setProperty('--sz', (o.size || 6) + 'cqw');
  if (o.color) { el.style.color = o.color; el.style.background = o.bg || ''; }
  if (o.c) el.style.setProperty('--c', o.c);
  el.addEventListener('animationend', () => el.remove(), { once: true });
  particles.appendChild(el);
}
const NOTE_CHARS = ['♪', '♫', '♬', '♩'];
function spawnNote(burst) {
  spawn('note', pick(NOTE_CHARS), rand(8, 44), rand(50, 60),
        { dx: rand(-8, 14), dy: -rand(22, 36), dur: rand(2.4, 3.6), rot: rand(-30, 30), size: rand(5, burst ? 10 : 8) });
}
function spawnZzz(burst) {
  spawn('zzz', pick(['Z', 'z', 'Zz']), rand(60, 84), rand(47, 56),
        { dx: rand(-6, 8), dy: -rand(20, 32), dur: rand(3, 4.4), rot: rand(-12, 12), size: rand(3, burst ? 5.5 : 4.5) });
}
const LETTER_COLORS = ['#ff6b6b', '#ff9f1c', '#2ec4b6', '#4d96ff', '#c77dff', '#ff70a6', '#7bc043'];
function letterPop(ch) {
  spawn('letter', ch, rand(32, 68), rand(42, 52), { dy: 0, dur: 1.05, size: 24, c: pick(LETTER_COLORS) });
}
function popDelta(team, power) {
  const kr = knobEl.getBoundingClientRect(), sr = stage.getBoundingClientRect();
  const x = ((kr.left + kr.width / 2 - sr.left) / sr.width) * 100;
  const y = ((kr.bottom - sr.top) / sr.height) * 100 + 4.5;
  spawn('delta ' + team, (team === 'play' ? '+' : '−') + power, x, y, { dy: -5, dur: 1.1, size: power >= 25 ? 9 : 6 });
}
function confetti(n = 44) {
  const cols = ['#ff6b6b', '#ffd166', '#4d96ff', '#2ec4b6', '#c77dff', '#ff9f1c', '#ff70a6'];
  for (let i = 0; i < n; i++) {
    spawn('confetti', '', rand(2, 98), rand(-6, 14),
          { dx: rand(-14, 14), dy: rand(95, 120), dur: rand(2.2, 4), rot: rand(360, 1100), size: rand(2.6, 4.2), color: pick(cols), bg: pick(cols) });
  }
}
function burst(team) {
  for (let i = 0; i < 10; i++) setTimeout(() => (team === 'play' ? spawnNote(true) : spawnZzz(true)), i * 60);
  const fl = $('flash'); fl.className = 'flash ' + team; void fl.offsetWidth; fl.classList.add('on');
}
function react(team, big) {
  const el = team === 'play' ? roosterEl : bearEl;
  el.classList.remove('react', 'react-big'); void el.offsetWidth;
  el.classList.add(big ? 'react-big' : 'react');
}

/* twinkling stars (only visible when the room goes to twilight) */
(function makeStars() {
  const box = $('stars');
  for (let i = 0; i < 30; i++) {
    const s = document.createElement('div');
    s.className = 'star';
    s.textContent = Math.random() < 0.6 ? '✦' : '★';
    s.style.left = rand(3, 94) + '%';
    s.style.top = rand(14, 58) + '%';
    s.style.fontSize = rand(2.2, 5) + 'cqw';
    s.style.animationDelay = rand(0, 2.6) + 's';
    s.style.animationDuration = rand(1.8, 3.6) + 's';
    box.appendChild(s);
  }
})();

/* ======================================================================
   MOOD / ROUNDS
   ====================================================================== */
function animalCall(team) {
  const key = team === 'play' ? 'rooster' : 'bear';
  if (ctx && localBuf[key]) playBuffer(localBuf[key]);
  else if (team === 'play') sfxRooster(); else sfxBear();
  react(team, true);
}
/* every N points in a row for the same side -> that side's animal calls */
function trackStreak(team, power) {
  if (streak.team !== team) streak = { team, pts: 0, fired: 0 };
  streak.pts += power;
  const due = Math.floor(streak.pts / CONFIG.animalEvery);
  if (due > streak.fired) { streak.fired = due; animalCall(team); }
}

function add(team, power) {
  totals[team] += power; saveTotals(); drawTotals();       // overall points count even during a round lock
  if (locked) return;
  mood = clamp(mood + (team === 'play' ? power : -power), -100, 100);
  popDelta(team, power);
  if (mood >= 100) win('play');
  else if (mood <= -100) win('sleep');
  else trackStreak(team, power);
}

function win(team) {
  locked = true; streak = { team: null, pts: 0, fired: 0 };
  wins[team]++; saveWins(); drawWins();
  const banner = $('banner'), inner = $('bannerIn');
  banner.className = 'banner ' + team;
  $('bMain').textContent = team === 'play' ? 'PLAYTIME WINS!' : 'NAP TIME!';
  $('bSub').textContent = team === 'play' ? '🐔 ROOSTER TAKES THE ROUND 🎉' : '🧸 TEDDY TAKES THE ROUND 💤';
  banner.hidden = false;
  inner.classList.remove('go'); void inner.offsetWidth; inner.classList.add('go');
  react(team, true); burst(team); confetti(46);
  sfxWin(team);
  setTimeout(() => say([team === 'play' ? 'win-play' : 'win-sleep'], team === 'play' ? 'Playtime wins!' : 'Nap time!', true), 450);

  clearTimeout(winTimer); clearTimeout(easeTimer);
  winTimer = setTimeout(() => {
    banner.hidden = true;
    resetting = true; mood = 0; locked = false;            // glide back to 0
    easeTimer = setTimeout(() => { resetting = false; }, CONFIG.resetEaseMs);
  }, CONFIG.roundLockMs);
}

function resetAll() {
  clearTimeout(winTimer); clearTimeout(easeTimer);
  $('banner').hidden = true;
  locked = false; resetting = true; mood = 0;
  wins.play = 0; wins.sleep = 0; saveWins(); drawWins();
  totals.play = 0; totals.sleep = 0; totals.letters = 0; saveTotals(); drawTotals();
  streak = { team: null, pts: 0, fired: 0 };
  easeTimer = setTimeout(() => { resetting = false; }, CONFIG.resetEaseMs);
  if (ctx) marimba(note('G5'), now(), 0.2, 0.3);
}

/* ======================================================================
   INPUT API  (keyboard, buttons, WebSocket all end up here)
   ====================================================================== */
function pressLetter(ch) {
  ch = String(ch || '').toUpperCase();
  if (!/^[A-Z]$/.test(ch)) return;
  totals.letters++; saveTotals(); drawTotals();            // every letter input counts
  letterPop(ch);
  if (ch === 'P') {
    sfxPlay(CONFIG.chatPower); say(['play', 'P'], LETTER_SPEECH.P);
    react('play'); add('play', CONFIG.chatPower);
  } else if (ch === 'S') {
    sfxSleep(CONFIG.chatPower); say(['sleep', 'S'], LETTER_SPEECH.S);
    react('sleep'); add('sleep', CONFIG.chatPower);
  } else {
    sfxLetter(ch); say([ch], LETTER_SPEECH[ch]);
    react('play'); react('sleep');
  }
}

function gift(team, power) {
  team = team === 'sleep' ? 'sleep' : 'play';
  power = clamp(Math.round(+power) || 0, 1, CONFIG.maxEventPower);
  const sup = power >= 25;
  if (team === 'play') {
    sfxPlay(power);
    if (sup) say(['super-play', 'play'], 'Super playtime!');
  } else {
    sfxSleep(power);
    if (sup) say(['super-sleep', 'sleep'], 'Super sleepy time!');
  }
  react(team, sup);
  if (sup) burst(team);
  add(team, power);
}

function handleChat(text) {
  if (typeof text !== 'string') return;
  const clean = text.trim().toUpperCase().replace(/[^A-Z]/g, '');
  if (clean.length === 1) return pressLetter(clean);
  if (clean === 'PLAY' || clean === 'PLAYTIME') return pressLetter('P');
  if (clean === 'SLEEP' || clean === 'NAP' || clean === 'NAPTIME') return pressLetter('S');
}

function handleBridgeEvent(evt) {
  if (!evt || typeof evt !== 'object') return;
  switch (evt.type) {
    case 'chat':
      handleChat(evt.text); break;
    case 'gift': {
      let team = evt.team, power = evt.power;
      const name = String(evt.name || evt.giftName || '').toLowerCase().trim();
      if ((!team || !power) && CONFIG.giftMap[name]) {
        team = team || CONFIG.giftMap[name].team;
        power = power || CONFIG.giftMap[name].power;
      }
      if (!team || !power) return;
      const count = clamp(Math.round(+evt.count) || 1, 1, 100);
      gift(team, power * count);
      break;
    }
    case 'reset':
      resetAll(); break;
  }
}

/* ---- keyboard (handy for desktop / Bluetooth keyboard testing) ---- */
window.addEventListener('keydown', (e) => {
  if (!started || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target && /^(input|textarea)$/i.test(e.target.tagName)) return;
  if (/^[a-z]$/i.test(e.key)) pressLetter(e.key);
});

/* ======================================================================
   TIKTOK LIVE BRIDGE  (WebSocket placeholder)
   Expected JSON messages from your bridge server:
     { "type": "chat", "text": "P" }
     { "type": "gift", "team": "play",  "power": 5 }
     { "type": "gift", "name": "Rose" }          // uses CONFIG.giftMap
     { "type": "reset" }
   An array of such objects in one message is also accepted.
   ====================================================================== */
const bridge = { ws: null, url: '', tries: 0, timer: null, want: false };
function setBridgeStatus(s) { $('bridgeStatus').textContent = 'Bridge: ' + s; }

function openBridge() {
  setBridgeStatus('connecting…');
  let ws;
  try { ws = new WebSocket(bridge.url); } catch (e) { setBridgeStatus('bad URL'); return; }
  bridge.ws = ws;
  ws.onopen = () => { bridge.tries = 0; setBridgeStatus('connected ✓'); $('bridgeBtn').textContent = 'Disconnect'; };
  ws.onmessage = (m) => {
    let data; try { data = JSON.parse(m.data); } catch (_) { return; }
    (Array.isArray(data) ? data : [data]).forEach(handleBridgeEvent);
  };
  ws.onerror = () => { try { ws.close(); } catch (_) {} };
  ws.onclose = () => {
    bridge.ws = null;
    if (!bridge.want) return;
    const wait = Math.min(15000, 1000 * Math.pow(2, bridge.tries));
    bridge.tries++;
    setBridgeStatus('offline – retrying in ' + Math.round(wait / 1000) + 's');
    bridge.timer = setTimeout(openBridge, wait);
  };
}
function connectTikTokBridge(url) {
  disconnectTikTokBridge(true);
  if (!url) return;
  bridge.url = url; bridge.want = true; bridge.tries = 0;
  try { localStorage.setItem('pht-bridge', url); } catch (_) {}
  openBridge();
}
function disconnectTikTokBridge(keepSaved) {
  bridge.want = false; clearTimeout(bridge.timer);
  if (bridge.ws) { try { bridge.ws.close(); } catch (_) {} bridge.ws = null; }
  setBridgeStatus('offline'); $('bridgeBtn').textContent = 'Connect';
  if (!keepSaved) { try { localStorage.removeItem('pht-bridge'); } catch (_) {} }
}
window.connectTikTokBridge = connectTikTokBridge;
window.disconnectTikTokBridge = disconnectTikTokBridge;

/* ======================================================================
   TEST PANEL
   ====================================================================== */
const panel = $('testPanel'), gearBtn = $('gearBtn');
function togglePanel(open) {
  const show = open === undefined ? panel.hidden : open;
  panel.hidden = !show;
  gearBtn.setAttribute('aria-expanded', String(show));
}
gearBtn.addEventListener('click', () => togglePanel());

const bar = $('letterBar');
'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').forEach((ch) => {
  const b = document.createElement('button');
  b.textContent = ch; b.dataset.act = 'letter'; b.dataset.v = ch;
  if (ch === 'P') b.classList.add('b-play');
  if (ch === 'S') b.classList.add('b-sleep');
  bar.appendChild(b);
});
panel.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  switch (b.dataset.act) {
    case 'letter': pressLetter(b.dataset.v); break;
    case 'gift':   gift(b.dataset.team, +b.dataset.power); break;
    case 'reset':  resetAll(); break;
    case 'rooster': animalCall('play'); break;
    case 'bear':    animalCall('sleep'); break;
    case 'close':  togglePanel(false); break;
    case 'connect': {
      if (bridge.want) disconnectTikTokBridge();
      else connectTikTokBridge($('bridgeUrl').value.trim());
      break;
    }
  }
});

/* ======================================================================
   RENDER LOOP — turns the eased mood value into CSS variables
   ====================================================================== */
let last = performance.now(), lastShown = NaN, lastLvl = -1;
const setVar = (k, v) => stage.style.setProperty(k, typeof v === 'number' ? v.toFixed(3) : v);

function render() {
  const play = clamp(shown / 100, 0, 1), sleep = clamp(-shown / 100, 0, 1);
  setVar('--play', play); setVar('--sleep', sleep);
  setVar('--lid', clamp((sleep - 0.12) / 0.7, 0, 1));
  setVar('--rlid', clamp((sleep - 0.25) * 0.9, 0, 0.65));
  setVar('--closed', clamp(((sleep - 0.12) / 0.7 - 0.85) / 0.15, 0, 1));
  setVar('--blanket', clamp(sleep / 0.75, 0, 1));
  setVar('--cap', clamp((sleep - 0.2) / 0.35, 0, 1));
  setVar('--yawn', clamp((sleep - 0.5) / 0.4, 0, 1));
  setVar('--beak', clamp((play - 0.15) / 0.5, 0, 1));
  setVar('--hop-h', (0.8 + play * 5.2).toFixed(2) + 'cqh');

  const lvl = play < 0.08 ? 0 : play < 0.3 ? 1 : play < 0.55 ? 2 : play < 0.8 ? 3 : 4;
  if (lvl !== lastLvl) { stage.dataset.lvl = lvl; lastLvl = lvl; }

  // meter: PLAY fills to the LEFT (sun side), SLEEP fills to the RIGHT (moon side)
  const pos = 50 - shown / 2;
  knobEl.style.left = pos + '%';
  fillEl.className = 'm-fill ' + (shown >= 0 ? 'play' : 'sleep');
  fillEl.style.left = Math.min(pos, 50) + '%';
  fillEl.style.width = Math.abs(pos - 50) + '%';
  $('knobIcon').textContent = shown > 6 ? '☀️' : shown < -6 ? '🌙' : '😊';
  const r = Math.round(shown);
  $('moodNum').textContent = r > 0 ? '+' + r : r < 0 ? '−' + Math.abs(r) : '0';
}

function frame(t) {
  const dt = Math.min(0.1, (t - last) / 1000); last = t;
  const k = resetting ? 2.4 : 7;
  shown += (mood - shown) * (1 - Math.exp(-k * dt));
  if (Math.abs(mood - shown) < 0.02) shown = mood;
  if (shown !== lastShown) { render(); lastShown = shown; }
  requestAnimationFrame(frame);
}
render();
requestAnimationFrame(frame);

/* ambient floating notes / Zzz */
setInterval(() => {
  if (document.hidden) return;
  const play = clamp(shown / 100, 0, 1), sleep = clamp(-shown / 100, 0, 1);
  if (Math.random() < play * 0.85) spawnNote();
  if (Math.random() < sleep * 0.85) spawnZzz();
}, 230);

/* ======================================================================
   CUSTOM ARTWORK  (assets/rooster.png, assets/bear.png)
   ====================================================================== */
function tryCustomArt(artId, url, charEl) {
  const img = new Image();
  img.onload = () => {
    const art = $(artId);
    art.innerHTML = '';
    img.className = 'art-img'; img.alt = ''; img.draggable = false;
    art.appendChild(img);
    charEl.classList.add('png');
  };
  img.onerror = () => {};
  img.src = url;
}
tryCustomArt('roosterArt', CONFIG.customArt.rooster, roosterEl);
tryCustomArt('bearArt', CONFIG.customArt.bear, bearEl);

/* ======================================================================
   START / UNLOCK
   ====================================================================== */
$('startBtn').addEventListener('click', () => {
  // everything audio-related must begin synchronously inside this tap (iOS rule)
  initAudio();
  if (ctx && ctx.state !== 'running') ctx.resume();
  unlockIOSAudio();
  speak("Let's play!", true);
  if (ctx) { const t = now(); marimba(note('C6'), t, 0.3); marimba(note('E6'), t + 0.1, 0.3); marimba(note('G6'), t + 0.2, 0.3); }
  started = true;
  $('splash').hidden = true;
  loadLocalAudio();
  keepAwake();
  const q = new URLSearchParams(location.search);
  if (q.get('test') === '1') togglePanel(true);
});

/* resume audio after interruptions (phone call, app switch, lock screen) */
function resumeAudio() { if (ctx && ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(() => {}); }
document.addEventListener('visibilitychange', () => { if (!document.hidden) { resumeAudio(); if (started) keepAwake(); } });
['click', 'touchend'].forEach((ev) => document.addEventListener(ev, resumeAudio, { passive: true }));

/* no pinch-zoom / double-tap zoom while live */
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());

/* auto-connect: ?bridge=wss://… in the URL, or the last URL saved from the test panel */
(function autoBridge() {
  const q = new URLSearchParams(location.search);
  let url = q.get('bridge');
  if (!url) { try { url = localStorage.getItem('pht-bridge'); } catch (_) {} }
  if (url) { $('bridgeUrl').value = url; connectTikTokBridge(url); }
})();

/* service worker (offline + Add to Home Screen) */
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').catch(() => {}); });
}

/* handy for debugging from a desktop console */
window.PlayhouseGame = { pressLetter, gift, handleChat, handleBridgeEvent, resetAll, CONFIG };

})();
