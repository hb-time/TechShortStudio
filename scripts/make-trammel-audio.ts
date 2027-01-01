/**
 * "两条直线，如何画出一个圆？" · original 18.467 s mechanical chamber cue
 * at 130 BPM (10 bars × 4 beats = 40 beats) plus five deterministic SFX.
 *
 * Everything is synthesised offline from oscillators and a seeded xorshift:
 * no samples, no network, no Math.random. The arrangement tracks the film:
 *   bars 0–2   macro pen + pull-back reveal, clock and felt piano
 *   bars 2–6   circle: pizzicato rail ticks and low pulse
 *   bars 6–7   pen stop, slide and clamp (thin, quiet, a single detent)
 *   bars 7–10  ellipse: second pass, denser strings and ticks
 *   bars 10    finale: full chamber chord, geometry glockenspiel
 *
 * Run: npx tsx scripts/make-trammel-audio.ts
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const SR = 48000;
const BPM = 130;
const BEAT = 60 / BPM;
const BAR = 4 * BEAT;
const DURATION = 18.4667;
const OUT_DIR = resolve("public/assets/audio");
mkdirSync(OUT_DIR, { recursive: true });

const TAU = Math.PI * 2;
const midiHz = (note: number) => 440 * Math.pow(2, (note - 69) / 12);

function stereoBuffer(duration: number): { left: Float32Array; right: Float32Array; n: number } {
  const n = Math.floor(SR * duration);
  return { left: new Float32Array(n), right: new Float32Array(n), n };
}

function add(
  buf: { left: Float32Array; right: Float32Array; n: number },
  t0: number,
  duration: number,
  voice: (t: number) => number,
  gain: number,
  pan = 0,
): void {
  const theta = ((pan + 1) * Math.PI) / 4;
  const gl = Math.cos(theta) * gain;
  const gr = Math.sin(theta) * gain;
  const start = Math.max(0, Math.floor(t0 * SR));
  const end = Math.min(buf.n, Math.floor((t0 + duration) * SR));
  for (let i = start; i < end; i += 1) {
    const value = voice((i - start) / SR);
    buf.left[i] = (buf.left[i] ?? 0) + value * gl;
    buf.right[i] = (buf.right[i] ?? 0) + value * gr;
  }
}

function writeWav(buf: { left: Float32Array; right: Float32Array; n: number }, path: string, peakTarget = 0.84): void {
  let peak = 0;
  for (let i = 0; i < buf.n; i += 1) peak = Math.max(peak, Math.abs(buf.left[i] ?? 0), Math.abs(buf.right[i] ?? 0));
  const norm = peakTarget / (peak || 1);
  const wav = Buffer.alloc(44 + buf.n * 4);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + buf.n * 4, 4);
  wav.write("WAVE", 8);
  wav.write("fmt ", 12);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(2, 22);
  wav.writeUInt32LE(SR, 24);
  wav.writeUInt32LE(SR * 4, 28);
  wav.writeUInt16LE(4, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(buf.n * 4, 40);
  for (let i = 0; i < buf.n; i += 1) {
    wav.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round((buf.left[i] ?? 0) * norm * 32767))), 44 + i * 4);
    wav.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round((buf.right[i] ?? 0) * norm * 32767))), 46 + i * 4);
  }
  writeFileSync(path, wav);
}

function encode(wavPath: string, mp3Path: string, filters: string): void {
  const result = spawnSync("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", "-i", wavPath, "-af", filters, "-b:a", "192k", mp3Path], {
    stdio: ["ignore", "inherit", "inherit"],
  });
  unlinkSync(wavPath);
  if (result.status !== 0) throw new Error(`ffmpeg encode failed: ${mp3Path}`);
}

let seed = 0x51f0c3a7;
function noise(): number {
  seed ^= seed << 13;
  seed >>>= 0;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  seed >>>= 0;
  return (seed / 0xffffffff) * 2 - 1;
}

// ------------------------------------------------------------------- voices
function feltPiano(freq: number, t: number, duration: number, layer = 0): number {
  const attack = Math.min(1, t / 0.006);
  const release = Math.min(1, Math.max(0, (duration - t) / 0.5));
  const detune = 1.0016 + layer * 0.0011;
  const body =
    Math.sin(TAU * freq * detune * t) * 0.8 +
    0.3 * Math.sin(TAU * 2.01 * freq * t + 0.05) +
    0.12 * Math.sin(TAU * 3.02 * freq * t + 0.16) +
    0.04 * Math.sin(TAU * 4.03 * freq * t);
  return attack * release * Math.exp(-t * 1.35) * body * 0.3;
}

function pizz(freq: number, t: number, duration: number): number {
  const attack = Math.min(1, t / 0.004);
  const release = Math.min(1, Math.max(0, (duration - t) / 0.2));
  const body = Math.sin(TAU * freq * t) + 0.28 * Math.sin(TAU * 2 * freq * t + 0.1) + 0.1 * Math.sin(TAU * 3 * freq * t);
  return attack * release * Math.exp(-t * 7.5) * body * 0.34;
}

function arco(freq: number, t: number, duration: number, layer = 0): number {
  const attack = Math.min(1, t / 0.32);
  const release = Math.min(1, Math.max(0, (duration - t) / 0.55));
  const vib = Math.sin(TAU * 4.6 * t + layer * 1.7) * 0.0042;
  const f = freq * (1 + vib);
  const body = Math.sin(TAU * f * t) + 0.22 * Math.sin(TAU * 2 * f * t + 0.2) + 0.06 * Math.sin(TAU * 3 * f * t + 0.4);
  return attack * release * body * 0.14;
}

function subPulse(freq: number, t: number, duration: number): number {
  const attack = Math.min(1, t / 0.005);
  const release = Math.min(1, Math.max(0, (duration - t) / 0.35));
  const pitch = freq * (1 + 0.16 * Math.exp(-t * 9));
  return attack * release * Math.exp(-t * 2.2) * (Math.sin(TAU * pitch * t) + 0.3 * Math.sin(TAU * pitch * 1.5 * t)) * 0.42;
}

function metalTick(t: number, pitch = 1870): number {
  const attack = Math.min(1, t / 0.0012);
  const decay = Math.exp(-t * 52);
  return attack * decay * (Math.sin(TAU * pitch * t) + 0.35 * Math.sin(TAU * pitch * 1.71 * t) + 0.18 * Math.sin(TAU * pitch * 2.63 * t)) * 0.26;
}

function chime(freq: number, t: number, duration: number): number {
  const attack = Math.min(1, t / 0.004);
  const release = Math.min(1, Math.max(0, (duration - t) / 0.3));
  return attack * release * Math.exp(-t * 2.4) * (Math.sin(TAU * freq * t) + 0.3 * Math.sin(TAU * freq * 2 * t)) * 0.22;
}

function ratchet(t: number, pitch = 2400): number {
  const attack = Math.min(1, t / 0.001);
  const decay = Math.exp(-t * 70);
  return attack * decay * noise() * 0.5 + Math.min(1, t / 0.003) * Math.exp(-t * 24) * Math.sin(TAU * pitch * t) * 0.14;
}

// --------------------------------------------------------------------- music
// 10 bars, 4 beats each. The progression holds D minor through the circle,
// lifts to F for the pen change, and resolves on a full D minor 9 in the finale.
const CHORDS = [
  { notes: [50, 57, 62, 65], root: 38 }, // Dm
  { notes: [50, 57, 62, 65], root: 38 },
  { notes: [50, 57, 62, 65], root: 38 },
  { notes: [46, 53, 58, 62], root: 34 }, // Bb
  { notes: [46, 53, 58, 62], root: 34 },
  { notes: [50, 57, 62, 65], root: 38 },
  { notes: [45, 52, 57, 60], root: 33 }, // F/A
  { notes: [45, 52, 57, 60], root: 33 },
  { notes: [43, 50, 55, 58], root: 31 }, // Gm
  { notes: [50, 54, 57, 62, 65, 69], root: 38 }, // Dm9 finale
];
const EIGHTH = BEAT / 2;
const music = stereoBuffer(DURATION);

for (let bar = 0; bar < CHORDS.length; bar += 1) {
  const chord = CHORDS[bar] as { notes: number[]; root: number };
  const t0 = bar * BAR;
  const isFinale = bar === 9;
  const isPause = bar === 4 || bar === 5;
  for (const [index, note] of chord.notes.entries()) {
    const gain = isFinale ? 0.085 : isPause ? 0.036 : bar >= 2 ? 0.05 : 0.042;
    add(music, t0, BAR + 0.45, (t) => arco(midiHz(note), t, BAR + 0.45, index), gain, (index - 1.5) * 0.09);
  }
  if (!isPause) {
    add(music, t0, 1.35, (t) => subPulse(midiHz(chord.root), t, 1.35), bar >= 2 ? 0.095 : 0.055, 0);
    if (bar >= 2 && bar <= 8) add(music, t0 + 2 * BEAT, 1.15, (t) => subPulse(midiHz(chord.root), t, 1.15), 0.055, 0);
  }

  // Sparse felt-piano motif for the macro reveal and the pen change.
  if (bar <= 1 || isPause) {
    for (const [step, note] of [[0, 69], [3, 74], [5, 77], [7, 72]] as const) {
      add(music, t0 + step * EIGHTH, 1.05, (t) => feltPiano(midiHz(note), t, 1.05, step % 3), 0.075, Math.sin(step) * 0.15);
    }
  }

  // Clockwork ticks only while the pen is not tracing (intro + pen change).
  if (bar <= 1 || isPause) {
    for (let beat = 0; beat < 4; beat += 1) {
      add(music, t0 + beat * BEAT, 0.2, (t) => metalTick(t, beat % 2 ? 2210 : 1870), 0.016, beat % 2 ? 0.3 : -0.3);
    }
  }
}

// Circular pass: pizzicato eighths, beats 5–15 (frames 69–207).
const chordAt = (beat: number) => CHORDS[Math.min(CHORDS.length - 1, Math.floor(beat / 4))] as { notes: number[]; root: number };
const PIZZ_PATTERN = [0, 2, 3, 2, 1, 2, 3, 1];
for (let step = 10; step <= 30; step += 1) {
  const beat = step / 2;
  const chord = chordAt(beat);
  const idx = PIZZ_PATTERN[step % 8] ?? 0;
  const note = (chord.notes[idx] ?? 50) + 12;
  const accent = step % 4 === 0 ? 1 : 0.7;
  add(music, beat * BEAT, 0.32, (t) => pizz(midiHz(note), t, 0.32), 0.07 * accent, step % 2 ? 0.18 : -0.18);
}
// Ellipse pass: beats 20–30, slightly thicker and with rail ticks.
for (let step = 40; step <= 60; step += 1) {
  const beat = step / 2;
  const chord = chordAt(beat);
  const idx = PIZZ_PATTERN[step % 8] ?? 0;
  const note = (chord.notes[idx] ?? 50) + 12;
  const accent = step % 4 === 0 ? 1 : 0.72;
  add(music, beat * BEAT, 0.34, (t) => pizz(midiHz(note), t, 0.34), 0.078 * accent, step % 2 ? 0.2 : -0.2);
  add(music, beat * BEAT, 0.06, (t) => metalTick(t, 2650), 0.009, step % 2 ? -0.26 : 0.26);
}

// Viola line rising through the circle and resolving on the ellipse close.
for (const [time, note] of [
  [BAR * 2, 62],
  [BAR * 3, 67],
  [BAR * 5, 65],
  [BAR * 8, 74],
] as const) {
  add(music, time, BEAT * 2.4, (t) => arco(midiHz(note), t, BEAT * 2.4, 2), 0.045, 0.12);
}
// Geometry glockenspiel in the finale (bars 9 = 13.85–18.47 s).
for (const [time, note] of [
  [BAR * 8, 81],
  [BAR * 8 + BEAT, 86],
  [BAR * 8 + 1.5 * BEAT, 77],
  [BAR * 9, 93],
] as const) {
  add(music, time, 1.7, (t) => chime(midiHz(note), t, 1.7), 0.026, time % 2 === 0 ? 0.32 : -0.32);
}
// Felt-piano arpeggio under the last two bars.
const ARP_ORDER = [0, 1, 2, 3, 2, 1, 3, 2];
for (let step = 60; step <= 79; step += 1) {
  const beat = step / 2;
  const chord = chordAt(beat);
  const orderIdx = step % 8;
  const note = (chord.notes[ARP_ORDER[orderIdx] ?? 0] ?? 57) + (orderIdx >= 4 ? 12 : 0);
  add(music, beat * BEAT, 1.0, (t) => feltPiano(midiHz(note), t, 1.0, step % 3), step >= 70 ? 0.1 : 0.075, step % 2 ? 0.2 : -0.2);
}

// Deterministic plate tail + fades.
const TAPS: Array<[number, number]> = [
  [0.047, 0.16],
  [0.101, 0.1],
  [0.163, 0.06],
  [0.233, 0.035],
];
const wetL = new Float32Array(music.n);
const wetR = new Float32Array(music.n);
for (let i = 0; i < music.n; i += 1) {
  for (const [tap, gain] of TAPS) {
    const delay = Math.floor(tap * SR);
    if (i >= delay) {
      wetL[i] = (wetL[i] ?? 0) + (music.left[i - delay] ?? 0) * gain;
      wetR[i] = (wetR[i] ?? 0) + (music.right[i - delay] ?? 0) * gain;
    }
  }
}
for (let i = 0; i < music.n; i += 1) {
  const t = i / SR;
  let fade = 1;
  if (t < 0.06) fade = t / 0.06;
  if (t > DURATION - 0.7) fade = Math.max(0, (DURATION - t) / 0.7);
  music.left[i] = ((music.left[i] ?? 0) + (wetL[i] ?? 0) * 0.3) * fade;
  music.right[i] = ((music.right[i] ?? 0) + (wetR[i] ?? 0) * 0.3) * fade;
}
writeWav(music, resolve(OUT_DIR, ".trammel-130.wav"), 0.82);
encode(resolve(OUT_DIR, ".trammel-130.wav"), resolve(OUT_DIR, "trammel-130.mp3"), "loudnorm=I=-15:TP=-1.5:LRA=9");

// ----------------------------------------------------------------------- SFX
function make(path: string, duration: number, fill: (buf: ReturnType<typeof stereoBuffer>) => void, peak = 0.72): void {
  const buf = stereoBuffer(duration);
  fill(buf);
  writeWav(buf, resolve(OUT_DIR, `.${path}.wav`), peak);
  encode(resolve(OUT_DIR, `.${path}.wav`), resolve(OUT_DIR, `${path}.mp3`), "highpass=f=45,lowpass=f=15000");
}

// Rail slide: friction noise band passed up then down, with a soft stop bump.
make("trammel-slide", 0.95, (buf) => {
  let bp = 0;
  let lp = 0;
  for (let i = 0; i < buf.n; i += 1) {
    const t = i / SR;
    const envelope = Math.min(1, t / 0.006) * Math.min(1, Math.max(0, (0.92 - t) / 0.16));
    const n = noise();
    lp = lp * 0.82 + n * 0.18;
    const hp = n - lp;
    bp = bp * 0.7 + hp * 0.3;
    const glide = Math.exp(-Math.pow((t - 0.44) / 0.3, 2));
    const body = bp * (0.22 + 0.38 * glide) + Math.sin(TAU * 210 * t * (1 - 0.2 * t)) * 0.05;
    buf.left[i] = (buf.left[i] ?? 0) + body * envelope * 0.5;
    buf.right[i] = (buf.right[i] ?? 0) + body * envelope * 0.5;
  }
  add(buf, 0.62, 0.3, (t) => Math.min(1, t / 0.003) * Math.exp(-t * 22) * Math.sin(TAU * 150 * t) * 0.22, 0.3, 0);
}, 0.66);

// Clamp lock: detent clank, then a clean metallic seat.
make("trammel-lock", 0.55, (buf) => {
  add(buf, 0, 0.16, (t) => ratchet(t, 1850), 0.42, 0);
  add(buf, 0.03, 0.14, (t) => ratchet(t, 2300), 0.3, 0.06);
  add(buf, 0.02, 0.42, (t) => metalTick(t, 1420), 0.55, 0);
  add(buf, 0.02, 0.5, (t) => subPulse(96, t, 0.5), 0.3, 0);
}, 0.74);

// Circle closes: bowed bloom + high chime, warm and resolving.
make("trammel-close-a", 1.3, (buf) => {
  add(buf, 0, 0.18, (t) => ratchet(t, 2700), 0.18, 0);
  add(buf, 0, 1.25, (t) => arco(midiHz(57), t, 1.25, 1), 0.5, -0.16);
  add(buf, 0.02, 1.2, (t) => arco(midiHz(62), t, 1.2, 2), 0.32, 0.16);
  add(buf, 0.05, 1.1, (t) => chime(midiHz(81), t, 1.1), 0.26, 0);
  add(buf, 0.0, 0.8, (t) => chime(midiHz(69), t, 0.8), 0.14, -0.2);
}, 0.7);

// Ellipse closes: deeper, fuller, with the low root under the chime.
make("trammel-close-b", 1.5, (buf) => {
  add(buf, 0, 0.2, (t) => ratchet(t, 2500), 0.2, 0);
  add(buf, 0, 1.4, (t) => arco(midiHz(50), t, 1.4, 1), 0.46, -0.12);
  add(buf, 0.02, 1.35, (t) => arco(midiHz(57), t, 1.35, 2), 0.34, 0.12);
  add(buf, 0.03, 1.2, (t) => chime(midiHz(74), t, 1.2), 0.24, 0);
  add(buf, 0.08, 1.2, (t) => chime(midiHz(86), t, 1.2), 0.14, 0.24);
  add(buf, 0, 0.9, (t) => subPulse(73.4, t, 0.9), 0.34, 0);
}, 0.74);

// Finale: felt chord + mechanical lock and a single high strike.
make("trammel-final", 1.6, (buf) => {
  add(buf, 0, 0.2, (t) => ratchet(t, 2050), 0.26, 0);
  for (const [note, gain] of [[38, 0.3], [45, 0.22], [50, 0.2], [57, 0.17], [62, 0.12], [69, 0.08]] as const) {
    add(buf, 0.01, 1.5, (t) => feltPiano(midiHz(note), t, 1.5, note % 3), gain * 0.5, ((note % 5) - 2) * 0.06);
  }
  add(buf, 0.16, 1.3, (t) => chime(midiHz(93), t, 1.3), 0.16, 0.1);
  add(buf, 0, 0.8, (t) => subPulse(73.4, t, 0.8), 0.28, 0);
}, 0.72);

console.log("trammel-18 audio: 18.467s / 130 BPM / 10 bars / 40 beats + 5 SFX (original synth)");
