import * as THREE from 'three';
import { CONFIG } from '../core/config.js';

export const ZONE_TYPES = {
  gravity: { name: '重力區域', color: 0x3d8bff },
  zerog: { name: '無重力區域', color: 0x7cf2ff },
  time: { name: '時間區域', color: 0xffc93d },
  grow: { name: '變形區域', color: 0x3ddc84 },
};

const zoneVS = `varying vec3 vN; varying vec3 vV; varying vec3 vP;
void main(){ vec4 wp = modelMatrix*vec4(position,1.0); vP = position; vN = normalize(mat3(modelMatrix)*normal); vV = normalize(cameraPosition - wp.xyz); gl_Position = projectionMatrix*viewMatrix*wp; }`;
const zoneFS = `uniform vec3 uColor; uniform float uTime; varying vec3 vN; varying vec3 vV; varying vec3 vP;
void main(){ float f = pow(1.0 - abs(dot(vN, vV)), 2.5);
 float bands = 0.5 + 0.5*sin(vP.y*3.0 - uTime*2.0);
 float a = f*0.55 + bands*0.05;
 gl_FragColor = vec4(uColor*(0.6+f*1.4), a); }`;

let zoneCounter = 0;

// 區域：空間中的球形體積，覆寫區域內的重力或時間流速。
// 物理系統每一步都會查詢區域，所以多個區域可以同時存在且各自運作。
export class ZoneManager {
  constructor(scene, bus) {
    this.scene = scene;
    this.bus = bus;
    this.zones = [];
    this.time = 0;
  }

  create({ type, center, radius = 6, gravity = null, timeScale = 1, scaleMul = 1.8, owner = 'player', name = null }) {
    const playerZones = this.zones.filter((z) => z.owner === 'player');
    if (owner === 'player' && playerZones.length >= CONFIG.limits.zones) {
      this.bus.emit('toast', { text: `區域數量已達上限（${CONFIG.limits.zones}），請先刪除舊區域`, kind: 'warn' });
      return null;
    }
    zoneCounter++;
    const def = ZONE_TYPES[type];
    const mat = new THREE.ShaderMaterial({
      vertexShader: zoneVS,
      fragmentShader: zoneFS,
      uniforms: { uColor: { value: new THREE.Color(def.color) }, uTime: { value: 0 } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), mat);
    mesh.scale.setScalar(radius);
    mesh.position.copy(center);
    mesh.renderOrder = 5;
    this.scene.add(mesh);
    // 重力方向指示箭頭
    let arrow = null;
    if (type === 'gravity' && gravity && gravity.lengthSq() > 0.01) {
      arrow = new THREE.ArrowHelper(gravity.clone().normalize(), center, Math.min(radius, 4), def.color, 1, 0.6);
      this.scene.add(arrow);
    }
    const zone = {
      id: zoneCounter,
      name: name || `${def.name} #${zoneCounter}`,
      type,
      center: center.clone(),
      radius,
      gravity: gravity ? gravity.clone() : new THREE.Vector3(),
      timeScale,
      scaleMul,
      owner,
      mesh,
      arrow,
    };
    this.zones.push(zone);
    this.bus.emit('zones:changed');
    return zone;
  }

  remove(zone) {
    const i = this.zones.indexOf(zone);
    if (i < 0) return;
    this.zones.splice(i, 1);
    this.scene.remove(zone.mesh);
    zone.mesh.geometry.dispose();
    zone.mesh.material.dispose();
    if (zone.arrow) this.scene.remove(zone.arrow);
    this.bus.emit('zones:changed');
  }

  clearPlayerZones() {
    for (const z of [...this.zones]) if (z.owner === 'player') this.remove(z);
  }

  contains(zone, pos) {
    return pos.distanceToSquared(zone.center) < zone.radius * zone.radius;
  }

  zonesAt(pos) {
    return this.zones.filter((z) => this.contains(z, pos));
  }

  applyGravity(pos, out) {
    // 後建立的區域優先（覆寫先前區域）
    for (const z of this.zones) {
      if (!this.contains(z, pos)) continue;
      if (z.type === 'gravity') out.copy(z.gravity);
      else if (z.type === 'zerog') out.set(0, 0, 0);
    }
    return out;
  }

  timeAt(pos) {
    let t = 1;
    for (const z of this.zones) if (z.type === 'time' && this.contains(z, pos)) t *= z.timeScale;
    return t;
  }

  scaleAt(pos) {
    let s = 1;
    for (const z of this.zones) if (z.type === 'grow' && this.contains(z, pos)) s *= z.scaleMul;
    return s;
  }

  moveZone(zone, center) {
    zone.center.copy(center);
    zone.mesh.position.copy(center);
    if (zone.arrow) zone.arrow.position.copy(center);
  }

  update(dt) {
    this.time += dt;
    for (const z of this.zones) z.mesh.material.uniforms.uTime.value = this.time;
  }
}
