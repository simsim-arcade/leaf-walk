// 구역 정의: 도심 인도 · 주택가 골목 · 공원 산책로 · 은행나무길
import * as THREE from 'three';
import { pbr } from '../assets.js';
import { flatStrip, wallStrip, boxStrip, plazaDisc } from './ribbon.js';
import { SEG_LEN } from './route.js';
import { FACADE_STYLES, SHOP_STYLES, facadeMaterial, shopMaterial, rippleNormal } from './facade.js';

const rand = (a, b) => a + Math.random() * (b - a);

// 구간 위 (진행 s, 옆 o) → 월드 좌표
function at(seg, s, o) {
  const pts = seg.points;
  const f = THREE.MathUtils.clamp(s / 0.5, 0, pts.length - 1.001);
  const i = Math.floor(f), t = f - i, a = pts[i], b = pts[i + 1];
  const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
  const lx = a.lx + (b.lx - a.lx) * t, lz = a.lz + (b.lz - a.lz) * t;
  return { x: x + lx * o, z: z + lz * o, h: a.h + (b.h - a.h) * t };
}

export function createWorldKit(models, quality) {
  const M = {
    paving: pbr('paving', { tile: 1.6 }),
    redpaver: pbr('redpaver', { tile: 1.4 }),
    asphalt: pbr('asphalt', { tile: 3 }),
    alley: pbr('alley', { tile: 2.5 }),
    curb: pbr('curb', { tile: 1, color: 0xd8d4cc }),
    facade: new THREE.MeshStandardMaterial({ color: 0xd2ccc2, roughness: 0.93 }),
    brick: pbr('brick', { tile: 1.3 }),
    parkpath: pbr('parkpath', { tile: 2 }),
    grass: pbr('grass', { tile: 2.4, color: 0xb9c49a }),
    dirt: pbr('dirt', { tile: 0.9, color: 0x7d6e60 }),
    bark: pbr('bark', { tile: 1 }),
    barkLight: pbr('bark', { tile: 1, color: 0xb8ab98 }),
    stripe: new THREE.MeshStandardMaterial({ color: 0xf1efe8, roughness: 0.7 }),
  };
  M.facade.normalMap = M.curb.normalMap; M.facade.normalScale = new THREE.Vector2(0.4, 0.4);
  M.yellowLine = new THREE.MeshStandardMaterial({ color: 0xd9a63a, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -2 });
  M.rail = new THREE.MeshStandardMaterial({ color: 0x5e4a3a, roughness: 0.8 });
  M.stone = pbr('curb', { tile: 1.2, color: 0x9d968a });
  M.hedge = pbr('grass', { tile: 0.8, color: 0x5d7344 });
  M.water = new THREE.MeshStandardMaterial({
    color: 0x3f5654, roughness: 0.05, metalness: 0.2, envMapIntensity: 1.25,
    normalMap: rippleNormal(), normalScale: new THREE.Vector2(0.35, 0.35),
  });
  // 건물: 1층 가게 + 위층 창문 / 아파트(1층부터 창문)
  const SHOPS = SHOP_STYLES.map(st => shopMaterial(st));
  const FACADES = FACADE_STYLES.map(st => facadeMaterial(st));
  const FLATS = FACADE_STYLES.map(st => facadeMaterial(st, { floorFrom: 0 }));
  const pickOf = (seg, list, salt) => list[(seg.id * 7 + salt * 5) % list.length];
  // 길을 따라 이어지는 건물 벽. facing: +1 = 왼쪽(+o)을 봄, -1 = 오른쪽(-o)을 봄
  function buildingRow(seg, g, o, facing, { shop = true, h = [9, 18], base = 0, salt = 0 } = {}) {
    const P = seg.points, H = rand(...h);
    if (shop) {
      g.add(wallStrip(P, o, base, 4, pickOf(seg, SHOPS, salt), facing));
      g.add(wallStrip(P, o, 4, H, pickOf(seg, FACADES, salt + 1), facing));
    } else g.add(wallStrip(P, o, base, H, pickOf(seg, FLATS, salt + 2), facing));
  }
  // 난간 기둥 (여러 구간이 같이 씀)
  const postGeo = new THREE.BoxGeometry(0.08, 1, 0.08).translate(0, 0.5, 0);
  postGeo.userData.shared = true;
  // 건너편 차도 · 인도 · 건물 (도심 · 은행나무길 공통)
  function farStreet(seg, g, out, { paving, tree }) {
    const P = seg.points;
    g.add(flatStrip(P, 5.72, 5.82, -0.137, M.yellowLine));
    g.add(flatStrip(P, 5.9, 6.0, -0.137, M.yellowLine));
    g.add(boxStrip(P, 9.2, 9.38, -0.14, 0, M.curb, { castShadow: false }));
    g.add(flatStrip(P, 9.38, 12.4, 0, paving));
    buildingRow(seg, g, 12.4, -1, { h: [10, 20], salt: 1 });
    g.add(flatStrip(P, 12.4, 26, 0, M.asphalt, { receiveShadow: false }));
    buildingRow(seg, g, 26, -1, { shop: false, h: [22, 38], salt: 3 });
    const p = at(seg, 6, 10.7);
    g.add(makeTree(tree, p.x, p.z, 0, out));
  }

  // 나무줄기 · 가지 (UV를 미터 단위로)
  const cylCache = new Map();
  function cylinder(r0, r1, h) {
    const key = `${r0.toFixed(2)}-${r1.toFixed(2)}-${h.toFixed(1)}`;
    if (!cylCache.has(key)) {
      const g = new THREE.CylinderGeometry(r1, r0, h, 10, 1, true);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.PI * 2 * r0, uv.getY(i) * h);
      g.translate(0, h / 2, 0);
      g.userData.shared = true;
      cylCache.set(key, g);
    }
    return cylCache.get(key);
  }

  const TREE = {
    plane: { h: [5.5, 7], r: 0.2, branches: [4, 6], spread: [1.6, 2.4], canopyR: 1.4, mix: { LeafSet028: 3, LeafSet030: 2, LeafSet011: 1 }, bark: M.bark },
    ginkgo: { h: [7, 8.5], r: 0.17, branches: [6, 8], spread: [0.9, 1.4], canopyR: 1.0, mix: { Ginkgo: 1 }, bark: M.barkLight },
    park: { h: [5, 7], r: 0.24, branches: [5, 7], spread: [2, 3], canopyR: 1.7, mix: { LeafSet028: 3, LeafSet030: 2, LeafSet007: 2, LeafSet011: 1 }, bark: M.bark },
  };
  function makeTree(kind, x, z, y, out) {
    const T = TREE[kind];
    const group = new THREE.Group();
    group.position.set(x, y, z);
    const h = rand(...T.h);
    const trunk = new THREE.Mesh(cylinder(T.r, T.r * 0.55, h * 0.75), T.bark);
    trunk.rotation.set(rand(-0.04, 0.04), 0, rand(-0.04, 0.04));
    trunk.castShadow = trunk.receiveShadow = true;
    group.add(trunk);
    const n = Math.round(rand(...T.branches));
    for (let b = 0; b < n; b++) {
      const by = h * rand(0.42, 0.7), len = rand(...T.spread) * (kind === 'ginkgo' ? 1.6 : 1);
      const yaw = (b / n) * Math.PI * 2 + rand(-0.3, 0.3), tilt = kind === 'ginkgo' ? rand(0.25, 0.45) : rand(0.6, 1.0);
      const branch = new THREE.Mesh(cylinder(T.r * 0.38, T.r * 0.12, len), T.bark);
      branch.position.y = by;
      branch.rotation.set(0, yaw, tilt, 'YXZ');
      branch.castShadow = true;
      group.add(branch);
      // 가지 끝 주변 잎 덩어리
      const dir = new THREE.Vector3(0, 1, 0).applyEuler(new THREE.Euler(0, yaw, tilt, 'YXZ'));
      const tip = new THREE.Vector3(0, by, 0).addScaledVector(dir, len);
      const count = Math.round(quality.canopyPerTree / n);
      for (let k = 0; k < count; k++) {
        const u = Math.random(), r = T.canopyR * Math.cbrt(Math.random());
        const theta = rand(0, Math.PI * 2), phi = Math.acos(rand(-1, 1));
        const p = tip.clone().addScaledVector(dir, -u * len * 0.5)
          .add(new THREE.Vector3(Math.sin(phi) * Math.cos(theta) * r, Math.cos(phi) * r * 0.7, Math.sin(phi) * Math.sin(theta) * r));
        out.canopy.push({ x: x + p.x, y: y + p.y, z: z + p.z, mix: T.mix });
      }
    }
    // 꼭대기 잎
    for (let k = 0; k < quality.canopyPerTree * 0.25; k++) {
      const r = T.canopyR * 1.2 * Math.cbrt(Math.random()), a = rand(0, Math.PI * 2);
      out.canopy.push({ x: x + Math.cos(a) * r, y: y + h * 0.85 + rand(-0.6, 1.2), z: z + Math.sin(a) * r, mix: T.mix });
    }
    out.trees.push({ x, z, h, mix: T.mix });
    return group;
  }

  // 모델 조각 (경량 복제)
  function prop(name, x, z, y, yaw, scale = 1) {
    const src = models[name];
    if (!src) return null;
    const object = src.clone();
    object.position.set(x, y, z);
    object.rotation.y = yaw;
    object.scale.setScalar(scale);
    return object;
  }

  // 띠 안에 낙엽 흩뿌리기
  function scatter(seg, out, { from, to, y, density, pile = 0, lean = 0, edge = null, bias = 1, mix }) {
    const area = Math.abs(to - from) * SEG_LEN;
    const count = Math.round(area * density * quality.leafDensity);
    for (let i = 0; i < count; i++) {
      const s = rand(0, SEG_LEN);
      let o;
      if (edge !== null) {
        const far = Math.abs(edge - from) < Math.abs(edge - to) ? to : from;
        o = edge + (far - edge) * Math.pow(Math.random(), bias);
      } else o = rand(from, to);
      const p = at(seg, s, o);
      const nearEdge = edge !== null ? 1 - Math.abs(o - edge) / Math.max(0.01, Math.abs(to - from)) : 0;
      out.leaves.push({ x: p.x, z: p.z, baseY: y, mix, pile: pile * nearEdge, lean });
    }
  }
  // 나무 밑 낙엽 무더기
  function treeLitter(out, tree, y, count, mix, onGround = () => true) {
    for (let i = 0; i < count * quality.leafDensity; i++) {
      const a = rand(0, Math.PI * 2), d = Math.abs(rand(-1, 1) + rand(-1, 1)) * 1.5 + 0.3;
      const x = tree.x + Math.cos(a) * d, z = tree.z + Math.sin(a) * d;
      if (onGround(x, z)) out.leaves.push({ x, z, baseY: y(x, z), mix: mix || tree.mix, pile: d < 1 ? 0.6 : 0.2, lean: 0.15 });
    }
  }

  // 가로수 화단 (흙 + 테두리)
  function treePit(seg, s, o, kind, group, out) {
    const p = at(seg, s, o);
    const pit = new THREE.Group();
    pit.position.set(p.x, 0, p.z); pit.rotation.y = p.h;
    const dirt = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1).rotateX(-Math.PI / 2), M.dirt);
    dirt.position.y = 0.004; dirt.receiveShadow = true; pit.add(dirt);
    for (const [w, d, x, z] of [[1.26, 0.08, 0, 0.59], [1.26, 0.08, 0, -0.59], [0.08, 1.1, 0.59, 0], [0.08, 1.1, -0.59, 0]]) {
      const edge = new THREE.Mesh(new THREE.BoxGeometry(w, 0.05, d), M.curb);
      edge.position.set(x, 0.02, z); edge.receiveShadow = true; pit.add(edge);
    }
    group.add(pit);
    group.add(makeTree(kind, p.x, p.z, 0, out));
    seg.obstacles.push({ x: p.x, z: p.z, r: 0.36 });
  }

  const zones = {
    city: {
      name: '도심 인도', walkHalf: 2.3, wiggle: 0.012, corners: { chance: 0.18, k: -0.19 },
      surfaceY: (o, bare) => (o > 2.45 ? -0.14 : 0),
      build(seg, out) {
        const g = out.group, P = seg.points;
        g.add(flatStrip(P, -2.3, 2.3, 0, M.paving));
        g.add(boxStrip(P, 2.3, 2.48, -0.14, 0.02, M.curb, { castShadow: false }));
        g.add(flatStrip(P, 2.48, 9.2, -0.14, M.asphalt));
        if (!seg.bare) {
          g.add(boxStrip(P, -2.3, -2.95, 0, 0.46, M.curb));
          buildingRow(seg, g, -2.95, 1, { base: 0.46, h: [10, 18] });
          farStreet(seg, g, out, { paving: M.paving, tree: 'plane' });
          for (const s of [3, 9]) treePit(seg, s, 1.55, 'plane', g, out);
          if (seg.id % 3 === 0) { const p = at(seg, 6, 2.0); const h = prop('hydrant', p.x, p.z, 0, p.h + Math.PI / 2); if (h) { g.add(h); seg.obstacles.push({ x: p.x, z: p.z, r: 0.28 }); } }
          if (seg.id % 2 === 0) { const p = at(seg, 1.2, -2.0); const c = prop('trash', p.x, p.z, 0, p.h); if (c) { g.add(c); seg.obstacles.push({ x: p.x, z: p.z, r: 0.38 }); } }
        }
        const mix = { LeafSet028: 3, LeafSet030: 2, LeafSet011: 2, LeafSet007: 1 };
        scatter(seg, out, { from: -2.3, to: 2.3, y: 0, density: 7, mix });
        scatter(seg, out, { from: 2.3, to: 0.6, y: 0, density: 9, edge: 2.28, bias: 2.2, pile: 0.7, lean: 0.25, mix });
        if (!seg.bare) scatter(seg, out, { from: -2.3, to: -1.4, y: 0, density: 9, edge: -2.28, bias: 2.2, pile: 0.8, lean: 0.3, mix });
        scatter(seg, out, { from: 2.5, to: 4.5, y: -0.14, density: 3, edge: 2.5, bias: 2, mix });
        for (const t of out.trees) treeLitter(out, t, () => 0, 26, null, (x, z) => true);
      },
    },
    ginkgo: {
      name: '은행나무길', walkHalf: 2.3, wiggle: 0.01, corners: { chance: 0.12, k: -0.19 },
      surfaceY: (o) => (o > 2.45 ? -0.14 : 0),
      build(seg, out) {
        const g = out.group, P = seg.points;
        g.add(flatStrip(P, -2.3, 2.3, 0, M.redpaver));
        g.add(boxStrip(P, 2.3, 2.48, -0.14, 0.02, M.curb, { castShadow: false }));
        g.add(flatStrip(P, 2.48, 9.2, -0.14, M.asphalt));
        if (!seg.bare) {
          g.add(boxStrip(P, -2.3, -2.9, 0, 0.42, M.curb));
          g.add(flatStrip(P, -2.9, -8.6, 0.42, M.grass));
          g.add(boxStrip(P, -8.6, -9.0, 0, 1.2, M.stone));
          g.add(flatStrip(P, -9.0, -12, 0.42, M.grass, { receiveShadow: false }));
          buildingRow(seg, g, -12, 1, { shop: false, h: [15, 28], base: 0.42, salt: 2 });
          farStreet(seg, g, out, { paving: M.redpaver, tree: 'ginkgo' });
          for (const s of [2, 8]) treePit(seg, s, 1.55, 'ginkgo', g, out);
          for (const s of [5, 11]) g.add(makeTree('ginkgo', at(seg, s, -4.2).x, at(seg, s, -4.2).z, 0.42, out));
        }
        const mix = { Ginkgo: 8, LeafSet007: 1, LeafSet028: 1 };
        scatter(seg, out, { from: -2.3, to: 2.3, y: 0, density: 10, mix });
        scatter(seg, out, { from: 2.3, to: 0.5, y: 0, density: 12, edge: 2.28, bias: 2.2, pile: 0.8, lean: 0.25, mix });
        if (!seg.bare) scatter(seg, out, { from: -2.3, to: -1.2, y: 0, density: 12, edge: -2.28, bias: 2.2, pile: 0.8, lean: 0.3, mix });
        scatter(seg, out, { from: 2.5, to: 5, y: -0.14, density: 5, edge: 2.5, bias: 2, mix });
        for (const t of out.trees) treeLitter(out, t, () => 0, 22, null);
      },
    },
    alley: {
      name: '주택가 골목', walkHalf: 1.6, wiggle: 0.03, corners: { chance: 0.22, k: 0.19, both: true },
      surfaceY: () => 0,
      build(seg, out) {
        const g = out.group, P = seg.points;
        g.add(flatStrip(P, -1.6, 1.6, 0, M.alley));
        if (!seg.bare) {
          g.add(boxStrip(P, 1.6, 1.85, 0, 2.1, M.brick));
          g.add(boxStrip(P, -1.6, -1.85, 0, 2.1, M.brick));
          if (seg.id % 2 === 0) {
            const side = seg.id % 4 === 0 ? 1 : -1;
            const p = at(seg, 5, side * 1.38);
            const pole = prop('pole', p.x, p.z, 0, p.h);
            if (pole) { g.add(pole); seg.obstacles.push({ x: p.x, z: p.z, r: 0.25 }); }
          }
          // 담 너머 나무 (가지가 골목 위로)
          for (const [s, side] of [[4, 1], [10, -1]]) if (Math.random() < 0.7) { const p = at(seg, s, side * 3.2); g.add(makeTree('park', p.x, p.z, 0, out)); }
        } else {
          g.add(flatStrip(P, 1.6, 7, -0.02, M.grass));
          g.add(flatStrip(P, -1.6, -7, -0.02, M.grass));
        }
        const mix = { LeafSet030: 3, LeafSet011: 2, LeafSet028: 2 };
        scatter(seg, out, { from: -1.6, to: 1.6, y: 0, density: 6, mix });
        scatter(seg, out, { from: 1.6, to: 0.4, y: 0, density: 14, edge: 1.58, bias: 2.6, pile: 1, lean: 0.4, mix });
        scatter(seg, out, { from: -1.6, to: -0.4, y: 0, density: 14, edge: -1.58, bias: 2.6, pile: 1, lean: 0.4, mix });
      },
    },
    park: {
      name: '공원 산책로', walkHalf: 1.45, wiggle: 0.045,
      surfaceY: (o) => (Math.abs(o) > 1.5 ? -0.02 : 0),
      build(seg, out) {
        const g = out.group, P = seg.points;
        g.add(flatStrip(P, -1.45, 1.45, 0, M.parkpath));
        g.add(boxStrip(P, 1.45, 1.55, -0.02, 0.025, M.curb, { castShadow: false }));
        g.add(boxStrip(P, -1.45, -1.55, -0.02, 0.025, M.curb, { castShadow: false }));
        g.add(flatStrip(P, 1.55, 7.6, -0.02, M.grass));
        g.add(flatStrip(P, -1.55, -11, -0.02, M.grass));
        const ground = () => -0.02;
        // 왼쪽: 난간 너머 강 (돌 둑 → 물 → 건너편 둑 · 덤불 · 아파트)
        g.add(flatStrip(P, 7.6, 9.6, -0.02, M.stone, { yB: -0.95 }));
        g.add(flatStrip(P, 9.6, 30, -0.9, M.water, { receiveShadow: false }));
        if (!seg.bare) {
          g.add(boxStrip(P, 7.36, 7.46, 0.9, 0.98, M.rail));
          for (let s = 0; s < SEG_LEN; s += 2) {
            const p = at(seg, s, 7.41), post = new THREE.Mesh(postGeo, M.rail);
            post.position.set(p.x, -0.02, p.z); post.rotation.y = p.h; post.castShadow = true;
            g.add(post);
          }
          g.add(flatStrip(P, 30, 32, -0.9, M.stone, { yB: 0, receiveShadow: false }));
          g.add(flatStrip(P, 32, 40, 0, M.grass, { receiveShadow: false }));
          g.add(boxStrip(P, 34, 36.5, 0, 1.8, M.hedge, { castShadow: false }));
          buildingRow(seg, g, 40, -1, { shop: false, h: [20, 40], salt: 4 });
          // 오른쪽: 나무 숲 → 아파트
          g.add(flatStrip(P, -11, -24, -0.02, M.grass, { receiveShadow: false }));
          for (let k = 0; k < 2; k++) { const p = at(seg, rand(0, SEG_LEN), -rand(9, 15)); g.add(makeTree('park', p.x, p.z, -0.02, out)); }
          buildingRow(seg, g, -24, 1, { shop: false, h: [18, 34], salt: 5 });
          for (let k = 0; k < 4; k++) {
            const side = k % 2 ? 1 : -1, s = rand(0, SEG_LEN), o = side > 0 ? rand(3, 6.4) : -rand(3, 8);
            const p = at(seg, s, o);
            g.add(makeTree('park', p.x, p.z, -0.02, out));
          }
          if (seg.id % 2 === 0) {
            const side = seg.id % 4 === 0 ? 1 : -1, p = at(seg, 6, side * 2.05);
            const bench = prop('bench', p.x, p.z, -0.02, p.h + (side > 0 ? Math.PI / 2 : -Math.PI / 2));
            if (bench) g.add(bench);
          }
          if (Math.random() < 0.4) { const side = Math.random() < 0.5 ? 1 : -1, p = at(seg, rand(1, 11), side * rand(3, 6)); const rock = prop('boulder', p.x, p.z, -0.05, rand(0, 6), rand(0.4, 0.8)); if (rock) g.add(rock); }
        }
        const mix = { LeafSet028: 3, LeafSet030: 2, LeafSet007: 2, LeafSet011: 2 };
        scatter(seg, out, { from: -1.45, to: 1.45, y: 0, density: 9, mix });
        scatter(seg, out, { from: 1.55, to: 5, y: -0.02, density: 9, edge: 1.56, bias: 1.6, pile: 0.6, lean: 0.2, mix });
        scatter(seg, out, { from: -1.55, to: -5, y: -0.02, density: 9, edge: -1.56, bias: 1.6, pile: 0.6, lean: 0.2, mix });
        for (const t of out.trees) treeLitter(out, t, ground, 30, null);
      },
    },
  };

  // 갈림길 광장
  function buildPlaza(seg) {
    const mat = { city: M.paving, ginkgo: M.redpaver, alley: M.alley, park: M.parkpath }[seg.plaza.zone];
    const disc = plazaDisc(seg.plaza.x, seg.plaza.z, seg.plaza.radius, 0.004, mat);
    disc.material = mat.clone(); disc.material.polygonOffset = true; disc.material.polygonOffsetFactor = -2;
    return disc;
  }

  // 매 프레임: 물결 흐르기
  function update(time) {
    M.water.normalMap.offset.set(time * 0.012, time * 0.03);
  }

  return { zones, buildPlaza, materials: M, update };
}
