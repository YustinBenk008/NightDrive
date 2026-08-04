#!/usr/bin/env node
/* NightDrive — synthetic WAV asset generator (no external deps).
 * Emits 16-bit PCM mono WAV files under public/audio/.
 * Run with: node tools/generate-audio/generate.mjs
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SAMPLE_RATE = 22050;
const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'public', 'audio');

/* ------------------------------------------------------------------ */
/* DSP helpers                                                         */
/* ------------------------------------------------------------------ */

function writeWav(path, samples, sampleRate) {
  const n = samples.length;
  const dataSize = n * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < n; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    buffer.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, buffer);
  console.log(
    `  wrote ${path} (${(dataSize / 1024).toFixed(1)} KB, ${(n / sampleRate).toFixed(2)}s)`,
  );
}

function silence(n) {
  return new Float32Array(n);
}

function sine(t, freq) {
  return Math.sin(2 * Math.PI * freq * t);
}

/** One-pole low-pass filter (in place on the copy). */
function lowpass(input, cutoff) {
  const alpha = 1 - Math.exp((-2 * Math.PI * cutoff) / SAMPLE_RATE);
  const out = new Float32Array(input.length);
  let y = 0;
  for (let i = 0; i < input.length; i++) {
    y += alpha * (input[i] - y);
    out[i] = y;
  }
  return out;
}

/** Simple two-pole resonator (band-pass around center). */
function resonator(input, center, q) {
  const omega = (2 * Math.PI * center) / SAMPLE_RATE;
  const alpha = Math.sin(omega) / (2 * q);
  const b0 = alpha;
  const b1 = 0;
  const b2 = -alpha;
  const a0 = 1 + alpha;
  const a1 = -2 * Math.cos(omega);
  const a2 = 1 - alpha;
  const out = new Float32Array(input.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < input.length; i++) {
    const xn = input[i];
    const yn = (b0 * xn + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1;
    x1 = xn;
    y2 = y1;
    y1 = yn;
    out[i] = yn;
  }
  return out;
}

function fadeInOut(samples, inSamples, outSamples) {
  const out = new Float32Array(samples);
  for (let i = 0; i < Math.min(inSamples, out.length); i++) {
    out[i] *= i / inSamples;
  }
  for (let i = 0; i < Math.min(outSamples, out.length); i++) {
    out[out.length - 1 - i] *= i / outSamples;
  }
  return out;
}

function gain(samples, g) {
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) out[i] = samples[i] * g;
  return out;
}

function mix(dest, src) {
  for (let i = 0; i < Math.min(dest.length, src.length); i++) dest[i] += src[i];
}

/* ------------------------------------------------------------------ */
/* Synthesis                                                           */
/* ------------------------------------------------------------------ */

function makeEngine({
  base,
  seconds = 2.2,
  harmonicGain = [1, 0.55, 0.3, 0.12],
  load = 0,
  detune = 0.004,
}) {
  const n = Math.floor(seconds * SAMPLE_RATE);
  const out = silence(n);
  harmonicGain.forEach((g, h) => {
    if (g <= 0) return;
    const f = base * (h + 1);
    const d = 1 + detune * (h + 1);
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const wob = 1 + 0.015 * Math.sin(2 * Math.PI * (load > 0 ? 8.5 : 6) * t + h * 1.7);
      out[i] +=
        g * Math.sin(2 * Math.PI * f * d * t + 0.7 * Math.sin(2 * Math.PI * f * 0.05 * t)) * wob;
    }
  });
  // Loaded: add a rough "growl" via amplitude modulation noise.
  if (load > 0) {
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const noise = Math.random() * 2 - 1;
      const am = 0.5 + 0.5 * Math.sin(2 * Math.PI * 8.5 * t);
      out[i] += load * 0.25 * noise * am;
    }
  }
  const norm = out.reduce((m, v) => Math.max(m, Math.abs(v)), 0) || 1;
  return gain(out, 0.85 / norm);
}

function makeRoad(seconds = 2.0) {
  const n = Math.floor(seconds * SAMPLE_RATE);
  const out = silence(n);
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const rumble = (Math.random() * 2 - 1) * (0.5 + 0.5 * Math.sin(2 * Math.PI * 1.3 * t));
    out[i] = rumble;
  }
  let lp = lowpass(out, 420);
  // Wind-ish broadband sheen on top.
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    lp[i] += (Math.random() * 2 - 1) * 0.28 * (0.6 + 0.4 * Math.sin(2 * Math.PI * 0.35 * t + 2));
  }
  const band = resonator(lp, 260, 0.9);
  const norm = band.reduce((m, v) => Math.max(m, Math.abs(v)), 0) || 1;
  return gain(band, 0.6 / norm);
}

function makeWind(seconds = 2.0) {
  const n = Math.floor(seconds * SAMPLE_RATE);
  const out = silence(n);
  for (let i = 0; i < n; i++) {
    out[i] = Math.random() * 2 - 1;
  }
  const slow = lowpass(out, 2400);
  const band = resonator(slow, 620, 0.8);
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const envelope =
      0.45 + 0.35 * Math.sin(2 * Math.PI * 0.22 * t) + 0.2 * Math.sin(2 * Math.PI * 0.6 * t + 1.2);
    band[i] *= envelope;
  }
  const norm = band.reduce((m, v) => Math.max(m, Math.abs(v)), 0) || 1;
  return gain(band, 0.75 / norm);
}

function makeTireScreech() {
  const seconds = 1.6;
  const n = Math.floor(seconds * SAMPLE_RATE);
  const out = silence(n);
  const start = 1450;
  const end = 2150;
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const progress = i / n;
    const f = start + (end - start) * progress + 35 * Math.sin(2 * Math.PI * 7 * t);
    const vib = 1 + 0.015 * Math.sin(2 * Math.PI * 24 * t);
    out[i] = Math.sin(2 * Math.PI * f * t * vib) + 0.4 * Math.sin(2 * Math.PI * f * 0.5 * t * vib);
  }
  return fadeInOut(out, SAMPLE_RATE * 0.03, SAMPLE_RATE * 0.35);
}

function makeCollision({ base, seconds, decay, noiseAmount = 0.25 }) {
  const n = Math.floor(seconds * SAMPLE_RATE);
  const out = silence(n);
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const env = Math.exp(-t * decay);
    out[i] = Math.sin(2 * Math.PI * base * t) * env;
    out[i] += (Math.random() * 2 - 1) * noiseAmount * Math.exp(-t * decay * 2.4);
  }
  const lp = lowpass(out, 900);
  const norm = lp.reduce((m, v) => Math.max(m, Math.abs(v)), 0) || 1;
  return gain(lp, 0.95 / norm);
}

function makeAmbience(seconds = 8) {
  const n = Math.floor(seconds * SAMPLE_RATE);
  const out = silence(n);
  for (let i = 0; i < n; i++) {
    out[i] = (Math.random() * 2 - 1) * 0.5;
  }
  let bed = lowpass(out, 700);
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    bed[i] += (Math.random() * 2 - 1) * 0.2;
  }
  bed = lowpass(bed, 2200);
  // Crickets: short high chirps scattered in time.
  for (let c = 0; c < 18; c++) {
    const start = Math.random() * seconds * 0.8;
    const chirpLen = 0.09 + Math.random() * 0.12;
    const f = 3800 + Math.random() * 900;
    const startI = Math.floor(start * SAMPLE_RATE);
    const lenI = Math.floor(chirpLen * SAMPLE_RATE);
    for (let j = 0; j < lenI && startI + j < n; j++) {
      const t = j / SAMPLE_RATE;
      const env = Math.exp(-t * 30);
      bed[startI + j] +=
        0.6 * env * Math.sin(2 * Math.PI * f * t) * (0.5 + 0.5 * Math.sin(2 * Math.PI * 40 * t));
    }
  }
  const norm = bed.reduce((m, v) => Math.max(m, Math.abs(v)), 0) || 1;
  return gain(bed, 0.65 / norm);
}

function makeHum(seconds = 2) {
  const n = Math.floor(seconds * SAMPLE_RATE);
  const out = silence(n);
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const ripple = 1 + 0.04 * Math.sin(2 * Math.PI * 100 * t);
    out[i] =
      Math.sin(2 * Math.PI * 60 * t) * 0.5 * ripple +
      Math.sin(2 * Math.PI * 120 * t) * 0.28 * ripple +
      Math.sin(2 * Math.PI * 180 * t) * 0.14 * ripple;
  }
  return gain(out, 0.4);
}

/* ------------------------------------------------------------------ */
/* Emit                                                               */
/* ------------------------------------------------------------------ */

const assets = [
  ['vehicle/engine-idle.wav', makeEngine({ base: 55, harmonicGain: [1, 0.5, 0.28, 0.1] })],
  ['vehicle/engine-low.wav', makeEngine({ base: 75, harmonicGain: [1, 0.55, 0.3, 0.12] })],
  ['vehicle/engine-mid.wav', makeEngine({ base: 108, harmonicGain: [1, 0.6, 0.32, 0.14] })],
  ['vehicle/engine-high.wav', makeEngine({ base: 158, harmonicGain: [1, 0.62, 0.34, 0.16] })],
  [
    'vehicle/engine-load.wav',
    makeEngine({ base: 92, harmonicGain: [1, 0.55, 0.3, 0.12], load: 1 }),
  ],
  ['vehicle/road-loop.wav', makeRoad(2.0)],
  ['vehicle/wind-loop.wav', makeWind(2.0)],
  ['vehicle/tire-screech.wav', makeTireScreech()],
  ['vehicle/collision-1.wav', makeCollision({ base: 92, seconds: 0.6, decay: 9 })],
  [
    'vehicle/collision-2.wav',
    makeCollision({ base: 55, seconds: 0.9, decay: 6, noiseAmount: 0.4 }),
  ],
  ['environment/night-ambience.wav', makeAmbience(8)],
  ['environment/powerline-hum.wav', makeHum(2)],
];

console.log('Generating audio assets...');
for (const [rel, samples] of assets) {
  writeWav(join(OUT_DIR, rel), samples, SAMPLE_RATE);
}
console.log(`Done — ${assets.length} assets under ${OUT_DIR}`);
