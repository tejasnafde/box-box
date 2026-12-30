// Engine, tyres, wind and kerbs, all made in code and driven by the physics.
import { SURFACE, type CarState, type SimEvent } from '../shared/types.ts';
import { clamp } from '../input/mapping.ts';
import { LIMITER, REDLINE } from '../sim/params.ts';

export interface Audio {
  ctx: BaseAudioContext;
  update(c: CarState, events: readonly SimEvent[], volume: number, inside: boolean): void;
}

function noise(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

/** One turn of a six-cylinder's whole cycle: strong on every sixth part, with uneven cylinders between. */
function engineWave(ctx: BaseAudioContext, bright: number): PeriodicWave {
  const n = 72;
  const re = new Float32Array(n), im = new Float32Array(n);
  for (let k = 1; k < n; k++) {
    const fires = k % 6 === 0;
    const half = k % 3 === 0;
    const level = fires ? 1 : half ? 0.3 : 0.055 + 0.05 * Math.abs(Math.sin(k * 12.9898));
    const fall = Math.pow(k / 6 + 0.35, -bright);
    re[k] = level * fall * Math.cos(k * k * 0.7);
    im[k] = level * fall * Math.sin(k * k * 0.7);
  }
  return ctx.createPeriodicWave(re, im);
}

export function createAudio(ctx: BaseAudioContext, out: AudioNode = ctx.destination): Audio {
  const gain = (v: number, to: AudioNode): GainNode => {
    const g = ctx.createGain();
    g.gain.value = v;
    g.connect(to);
    return g;
  };
  const filter = (type: BiquadFilterType, f: number, q: number, to: AudioNode): BiquadFilterNode => {
    const b = ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    b.connect(to);
    return b;
  };
  const limit = ctx.createDynamicsCompressor();
  limit.threshold.value = -10;
  limit.ratio.value = 6;
  limit.connect(out);
  const master = gain(0, limit);

  // Engine: two waves, mellow when off the throttle and hard when on it, bent by a soft clip.
  const engine = gain(0, master);
  const tone = filter('lowpass', 3000, 0.4, engine);
  const body = filter('peaking', 420, 0.8, tone);
  body.gain.value = 5;
  const clip = ctx.createWaveShaper();
  clip.curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * 2.4));
  clip.connect(body);
  const off = gain(0, clip), on = gain(0, clip);
  const osc = (wave: PeriodicWave, to: AudioNode, detune: number): OscillatorNode => {
    const o = ctx.createOscillator();
    o.setPeriodicWave(wave);
    o.detune.value = detune;
    o.connect(to);
    o.start();
    return o;
  };
  const mellow = engineWave(ctx, 1.5), hard = engineWave(ctx, 0.75);
  const waves = [osc(mellow, off, 0), osc(hard, on, 0), osc(hard, gain(0.45, on), 7)];
  const whineGain = gain(0, master);
  const whine = ctx.createOscillator();
  whine.type = 'sine';
  whine.connect(whineGain);
  whine.start();

  const hiss = noise(ctx, 3);
  const loop = (to: AudioNode, rate = 1): AudioBufferSourceNode => {
    const s = ctx.createBufferSource();
    s.buffer = hiss;
    s.loop = true;
    s.playbackRate.value = rate;
    s.connect(to);
    s.start(0, Math.random() * 2);
    return s;
  };
  const wind = gain(0, master);
  const windTone = filter('bandpass', 600, 0.5, wind);
  loop(windTone);
  const intake = gain(0, master);
  const intakeTone = filter('bandpass', 1500, 1.2, intake);
  loop(intakeTone, 0.9);

  // Tyres: a noisy howl per axle, so front (pushing wide) and rear (sliding) sound different.
  const tyre = (f: number): { g: GainNode; a: BiquadFilterNode; b: BiquadFilterNode } => {
    const g = gain(0, master);
    const a = filter('bandpass', f, 9, g);
    const b = filter('bandpass', f * 2.02, 7, gain(0.45, g));
    loop(a);
    loop(b);
    return { g, a, b };
  };
  const front = tyre(980), rear = tyre(690);
  const scrub = gain(0, master);
  loop(filter('lowpass', 520, 0.6, scrub), 0.7);
  const ground = gain(0, master);
  loop(filter('lowpass', 240, 0.8, ground), 0.5);
  // Kerb teeth: the same spacing as in the track.
  const kerb = gain(0, master);
  const teeth = ctx.createOscillator();
  teeth.type = 'sawtooth';
  teeth.connect(filter('lowpass', 420, 1, kerb));
  teeth.start();

  const to = (p: AudioParam, v: number, time = 0.02): void => void p.setTargetAtTime(v, ctx.currentTime, time);
  const thump = (level: number, f: number, seconds: number): void => {
    const g = gain(0, master);
    const s = loop(filter('bandpass', f, 0.7, g));
    const t = ctx.currentTime;
    g.gain.setValueAtTime(level, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + seconds);
    s.stop(t + seconds + 0.02);
  };

  return {
    ctx,
    update(c, events, volume, inside) {
      to(master.gain, volume, 0.05);
      const rpm = c.rpm;
      const turn = clamp(rpm / REDLINE, 0.2, 1.05);
      const cut = c.shiftTimer > 0 || rpm > LIMITER - 60;
      const load = cut ? 0 : c.throttle;
      for (const o of waves) to(o.frequency, rpm / 120, 0.012);
      to(on.gain, 0.06 + load * 0.62, 0.018);
      to(off.gain, 0.42 - load * 0.22, 0.03);
      to(tone.frequency, (inside ? 1500 : 1150) + turn * turn * (2400 + load * 5200), 0.03);
      to(engine.gain, cut ? 0.12 : (0.2 + turn * 0.24) * (0.55 + load * 0.45), 0.014);
      to(whine.frequency, 1800 + turn * 7200, 0.05);
      to(whineGain.gain, 0.006 + load * turn * 0.014, 0.06);
      const speed = Math.hypot(c.vel[0], c.vel[2]);
      const v = clamp(speed / 90, 0, 1.1);
      to(wind.gain, v * v * (inside ? 0.22 : 0.14));
      to(windTone.frequency, 350 + v * 900);
      to(intake.gain, load * turn * 0.06);
      to(intakeTone.frequency, 700 + turn * 2200);

      const howl = (i: number, j: number, t: typeof front, base: number): void => {
        const a = c.wheels[i], b = c.wheels[j];
        const load2 = a.load + b.load + 1;
        const hard2 = a.surface === SURFACE.grass || a.surface === SURFACE.gravel ? 0 : 1;
        const s = (a.slide * a.load + b.slide * b.load) / load2;
        // It starts to sing just before the limit, so the ear gets there first.
        const loud = clamp((s - 0.72) * 0.9, 0, 1) * clamp(speed / 14 + Math.abs(a.slipRatio), 0, 1) * hard2 * clamp(load2 / 9000, 0.25, 1.2);
        to(t.g.gain, loud * 1.5, 0.03);
        const f = base * (1 + clamp(speed / 90, 0, 1) * 0.35 - clamp(s - 1, 0, 2) * 0.12);
        to(t.a.frequency, f, 0.04);
        to(t.b.frequency, f * 2.02, 0.04);
      };
      howl(0, 1, front, 980);
      howl(2, 3, rear, 690);
      let used = 0, kerbs = 0, soft = 0;
      for (const w of c.wheels) {
        if (w.load <= 0) continue;
        used += w.use * 0.25;
        if (w.surface === SURFACE.kerb) kerbs += 0.35;
        else if (w.surface !== SURFACE.tarmac) soft += 0.3;
      }
      to(scrub.gain, used * used * v * 0.3);
      to(ground.gain, soft * clamp(speed / 25, 0, 1) * 1.1);
      to(teeth.frequency, clamp((speed * 5.2) / 6.2832, 8, 90), 0.02);
      to(kerb.gain, clamp(kerbs, 0, 1) * clamp(speed / 20, 0, 1) * 0.5, 0.008);
      for (const e of events) {
        if (e.type === 'shift') thump(e.gear > 0 ? 0.2 : 0.1, 260, 0.07);
        if (e.type === 'wall') thump(clamp(e.force / 14, 0.15, 1.2), 150, 0.35);
      }
    },
  };
}
