// Composes the app's own sleep audio. Plain Node plus ffmpeg, no packages.
// Everything here is synthesised from scratch, so the output is free to publish.
//
//   node compose.js deep  ../../audio/sleep-deep.mp3    (62 minutes, takes a few minutes)
//   node compose.js rain  ../../audio/loop-rain.mp3     (seamless 60 s loop)
//   node compose.js ocean ../../audio/loop-ocean.mp3    (seamless 72 s loop)
//
// The random numbers are seeded: the same code always gives the same audio.
'use strict';
const { spawn } = require('child_process');

const SR = 44100;
const TAU = Math.PI * 2;
const TN = 65536;
const SIN = new Float32Array(TN);
for (let i = 0; i < TN; i++) SIN[i] = Math.sin((TAU * i) / TN);

function rng(seed) {
  return function () {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);
const clamp = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const rise = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : 0.5 - 0.5 * Math.cos(Math.PI * x));

// RBJ biquad with memory, so audio can be fed through it in pieces
class Biquad {
  constructor(type, f, q) {
    this.type = type;
    this.q = q;
    this.x1 = this.x2 = this.y1 = this.y2 = 0;
    this.set(f);
  }

  set(f) {
    const w = (TAU * f) / SR, c = Math.cos(w), al = Math.sin(w) / (2 * this.q);
    let b0, b1, b2;
    if (this.type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; }
    else if (this.type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; }
    else { b0 = al; b1 = 0; b2 = -al; }
    const a0 = 1 + al;
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0;
    this.a1 = (-2 * c) / a0; this.a2 = (1 - al) / a0;
  }

  run(buf, n = buf.length) {
    let { x1, x2, y1, y2 } = this;
    for (let i = 0; i < n; i++) {
      const x = buf[i];
      const y = this.b0 * x + this.b1 * x1 + this.b2 * x2 - this.a1 * y1 - this.a2 * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      buf[i] = y;
    }
    this.x1 = x1; this.x2 = x2; this.y1 = y1; this.y2 = y2;
  }
}

// A large, dark, slowly moving room (8-line feedback delay network)
class Reverb {
  constructor(t60, damp) {
    this.damp = damp;
    this.D = [2029, 2311, 2617, 2903, 3251, 3607, 3943, 4409];
    this.lines = this.D.map((d) => new Float32Array(d + 64));
    this.g = this.D.map((d) => Math.pow(10, (-3 * d) / (SR * t60)));
    this.lpz = new Float64Array(8);
    this.v = new Float64Array(8);
    const allpass = (d) => {
      const b = new Float32Array(d);
      let p = 0;
      return (x) => {
        const z = b[p];
        const y = z - 0.6 * x;
        b[p] = x + 0.6 * y;
        p = (p + 1) % d;
        return y;
      };
    };
    this.dl = [142, 379, 107, 277].map(allpass);
    this.dr = [151, 397, 113, 293].map(allpass);
    this.pre = [new Float32Array(1544), new Float32Array(1544)]; // 35 ms
    this.w = 0;
  }

  process(inL, inR, outL, outR, n) {
    const { D, lines, g, lpz, v, damp, pre } = this;
    for (let i = 0; i < n; i++) {
      const w = this.w++;
      const p = w % pre[0].length;
      let l = pre[0][p], r = pre[1][p];
      pre[0][p] = inL[i];
      pre[1][p] = inR[i];
      for (const a of this.dl) l = a(l);
      for (const a of this.dr) r = a(r);
      let sum = 0;
      for (let k = 0; k < 8; k++) {
        const buf = lines[k], size = buf.length;
        const mod = 9 * SIN[(((w * (0.07 + 0.031 * k) * TN) / SR) % TN) | 0];
        let rp = w - D[k] - mod;
        if (rp < 0) rp += size * 4;
        const i0 = Math.floor(rp), fr = rp - i0;
        const s = buf[i0 % size] * (1 - fr) + buf[(i0 + 1) % size] * fr;
        lpz[k] = s * (1 - damp) + lpz[k] * damp;
        v[k] = lpz[k] * g[k];
        sum += v[k];
      }
      const h = sum * 0.25;
      for (let k = 0; k < 8; k++) lines[k][w % lines[k].length] = v[k] - h + (k % 2 ? r : l) * 0.5;
      outL[i] = (v[0] - v[2] + v[4] - v[6]) * 0.6;
      outR[i] = (v[1] - v[3] + v[5] - v[7]) * 0.6;
    }
  }
}

function encoder(file, kbps, title) {
  const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'f32le', '-ar', String(SR), '-ac', '2', '-i', 'pipe:0',
    '-codec:a', 'libmp3lame', '-b:a', `${kbps}k`,
    '-metadata', `title=${title}`, '-metadata', 'artist=NightShift Audio', file],
    { stdio: ['pipe', 'inherit', 'inherit'] });
  return {
    async write(left, right, from, to) {
      const pcm = new Float32Array((to - from) * 2);
      for (let i = from; i < to; i++) {
        pcm[2 * (i - from)] = left[i];
        pcm[2 * (i - from) + 1] = right[i];
      }
      if (!ff.stdin.write(Buffer.from(pcm.buffer))) {
        await new Promise((r) => ff.stdin.once('drain', r));
      }
    },
    end() {
      ff.stdin.end();
      return new Promise((res, rej) => ff.on('close', (c) => (c ? rej(new Error('ffmpeg ' + c)) : res())));
    },
  };
}

/* ---------------------------------------------------------------------------
 * "Deep Pads": 62 minutes of slowly changing chords that never cycle.
 * Over the first 30 minutes it gets darker, slower, sparser and quieter.
 * A soft breathing swell (6 breaths a minute, slowing to 5) is there at the
 * start and fades away between minute 12 and minute 22.
 * The last two minutes return to the opening sound, so the loop joins up.
 * ------------------------------------------------------------------------- */

const BODY = 62 * 60;
const PREROLL = 20; // rendered and thrown away, so second 0 already sounds full
const BLOCK = 128;

const depthAt = (t) => rise(t / (30 * 60)) * (1 - rise((t - 60 * 60) / 100));

const CHORDS = [
  [37, 49, 56, 60, 65], // 0 Db maj7 (home)
  [34, 49, 53, 60, 63], // 1 Bb minor 11
  [30, 49, 54, 58, 65], // 2 Gb maj7
  [32, 48, 56, 58, 63], // 3 Ab add9
  [37, 49, 53, 58, 63], // 4 Db 6/9
  [39, 46, 54, 61, 65], // 5 Eb minor 9
  [41, 48, 56, 60, 63], // 6 F minor 7
  [42, 49, 56, 58, 65], // 7 Gb maj9
  [41, 49, 56, 60, 63], // 8 Db over F
];
// which chords may follow which: neighbours share notes, so changes stay soft
const NEXT = [[1, 2, 7, 5, 6], [2, 7, 4, 5], [4, 0, 3, 8], [0, 1, 4, 8], [7, 2, 1, 3],
  [3, 7, 0, 2], [1, 7, 2, 4], [8, 4, 0, 6], [2, 5, 7, 1]];

function deepNotes(R) {
  const notes = [];
  let chord = 0, prev = -1, t = -PREROLL;
  let first = true;
  while (t < BODY) {
    const d = depthAt(t);
    const step = 19 + 17 * d;
    CHORDS[chord].forEach((midi, k) => {
      // later in the night some upper notes are simply left out
      if (k >= 3 && !first && R() < 0.45 * d) return;
      const start = t + k * 0.7 + (R() - 0.5) * 0.8 - (first ? 0 : 4);
      notes.push(makeNote(R, {
        midi,
        start,
        hold: step + 1,
        attack: first ? 5 : 9,
        release: 11 + 3 * d,
        gain: 0.55 * (k === 0 ? 0.85 : 1) * (k >= 3 ? 0.7 : 1),
        tilt: 1.35 + 0.2 * d,
        cut: 750 - 330 * d,
      }));
    });
    first = false;
    t += step;
    if (t > BODY - 100) {
      prev = chord;
      chord = 0;
    } else {
      const options = NEXT[chord].filter((c) => c !== prev);
      prev = chord;
      chord = options[Math.floor(R() * options.length)];
    }
  }
  return notes;
}

// a soft ensemble: five detuned voices, each built from slowly drifting harmonics
function makeNote(R, o) {
  const f = hz(o.midi);
  const voices = [-8, -3.5, 0.4, 3.8, 8.5].map((detune, u) => {
    const pan = 0.5 + (u - 2) * 0.19 + (R() - 0.5) * 0.08;
    const partials = [];
    const driftRate = 0.03 + R() * 0.08, driftPh = R() * TAU;
    for (let h = 1; h <= 14; h++) {
      const fh = f * h;
      if (fh > 5000) break;
      const amp = (1 / Math.pow(h, o.tilt)) / Math.sqrt(1 + Math.pow(fh / o.cut, 4));
      if (amp < 0.004) continue;
      partials.push({ fh, amp, ph: R() * TN, rate: 0.02 + R() * 0.09, rph: R() * TAU });
    }
    return { detune, driftRate, driftPh, partials, gl: Math.cos((pan * Math.PI) / 2), gr: Math.sin((pan * Math.PI) / 2) };
  });
  return { ...o, voices, n0: Math.floor(o.start * SR), len: Math.floor((o.hold + o.release) * SR) };
}

const scratch = new Float32Array(BLOCK);
function addNote(note, at, left, right) {
  const rel = at - note.n0;
  if (rel + BLOCK <= 0 || rel >= note.len) return;
  const t = Math.max(0, rel) / SR;
  const env = (s) => {
    if (s < 0 || s >= note.len) return 0;
    const x = s / SR;
    return rise(x / note.attack) * (1 - rise((x - note.hold) / note.release));
  };
  const e0 = env(rel), e1 = env(rel + BLOCK);
  const level = note.gain * 0.2;
  for (const v of note.voices) {
    const ratio = Math.pow(2, (v.detune + 2.2 * Math.sin(TAU * v.driftRate * t + v.driftPh)) / 1200);
    scratch.fill(0);
    for (const p of v.partials) {
      const a = p.amp * (1 + 0.45 * Math.sin(TAU * p.rate * t + p.rph));
      const inc = (p.fh * ratio * TN) / SR;
      let ph = p.ph;
      for (let k = 0; k < BLOCK; k++) {
        scratch[k] += a * SIN[ph | 0];
        ph += inc;
        if (ph >= TN) ph -= TN;
      }
      p.ph = ph;
    }
    for (let k = 0; k < BLOCK; k++) {
      const s = scratch[k] * (e0 + ((e1 - e0) * k) / BLOCK) * level;
      left[k] += s * v.gl;
      right[k] += s * v.gr;
    }
  }
}

async function deep(file, seconds) {
  const R = rng(11);
  const notes = deepNotes(R).sort((a, b) => a.n0 - b.n0);
  const out = encoder(file, 96, 'Deep Pads');
  const reverb = new Reverb(8, 0.45);
  const hp = [new Biquad('hp', 32, 0.707), new Biquad('hp', 32, 0.707)];
  const lp = [new Biquad('lp', 2200, 0.6), new Biquad('lp', 2200, 0.6)];
  const dry = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
  const wet = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
  const GAIN = 0.386; // sets the opening to about -18.5 LUFS, close to the older tracks

  let active = [], next = 0, breathPhase = 0, lastBreath = 1;
  const end = Math.floor((seconds || BODY) * SR);
  const chunk = [new Float32Array(SR), new Float32Array(SR)];
  let fill = 0, block = 0;

  for (let at = -PREROLL * SR; at < end; at += BLOCK, block++) {
    const t = at / SR;
    while (next < notes.length && notes[next].n0 < at + BLOCK) active.push(notes[next++]);
    if (block % 64 === 0) {
      active = active.filter((n) => n.n0 + n.len > at);
      const f = 2200 - 900 * depthAt(t);
      lp.forEach((b) => b.set(f));
    }
    dry[0].fill(0);
    dry[1].fill(0);
    for (const n of active) addNote(n, at, dry[0], dry[1]);
    reverb.process(dry[0], dry[1], wet[0], wet[1], BLOCK);

    // breathing swell: rise 40 % of the cycle, fall 60 %
    const period = 10 + 2 * clamp(t / 900);
    breathPhase = (breathPhase + BLOCK / SR / period) % 1;
    const shape = breathPhase < 0.4 ? rise(breathPhase / 0.4) : 1 - rise((breathPhase - 0.4) / 0.6);
    const amount = 0.2 * (1 - rise((t - 720) / 600));
    const quieter = 1 - 0.35 * depthAt(t);
    const breath = (1 - amount * (1 - shape)) * quieter * GAIN;

    for (let ch = 0; ch < 2; ch++) {
      for (let k = 0; k < BLOCK; k++) wet[ch][k] = dry[ch][k] * 0.725 + wet[ch][k] * 0.55;
      hp[ch].run(wet[ch]);
      lp[ch].run(wet[ch]);
    }
    for (let k = 0; k < BLOCK; k++) {
      const s = at + k;
      if (s < 0 || s >= end) continue;
      const g = lastBreath + ((breath - lastBreath) * k) / BLOCK;
      chunk[0][fill] = wet[0][k] * g;
      chunk[1][fill] = wet[1][k] * g;
      if (++fill === SR) {
        await out.write(chunk[0], chunk[1], 0, SR);
        fill = 0;
        if ((s + 1) % (600 * SR) === 0) console.log(`  ${(s + 1) / SR / 60} minutes done`);
      }
    }
    lastBreath = breath;
  }
  if (fill) await out.write(chunk[0], chunk[1], 0, fill);
  await out.end();
}

/* ---------------------------------------------------------------------------
 * Rain and ocean: circular loops. Each file is [last second][loop][first second],
 * and the app loops between second 1 and second 1 + length, so there is no join.
 * ------------------------------------------------------------------------- */

// run a filter over a loop twice and keep the second pass, so the ends match
function circular(buf, ...filters) {
  const n = buf.length;
  const twice = new Float32Array(n * 2);
  twice.set(buf);
  twice.set(buf, n);
  for (const f of filters) f.run(twice);
  return twice.slice(n);
}

function pink(R, n) {
  const w = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) w[i] = w[i + n] = R() * 2 - 1;
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < n * 2; i++) {
    const x = w[i];
    b0 = 0.99765 * b0 + x * 0.099046;
    b1 = 0.963 * b1 + x * 0.2965164;
    b2 = 0.57 * b2 + x * 1.0526913;
    w[i] = (b0 + b1 + b2 + x * 0.1848) * 0.06;
  }
  return w.slice(n);
}

function rainLoop(R, seconds) {
  const n = seconds * SR;
  const out = [0, 1].map(() => {
    const bed = circular(pink(R, n), new Biquad('hp', 260, 0.6), new Biquad('lp', 2300, 0.6));
    const p1 = R() * TAU, p2 = R() * TAU;
    for (let i = 0; i < n; i++) {
      // whole numbers of swells per loop, so the swell also joins up
      bed[i] *= 1 + 0.14 * Math.sin((TAU * 3 * i) / n + p1) + 0.08 * Math.sin((TAU * 7 * i) / n + p2);
    }
    return bed;
  });
  for (let t = 0; t < seconds; t += -Math.log(1 - R()) / 9) {
    const drop = new Biquad('bp', 700 + R() * R() * 2200, 9);
    const g = 0.3 * Math.pow(R(), 2.5), pan = R(), n0 = Math.floor(t * SR);
    const d = new Float32Array(SR / 20);
    for (let i = 0; i < SR * 0.004; i++) d[i] = (R() * 2 - 1) * Math.sin((Math.PI * i) / (SR * 0.004));
    drop.run(d);
    for (let i = 0; i < d.length; i++) {
      out[0][(n0 + i) % n] += d[i] * g * (1 - pan);
      out[1][(n0 + i) % n] += d[i] * g * pan;
    }
  }
  return out;
}

function oceanLoop(R, seconds, waves) {
  const n = seconds * SR;
  // one swell envelope per wave, wrapped around the loop
  const body = new Float32Array(n), foam = new Float32Array(n);
  for (let w = 0; w < waves; w++) {
    const centre = ((w + 0.5 + (R() - 0.5) * 0.35) * n) / waves;
    const size = 0.65 + R() * 0.35;
    const up = (3.2 + R()) * SR, down = (5 + R() * 2) * SR;
    for (let k = -Math.floor(up); k < down; k++) {
      const i = (((Math.floor(centre) + k) % n) + n) % n;
      body[i] += size * (k < 0 ? rise(1 + k / up) : 1 - rise(k / down));
      const j = (i + Math.floor(0.9 * SR)) % n;
      foam[j] += size * size * (k < 0 ? Math.pow(rise(1 + k / up), 3) : 1 - rise(k / (down * 0.7)));
    }
  }
  return [0, 1].map(() => {
    const low = circular(pink(R, n), new Biquad('hp', 60, 0.7), new Biquad('lp', 420, 0.6), new Biquad('lp', 900, 0.6));
    const high = circular(pink(R, n), new Biquad('hp', 600, 0.7), new Biquad('lp', 2000, 0.6));
    for (let i = 0; i < n; i++) low[i] = low[i] * (0.28 + body[i]) + high[i] * foam[i] * 0.5;
    return low;
  });
}

async function loop(file, title, channels, loudness) {
  const n = channels[0].length;
  const pad = SR;
  const out = channels.map((c) => {
    const x = new Float32Array(n + 2 * pad);
    x.set(c.subarray(n - pad), 0);
    x.set(c, pad);
    x.set(c.subarray(0, pad), n + pad);
    return x;
  });
  // simple level setting: RMS in dB, close to the loops these replace
  let e = 0;
  for (const c of out) for (const v of c) e += v * v;
  const g = Math.pow(10, loudness / 20) / Math.sqrt(e / (2 * out[0].length));
  for (const c of out) for (let i = 0; i < c.length; i++) c[i] *= g;
  const enc = encoder(file, 128, title);
  await enc.write(out[0], out[1], 0, out[0].length);
  await enc.end();
}

async function main() {
  const [what, file, seconds] = process.argv.slice(2);
  if (what === 'deep') await deep(file, Number(seconds) || 0);
  else if (what === 'rain') await loop(file, 'Soft Rain', rainLoop(rng(5), 60), -43);
  else if (what === 'ocean') await loop(file, 'Distant Ocean', oceanLoop(rng(9), 72, 7), -37);
  else {
    console.log('usage: node compose.js deep|rain|ocean <output.mp3> [seconds, deep only]');
    process.exit(1);
  }
  console.log('wrote', file);
}
main();
