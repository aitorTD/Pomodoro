/** Todo el sonido se sintetiza al vuelo: viento, pájaros, mar, fuego y campanillas. */
import { effect } from '@preact/signals';
import type { RouteId } from '../../shared/routes.ts';
import { settings } from './settings.ts';

let ctx: AudioContext | null = null;
let master: GainNode;
let ambience: GainNode;
let noiseBuffer: AudioBuffer;
let stopAmbience: (() => void) | null = null;

/** Hay que llamarla dentro de un gesto: los navegadores no dejan sonar antes. */
export function unlock(): void {
  if (!ctx) {
    try {
      ctx = new AudioContext();
    } catch {
      return;
    }
    master = new GainNode(ctx, { gain: settings.value.sound ? 1 : 0 });
    master.connect(ctx.destination);
    ambience = new GainNode(ctx, { gain: 0 });
    ambience.connect(master);
    noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    let low = 0;
    for (let i = 0; i < data.length; i++) {
      low = low * 0.96 + (Math.random() * 2 - 1) * 0.04;
      data[i] = low * 6;
    }
  }
  if (ctx.state === 'suspended') void ctx.resume();
}

effect(() => {
  const on = settings.value.sound;
  if (ctx) master.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, 0.08);
});

/** Nota con timbre de marimba. */
function note(frequency: number, at: number, gain = 0.16, length = 0.9): void {
  if (!ctx) return;
  const t = ctx.currentTime + at;
  for (const [ratio, level, decay] of [[1, 1, 1], [3.94, 0.28, 0.28], [9.2, 0.08, 0.12]] as const) {
    const osc = new OscillatorNode(ctx, { frequency: frequency * ratio });
    const env = new GainNode(ctx, { gain: 0 });
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(gain * level, t + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, t + length * decay);
    osc.connect(env).connect(master);
    osc.start(t);
    osc.stop(t + length * decay + 0.05);
  }
}

const play = (notes: readonly number[], gap: number, gain?: number, length?: number) =>
  notes.forEach((f, i) => note(f, i * gap, gain, length));

export const sounds = {
  tap: () => note(660, 0, 0.05, 0.16),
  start: () => play([392, 523.25, 659.25], 0.11),
  rest: () => play([783.99, 659.25, 523.25, 392], 0.2, 0.18, 1.4),
  resume: () => play([392, 523.25, 659.25, 783.99], 0.13, 0.18),
  arrive: () => {
    play([523.25, 659.25, 783.99, 1046.5], 0.12, 0.18, 1.1);
    play([659.25, 783.99, 1046.5], 0, 0.1, 1.9);
    [523.25, 659.25, 783.99, 1046.5].forEach((f) => note(f, 0.62, 0.11, 2.2));
  },
};

interface Bed {
  /** Filtro y volumen del ruido de fondo, y cada cuántos segundos sube y baja. */
  noise: { frequency: number; gain: number; swell: number; depth: number };
  birds?: { low: number; high: number; every: number; style: 'chirp' | 'gull' | 'cuckoo' };
}

const BEDS: Record<RouteId, Bed> = {
  fuente: { noise: { frequency: 420, gain: 0.035, swell: 9, depth: 0.5 }, birds: { low: 2300, high: 3900, every: 4, style: 'chirp' } },
  hayedo: { noise: { frequency: 620, gain: 0.05, swell: 7, depth: 0.7 }, birds: { low: 580, high: 720, every: 9, style: 'cuckoo' } },
  faro: { noise: { frequency: 760, gain: 0.1, swell: 6.5, depth: 0.95 }, birds: { low: 900, high: 1300, every: 11, style: 'gull' } },
  ibon: { noise: { frequency: 360, gain: 0.05, swell: 11, depth: 0.6 }, birds: { low: 2800, high: 4400, every: 7, style: 'chirp' } },
  barrancos: { noise: { frequency: 300, gain: 0.06, swell: 12, depth: 0.7 }, birds: { low: 3600, high: 4600, every: 10, style: 'chirp' } },
  cumbre: { noise: { frequency: 480, gain: 0.085, swell: 8, depth: 0.85 } },
};

function bird({ low, high, style }: NonNullable<Bed['birds']>): void {
  if (!ctx) return;
  const base = low + Math.random() * (high - low);
  const pan = new StereoPannerNode(ctx, { pan: Math.random() * 1.6 - 0.8 });
  pan.connect(ambience);
  const voice = (at: number, from: number, to: number, length: number, gain: number, type: OscillatorType) => {
    const t = ctx!.currentTime + at;
    const osc = new OscillatorNode(ctx!, { type });
    const env = new GainNode(ctx!, { gain: 0 });
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + length);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(gain, t + length * 0.25);
    env.gain.linearRampToValueAtTime(0, t + length);
    osc.connect(env).connect(pan);
    osc.start(t);
    osc.stop(t + length + 0.02);
  };
  if (style === 'cuckoo') {
    voice(0, 660, 650, 0.22, 0.03, 'sine');
    voice(0.42, 540, 530, 0.34, 0.03, 'sine');
  } else if (style === 'gull') {
    const n = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) voice(i * 0.34, base * 1.35, base * 0.85, 0.27, 0.014, 'triangle');
  } else {
    const n = 2 + Math.floor(Math.random() * 5);
    for (let i = 0; i < n; i++) voice(i * 0.13, base * (1 + Math.random() * 0.25), base * (0.8 + Math.random() * 0.3), 0.08, 0.018, 'sine');
  }
}

function crackle(): void {
  if (!ctx) return;
  const t = ctx.currentTime;
  const source = new AudioBufferSourceNode(ctx, { buffer: noiseBuffer });
  const filter = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 1400 + Math.random() * 2600, Q: 2.5 });
  const env = new GainNode(ctx, { gain: 0 });
  env.gain.setValueAtTime(0.5 + Math.random() * 0.8, t);
  env.gain.exponentialRampToValueAtTime(0.001, t + 0.03 + Math.random() * 0.05);
  source.connect(filter).connect(env).connect(ambience);
  source.start(t, Math.random() * 2, 0.12);
}

/** Ambiente continuo de una ruta. Con `fire` se añade el crepitar de la hoguera. */
export function playAmbience(routeId: RouteId, fire = false): void {
  stopAmbience?.();
  stopAmbience = null;
  if (!ctx) return;
  const audio = ctx;
  const bed = BEDS[routeId];
  const source = new AudioBufferSourceNode(audio, { buffer: noiseBuffer, loop: true });
  const filter = new BiquadFilterNode(audio, { type: 'lowpass', frequency: bed.noise.frequency, Q: 0.4 });
  const level = new GainNode(audio, { gain: bed.noise.gain });
  const lfo = new OscillatorNode(audio, { frequency: 1 / bed.noise.swell });
  const depth = new GainNode(audio, { gain: bed.noise.gain * bed.noise.depth * 0.6 });
  source.connect(filter).connect(level).connect(ambience);
  lfo.connect(depth).connect(level.gain);
  source.start();
  lfo.start();
  ambience.gain.cancelScheduledValues(audio.currentTime);
  ambience.gain.setTargetAtTime(1, audio.currentTime, 1.2);

  let alive = true;
  const timers = new Set<number>();
  const later = (fn: () => void, seconds: number) => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      if (!alive) return;
      if (settings.value.sound && document.visibilityState === 'visible') fn();
      later(fn, seconds * (0.4 + Math.random() * 1.3));
    }, seconds * (0.4 + Math.random() * 1.3) * 1000);
    timers.add(id);
  };
  if (bed.birds) later(() => bird(bed.birds!), bed.birds.every);
  if (fire) later(crackle, 0.18);

  stopAmbience = () => {
    alive = false;
    timers.forEach(clearTimeout);
    const end = audio.currentTime + 0.9;
    level.gain.cancelScheduledValues(audio.currentTime);
    level.gain.setTargetAtTime(0, audio.currentTime, 0.25);
    source.stop(end);
    lfo.stop(end);
  };
}

export function silence(): void {
  stopAmbience?.();
  stopAmbience = null;
}
