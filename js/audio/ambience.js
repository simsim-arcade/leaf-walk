// 주변 소리: 바람(공통) + 구역별 소리층. 전부 코드로 합성하고, 구역이 바뀌면 천천히 섞인다.
// 레이어마다 따로 만들었기 때문에 나중에 특정 레이어만 녹음 파일로 바꾸기 쉽다.
const rand = (a, b) => a + Math.random() * (b - a);

export class Ambience {
  constructor(engine) {
    this.e = engine;
    const ctx = engine.ctx;
    this.ctx = ctx;
    this.weights = { city: 0, ginkgo: 0, alley: 0, park: 0 };
    this.timers = { car: rand(2, 6), horn: rand(40, 80), bird: rand(1, 4), magpie: rand(12, 30), scooter: rand(25, 50) };

    // 바람: 낮은 웅웅 + 높은 쉭쉭
    this.windLow = this.loopNoise('lowpass', 380, 0.7);
    this.windHigh = this.loopNoise('bandpass', 1600, 0.6);
    // 나뭇잎 사각임 (공원 · 은행나무길에서 커짐)
    this.rustle = this.loopNoise('highpass', 3800, 0.5);
    // 도심 먼 차 소리
    this.traffic = this.loopNoise('lowpass', 170, 0.9);
    // 골목 실외기 웅
    this.hum = ctx.createGain(); this.hum.gain.value = 0;
    const osc = ctx.createOscillator(); osc.frequency.value = 98; osc.type = 'triangle';
    const humFilter = ctx.createBiquadFilter(); humFilter.type = 'lowpass'; humFilter.frequency.value = 240;
    osc.connect(humFilter).connect(this.hum).connect(engine.ambient); osc.start();

    // 새소리 버스: 멀리서 들리게 고음을 살짝 줄이고, 건물·나무에 부딪힌 짧은 메아리를 더함
    this.birds = ctx.createGain(); this.birds.gain.value = 1;
    const tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 6500;
    const echo = ctx.createDelay(0.5); echo.delayTime.value = 0.13;
    const echoGain = ctx.createGain(); echoGain.gain.value = 0.22;
    const echoTone = ctx.createBiquadFilter(); echoTone.type = 'lowpass'; echoTone.frequency.value = 3200;
    this.birds.connect(tone).connect(engine.ambient);
    tone.connect(echo).connect(echoTone).connect(echoGain).connect(engine.ambient);
    echoGain.connect(echo);
  }

  loopNoise(type, freq, q) {
    const { ctx } = this;
    const src = ctx.createBufferSource(); src.buffer = this.e.noise; src.loop = true;
    src.playbackRate.value = rand(0.9, 1.1);
    const filter = ctx.createBiquadFilter(); filter.type = type; filter.frequency.value = freq; filter.Q.value = q;
    const gain = ctx.createGain(); gain.gain.value = 0;
    src.connect(filter).connect(gain).connect(this.e.ambient);
    src.start(0, Math.random() * 2);
    return { gain, filter };
  }

  set(node, value, time = 0.6) { node.gain.setTargetAtTime(value, this.ctx.currentTime, time); }

  // zone: 지금 있는 구역, wind: 0~1 돌풍 세기, roadPan: 차도 쪽 좌우(-1 왼쪽 ~ 1 오른쪽)
  update(dt, zone, wind, roadPan = -0.6) {
    // 구역 비중을 약 6초에 걸쳐 바꿈
    for (const k in this.weights) this.weights[k] += ((k === zone ? 1 : 0) - this.weights[k]) * Math.min(1, dt / 6);
    const w = this.weights;
    const trees = w.park + w.ginkgo * 0.6 + w.alley * 0.3 + w.city * 0.3;
    this.set(this.windLow.gain, 0.35 + wind * 0.9);
    this.windLow.filter.frequency.setTargetAtTime(260 + wind * 320, this.ctx.currentTime, 0.8);
    this.set(this.windHigh.gain, (0.05 + wind * 0.3) * (0.6 + w.alley * 0.6));
    this.windHigh.filter.frequency.setTargetAtTime(1100 + wind * 1400, this.ctx.currentTime, 0.8);
    this.set(this.rustle.gain, (0.02 + wind * 0.22) * trees);
    this.set(this.traffic.gain, 0.9 * w.city + 0.55 * w.ginkgo + 0.12 * w.alley);
    this.set(this.hum, 0.05 * w.alley);

    const T = this.timers;
    const tick = (key, weight, min, max, play) => {
      T[key] -= dt * (weight > 0.05 ? 1 : 0);
      if (T[key] <= 0) { T[key] = rand(min, max); if (Math.random() < weight) play(); }
    };
    tick('car', w.city + w.ginkgo * 0.7, 4, 11, () => this.carPass(roadPan));
    tick('horn', w.city, 40, 90, () => this.horn());
    // 새: 어디서나 은은하게 (공원에서 조금 더 자주)
    tick('bird', 0.55 + w.park * 0.45, 2, 6.5, () => this.bird(w.park));
    tick('magpie', 0.5 + w.park * 0.2, 14, 35, () => this.magpie());
    tick('scooter', w.alley + w.city * 0.3, 25, 60, () => this.scooter());
  }

  // 차가 지나가는 소리: 필터 노이즈가 커졌다 작아지며 좌우로 이동
  carPass(side) {
    const { ctx } = this;
    const t = ctx.currentTime, dur = rand(2.6, 4.2), dir = Math.random() < 0.5 ? -1 : 1;
    const src = ctx.createBufferSource(); src.buffer = this.e.noise; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.7;
    f.frequency.setValueAtTime(380, t); f.frequency.linearRampToValueAtTime(900, t + dur * 0.5); f.frequency.linearRampToValueAtTime(320, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(rand(0.5, 0.9), t + dur * 0.5); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const p = ctx.createStereoPanner();
    p.pan.setValueAtTime(side - dir * 0.4, t); p.pan.linearRampToValueAtTime(side + dir * 0.4, t + dur);
    src.connect(f).connect(g).connect(p).connect(this.e.ambient);
    src.start(t, Math.random() * 2); src.stop(t + dur + 0.1);
  }

  horn() {
    const { ctx } = this, t = ctx.currentTime;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.06, t + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
    for (const hz of [392, 494]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz; o.connect(f); o.start(t); o.stop(t + 0.45); }
    const p = ctx.createStereoPanner(); p.pan.value = rand(-0.8, 0.8);
    f.connect(g).connect(p).connect(this.e.ambient);
  }

  // 짧은 새 울음 한 음: 주파수가 a→b 로 미끄러지는 사인파 + 약한 배음
  chirp(t, a, b, dur, vol, pan) {
    const { ctx } = this;
    const p = ctx.createStereoPanner(); p.pan.value = pan; p.connect(this.birds);
    for (const [mult, level] of [[1, 1], [2, 0.18]]) {
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(a * mult, t); o.frequency.exponentialRampToValueAtTime(b * mult, t + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol * level, t + Math.min(0.008, dur * 0.3));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(p); o.start(t); o.stop(t + dur + 0.02);
    }
  }

  // 참새(짹짹) · 박새류(쯔삐쯔삐) · 공원 새(빠른 지저귐)
  bird(parkWeight = 0) {
    const t0 = this.ctx.currentTime + 0.02;
    const pan = rand(-0.85, 0.85), vol = rand(0.025, 0.055);
    const r = Math.random();
    if (r < 0.5) {
      // 참새: 짧게 떨어지는 '짹' 2~4번, 가끔 다른 쪽에서 대답
      const n = Math.round(rand(2, 4));
      for (let i = 0; i < n; i++) this.chirp(t0 + i * rand(0.11, 0.19), rand(5200, 6200), rand(3600, 4200), rand(0.035, 0.06), vol, pan);
      if (Math.random() < 0.4) {
        const pan2 = clampPan(-pan + rand(-0.2, 0.2)), t1 = t0 + rand(0.7, 1.4);
        for (let i = 0; i < Math.round(rand(2, 3)); i++) this.chirp(t1 + i * rand(0.12, 0.18), rand(5000, 6000), rand(3500, 4100), rand(0.035, 0.055), vol * 0.7, pan2);
      }
    } else if (r < 0.75 + parkWeight * 0.1) {
      // 박새류: 높은음-낮은음을 번갈아 '쯔삐 쯔삐'
      const n = Math.round(rand(3, 5)), hi = rand(6200, 7000), lo = rand(4200, 4800);
      for (let i = 0; i < n; i++) {
        const t = t0 + i * 0.24;
        this.chirp(t, hi, hi * 0.96, 0.07, vol * 0.8, pan);
        this.chirp(t + 0.09, lo, lo * 0.97, 0.09, vol * 0.8, pan);
      }
    } else {
      // 빠른 지저귐(트릴)
      const n = Math.round(rand(9, 16)), base = rand(3200, 4200);
      for (let i = 0; i < n; i++) {
        const f = base * (1 + 0.12 * Math.sin(i * 1.7)) * (1 - i * 0.008);
        this.chirp(t0 + i * rand(0.04, 0.055), f * 1.08, f, 0.035, vol * (0.6 + 0.4 * Math.sin(Math.PI * i / n)), pan);
      }
    }
  }

  // 까치: 멀리서 거칠게 '깍깍깍'
  magpie() {
    const { ctx } = this;
    const t0 = ctx.currentTime + 0.02, pan = rand(-0.9, 0.9), vol = rand(0.03, 0.05);
    const p = ctx.createStereoPanner(); p.pan.value = pan; p.connect(this.birds);
    const n = Math.round(rand(3, 6));
    for (let i = 0; i < n; i++) {
      const t = t0 + i * rand(0.15, 0.2), dur = 0.1;
      const src = ctx.createBufferSource(); src.buffer = this.e.noise;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = rand(1700, 2100); bp.Q.value = 3.5;
      const saw = ctx.createOscillator(); saw.type = 'sawtooth'; saw.frequency.setValueAtTime(rand(820, 900), t); saw.frequency.linearRampToValueAtTime(rand(700, 760), t + dur);
      const sawTone = ctx.createBiquadFilter(); sawTone.type = 'bandpass'; sawTone.frequency.value = 1800; sawTone.Q.value = 2;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(bp).connect(g); saw.connect(sawTone).connect(g); g.connect(p);
      src.start(t, Math.random() * 2, dur + 0.02); saw.start(t); saw.stop(t + dur + 0.02);
    }
  }

  scooter() {
    const { ctx } = this, t = ctx.currentTime, dur = rand(3.5, 5);
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(rand(80, 95), t); o.frequency.linearRampToValueAtTime(rand(110, 130), t + dur * 0.4); o.frequency.linearRampToValueAtTime(rand(70, 85), t + dur);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 420;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.07, t + dur * 0.45); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const p = ctx.createStereoPanner(); p.pan.setValueAtTime(-0.9, t); p.pan.linearRampToValueAtTime(0.9, t + dur);
    o.connect(f).connect(g).connect(p).connect(this.e.ambient); o.start(t); o.stop(t + dur + 0.05);
  }
}

function clampPan(v) { return Math.max(-1, Math.min(1, v)); }
