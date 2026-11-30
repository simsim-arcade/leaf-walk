// 건물 외벽 · 1층 가게 · 물결 텍스처를 캔버스로 만든다 (다운로드 없음)
// UV는 미터 단위 (wallStrip 의 u = 진행 거리, v = 높이)
import * as THREE from 'three';

const rand = (a, b) => a + Math.random() * (b - a);

function canvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d')];
}

// 벽 표면 잡티
function grime(ctx, size, base, amount = 0.06) {
  ctx.fillStyle = base; ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 1600; i++) {
    const v = Math.random() < 0.5 ? 0 : 255;
    ctx.fillStyle = `rgba(${v},${v},${v},${Math.random() * amount})`;
    ctx.fillRect(Math.random() * size, Math.random() * size, rand(1, 4), rand(1, 4));
  }
  // 위에서 흘러내린 얼룩
  for (let i = 0; i < 10; i++) {
    const x = Math.random() * size, g = ctx.createLinearGradient(0, 0, 0, size);
    g.addColorStop(0, 'rgba(40,35,30,0.08)'); g.addColorStop(1, 'rgba(40,35,30,0)');
    ctx.fillStyle = g; ctx.fillRect(x, 0, rand(4, 14), size * rand(0.3, 1));
  }
}

function toTextures(colorCanvas, roughCanvas, bayW, bayH, offsetY = 0) {
  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const rough = new THREE.CanvasTexture(roughCanvas);
  for (const t of [map, rough]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / bayW, 1 / bayH);
    t.offset.set(0, -offsetY / bayH);
    t.anisotropy = 8;
  }
  return { map, rough };
}

// 위층: 한 칸 = 가로 3m × 세로 3m, 창문 하나
export const FACADE_STYLES = [
  { wall: '#cfc6b8', frame: '#f1ede6', glass: ['#3c4a52', '#6d7f86'] },  // 베이지 타일
  { wall: '#a9a39b', frame: '#59544e', glass: ['#2d3a40', '#5f7279'] },  // 회색 콘크리트
  { wall: '#9c5a45', frame: '#e9e2d6', glass: ['#34393c', '#6a7478'] },  // 붉은 벽돌색
  { wall: '#e4e0d6', frame: '#8b8f92', glass: ['#3a4b55', '#7d939c'] },  // 흰 벽
  { wall: '#7d8a86', frame: '#d8d6cf', glass: ['#2f3a3d', '#64767a'] },  // 청회색
];
export function facadeMaterial(style, { floorFrom = 4 } = {}) {
  const S = 256;
  const [c, x] = canvas(S), [r, rx] = canvas(S);
  grime(x, S, style.wall);
  rx.fillStyle = '#e6e6e6'; rx.fillRect(0, 0, S, S);
  // 층 구분 띠
  x.fillStyle = 'rgba(0,0,0,0.12)'; x.fillRect(0, S - 10, S, 4);
  // 창문 (가운데, 칸의 55% 너비)
  const wx = S * 0.2, ww = S * 0.6, wy = S * 0.22, wh = S * 0.5;
  x.fillStyle = style.frame; x.fillRect(wx - 7, wy - 7, ww + 14, wh + 14);
  const g = x.createLinearGradient(0, wy, 0, wy + wh);
  g.addColorStop(0, style.glass[1]); g.addColorStop(1, style.glass[0]);
  x.fillStyle = g; x.fillRect(wx, wy, ww, wh);
  // 커튼 / 블라인드 (칸마다 같지만 반쯤 내려온 느낌)
  x.fillStyle = 'rgba(230,222,205,0.35)'; x.fillRect(wx, wy, ww * 0.48, wh * 0.4);
  x.fillStyle = style.frame; x.fillRect(wx + ww / 2 - 3, wy, 6, wh);       // 가운데 창틀
  x.fillStyle = 'rgba(0,0,0,0.25)'; x.fillRect(wx - 10, wy + wh + 7, ww + 20, 6); // 창턱 그림자
  rx.fillStyle = '#262626'; rx.fillRect(wx, wy, ww, wh);                   // 유리는 반질반질
  const { map, rough } = toTextures(c, r, 3, 3, floorFrom);
  return new THREE.MeshStandardMaterial({ map, roughnessMap: rough, roughness: 1, metalness: 0.05, envMapIntensity: 0.9 });
}

// 1층 가게: 한 칸 = 가로 4m × 세로 4m (간판 · 차양 · 큰 유리 · 문)
export const SHOP_STYLES = [
  { awning: ['#2f6d4f', '#e9e3d3'], sign: '#2f6d4f', frame: '#22262a', inside: '#e6c58f' }, // 초록 줄무늬 카페
  { awning: ['#a3372c', '#f0e6d2'], sign: '#7d2a22', frame: '#3a2a22', inside: '#f0d2a0' }, // 빨간 빵집
  { awning: ['#2b4e7e', '#2b4e7e'], sign: '#e9e3d6', frame: '#d6d2c8', inside: '#dfe6ea' }, // 파란 편의점
  { awning: ['#c88a2c', '#c88a2c'], sign: '#2a2622', frame: '#2a2622', inside: '#f3d9a6' }, // 노란 꽃집
];
export function shopMaterial(style) {
  const S = 512, k = S / 4; // 1m = 128px
  const [c, x] = canvas(S), [r, rx] = canvas(S);
  grime(x, S, '#7c7770', 0.07);
  rx.fillStyle = '#dcdcdc'; rx.fillRect(0, 0, S, S);
  const yOf = h => S - h * k; // 캔버스 위쪽 = 높이 4m
  // 간판 띠 (3.35~4m) + 글씨 덩어리
  x.fillStyle = style.sign; x.fillRect(0, yOf(4), S, 0.65 * k);
  x.fillStyle = 'rgba(255,255,255,0.8)';
  for (let i = 0; i < 5; i++) x.fillRect(S * 0.18 + i * 46, yOf(3.82), 30, 0.26 * k);
  // 차양 (2.75~3.35m) 줄무늬 + 아래 그림자
  for (let i = 0; i < 10; i++) { x.fillStyle = style.awning[i % 2]; x.fillRect(i * S / 10, yOf(3.35), S / 10, 0.6 * k); }
  x.fillStyle = 'rgba(0,0,0,0.18)'; for (let i = 0; i < 10; i++) x.fillRect(i * S / 10, yOf(2.95), S / 10, 0.2 * k);
  x.fillStyle = 'rgba(0,0,0,0.35)'; x.fillRect(0, yOf(2.75), S, 8);
  // 진열창 (0.5~2.65m)
  const gx = 0.12 * k, gw = 2.6 * k, gy = yOf(2.65), gh = 2.15 * k;
  x.fillStyle = style.frame; x.fillRect(0, gy - 10, gx + gw + 10, gh + 20);
  const g = x.createLinearGradient(0, gy, 0, gy + gh);
  g.addColorStop(0, '#4a4440'); g.addColorStop(0.25, style.inside); g.addColorStop(1, '#6b5e52');
  x.fillStyle = g; x.fillRect(gx, gy, gw, gh);
  // 가게 안: 선반 3단과 물건 줄
  for (let row = 0; row < 3; row++) {
    const sy = gy + gh * (0.35 + row * 0.22);
    x.fillStyle = 'rgba(70,52,38,0.75)'; x.fillRect(gx, sy, gw, 6);
    let px = gx + 6;
    while (px < gx + gw - 14) {
      const w = rand(10, 22), h = rand(16, 34);
      x.fillStyle = `hsla(${rand(0, 360)},${rand(15, 45)}%,${rand(35, 70)}%,0.85)`;
      x.fillRect(px, sy - h, w, h);
      px += w + rand(3, 8);
    }
  }
  // 창살 (세로 2개) + 유리 반사 사선
  x.fillStyle = style.frame;
  for (const f of [1 / 3, 2 / 3]) x.fillRect(gx + gw * f - 4, gy, 8, gh);
  x.fillStyle = 'rgba(255,255,255,0.13)';
  x.beginPath(); x.moveTo(gx, gy); x.lineTo(gx + gw * 0.3, gy); x.lineTo(gx, gy + gh * 0.55); x.fill();
  x.beginPath(); x.moveTo(gx + gw * 0.55, gy); x.lineTo(gx + gw * 0.68, gy); x.lineTo(gx + gw * 0.42, gy + gh); x.lineTo(gx + gw * 0.29, gy + gh); x.fill();
  // 문 (유리문)
  const dx = gx + gw + 0.2 * k, dw = 0.9 * k, dy = yOf(2.4);
  x.fillStyle = style.frame; x.fillRect(dx - 10, dy - 10, dw + 20, 2.4 * k + 10);
  const dg = x.createLinearGradient(0, dy, 0, S);
  dg.addColorStop(0, '#3b3f42'); dg.addColorStop(0.4, style.inside); dg.addColorStop(1, '#4a4440');
  x.fillStyle = dg; x.fillRect(dx, dy, dw, 2.4 * k - 10);
  x.fillStyle = '#c9b48a'; x.fillRect(dx + dw - 22, yOf(1.3), 8, 0.45 * k);
  // 아래 받침 (0~0.5m)
  x.fillStyle = 'rgba(30,25,20,0.35)'; x.fillRect(0, yOf(0.5), gx + gw + 10, 0.5 * k);
  rx.fillStyle = '#1e1e1e'; rx.fillRect(gx, gy, gw, gh); rx.fillRect(dx, dy, dw, 2.4 * k);
  const { map, rough } = toTextures(c, r, 4, 4, 0);
  return new THREE.MeshStandardMaterial({ map, roughnessMap: rough, roughness: 1, metalness: 0.05, envMapIntensity: 0.9 });
}

// 물결 노멀맵
export function rippleNormal() {
  const S = 256, [c, x] = canvas(S), img = x.createImageData(S, S);
  const h = (i, j) => {
    const u = i / S * Math.PI * 2, v = j / S * Math.PI * 2;
    return Math.sin(u * 3 + Math.sin(v * 2) * 1.3) * 0.5 + Math.sin(v * 5 + u * 2) * 0.3 + Math.sin((u - v) * 7) * 0.15 + Math.sin(u * 11 + v * 4) * 0.06;
  };
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const dx = h(i + 1, j) - h(i - 1, j), dy = h(i, j + 1) - h(i, j - 1), k = (j * S + i) * 4;
    img.data[k] = 128 + dx * 60; img.data[k + 1] = 128 + dy * 60; img.data[k + 2] = 255; img.data[k + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / 6, 1 / 6);
  return t;
}
