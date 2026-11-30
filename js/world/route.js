// 끝없이 이어지는 산책로: 12m 구간이 나무(tree) 구조로 자라나고, 가끔 두 갈래로 갈라진다.
import * as THREE from 'three';

export const SEG_LEN = 12;
const STEP = 0.5;
const AHEAD = 5;     // 플레이어 앞으로 미리 만들어 둘 구간 수
const BEHIND = 2;    // 뒤에 남겨 둘 구간 수
export const PLAZA_RADIUS = 4.6;

let nextId = 1;
const rand = (a, b) => a + Math.random() * (b - a);

// 방향 h: 카메라 yaw와 같은 규칙. 앞 = (-sin h, -cos h), 왼쪽 = (-cos h, sin h)
function sampleSegment(x, z, h, curvature) {
  const points = [];
  let s = 0;
  for (let i = 0; i <= SEG_LEN / STEP; i++) {
    const k = typeof curvature === 'function' ? curvature(s) : curvature;
    points.push({ x, z, h, s, fx: -Math.sin(h), fz: -Math.cos(h), lx: -Math.cos(h), lz: Math.sin(h) });
    h += k * STEP; x += -Math.sin(h) * STEP; z += -Math.cos(h) * STEP; s += STEP;
  }
  return points;
}

export class Route {
  constructor(zones, { onCreate, onDispose, startZone = 'city' }) {
    this.zones = zones;           // { id: zoneConfig }
    this.onCreate = onCreate;
    this.onDispose = onDispose;
    this.segments = [];
    this.current = null;
    const first = this.addSegment(null, { zone: zones[startZone] ? startZone : 'city', zoneLeft: rand(70, 110), x: 0, z: 6, h: 0, curvature: 0 });
    this.current = first;
    this.grow();
  }

  // 구간 하나 만들기
  addSegment(parent, { zone, zoneLeft, x, z, h, curvature, bare = false, branch = 0 }) {
    const seg = {
      id: nextId++, zone, zoneLeft, parent, children: [], depth: parent ? parent.depth + 1 : 0,
      points: sampleSegment(x, z, h, curvature), bare, branch, plaza: null, obstacles: [], disposed: false,
    };
    seg.end = seg.points[seg.points.length - 1];
    if (parent) parent.children.push(seg);
    this.segments.push(seg);
    this.onCreate(seg);
    return seg;
  }

  // 다음 구간들의 구역 · 곡률 정하기
  spawnChildren(seg) {
    const end = seg.end;
    const cfg = this.zones[seg.zone];
    if (seg.zoneLeft > 0) {
      this.addSegment(seg, { zone: seg.zone, zoneLeft: seg.zoneLeft - SEG_LEN, x: end.x, z: end.z, h: end.h, curvature: this.pickCurvature(cfg, end.h) });
      return;
    }
    // 구역이 끝남 → 갈림길(두 구역 중 선택) 또는 한 구역으로 이어짐
    const options = Object.keys(this.zones).filter(id => id !== seg.zone);
    options.sort(() => Math.random() - 0.5);
    if (Math.random() < 0.6 && options.length >= 2) {
      seg.plaza = { x: end.x, z: end.z, radius: PLAZA_RADIUS, zone: seg.zone };
      this.onCreate(seg, 'plaza');
      [[options[0], 1], [options[1], -1]].forEach(([zone, side]) => {
        const h = end.h + side * 0.62;
        this.addSegment(seg, { zone, zoneLeft: rand(80, 150), x: end.x, z: end.z, h, curvature: side * 0.012, bare: true, branch: side });
      });
    } else {
      this.addSegment(seg, { zone: options[0], zoneLeft: rand(80, 150), x: end.x, z: end.z, h: end.h, curvature: 0, bare: true });
    }
  }

  pickCurvature(cfg, h) {
    // 전체 방향이 한쪽으로 너무 감기지 않게 원래 방향(h=0) 쪽으로 살짝 당김
    const pull = THREE.MathUtils.clamp(-h * 0.02, -0.03, 0.03);
    if (cfg.corners && Math.random() < cfg.corners.chance) {
      // 모퉁이: s 2~10m 구간에서 k*8 라디안 회전. 도심은 오른쪽(k<0)만 — 차도가 바깥쪽(왼쪽)에 오도록
      let k = cfg.corners.k;
      if (cfg.corners.both && Math.random() < 0.5) k = -k;
      if (Math.abs(h + k * 8) > 1.3 && cfg.corners.both) k = -k;
      if (Math.abs(h + k * 8) <= 1.3) return s => (s > 2 && s < 10 ? k : 0);
    }
    const wiggle = cfg.wiggle ?? 0.02;
    const a = rand(-wiggle, wiggle) + pull, b = rand(-wiggle, wiggle) + pull;
    return s => THREE.MathUtils.lerp(a, b, s / SEG_LEN);
  }

  grow() {
    let safety = 0;
    let added = true;
    while (added && safety++ < 20) {
      added = false;
      for (const seg of [...this.segments]) {
        if (seg.disposed || seg.children.length) continue;
        if (seg.depth - this.current.depth < AHEAD) { this.spawnChildren(seg); added = true; }
      }
    }
  }

  // 갈림길에서 한쪽으로 들어서면 다른 갈래 정리 · 오래된 구간 정리
  prune() {
    const keep = new Set();
    // 현재 구간의 조상 BEHIND개
    let node = this.current;
    for (let i = 0; i <= BEHIND && node; i++) { keep.add(node); node = node.parent; }
    // 현재 구간의 자손 전부
    const stack = [this.current];
    while (stack.length) { const s = stack.pop(); keep.add(s); stack.push(...s.children); }
    // 갈림길 바로 앞(광장)에 있으면 양쪽 갈래 모두 유지
    const parent = this.current.parent;
    if (parent?.plaza && this.distanceToPlaza(parent) < PLAZA_RADIUS + 1.5) {
      const st = [...parent.children];
      while (st.length) { const s = st.pop(); keep.add(s); st.push(...s.children); }
    }
    if (this.current.plaza) {
      const st = [...this.current.children];
      while (st.length) { const s = st.pop(); keep.add(s); st.push(...s.children); }
    }
    for (const seg of this.segments) {
      if (!keep.has(seg) && !seg.disposed) { seg.disposed = true; this.onDispose(seg); }
    }
    this.segments = this.segments.filter(seg => !seg.disposed);
    for (const seg of this.segments) seg.children = seg.children.filter(child => !child.disposed);
    if (this.current.parent?.disposed) this.current.parent = null;
  }

  distanceToPlaza(seg) { return Math.hypot(this.player.x - seg.plaza.x, this.player.z - seg.plaza.z); }

  // 점 (x,z)를 가장 가까운 구간에 투영: 옆 거리(왼쪽 +), 진행 거리
  project(x, z, segments = this.segments) {
    let best = null;
    for (const seg of segments) {
      const pts = seg.points;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const dx = x - a.x, dz = z - a.z;
        const along = THREE.MathUtils.clamp(dx * a.fx + dz * a.fz, 0, STEP);
        const px = a.x + a.fx * along, pz = a.z + a.fz * along;
        const d2 = (x - px) ** 2 + (z - pz) ** 2;
        if (!best || d2 < best.d2) best = { seg, i, d2, lateral: dx * a.lx + dz * a.lz, s: a.s + along, point: a };
      }
    }
    return best;
  }

  // 걸을 수 있는 곳인지: 길 폭 안, 또는 갈림길 광장 안
  walkable(x, z) {
    for (const seg of this.segments) {
      if (seg.plaza && Math.hypot(x - seg.plaza.x, z - seg.plaza.z) < seg.plaza.radius - 0.35) return true;
    }
    const p = this.project(x, z);
    if (!p) return false;
    const half = this.zones[p.seg.zone].walkHalf - 0.22;
    if (Math.abs(p.lateral) > half) return false;
    // 가장 오래된 구간의 시작점 뒤로는 못 감
    if (!p.seg.parent && p.s < 0.6) return false;
    // 끝점 바깥(다음 구간이 없는 곳)으로는 못 감
    if (!p.seg.children.length && p.s > SEG_LEN - 0.3) return false;
    // 장애물(나무 · 기둥 · 소화전 등)
    for (const seg of this.segments) for (const o of seg.obstacles) {
      if ((x - o.x) ** 2 + (z - o.z) ** 2 < o.r * o.r) return false;
    }
    return true;
  }

  // 그 위치 바닥 높이 (낙엽이 떨어질 때 사용)
  surfaceY(x, z) {
    for (const seg of this.segments) {
      if (seg.plaza && Math.hypot(x - seg.plaza.x, z - seg.plaza.z) < seg.plaza.radius) return 0;
    }
    const p = this.project(x, z);
    if (!p) return 0;
    return this.zones[p.seg.zone].surfaceY(p.lateral, p.seg.bare);
  }

  update(player) {
    this.player = player;
    const p = this.project(player.x, player.z);
    if (p && p.seg !== this.current) {
      // 다른 구간으로 넘어감 (갈림길 광장 안에서는 바로 확정하지 않음)
      const parent = p.seg.parent;
      const inPlaza = parent?.plaza && this.distanceToPlaza(parent) < PLAZA_RADIUS - 1;
      if (!inPlaza || p.seg === parent) this.current = p.seg;
    }
    this.prune();
    this.grow();
    return p;
  }
}
