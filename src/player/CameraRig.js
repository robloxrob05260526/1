import * as THREE from 'three';
import { clamp } from '../core/config.js';

const Y = new THREE.Vector3(0, 1, 0);
const X = new THREE.Vector3(1, 0, 0);

// 第三人稱鏡頭：鏡頭的「上方」跟隨玩家所受重力，
// 重力轉向時以平行移動方式旋轉參考框架，避免畫面突然翻轉。
export class CameraRig {
  constructor(camera, physics) {
    this.camera = camera;
    this.physics = physics;
    this.frame = new THREE.Quaternion();
    this.up = new THREE.Vector3(0, 1, 0);
    this.yaw = 0;
    this.pitch = -0.25;
    this.distance = 7;
    this.targetDistance = 7;
    this.forward = new THREE.Vector3(0, 0, -1);
    this.right = new THREE.Vector3(1, 0, 0);
    this.lookDir = new THREE.Vector3(0, 0, -1);
    this.camUp = new THREE.Vector3(0, 1, 0);
    this.pivot = new THREE.Vector3();
    this.shake = 0;
    this.ray = new THREE.Raycaster();
    this.colliders = null; // 由遊戲提供：地形與固定結構
  }

  addLook(dx, dy) {
    this.yaw -= dx;
    this.pitch = clamp(this.pitch - dy, -1.45, 1.25);
  }

  zoom(delta) {
    this.targetDistance = clamp(this.targetDistance + delta, 2.5, 16);
  }

  /** 傳送門等造成朝向改變時，旋轉整個框架。 */
  rotateFrame(q) {
    this.frame.premultiply(q);
  }

  update(dt, player) {
    // 平行移動：把舊的 up 轉到新的 up
    const desiredUp = player.up;
    const curUp = Y.clone().applyQuaternion(this.frame);
    const align = new THREE.Quaternion().setFromUnitVectors(curUp, desiredUp);
    const step = new THREE.Quaternion().slerp(align, clamp(dt * 6, 0, 1));
    this.frame.premultiply(step).normalize();
    this.up.copy(Y).applyQuaternion(this.frame);

    const yawQ = new THREE.Quaternion().setFromAxisAngle(Y, this.yaw);
    const pitchQ = new THREE.Quaternion().setFromAxisAngle(X, this.pitch);
    const base = this.frame.clone().multiply(yawQ);
    const orient = base.clone().multiply(pitchQ);
    this.forward.set(0, 0, -1).applyQuaternion(base);
    this.right.set(1, 0, 0).applyQuaternion(base);
    this.lookDir.set(0, 0, -1).applyQuaternion(orient);
    this.camUp.set(0, 1, 0).applyQuaternion(orient);

    const p = player.position;
    this.pivot.set(p.x, p.y, p.z).addScaledVector(this.up, 1.2).addScaledVector(this.right, 0.6);
    this.distance += (this.targetDistance - this.distance) * clamp(dt * 8, 0, 1);
    const back = new THREE.Vector3(0, 0, 1).applyQuaternion(orient);
    // 鏡頭碰撞，避免穿牆
    let dist = this.distance;
    if (this.colliders) {
      this.ray.set(this.pivot, back);
      this.ray.far = this.distance + 0.4;
      const hit = this.ray.intersectObjects(this.colliders(), false)[0];
      if (hit) dist = Math.max(0.8, hit.distance - 0.4);
    }
    const camPos = this.pivot.clone().addScaledVector(back, dist);
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 2);
      camPos.x += (Math.random() - 0.5) * this.shake;
      camPos.y += (Math.random() - 0.5) * this.shake;
      camPos.z += (Math.random() - 0.5) * this.shake;
    }
    this.camera.position.copy(camPos);
    this.camera.quaternion.copy(orient);
    this.camera.up.copy(this.camUp);
  }
}
