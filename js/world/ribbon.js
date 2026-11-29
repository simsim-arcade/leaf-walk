// 곡선 경로를 따라 띠 모양 메시 만들기. UV는 미터 단위(텍스처 repeat = 1/tile).
import * as THREE from 'three';

// 수평 띠: 옆 거리 a~b (왼쪽 +), 높이 y
export function flatStrip(points, a, b, y, material, { receiveShadow = true, yB = y } = {}) {
  const pos = [], uv = [], idx = [];
  points.forEach((p, i) => {
    for (const [o, yy] of [[a, y], [b, yB]]) {
      pos.push(p.x + p.lx * o, yy, p.z + p.lz * o);
      uv.push(o, p.s);
    }
    if (i > 0) {
      const q = (i - 1) * 2;
      idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
    }
  });
  return finish(pos, uv, idx, material, receiveShadow, n => n.y > 0);
}

// 수직 면: 옆 거리 o 에서 높이 y0~y1. facing: +1이면 왼쪽(+) 방향을 바라봄
export function wallStrip(points, o, y0, y1, material, facing, { receiveShadow = true, castShadow = false } = {}) {
  const pos = [], uv = [], idx = [];
  points.forEach((p, i) => {
    pos.push(p.x + p.lx * o, y0, p.z + p.lz * o, p.x + p.lx * o, y1, p.z + p.lz * o);
    uv.push(p.s, y0, p.s, y1);
    if (i > 0) {
      const q = (i - 1) * 2;
      idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
    }
  });
  const p0 = points[0];
  const mesh = finish(pos, uv, idx, material, receiveShadow, n => (n.x * p0.lx + n.z * p0.lz) * facing > 0);
  mesh.castShadow = castShadow;
  return mesh;
}

// 상자 단면(연석 · 담장): 옆 거리 a~b, 높이 y0~y1 의 윗면 + 양 옆면
export function boxStrip(points, a, b, y0, y1, material, { castShadow = true } = {}) {
  const group = new THREE.Group();
  group.add(flatStrip(points, a, b, y1, material));
  group.add(wallStrip(points, Math.max(a, b), y0, y1, material, 1, { castShadow }));
  group.add(wallStrip(points, Math.min(a, b), y0, y1, material, -1, { castShadow }));
  return group;
}

function finish(pos, uv, idx, material, receiveShadow, wantNormal) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(idx);
  geometry.computeVertexNormals();
  const n = new THREE.Vector3().fromBufferAttribute(geometry.attributes.normal, 0);
  if (!wantNormal(n)) {
    for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
    geometry.setIndex(idx);
    geometry.computeVertexNormals();
  }
  geometry.setAttribute('uv1', geometry.attributes.uv);
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = receiveShadow;
  return mesh;
}

// 갈림길 광장: 원판
export function plazaDisc(x, z, radius, y, material) {
  const geometry = new THREE.CircleGeometry(radius, 48).rotateX(-Math.PI / 2);
  const uv = geometry.attributes.uv, p = geometry.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) + x, p.getZ(i) + z);
  geometry.setAttribute('uv1', uv);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.receiveShadow = true;
  // 광장 UV를 월드 좌표 기준으로: 위치를 이미 더했으니 메시 이동만
  for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) + x, p.getZ(i) + z);
  return mesh;
}
