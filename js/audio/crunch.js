// 밟는 소리: 짧은 노이즈 알갱이를 여러 개 겹쳐 바스락 소리를 만든다 (녹음 파일 없음)
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export class AudioEngine {
  constructor() {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.ctx = ctx;
    const noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noise = noise;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 6;
    comp.connect(ctx.destination);
    this.out = comp;
    this.fx = ctx.createGain(); this.fx.gain.value = 0.9; this.fx.connect(comp);       // 밟는 소리
    this.ambient = ctx.createGain(); this.ambient.gain.value = 0.22; this.ambient.connect(comp); // 주변 소리 (은은하게)
  }

  resume() { return this.ctx.resume(); }

  grain(t, dur, freq, q, gain, pan, type = 'bandpass', dest = this.fx) {
    const { ctx } = this;
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const filter = ctx.createBiquadFilter(); filter.type = type; filter.frequency.value = freq; filter.Q.value = q;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(gain, t + 0.0015);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const panner = ctx.createStereoPanner(); panner.pan.value = clamp(pan, -1, 1);
    src.connect(filter).connect(env).connect(panner).connect(dest);
    src.start(t, Math.random() * 2.5, dur + 0.03);
  }

  thump(t, freq, gain, dur) {
    const { ctx } = this;
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(freq, t); osc.frequency.exponentialRampToValueAtTime(freq * 0.5, t + dur);
    const env = ctx.createGain(); env.gain.setValueAtTime(gain, t); env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(env).connect(this.fx); osc.start(t); osc.stop(t + dur + 0.02);
  }

  crunch(gradeId, strength, pan) {
    const now = this.ctx.currentTime + 0.004;
    if (gradeId === 'soggy') {
      for (let i = 0; i < 3; i++) this.grain(now + i * rand(0.02, 0.05), rand(0.05, 0.11), rand(260, 620), 0.9, 0.42 * strength, pan, 'lowpass');
      this.thump(now, 120, 0.12 * strength, 0.09);
      return;
    }
    if (gradeId === 'super' || gradeId === 'crunchy') { this.dryCrunch(strength * (gradeId === 'super' ? 1 : 0.62), pan, gradeId === 'super'); return; }
    const P = {
      normal: { grains: 16, span: 0.15, f: [1800, 5200], q: 2.4, dur: [0.004, 0.02], gain: 0.34 },
      crunchy: { grains: 34, span: 0.21, f: [2200, 7600], q: 3, dur: [0.003, 0.017], gain: 0.5 },
      super: { grains: 72, span: 0.34, f: [2400, 9500], q: 3.4, dur: [0.003, 0.02], gain: 0.62 },
    }[gradeId];
    const n = Math.round(P.grains * (0.75 + strength * 0.45));
    for (let i = 0; i < n; i++) {
      const u = Math.random();
      this.grain(now + Math.pow(u, 1.7) * P.span, rand(...P.dur), rand(...P.f), P.q, P.gain * strength * rand(0.35, 1) * (1 - u * 0.55), pan + rand(-0.2, 0.2));
    }
    if (gradeId !== 'normal') this.thump(now, gradeId === 'super' ? 95 : 130, (gradeId === 'super' ? 0.22 : 0.12) * strength, 0.08);
  }

  // 바싹 마른 잎이 부서지는 소리: ① 첫 '딱' 하는 균열 ② 잘게 부서지는 바스러짐이 이어지다 잦아듦 ③ 마른 쉭 소리.
  // 낮은 '쿵'은 빼서 무겁지 않고 가볍게 바삭하도록.
  dryCrunch(strength, pan, big) {
    const now = this.ctx.currentTime + 0.004;
    const crack = big ? 14 : 8;
    for (let i = 0; i < crack; i++) this.grain(now + Math.random() * 0.028, rand(0.0012, 0.004), rand(3000, 11500), 1.1, 0.75 * strength * rand(0.5, 1), pan + rand(-0.15, 0.15), 'bandpass');
    const crumble = big ? 120 : 60, span = big ? 0.5 : 0.3;
    for (let i = 0; i < crumble; i++) {
      const u = Math.pow(Math.random(), 2.1);
      const t = now + 0.012 + u * span;
      this.grain(t, rand(0.0015, 0.011), rand(2600, 10500), rand(1.4, 4.5), 0.42 * strength * rand(0.25, 1) * (1 - u * 0.75), pan + rand(-0.25, 0.25), Math.random() < 0.35 ? 'highpass' : 'bandpass');
    }
    // 마른 쉭
    this.grain(now, big ? 0.28 : 0.18, 5200, 0.7, 0.1 * strength, pan, 'highpass');
    // 아주 짧고 가벼운 '톡' (무게감 최소)
    this.grain(now, 0.03, 700, 1, 0.12 * strength, pan, 'bandpass');
  }

  // 바닥 재질별 발소리 (매 걸음)
  footstep(surface, pan, strength = 1) {
    const now = this.ctx.currentTime + 0.002;
    if (surface === 'gravel') {
      for (let i = 0; i < 7; i++) this.grain(now + rand(0, 0.05), rand(0.008, 0.025), rand(900, 3200), 1.6, 0.09 * strength, pan);
      this.grain(now, 0.05, 300, 0.8, 0.18 * strength, pan, 'lowpass');
      return;
    }
    if (surface === 'grass') {
      this.grain(now, 0.07, rand(500, 900), 0.6, 0.12 * strength, pan, 'lowpass');
      this.grain(now + 0.01, 0.05, rand(2500, 4000), 0.9, 0.025 * strength, pan);
      return;
    }
    this.grain(now, 0.05, rand(280, 460), 0.8, 0.28 * strength, pan, 'lowpass');
    this.grain(now + 0.012, 0.025, rand(1200, 2200), 1.4, 0.05 * strength, pan);
  }
}
