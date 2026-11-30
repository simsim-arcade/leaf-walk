// 바스락 — 가을 길 산책. 점수 없음, 끝 없음.
import * as THREE from 'three';
import { manager, setRenderer, tex, loadModel, loadFBX, loadHDR, loadJSON, extractPart } from './assets.js';
import { Route } from './world/route.js';
import { createWorldKit } from './world/zones.js';
import { t, setLang, onLang, applyStatic } from './i18n.js';
import { LeafSystem, GRADES } from './leaves.js';
import { Body } from './body.js';
import { AudioEngine } from './audio/crunch.js';
import { Ambience } from './audio/ambience.js';
import { Input } from './input.js';

const isTouch = matchMedia('(pointer: coarse)').matches;
const quality = isTouch
  ? { leafDensity: 0.55, leafGrid: 4, canopyPerTree: 170, shadow: 1024, pixelRatio: 1.5 }
  : { leafDensity: 1, leafGrid: 6, canopyPerTree: 340, shadow: 2048, pixelRatio: 1.75 };
const EYE = 1.6, WALK = 1.3, RUN = 2.4, STEP = 0.66;
// 시선: 아래로 약 66°까지, 위로는 화면 위쪽 끝이 지평선 아래에 머물 만큼만 — 정면(하늘)은 못 봄
const PITCH_MIN = -1.15, PITCH_MAX = -0.6;
const FOOT_RADIUS = 0.13, STOMP_RADIUS = 0.17;
const rand = (a, b) => a + Math.random() * (b - a);

// ── 렌더러 · 씬 ──
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, quality.pixelRatio));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
setRenderer(renderer);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xbdb19c, 18, 62);
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.05, 120);
camera.rotation.order = 'YXZ';
const SUN_DIR = new THREE.Vector3(-0.55, 1, 0.35).normalize();
const sun = new THREE.DirectionalLight(0xffe3bd, 2.2);
sun.castShadow = true;
sun.shadow.mapSize.set(quality.shadow, quality.shadow);
Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 1, far: 45 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
scene.add(sun, sun.target);

const startBtn = document.getElementById('startBtn');
// 시작 버튼 글자: 상태(불러오는 중 · 시작 · 계속 · 실패)를 기억해 두고 언어가 바뀌면 다시 씀
let btnState = { key: 'loading' };
function setBtn(key, vars) { btnState = { key, vars }; startBtn.textContent = t(key, vars); }
manager.onProgress = (_, loaded, total) => { if (!ready) setBtn('loadingPct', { n: Math.round(loaded / total * 100) }); };

// ── 상태 ──
const player = { x: 0, z: 3.5, yaw: 0, pitch: -0.95, groundY: 0, bobY: 0, dist: 0, nextStep: STEP, phase: 0 };
const wind = { value: 0.3, target: 0.3, timer: 3, angle: 0.6, rollTimer: 2, fallAcc: 0 };
let route, kit, leaves, body, audio = null, ambience = null, input;
let ready = false, started = false, paused = false, shake = 0, dip = 0;

async function init() {
  const [hdr, meta, personModel, hydrantScene, trashScene, benchScene, boulderScene, poleScene] = await Promise.all([
    loadHDR('assets/env/autumn_park_1k.hdr'), loadJSON('assets/leaves/leaves.json'),
    loadFBX('assets/person/person.fbx'), loadModel('assets/models/fire_hydrant.glb'), loadModel('assets/models/metal_trash_can.glb'),
    loadModel('assets/models/modular_street_seating.glb'), loadModel('assets/models/boulder_01.glb'),
    loadModel('assets/models/modular_electricity_poles.glb'),
  ]);
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  scene.environment = hdr; scene.background = hdr;
  scene.backgroundBlurriness = 0.35; scene.backgroundIntensity = 0.8; scene.environmentIntensity = 0.85;

  const models = {
    hydrant: extractPart(hydrantScene, 'fire_hydrant_aged'),
    trash: extractPart(trashScene, 'metal_trash_can_rust'),
    bench: assembleBench(benchScene),
    boulder: extractPart(boulderScene, 'boulder_01'),
    pole: extractPart(poleScene, 'pole'),
  };
  leaves = new LeafSystem(scene, {
    color: tex('assets/leaves/leaves_color.webp', { color: true }),
    normal: tex('assets/leaves/leaves_normal.webp'),
    meta, quality,
  });
  for (const t of [leaves.groundMat.map, leaves.groundMat.normalMap]) { t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; }
  kit = createWorldKit(models, quality);
  const personTex = (name, color) => { const t = tex(`assets/person/body_${name}.webp`, { color }); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.repeat.set(1, 1); return t; };
  body = new Body(scene, { person: personModel, color: personTex('color', true), normal: personTex('normal') });
  body.onLand = (pos, side) => land(pos, 1, FOOT_RADIUS, side); // 발이 디딜 때마다 그 자리 낙엽을 밟음

  const params = new URLSearchParams(location.search);
  route = new Route(kit.zones, { onCreate: buildSegment, onDispose: disposeSegment, startZone: params.has('debug') ? params.get('zone') : 'city' });
  if (params.has('debug')) window.__leaf = { player, route, scene };
  route.player = player;
  input = new Input(canvas, { isTouch, joystick: document.getElementById('joystick'), onStomp: stomp, onPauseChange: setPaused });
  ready = true;
  startBtn.disabled = false;
  setBtn('start');
}

function assembleBench(benchScene) {
  const group = new THREE.Group();
  benchScene.updateMatrixWorld(true);
  for (const name of ['legs_double', 'seat', 'seat_back', 'crossbar']) {
    benchScene.traverse(o => {
      if (o.isMesh && o.name === name) {
        const c = o.clone();
        c.position.x = 0;
        c.geometry.userData.shared = true;
        c.castShadow = c.receiveShadow = true;
        group.add(c);
      }
    });
  }
  return group;
}

// ── 구간 만들기 · 지우기 ──
function buildSegment(seg, kind) {
  if (kind === 'plaza') { seg.visual?.group.add(kit.buildPlaza(seg)); return; }
  const out = { group: new THREE.Group(), leaves: [], canopy: [], trees: [] };
  kit.zones[seg.zone].build(seg, out);
  scene.add(out.group);
  const field = leaves.createField(out.leaves.map(e => leaves.makeLeaf(e)));
  if (out.canopy.length) out.group.add(leaves.createCanopy(out.canopy));
  seg.visual = { group: out.group, field, canopy: out.canopy };
}
function disposeSegment(seg) {
  if (!seg.visual) return;
  scene.remove(seg.visual.group);
  seg.visual.group.traverse(o => {
    if (o.isInstancedMesh) o.dispose();
    if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
  });
  leaves.removeField(seg.visual.field);
}

// ── 밟기 ──
function surfaceKind(x, z) {
  const p = route.project(x, z);
  if (!p) return 'hard';
  if (p.seg.zone === 'park' || p.seg.bare) return Math.abs(p.lateral) > kit.zones[p.seg.zone].walkHalf ? 'grass' : p.seg.zone === 'park' ? 'gravel' : 'hard';
  return 'hard';
}
function land(pos, strength, radius, side) {
  const pan = side * 0.25;
  const hit = leaves.crushAt(pos.x, pos.z, radius);
  audio?.footstep(surfaceKind(pos.x, pos.z), pan, strength * (hit ? 0.55 : 0.85)); // 발소리는 항상
  if (hit) {
    const id = GRADES[hit.grade].id;
    audio?.crunch(id, strength * Math.min(1.35, 0.8 + hit.hits * 0.12), pan);
    if (id === 'super') shake = Math.max(shake, 0.35);
    else if (id === 'crunchy') shake = Math.max(shake, 0.12);
  }
}
const raycaster = new THREE.Raycaster();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function stomp(clientX, clientY) {
  if (!started || paused) return;
  raycaster.setFromCamera(new THREE.Vector2(clientX / innerWidth * 2 - 1, -(clientY / innerHeight) * 2 + 1), camera);
  groundPlane.constant = -player.groundY;
  const hit = new THREE.Vector3();
  if (!raycaster.ray.intersectPlane(groundPlane, hit)) return;
  if (hit.distanceTo(new THREE.Vector3(player.x, player.groundY, player.z)) > 2.6) return;
  const side = (hit.x - player.x) * Math.cos(player.yaw) + (hit.z - player.z) * -Math.sin(player.yaw) > 0 ? 1 : -1;
  body.stomp(player, hit, pos => { dip = 1; land(pos, 1.25, STOMP_RADIUS, side); });
}

// ── 이동 ──
function updatePlayer(dt) {
  const look = input.takeLook();
  player.yaw -= look.dx;
  player.pitch = THREE.MathUtils.clamp(player.pitch - look.dy, PITCH_MIN, PITCH_MAX);
  const a = input.axes();
  const speed = (a.run ? RUN : WALK) * a.len;
  const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw), rx = Math.cos(player.yaw), rz = -Math.sin(player.yaw);
  // 옆걸음 · 뒷걸음은 앞으로 걸을 때보다 느리게 (사람처럼)
  const side = a.x * 0.5, back = a.y < 0 ? 0.6 : 1;
  const vx = (fx * a.y * back + rx * side) * (a.len ? speed / a.len : 0), vz = (fz * a.y * back + rz * side) * (a.len ? speed / a.len : 0);
  const nx = player.x + vx * dt, nz = player.z + vz * dt;
  const ox = player.x, oz = player.z;
  if (route.walkable(nx, nz)) { player.x = nx; player.z = nz; }
  else if (route.walkable(nx, player.z)) player.x = nx;
  else if (route.walkable(player.x, nz)) player.z = nz;
  const moved = Math.hypot(player.x - ox, player.z - oz);
  player.groundY = 0;
  const moving = moved > 0.0005;
  if (moving) player.phase += moved / STEP * Math.PI;
  player.bobY = moving ? Math.sin(player.phase) * 0.02 : player.bobY * 0.9;
  body.update(dt, player, { x: (player.x - ox) / dt, z: (player.z - oz) / dt });
}

function updateWind(dt) {
  wind.timer -= dt;
  if (wind.timer <= 0) { wind.timer = rand(3, 9); wind.target = Math.random() < 0.25 ? rand(0.7, 1) : rand(0.1, 0.5); }
  wind.value += (wind.target - wind.value) * Math.min(1, dt * 0.5);
  wind.angle += rand(-0.05, 0.05) * dt;
  leaves.wind.uWind.value = wind.value;
  leaves.wind.uWindDir.value.set(Math.cos(wind.angle), Math.sin(wind.angle));
  // 센 바람에 잎이 굴러감
  wind.rollTimer -= dt;
  if (wind.value > 0.6 && wind.rollTimer <= 0) { wind.rollTimer = rand(0.6, 1.6); leaves.startRolling(player, wind.value); }
  // 나무에서 잎이 떨어짐
  wind.fallAcc += dt * (0.35 + wind.value * 1.4);
  while (wind.fallAcc >= 1) {
    wind.fallAcc -= 1;
    const near = route.segments.filter(s => s.visual?.canopy.length);
    const seg = near[Math.floor(Math.random() * near.length)];
    if (!seg) break;
    const c = seg.visual.canopy[Math.floor(Math.random() * seg.visual.canopy.length)];
    if ((c.x - player.x) ** 2 + (c.z - player.z) ** 2 < 14 * 14) leaves.dropFrom(c.x, c.y, c.z, c.mix);
  }
  leaves.updateFalling(dt, (x, z) => route.surfaceY(x, z), leaf => {
    const p = route.project(leaf.x, leaf.z);
    if (p?.seg.visual) leaves.addToField(p.seg.visual.field, leaf);
  });
}

function updateCamera(dt) {
  shake = Math.max(0, shake - dt * 1.6);
  dip = Math.max(0, dip - dt * 3.2);
  const rx = Math.cos(player.yaw), rz = -Math.sin(player.yaw);
  const sway = Math.cos(player.phase * 0.5) * 0.012;
  camera.position.set(player.x + rx * sway + rand(-1, 1) * shake * 0.012, player.groundY + EYE + player.bobY - dip * 0.08 + rand(-1, 1) * shake * 0.01, player.z + rz * sway);
  camera.rotation.set(player.pitch + rand(-1, 1) * shake * 0.01, player.yaw, 0);
  sun.position.set(player.x + SUN_DIR.x * 22, SUN_DIR.y * 22, player.z + SUN_DIR.z * 22);
  sun.target.position.set(player.x - Math.sin(player.yaw) * 3, 0, player.z - Math.cos(player.yaw) * 3);
}

// ── 시작 · 일시정지 ──
const intro = document.getElementById('intro');
function setPaused(value) {
  paused = value;
  input.enabled = !paused;
  if (paused) input.showCursor();
  intro.classList.toggle('hide', !paused);
  document.body.classList.toggle('walking', !paused);
  if (paused) { setBtn('resume'); input.keys.clear(); }
}
startBtn.addEventListener('click', () => {
  if (!audio) { audio = new AudioEngine(); ambience = new Ambience(audio); }
  audio.resume();
  started = true; input.enabled = true;
  setPaused(false);
  document.getElementById('hud').hidden = false;
  const hint = document.getElementById('hint');
  if (isTouch) { document.getElementById('joystick').hidden = false; hint.dataset.i18n = 'hintTouch'; hint.textContent = t('hintTouch'); }
  else input.hideCursor();
  clearTimeout(hint.timer); hint.classList.remove('fade');
  hint.timer = setTimeout(() => hint.classList.add('fade'), 7000);
});
addEventListener('keydown', e => { if (e.code === 'Escape' && started) setPaused(!paused); });
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

// ── 루프 ──
const clock = new THREE.Clock();
let time = 0;
function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 0.05);
  time += dt;
  if (ready) {
    if (started && !paused) updatePlayer(dt);
    else body.update(dt, player);
    route.update(player);
    updateWind(dt);
    leaves.update(dt, time);
    kit.update(time);
    if (ambience) {
      const p = route.project(player.x, player.z);
      ambience.update(dt, route.current.zone, wind.value, -0.6);
    }
  }
  updateCamera(dt);
  renderer.render(scene, camera);
}
init().catch(error => { console.error(error); setBtn('loadFail'); });

// ── 언어 ──
document.querySelectorAll('.lang button').forEach(b => b.addEventListener('click', () => setLang(b.dataset.lang)));
onLang(() => { startBtn.textContent = t(btnState.key, btnState.vars); });
applyStatic();
setBtn(btnState.key);
frame();
