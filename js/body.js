// 내 몸: 실제 사람 모델(Microsoft Rocketbox Male_Adult_12, MIT) — 청바지 + 운동화.
// 머리만 숨기고 몸 전체를 쓴다. 다리는 뼈대(스킨)로 움직여서 관절이 떨어지지 않는다.
// 발 디딜 자리는 코드로 정하고(걸음), 허벅지 · 종아리 뼈를 2관절 IK로 맞춘다. 발이 닿는 순간 그 자리 낙엽을 밟는다.
import * as THREE from 'three';

const STANCE_W = 0.1;       // 두 발 사이 반 폭
const HEAD_BACK = 0.2;      // 몸은 카메라(눈)보다 뒤 — 내려다볼 때 가슴이 시야를 덜 가리게
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();

export class Body {
  constructor(scene, { person, color, normal }) {
    this.root = new THREE.Group();
    this.holder = new THREE.Group();
    this.root.add(this.holder);
    scene.add(this.root);

    const bodyMat = new THREE.MeshStandardMaterial({ map: color, normalMap: normal, roughness: 0.82, metalness: 0 });
    // 머리: 화면엔 안 그리지만 그림자에는 나오게 (색 · 깊이를 쓰지 않는 재질)
    const hidden = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    person.traverse(o => {
      if (o.isSkinnedMesh) {
        // 재질: 몸은 보이고, 머리(카메라 위치)는 숨김
        o.material = Array.isArray(o.material) ? o.material.map(m => (/head/i.test(m.name) ? hidden : bodyMat)) : bodyMat;
        o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
      }
    });
    this.person = person;
    this.holder.add(person);
    const bone = n => person.getObjectByName(`Bip01_${n}`);
    this.bones = {
      head: bone('Head'),
      L: { thigh: bone('L_Thigh'), calf: bone('L_Calf'), foot: bone('L_Foot'), toe: bone('L_Toe0'), upper: bone('L_UpperArm'), fore: bone('L_Forearm'), hand: bone('L_Hand') },
      R: { thigh: bone('R_Thigh'), calf: bone('R_Calf'), foot: bone('R_Foot'), toe: bone('R_Toe0'), upper: bone('R_UpperArm'), fore: bone('R_Forearm'), hand: bone('R_Hand') },
    };
    // 크기: 키 1.81m → 눈높이 1.6m 에 맞게 약간 줄임
    person.scale.setScalar(0.01 * 0.95);
    // 정면 맞추기: 발끝 방향이 -z(앞)가 되도록
    this.root.updateMatrixWorld(true);
    const foot = this.bones.L.foot.getWorldPosition(new THREE.Vector3()), toe = this.bones.L.toe.getWorldPosition(new THREE.Vector3());
    this.holder.rotation.y = Math.PI - Math.atan2(toe.x - foot.x, toe.z - foot.z);
    this.root.updateMatrixWorld(true);
    // 머리 중심이 root 원점 바로 위에 오도록
    const head = this.bones.head.getWorldPosition(new THREE.Vector3());
    this.holder.position.x -= head.x; this.holder.position.z -= head.z;
    this.root.updateMatrixWorld(true);

    // 기본 자세 저장
    this.rest = new Map();
    for (const side of ['L', 'R']) for (const b of Object.values(this.bones[side])) this.rest.set(b, b.quaternion.clone());
    const rootInv = this.root.getWorldQuaternion(new THREE.Quaternion()).invert();
    const dims = key => {
      const s = this.bones[key];
      const hip = s.thigh.getWorldPosition(new THREE.Vector3()), knee = s.calf.getWorldPosition(new THREE.Vector3()), ankle = s.foot.getWorldPosition(new THREE.Vector3());
      return { thighLen: hip.distanceTo(knee), calfLen: knee.distanceTo(ankle), ankleY: ankle.y, footRel: rootInv.clone().multiply(s.foot.getWorldQuaternion(new THREE.Quaternion())) };
    };
    this.dims = { L: dims('L'), R: dims('R') };

    // side: -1 = 왼발(L), +1 = 오른발(R)
    this.legs = [['L', -1], ['R', 1]].map(([key, side]) => ({
      key, side, plant: new THREE.Vector3(), from: new THREE.Vector3(), to: new THREE.Vector3(), pos: new THREE.Vector3(),
      swing: 0, swingDur: 0.4, lift: 0.1, onLand: null, planted: true, yaw: 0, pitch: 0,
    }));
    this.initialized = false;
  }

  reset(player) {
    for (const leg of this.legs) {
      this.neutral(player, leg.side, _v);
      leg.plant.copy(_v); leg.to.copy(_v); leg.pos.copy(_v); leg.planted = true; leg.swing = 0; leg.yaw = player.yaw;
    }
    this.initialized = true;
  }

  // 서 있을 때 발목 자리: 머리(카메라) 거의 바로 밑, 좌우로 조금씩
  neutral(player, side, out) {
    const rx = Math.cos(player.yaw), rz = -Math.sin(player.yaw), fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
    const ahead = -HEAD_BACK + 0.15; // 발은 엉덩이보다 살짝 앞
    return out.set(player.x + rx * STANCE_W * side + fx * ahead, player.groundY ?? 0, player.z + rz * STANCE_W * side + fz * ahead);
  }

  step(leg, target, duration, lift, onLand) {
    leg.from.copy(leg.pos);
    leg.to.copy(target);
    leg.swing = 0.0001; leg.swingDur = duration; leg.lift = lift; leg.onLand = onLand; leg.planted = false;
  }

  // 발이 몸을 따라오게: 가야 할 자리에서 가장 많이 벗어난 발을 옮김 (옆걸음 · 뒷걸음도 같은 방식)
  desired(player, leg, vel, duration, out) {
    this.neutral(player, leg.side, out);
    let ox = vel.x * duration * 0.8, oz = vel.z * duration * 0.8;
    const rx = Math.cos(player.yaw), rz = -Math.sin(player.yaw);
    const lat = ox * rx + oz * rz, clamped = THREE.MathUtils.clamp(lat, -0.12, 0.12);
    ox += (clamped - lat) * rx; oz += (clamped - lat) * rz;
    return out.set(out.x + ox, out.y, out.z + oz);
  }

  autoStep(player, vel) {
    if (this.legs.some(l => !l.planted)) return;
    const speed = Math.hypot(vel.x, vel.z), moving = speed > 0.05;
    const rx = Math.cos(player.yaw), rz = -Math.sin(player.yaw);
    // 옆으로 움직이는 비율이 클수록 짧고 빠른 걸음
    const sideways = moving ? Math.abs(vel.x * rx + vel.z * rz) / speed : 0;
    const duration = THREE.MathUtils.lerp(THREE.MathUtils.clamp(0.6 / Math.max(speed, 0.5), 0.26, 0.48), 0.2, sideways);
    const v = moving ? vel : { x: 0, z: 0 };
    let best = null, bestScore = 0;
    for (const leg of this.legs) {
      const want = this.desired(player, leg, v, duration, _v);
      const dx = leg.plant.x - want.x, dz = leg.plant.z - want.z;
      const lateral = Math.abs(dx * rx + dz * rz), along = Math.hypot(dx, dz);
      // 옆으로 벗어난 거리는 2배로 쳐서, 옆걸음 때 발을 자주 옮김
      const score = Math.max(along, lateral * 2);
      if (score > bestScore) { bestScore = score; best = leg; }
    }
    if (best && bestScore > (moving ? 0.24 : 0.14)) {
      this.step(best, this.desired(player, best, v, duration, new THREE.Vector3()), moving ? duration : 0.3, moving ? 0.09 + speed * 0.025 : 0.05, this.onLand);
    }
  }

  // 꾹 밟기: 가까운 발이 그 지점으로 (다리가 닿는 곳까지만)
  stomp(player, point, onLand) {
    const reach = 0.7;
    const base = this.neutral(player, 0, new THREE.Vector3());
    _v.set(point.x - base.x, 0, point.z - base.z);
    if (_v.length() > reach) _v.setLength(reach);
    const target = new THREE.Vector3(base.x + _v.x, player.groundY ?? 0, base.z + _v.z);
    const leg = this.legs.filter(l => l.planted).sort((a, b) => a.pos.distanceTo(target) - b.pos.distanceTo(target))[0];
    if (!leg) return null;
    this.step(leg, target, 0.24, 0.2, onLand);
    return target;
  }

  update(dt, player, vel = { x: 0, z: 0 }) {
    if (!this.initialized) this.reset(player);
    this.autoStep(player, vel);
    // 몸 위치: 머리 중심이 눈보다 HEAD_BACK 만큼 뒤
    const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
    this.root.position.set(player.x - fx * HEAD_BACK, (player.groundY ?? 0) + (player.bobY || 0) * 0.8, player.z - fz * HEAD_BACK);
    this.root.rotation.set(0, player.yaw, 0);

    for (const leg of this.legs) {
      if (!leg.planted) {
        leg.swing = Math.min(1, leg.swing + dt / leg.swingDur);
        const t = leg.swing, e = t * t * (3 - 2 * t);
        leg.pos.lerpVectors(leg.from, leg.to, e);
        leg.pos.y = THREE.MathUtils.lerp(leg.from.y, leg.to.y, e) + Math.sin(Math.PI * t) * leg.lift;
        leg.pitch = Math.sin(Math.PI * t) * 0.35 - (t > 0.8 ? (1 - t) * 0.5 : 0);
        if (t >= 1) {
          leg.planted = true; leg.plant.copy(leg.to); leg.pos.copy(leg.to); leg.pitch = 0; leg.yaw = player.yaw;
          const cb = leg.onLand; leg.onLand = null;
          if (cb) cb(leg.to.clone(), leg.side);
        }
      } else {
        leg.yaw += (player.yaw - leg.yaw) * Math.min(1, dt * 2.5);
        leg.pitch *= 0.8;
      }
    }

    // 뼈 자세: 기본 자세로 되돌린 뒤 팔 내리고 다리 IK
    for (const [b, q] of this.rest) b.quaternion.copy(q);
    this.root.updateMatrixWorld(true);
    this.armsDown(player);
    for (const leg of this.legs) this.solveLeg(leg, player);
  }

  // 팔: T자 자세 → 몸 옆으로 내림 (걸을 때 살짝 흔들림)
  armsDown(player) {
    const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw), rx = Math.cos(player.yaw), rz = -Math.sin(player.yaw);
    const swing = Math.sin(player.phase || 0) * 0.18;
    for (const [key, side] of [['L', -1], ['R', 1]]) {
      const s = this.bones[key];
      const sw = swing * side;
      aim(s.upper, s.fore, _w.set(rx * side * 0.16 + fx * sw, -1, rz * side * 0.16 + fz * sw).normalize());
      s.upper.updateMatrixWorld(true);
      aim(s.fore, s.hand, _w.set(rx * side * 0.08 + fx * (0.25 + sw), -1, rz * side * 0.08 + fz * (0.25 + sw)).normalize());
      s.fore.updateMatrixWorld(true);
    }
  }

  solveLeg(leg, player) {
    const s = this.bones[leg.key], d = this.dims[leg.key];
    const hip = s.thigh.getWorldPosition(new THREE.Vector3());
    const ankle = leg.pos.clone(); ankle.y += d.ankleY;
    const L1 = d.thighLen, L2 = d.calfLen;
    const toAnkle = ankle.clone().sub(hip);
    let dist = toAnkle.length();
    // 다리 길이를 넘으면 발목을 엉덩이 쪽으로 끌어옴 (다리가 늘어나지 않게)
    if (dist > L1 + L2 - 0.002) { dist = L1 + L2 - 0.002; toAnkle.setLength(dist); ankle.copy(hip).add(toAnkle); }
    const dir = toAnkle.clone().normalize();
    const a = (L1 * L1 - L2 * L2 + dist * dist) / (2 * dist);
    const h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
    // 무릎은 앞쪽으로 굽힘
    const fwd = new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
    const bend = fwd.clone().addScaledVector(dir, -dir.dot(fwd)).normalize();
    const knee = hip.clone().addScaledVector(dir, a).addScaledVector(bend, h);
    aim(s.thigh, s.calf, knee.clone().sub(hip).normalize());
    s.thigh.updateMatrixWorld(true);
    aim(s.calf, s.foot, ankle.clone().sub(knee).normalize());
    s.calf.updateMatrixWorld(true);
    // 발: 바닥과 평평하게(걸을 때 발끝을 들었다 내림), 방향은 발의 yaw
    _q.setFromAxisAngle(_w.set(0, 1, 0), leg.yaw);
    _q2.setFromAxisAngle(_w.set(1, 0, 0), leg.pitch);
    setWorldQuaternion(s.foot, _q.multiply(_q2).multiply(d.footRel));
    s.foot.updateMatrixWorld(true);
  }
}

// 뼈가 자식 뼈 쪽을 가리키는 방향을 dirWorld 로 돌림 (비틀림은 최소)
function aim(bone, child, dirWorld) {
  const from = child.getWorldPosition(new THREE.Vector3()).sub(bone.getWorldPosition(new THREE.Vector3())).normalize();
  const delta = new THREE.Quaternion().setFromUnitVectors(from, dirWorld);
  setWorldQuaternion(bone, delta.multiply(bone.getWorldQuaternion(new THREE.Quaternion())));
}
function setWorldQuaternion(bone, worldQ) {
  const parentQ = bone.parent.getWorldQuaternion(new THREE.Quaternion());
  bone.quaternion.copy(parentQ.invert().multiply(worldQ));
}
