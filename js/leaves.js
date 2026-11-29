// 입체 낙엽: 접힘 · 오목 · 끝 말림 · 구김, 밟히면 납작해지며 찢어짐. 나무에서 떨어지고 바람에 굴러감.
import * as THREE from 'three';

const rand = (a, b) => a + Math.random() * (b - a);

export const GRADES = [
  { id: 'soggy', p: 0.15, words: ['철퍽…', '눅눅…'] },
  { id: 'normal', p: 0.50, words: ['바스락', '사각', '바스슥'] },
  { id: 'crunchy', p: 0.25, words: ['바삭!', '바사삭!'] },
  { id: 'super', p: 0.10, words: ['바사사사삭!!', '콰사삭!!'] },
];
export function rollGrade() {
  let r = Math.random();
  for (let i = 0; i < GRADES.length; i++) if ((r -= GRADES[i].p) < 0) return i;
  return 1;
}

// 잎맥 방향: 아틀라스 잎이 가로(x)로 누운 세트 / 세로(z)로 선 세트
const AXIS = { LeafSet028: 0, LeafSet030: 0, LeafSet007: 0, LeafSet011: 1, Ginkgo: 1 };
const SIZE = { LeafSet028: 0.34, LeafSet030: 0.27, LeafSet011: 0.24, LeafSet007: 0.21, Ginkgo: 0.2 };

// ── 셰이더 조각 ──
const LEAF_H = /* glsl */`
attribute vec4 aRect;
attribute vec4 aShape;   // 접힘, 오목, 끝말림, 구김
attribute vec4 aMisc;    // seed, axis, crush, -
varying vec2 vLocal;
varying float vCrush;
varying float vSeed;
float leafH(vec2 p) {
  float along = mix(p.x, p.y, aMisc.y);
  float across = mix(p.y, p.x, aMisc.y);
  float s = aMisc.x * 6.2831;
  float h = aShape.x * sqrt(across * across + 0.0015)
          + aShape.y * (along * along + across * across)
          + aShape.z * pow(max(abs(along) - 0.1, 0.0), 2.0) * 4.0
          + aShape.w * (sin(p.x * 13.0 + s) * sin(p.y * 11.0 + s * 1.7) + 0.5 * sin(p.x * 23.0 - s) * sin(p.y * 19.0 + s * 2.3));
  return h * (1.0 - aMisc.z * 0.9);
}
`;
const UV_REMAP = /* glsl */`
#include <uv_vertex>
vec2 leafUv = aRect.xy + uv * (aRect.zw - aRect.xy);
#ifdef USE_MAP
  vMapUv = leafUv;
#endif
#ifdef USE_NORMALMAP
  vNormalMapUv = leafUv;
#endif
#ifdef USE_ALPHAMAP
  vAlphaMapUv = leafUv;
#endif
vLocal = position.xz; vCrush = aMisc.z; vSeed = aMisc.x;
`;
const TEAR = /* glsl */`
varying vec2 vLocal;
varying float vCrush;
varying float vSeed;
float tearNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  float a = fract(sin(dot(i, vec2(12.9898, 78.233))) * 43758.5453);
  float b = fract(sin(dot(i + vec2(1, 0), vec2(12.9898, 78.233))) * 43758.5453);
  float c = fract(sin(dot(i + vec2(0, 1), vec2(12.9898, 78.233))) * 43758.5453);
  float d = fract(sin(dot(i + vec2(1, 1), vec2(12.9898, 78.233))) * 43758.5453);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(a, b, u.x), mix(c, d, u.y), u.y);
}
`;
const TEAR_DISCARD = /* glsl */`
if (vCrush > 0.01) {
  float n = tearNoise(vLocal * 9.0 + vSeed * 31.0) * 0.6 + tearNoise(vLocal * 23.0 - vSeed * 17.0) * 0.4;
  float r = length(vLocal) * 2.0;
  if (n < vCrush * 0.62 * smoothstep(0.15, 0.95, r)) discard;
}
`;
const WIND = /* glsl */`
uniform float uTime;
uniform float uWind;
uniform vec2 uWindDir;
`;
const SWAY_PROJECT = /* glsl */`
vec4 mvPosition = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
  vec3 inst = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float ph = inst.x * 0.7 + inst.z * 0.9 + inst.y * 0.5;
  float sway = (sin(uTime * 1.6 + ph) * 0.5 + 0.6) * uWind * clamp(inst.y * 0.05, 0.0, 0.4);
  mvPosition.xyz += vec3(uWindDir.x, 0.0, uWindDir.y) * sway + vec3(0.0, sin(uTime * 3.3 + ph * 2.0) * 0.02 * uWind, 0.0);
#endif
mvPosition = modelViewMatrix * mvPosition;
gl_Position = projectionMatrix * mvPosition;
`;

function patch(material, kind, wind) {
  // kind: 'ground' (모양 변형 + 찢어짐), 'canopy' (바람 흔들림), 'flat' (UV만)
  material.customProgramCacheKey = () => `leaf-${kind}-${material.type}`;
  material.onBeforeCompile = shader => {
    if (kind === 'canopy') Object.assign(shader.uniforms, wind);
    let vs = shader.vertexShader.replace('#include <common>', `#include <common>\n${LEAF_H}\n${kind === 'canopy' ? WIND : ''}`)
      .replace('#include <uv_vertex>', UV_REMAP);
    if (kind === 'ground') {
      vs = vs.replace('#include <beginnormal_vertex>', `
        float e = 0.02;
        float hx = (leafH(position.xz + vec2(e, 0.0)) - leafH(position.xz - vec2(e, 0.0))) / (2.0 * e);
        float hz = (leafH(position.xz + vec2(0.0, e)) - leafH(position.xz - vec2(0.0, e))) / (2.0 * e);
        vec3 objectNormal = normalize(vec3(-hx, 1.0, -hz));`)
        .replace('#include <begin_vertex>', 'vec3 transformed = vec3(position);\ntransformed.y += leafH(position.xz);');
    }
    if (kind === 'canopy') vs = vs.replace('#include <project_vertex>', SWAY_PROJECT);
    shader.vertexShader = vs;
    let fs = shader.fragmentShader.replace('#include <common>', `#include <common>\n${TEAR}`);
    if (kind === 'ground') fs = fs.replace('#include <alphatest_fragment>', `#include <alphatest_fragment>\n${TEAR_DISCARD}`);
    shader.fragmentShader = fs;
  };
  return material;
}

const ATTRS = [['aRect', 4], ['aShape', 4], ['aMisc', 4]];
function leafGeometry(segments) {
  const geometry = new THREE.PlaneGeometry(1, 1, segments, segments).rotateX(-Math.PI / 2);
  return geometry;
}
function withInstanceAttrs(geometry, count) {
  const g = geometry.clone();
  for (const [name, size] of ATTRS) g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(count * size), size));
  return g;
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
const CRUSH_TINT = new THREE.Color(0.62, 0.55, 0.48);

export class LeafSystem {
  constructor(scene, { color, normal, meta, quality }) {
    this.scene = scene;
    this.meta = meta.map(m => ({ ...m, axis: AXIS[m.set] ?? 0, size: SIZE[m.set] ?? 0.17 }));
    this.quality = quality;
    this.wind = { uTime: { value: 0 }, uWind: { value: 0.3 }, uWindDir: { value: new THREE.Vector2(0.8, 0.6) } };
    this.groundGeo = leafGeometry(quality.leafGrid);
    this.cardGeo = leafGeometry(1);
    const base = { map: color, normalMap: normal, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8, metalness: 0, normalScale: new THREE.Vector2(0.8, 0.8) };
    this.groundMat = patch(new THREE.MeshStandardMaterial(base), 'ground');
    this.groundDepth = patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: color, alphaTest: 0.5 }), 'ground');
    this.canopyMat = patch(new THREE.MeshStandardMaterial({ ...base, normalScale: new THREE.Vector2(0.5, 0.5) }), 'canopy', this.wind);
    this.canopyDepth = patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: color, alphaTest: 0.5 }), 'canopy', this.wind);
    // 잎 밑 은은한 접촉 그림자 (AO 느낌)
    this.aoMat = patch(new THREE.MeshBasicMaterial({ map: color, color: 0x000000, transparent: true, opacity: 0.26, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }), 'flat');
    this.fields = new Set();
    this.frags = []; this.falling = []; this.rolling = [];
    this.initFragments();
    this.initFalling();
  }

  pickMeta(mix) {
    // mix: { Ginkgo: 0.8, ... } 가중치. 없으면 전체 균등
    if (!mix) return this.meta[Math.floor(Math.random() * this.meta.length)];
    const sets = Object.keys(mix);
    let r = Math.random() * sets.reduce((a, k) => a + mix[k], 0);
    let set = sets[0];
    for (const k of sets) { if ((r -= mix[k]) < 0) { set = k; break; } }
    const pool = this.meta.filter(m => m.set === set);
    return pool[Math.floor(Math.random() * pool.length)] || this.meta[0];
  }

  // 낙엽 한 장 데이터 만들기
  makeLeaf({ x, z, baseY, mix, pile = 0, lean = 0 }) {
    const meta = this.pickMeta(mix);
    // 일부(약 18%)는 훨씬 큰 잎
    const size = meta.size * rand(0.75, 1.2) * (Math.random() < 0.18 ? rand(1.35, 1.8) : 1);
    const sx = meta.aspect >= 1 ? size : size * meta.aspect;
    const sz = meta.aspect >= 1 ? size / meta.aspect : size;
    // 모양 종류: 평평 20 · 접힘 25 · 오목 20 · 끝말림 15 · 구김 20 (%)
    const r = Math.random();
    const shape = r < 0.2 ? [rand(0, 0.04), rand(0, 0.06), 0, rand(0, 0.01)]
      : r < 0.45 ? [rand(0.12, 0.3), rand(0, 0.08), rand(0, 0.2), rand(0, 0.012)]
      : r < 0.65 ? [rand(0, 0.06), rand(0.25, 0.55), rand(0, 0.15), rand(0, 0.01)]
      : r < 0.8 ? [rand(0.02, 0.1), rand(0, 0.1), rand(0.5, 1.1), rand(0, 0.012)]
      : [rand(0.04, 0.14), rand(0.05, 0.2), rand(0.1, 0.4), rand(0.02, 0.045)];
    const flip = Math.random() < 0.22;
    if (flip) for (let i = 0; i < 4; i++) shape[i] = -shape[i];
    const layer = pile > 0 ? Math.floor(Math.random() * (1 + pile * 7)) : Math.floor(Math.random() * 2);
    const leaning = lean > 0 && Math.random() < lean;
    return {
      x, z, baseY, y: baseY + 0.006 + layer * 0.007 + Math.random() * 0.004, size, sx, sz, meta, shape,
      yaw: Math.random() * Math.PI * 2,
      flip, tiltX: leaning ? rand(-0.6, 0.6) : rand(-0.1, 0.1),
      tiltZ: leaning ? rand(-0.5, 0.5) : rand(-0.1, 0.1),
      seed: Math.random(), tint: rand(0.8, 1.05) * (flip ? 0.86 : 1),
      grade: rollGrade(), crush: 0, crushed: false,
    };
  }

  // 구간 하나의 낙엽 묶음
  createField(entries, { spare = 40 } = {}) {
    const capacity = entries.length + spare;
    const mesh = new THREE.InstancedMesh(withInstanceAttrs(this.groundGeo, capacity), this.groundMat, capacity);
    mesh.customDepthMaterial = this.groundDepth;
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    const ao = new THREE.InstancedMesh(withInstanceAttrs(this.cardGeo, capacity), this.aoMat, capacity);
    for (const m of [mesh, ao]) m.frustumCulled = false;
    const field = { mesh, ao, data: [], capacity, cx: 0, cz: 0, radius: 0 };
    for (const leaf of entries) this.addToField(field, leaf, false);
    this.refreshField(field);
    this.scene.add(ao, mesh);
    this.fields.add(field);
    return field;
  }

  addToField(field, leaf, refresh = true) {
    if (field.data.length >= field.capacity) return false;
    field.data.push(leaf);
    this.writeLeaf(field, field.data.length - 1);
    if (refresh) this.refreshField(field);
    return true;
  }

  refreshField(field) {
    const n = field.data.length;
    field.mesh.count = n; field.ao.count = n;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const l of field.data) { minX = Math.min(minX, l.x); maxX = Math.max(maxX, l.x); minZ = Math.min(minZ, l.z); maxZ = Math.max(maxZ, l.z); }
    field.cx = (minX + maxX) / 2; field.cz = (minZ + maxZ) / 2;
    field.radius = Math.hypot(maxX - minX, maxZ - minZ) / 2 + 0.5;
    this.flagDirty(field);
  }

  flagDirty(field) {
    for (const m of [field.mesh, field.ao]) {
      m.instanceMatrix.needsUpdate = true;
      for (const [name] of ATTRS) m.geometry.attributes[name].needsUpdate = true;
    }
    field.mesh.instanceColor.needsUpdate = true;
  }

  removeField(field) {
    this.scene.remove(field.mesh, field.ao);
    field.mesh.geometry.dispose(); field.ao.geometry.dispose();
    field.mesh.dispose(); field.ao.dispose();
    this.fields.delete(field);
  }

  writeLeaf(field, i) {
    const leaf = field.data[i];
    const squash = 1 - leaf.crush * 0.35;
    const flat = 1 - leaf.crush * 0.85;
    _e.set((leaf.flip ? Math.PI : 0) + leaf.tiltX * flat, leaf.yaw, leaf.tiltZ * flat);
    _q.setFromEuler(_e);
    _p.set(leaf.x, THREE.MathUtils.lerp(leaf.y, leaf.baseY + 0.004, leaf.crush * 0.7), leaf.z);
    _s.set(leaf.sx * (1 + leaf.crush * 0.06), leaf.size * squash, leaf.sz * (1 + leaf.crush * 0.06));
    field.mesh.setMatrixAt(i, _m.compose(_p, _q, _s));
    const g = field.mesh.geometry.attributes;
    g.aRect.setXYZW(i, leaf.meta.u0, leaf.meta.v0, leaf.meta.u1, leaf.meta.v1);
    g.aShape.setXYZW(i, ...leaf.shape);
    g.aMisc.setXYZW(i, leaf.seed, leaf.meta.axis, leaf.crush, 0);
    _c.setScalar(leaf.tint);
    if (leaf.crush > 0) _c.lerp(CRUSH_TINT.clone().multiplyScalar(leaf.tint), leaf.crush);
    field.mesh.setColorAt(i, _c);
    // 접촉 그림자: 해 반대쪽으로 살짝, 바닥에 납작하게
    _q.setFromEuler(_e.set(0, leaf.yaw, 0));
    _p.set(leaf.x + 0.012, leaf.baseY + 0.0015, leaf.z + 0.008);
    _s.set(leaf.sx * 1.08, 1, leaf.sz * 1.08);
    field.ao.setMatrixAt(i, _m.compose(_p, _q, _s));
    const a = field.ao.geometry.attributes;
    a.aRect.setXYZW(i, leaf.meta.u0, leaf.meta.v0, leaf.meta.u1, leaf.meta.v1);
  }

  // 밟기: 반경 안의 잎을 전부 밟고, 가장 좋은 등급 하나를 돌려줌
  crushAt(x, z, radius) {
    let best = null, hits = 0;
    for (const field of this.fields) {
      if ((x - field.cx) ** 2 + (z - field.cz) ** 2 > (field.radius + radius) ** 2) continue;
      let dirty = false;
      field.data.forEach((leaf, i) => {
        if (leaf.crushed || leaf.rolling) return;
        const reach = radius + leaf.size * 0.32;
        if ((leaf.x - x) ** 2 + (leaf.z - z) ** 2 > reach * reach) return;
        leaf.crushed = true; leaf.crush = 1;
        this.writeLeaf(field, i); dirty = true; hits++;
        if (!best || leaf.grade > best.grade || (leaf.grade === best.grade && leaf.y > best.y)) best = leaf;
        const id = GRADES[leaf.grade].id;
        this.spawnFragments(leaf, id === 'super' ? 9 : id === 'crunchy' ? 5 : id === 'normal' ? 2 : 0, id === 'super' ? 1.3 : 1);
      });
      if (dirty) this.flagDirty(field);
    }
    return best ? { leaf: best, grade: best.grade, hits } : null;
  }

  // ── 부서진 조각 ──
  initFragments() {
    const max = 500;
    this.fragMesh = new THREE.InstancedMesh(withInstanceAttrs(this.cardGeo, max), this.groundMat, max);
    this.fragMesh.frustumCulled = false; this.fragMesh.count = 0;
    this.fragMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3).fill(0.8), 3);
    this.fragMax = max;
    this.scene.add(this.fragMesh);
  }
  spawnFragments(leaf, count, power) {
    const m = leaf.meta;
    for (let k = 0; k < count; k++) {
      const cu = rand(0.3, 0.7), cv = rand(0.3, 0.7), w = (m.u1 - m.u0) * 0.14, h = (m.v1 - m.v0) * 0.14;
      const u = m.u0 + (m.u1 - m.u0) * cu, v = m.v0 + (m.v1 - m.v0) * cv;
      if (this.frags.length >= this.fragMax) this.frags.shift();
      this.frags.push({
        rect: [u - w, v - h, u + w, v + h], size: leaf.size * rand(0.1, 0.2),
        p: new THREE.Vector3(leaf.x + rand(-0.04, 0.04), leaf.y + 0.01, leaf.z + rand(-0.04, 0.04)),
        v: new THREE.Vector3(rand(-0.5, 0.5) * power, rand(0.6, 1.6) * power, rand(-0.5, 0.5) * power),
        rot: new THREE.Euler(rand(0, 6), rand(0, 6), rand(0, 6)), spin: rand(-12, 12), floor: leaf.baseY + 0.006, life: rand(2.5, 4),
      });
    }
  }
  updateFragments(dt) {
    this.frags = this.frags.filter(f => (f.life -= dt) > 0);
    const g = this.fragMesh.geometry.attributes;
    this.frags.forEach((f, n) => {
      if (f.p.y > f.floor) {
        f.v.y -= 6.5 * dt; f.v.multiplyScalar(1 - 1.8 * dt); f.p.addScaledVector(f.v, dt);
        f.rot.x += f.spin * dt; f.rot.z += f.spin * 0.7 * dt;
        if (f.p.y <= f.floor) { f.p.y = f.floor; f.rot.x = rand(-0.2, 0.2); f.rot.z = rand(-0.2, 0.2); }
      }
      _q.setFromEuler(f.rot);
      this.fragMesh.setMatrixAt(n, _m.compose(f.p, _q, _s.setScalar(f.size * Math.min(1, f.life / 0.6))));
      g.aRect.setXYZW(n, ...f.rect);
      g.aMisc.setXYZW(n, 0, 0, 0, 0);
    });
    this.fragMesh.count = this.frags.length;
    this.fragMesh.instanceMatrix.needsUpdate = true;
    g.aRect.needsUpdate = true; g.aMisc.needsUpdate = true;
  }

  // ── 나무에서 떨어지는 잎 ──
  initFalling() {
    const max = 40;
    this.fallMesh = new THREE.InstancedMesh(withInstanceAttrs(this.groundGeo, max), this.groundMat, max);
    this.fallMesh.frustumCulled = false; this.fallMesh.count = 0; this.fallMesh.castShadow = true;
    this.fallMesh.customDepthMaterial = this.groundDepth;
    this.fallMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3).fill(1), 3);
    this.fallMax = max;
    this.scene.add(this.fallMesh);
  }
  dropFrom(x, y, z, mix) {
    if (this.falling.length >= this.fallMax) return;
    const leaf = this.makeLeaf({ x, z, baseY: 0, mix });
    leaf.shape = leaf.shape.map(v => Math.abs(v) * 0.6);
    leaf.flip = false; leaf.tiltX = 0; leaf.tint = Math.max(leaf.tint, 0.9);
    this.falling.push({ leaf, x, y, z, t: Math.random() * 10, speed: rand(0.55, 0.9), amp: rand(0.25, 0.5), freq: rand(1.3, 2.2), spin: rand(-2, 2) });
  }
  updateFalling(dt, surfaceY, landOn) {
    const wind = this.wind.uWind.value, dir = this.wind.uWindDir.value;
    const g = this.fallMesh.geometry.attributes;
    this.falling = this.falling.filter(f => {
      f.t += dt;
      f.y -= f.speed * dt * (0.8 + 0.4 * Math.sin(f.t * f.freq * 2));
      f.x += (Math.cos(f.t * f.freq) * f.amp + dir.x * wind * 1.2) * dt;
      f.z += (Math.sin(f.t * f.freq * 0.7) * f.amp * 0.6 + dir.y * wind * 1.2) * dt;
      const ground = surfaceY(f.x, f.z);
      if (f.y <= ground + 0.01) {
        Object.assign(f.leaf, { x: f.x, z: f.z, baseY: ground, y: ground + 0.006 + Math.random() * 0.004, yaw: f.t * f.spin });
        landOn(f.leaf);
        return false;
      }
      return true;
    });
    this.falling.forEach((f, n) => {
      _e.set(Math.sin(f.t * f.freq) * 0.9, f.t * f.spin, Math.cos(f.t * f.freq * 1.3) * 0.6);
      _q.setFromEuler(_e);
      const l = f.leaf;
      this.fallMesh.setMatrixAt(n, _m.compose(_p.set(f.x, f.y, f.z), _q, _s.set(l.sx, l.size, l.sz)));
      g.aRect.setXYZW(n, l.meta.u0, l.meta.v0, l.meta.u1, l.meta.v1);
      g.aShape.setXYZW(n, ...l.shape);
      g.aMisc.setXYZW(n, l.seed, l.meta.axis, 0, 0);
      this.fallMesh.setColorAt(n, _c.setScalar(l.tint));
    });
    this.fallMesh.count = this.falling.length;
    this.fallMesh.instanceMatrix.needsUpdate = true;
    for (const [name] of ATTRS) g[name].needsUpdate = true;
    this.fallMesh.instanceColor.needsUpdate = true;
  }

  // ── 바람에 굴러가는 잎 ──
  startRolling(player, strength) {
    const candidates = [];
    for (const field of this.fields) {
      if ((player.x - field.cx) ** 2 + (player.z - field.cz) ** 2 > (field.radius + 9) ** 2) continue;
      for (let k = 0; k < 6; k++) {
        const i = Math.floor(Math.random() * field.data.length);
        const leaf = field.data[i];
        if (!leaf || leaf.crushed || leaf.rolling || leaf.y - leaf.baseY > 0.02) continue;
        const d2 = (leaf.x - player.x) ** 2 + (leaf.z - player.z) ** 2;
        if (d2 > 2.5 && d2 < 70) candidates.push({ field, i, leaf });
      }
    }
    const dir = this.wind.uWindDir.value;
    candidates.slice(0, Math.ceil(2 + strength * 4)).forEach(c => {
      c.leaf.rolling = { t: 0, dur: rand(0.8, 2.2), vx: dir.x * rand(0.5, 1.2) * strength, vz: dir.y * rand(0.5, 1.2) * strength, spin: rand(-6, 6) };
      this.rolling.push(c);
    });
  }
  updateRolling(dt) {
    const dirty = new Set();
    this.rolling = this.rolling.filter(({ field, i, leaf }) => {
      if (!this.fields.has(field) || leaf.crushed) { leaf.rolling = null; return false; }
      const r = leaf.rolling;
      r.t += dt;
      const fade = 1 - r.t / r.dur;
      leaf.x += r.vx * fade * dt; leaf.z += r.vz * fade * dt;
      leaf.yaw += r.spin * fade * dt;
      leaf.y = leaf.baseY + 0.006 + Math.abs(Math.sin(r.t * 9)) * 0.03 * fade;
      leaf.tiltZ = Math.sin(r.t * 7) * 0.5 * fade;
      this.writeLeaf(field, i); dirty.add(field);
      if (r.t >= r.dur) { leaf.rolling = null; leaf.y = leaf.baseY + 0.006; this.writeLeaf(field, i); return false; }
      return true;
    });
    for (const field of dirty) this.flagDirty(field);
  }

  // ── 나무 꼭대기 잎(카드) ──
  createCanopy(entries) {
    const n = entries.length;
    const mesh = new THREE.InstancedMesh(withInstanceAttrs(this.cardGeo, n), this.canopyMat, n);
    mesh.customDepthMaterial = this.canopyDepth;
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    const g = mesh.geometry.attributes;
    entries.forEach((c, i) => {
      const meta = this.pickMeta(c.mix);
      const size = meta.size * rand(1.1, 1.6);
      _e.set(rand(-1.2, 1.2), rand(0, 6.28), rand(-1.2, 1.2));
      _q.setFromEuler(_e);
      const sx = meta.aspect >= 1 ? size : size * meta.aspect, sz = meta.aspect >= 1 ? size / meta.aspect : size;
      mesh.setMatrixAt(i, _m.compose(_p.set(c.x, c.y, c.z), _q, _s.set(sx, size, sz)));
      g.aRect.setXYZW(i, meta.u0, meta.v0, meta.u1, meta.v1);
      mesh.setColorAt(i, _c.setScalar(rand(0.75, 1.05)));
    });
    return mesh;
  }

  update(dt, time) {
    this.wind.uTime.value = time;
    this.updateFragments(dt);
    this.updateRolling(dt);
  }
}
