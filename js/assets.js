// 텍스처 · 모델 · HDR 로딩
import * as THREE from 'three';
import { GLTFLoader } from '../vendor/loaders/GLTFLoader.js';
import { RGBELoader } from '../vendor/loaders/RGBELoader.js';
import { MeshoptDecoder } from '../vendor/libs/meshopt_decoder.module.js';
import { FBXLoader } from '../vendor/loaders/FBXLoader.js';

export const manager = new THREE.LoadingManager();
const textureLoader = new THREE.TextureLoader(manager);
const gltfLoader = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder);
let maxAnisotropy = 8;
export function setRenderer(renderer) { maxAnisotropy = renderer.capabilities.getMaxAnisotropy(); }

// tile: 텍스처 한 장이 덮는 실제 크기(m). 바닥 메시 UV가 미터 단위라 repeat = 1/tile
export function tex(path, { color = false, tile = 1 } = {}) {
  const texture = textureLoader.load(path);
  if (color) texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1 / tile, 1 / tile);
  return texture;
}

export function pbr(name, { tile = 1, ...extra } = {}) {
  return new THREE.MeshStandardMaterial({
    map: tex(`assets/ground/${name}_color.webp`, { color: true, tile }),
    normalMap: tex(`assets/ground/${name}_normal.webp`, { tile }),
    roughnessMap: tex(`assets/ground/${name}_rough.webp`, { tile }),
    ...extra,
  });
}

export function loadModel(path) {
  return new Promise((resolve, reject) => gltfLoader.load(path, gltf => resolve(gltf.scene), undefined, reject));
}

export function loadFBX(path) {
  return new Promise((resolve, reject) => new FBXLoader(manager).load(path, resolve, undefined, reject));
}

export function loadHDR(path) {
  return new Promise((resolve, reject) => new RGBELoader(manager).load(path, resolve, undefined, reject));
}

export function loadJSON(path) {
  return fetch(path).then(response => response.json());
}

// 모델에서 이름으로 메시 하나를 꺼내 원점(바닥 중앙)에 맞춘 새 그룹으로
export function extractPart(scene, name) {
  let found = null;
  scene.traverse(object => { if (!found && object.isMesh && object.name === name) found = object; });
  if (!found) scene.traverse(object => { if (!found && object.isMesh) found = object; });
  const mesh = found.clone();
  mesh.position.set(0, 0, 0); mesh.rotation.set(0, 0, 0);
  mesh.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(mesh);
  const center = box.getCenter(new THREE.Vector3());
  mesh.position.set(-center.x, -box.min.y, -center.z);
  const group = new THREE.Group();
  group.add(mesh);
  group.userData.size = box.getSize(new THREE.Vector3());
  mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.geometry.userData.shared = true;
  return group;
}
