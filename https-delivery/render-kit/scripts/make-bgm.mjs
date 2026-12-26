#!/usr/bin/env node
/**
 * Deterministic 120 BPM background music bed, synthesized from scratch in
 * plain JS (no samples, no third-party audio, CC0).
 *
 * Layers: warm pad chords (Am–F–C–G), plucked 8th-note arpeggio, soft bass,
 * light kick and shaker. Written as 48 kHz 16-bit stereo WAV, then converted
 * to MP3 and loudness-normalized with ffmpeg.
 *
 * Usage: node scripts/make-bgm.mjs
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const SR = 48000;
const DURATION = 45;
const BPM = 120;
const BEAT = 60 / BPM;
const BAR = 4 * BEAT;
const OUT_DIR = resolve("public/assets/audio");
const OUT_FILE = resolve(OUT_DIR, "bgm-calm-120.mp3");
mkdirSync(OUT_DIR, { recursive: true });

// Seeded xorshift PRNG: identical output on every run.
let seed = 0x12345678;
function rand() {
  seed ^= seed << 13;
  seed >>>= 0;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  seed >>>= 0;
  return seed / 0xffffffff;
}

const midiHz = (note) => 440 * Math.pow(2, (note - 69) / 12);

// 4-bar loop: Am – F – C – G (C major / A minor, no accidentals).
const CHORDS = [
  { notes: [57, 60, 64], bass: 45 },
  { notes: [53, 57, 60], bass: 41 },
  { notes: [60, 64, 67], bass: 36 },
  { notes: [55, 59, 62], bass: 43 },
];

const N = Math.floor(SR * DURATION);
const left = new Float32Array(N);
const right = new Float32Array(N);

function add(t0, dur, fn, gain, pan = 0) {
  const theta = ((pan + 1) * Math.PI) / 4;
  const gl = Math.cos(theta) * gain;
  const gr = Math.sin(theta) * gain;
  const s0 = Math.max(0, Math.floor(t0 * SR));
  const s1 = Math.min(N, Math.floor((t0 + dur) * SR));
  for (let i = s0; i < s1; i += 1) {
    const t = (i - s0) / SR;
    const v = fn(t);
    left[i] += v * gl;
    right[i] += v * gr;
  }
}

const TAU = Math.PI * 2;

function padVoice(freq, t, dur) {
  const attack = Math.min(1, t / 0.35);
  const release = Math.min(1, Math.max(0, (dur - t) / 0.5));
  const env = attack * release;
  // Two detuned oscillators for a soft chorus.
  const a = Math.sin(TAU * freq * t) + 0.28 * Math.sin(TAU * 2 * freq * t) + 0.1 * Math.sin(TAU * 3 * freq * t);
  const b = Math.sin(TAU * freq * 1.004 * t) + 0.22 * Math.sin(TAU * 2 * freq * 1.004 * t);
  return env * (a + b) * 0.5;
}

function bassVoice(freq, t) {
  const attack = Math.min(1, t / 0.012);
  const decay = Math.exp(-t * 3.2);
  return attack * decay * (Math.sin(TAU * freq * t) + 0.25 * Math.sin(TAU * 2 * freq * t));
}

function pluckVoice(freq, t) {
  const attack = Math.min(1, t / 0.006);
  const decay = Math.exp(-t * 11);
  return (
    attack *
    decay *
    (Math.sin(TAU * freq * t) + 0.3 * Math.sin(TAU * 2 * freq * t) + 0.12 * Math.sin(TAU * 3 * freq * t))
  );
}

function kickVoice(t) {
  const phase = TAU * (46 * t + (95 / 28) * (1 - Math.exp(-t * 28)));
  return Math.exp(-t * 15) * Math.sin(phase) * (1 - Math.exp(-t * 400));
}

const ARP_PATTERN = [0, 1, 2, 1, 0, 2, 1, 2];
const ARP_PAN = [-0.35, 0.35, -0.2, 0.2];
let lastNoise = 0;

for (let bar = 0; bar * BAR < DURATION; bar += 1) {
  const barStart = bar * BAR;
  const chord = CHORDS[bar % CHORDS.length];

  // Pad: sustained chord for the whole bar.
  for (const note of chord.notes) {
    add(barStart, BAR + 0.25, (t) => padVoice(midiHz(note), t, BAR), 0.05);
  }

  // Bass: root on beats 1 and 3, plus a soft fifth pickup on beat 4.5.
  add(barStart, 0.55, (t) => bassVoice(midiHz(chord.bass), t), 0.17);
  add(barStart + 2 * BEAT, 0.55, (t) => bassVoice(midiHz(chord.bass), t), 0.15);
  add(barStart + 3.5 * BEAT, 0.35, (t) => bassVoice(midiHz(chord.bass + 7), t), 0.07);

  // Arpeggio: eight 8th notes per bar, alternating pan.
  for (let step = 0; step < 8; step += 1) {
    const note = chord.notes[ARP_PATTERN[step] % chord.notes.length] + 12;
    const t0 = barStart + step * (BEAT / 2);
    add(t0, 0.5, (t) => pluckVoice(midiHz(note), t), 0.07, ARP_PAN[step % ARP_PAN.length]);
  }

  // Light percussion: soft kick on 1 & 3, shaker on off-beats.
  add(barStart, 0.35, kickVoice, 0.16);
  add(barStart + 2 * BEAT, 0.35, kickVoice, 0.14);
  for (let step = 0; step < 8; step += 1) {
    const t0 = barStart + (step + 0.5) * (BEAT / 2);
    add(t0, 0.09, (t) => {
      // Differentiated noise ≈ soft high-passed shaker.
      const raw = rand() * 2 - 1;
      const hp = raw - lastNoise;
      lastNoise = raw;
      return Math.exp(-t * 55) * (1 - Math.exp(-t * 900)) * (0.5 * raw + 0.9 * hp);
    }, 0.028, 0.2);
  }
}

// Fade in/out and normalize to just under full scale.
const fadeIn = 1.6;
const fadeOut = 3.0;
let peak = 0;
for (let i = 0; i < N; i += 1) {
  const t = i / SR;
  let g = 1;
  if (t < fadeIn) g = t / fadeIn;
  else if (t > DURATION - fadeOut) g = Math.max(0, (DURATION - t) / fadeOut);
  left[i] *= g;
  right[i] *= g;
  peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
}
const norm = 0.89 / (peak || 1);

const wav = Buffer.alloc(44 + N * 4);
wav.write("RIFF", 0);
wav.writeUInt32LE(36 + N * 4, 4);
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
wav.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i += 1) {
  wav.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(left[i] * norm * 32767))), 44 + i * 4);
  wav.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(right[i] * norm * 32767))), 46 + i * 4);
}

const wavPath = resolve(OUT_DIR, ".bgm-calm-120.wav");
writeFileSync(wavPath, wav);
const result = spawnSync(
  "ffmpeg",
  ["-y", "-hide_banner", "-loglevel", "error", "-i", wavPath, "-af", "loudnorm=I=-20:TP=-1.5:LRA=9", "-b:a", "192k", OUT_FILE],
  { stdio: ["ignore", "inherit", "inherit"] },
);
unlinkSync(wavPath);
if (result.status !== 0) {
  console.error("ffmpeg 编码失败");
  process.exit(1);
}
console.log(
  `bgm-calm-120.mp3: ${DURATION}s · 120 BPM · Am–F–C–G pad/arp/bass/kick/shaker · 峰值归一 ${(norm).toFixed(2)}x · loudnorm -20 LUFS`,
);
