import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { CONFIG, clamp } from '../core/config.js';

const PORTAL_R = 1.7;
const Z = new THREE.Vector3(0, 0, 1);
const FLIP = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);

const portalFS = `uniform vec3 uColor; uniform float uTime; uniform float uLinked; varying vec2 vUv;
void main(){ vec2 p = vUv*2.0-1.0; float r = length(p); if(r>1.0) discard;
 float a = atan(p.y,p.x); float sw = sin(a*5.0 + r*12.0 - uTime*4.0)*0.5+0.5;
 float edge = smoothstep(0.75,1.0,r);
 vec3 c = mix(uColor*0.25, uColor, sw*0.6+edge);
 float alpha = mix(0.35, 0.92, uLinked) * (0.6 + edge*0.4);
 gl_FragColor = vec4(c*(1.0+edge*2.0), alpha); }`;

// 空間操控：成對傳送門（物體與玩家都能穿越，速度會跟著轉向）、
// 移動／旋轉空間區域（區域內的物體、結構與操控區域一起被搬移）。
export class SpaceSystem {
  constructor(game) {
    this.game = game;
    this.pairs = [];
    this.activePair = null;
    this.region = null; // 預覽中的區域變換
    this.time = 0;
    this.pairColors = [
      [0x3ee8ff, 0xff9d3d],
      [0x7dff7a, 0xff5dc8],
      [0xfff35d, 0x9d7bff],
    ];
  }

  newPair() {
    if (this.pairs.length >= CONFIG.limits.portalPairs) {
      this.game.bus.emit('toast', { text: `傳送門最多 ${CONFIG.limits.portalPairs} 組，已覆寫最舊的一組`, kind: 'warn' });
      this.removePair(this.pairs[0]);
    }
    const used = new Set(this.pairs.map((p) => p.colorIndex));
    let ci = 0;
    while (used.has(ci)) ci++;
    const pair = { id: Date.now() + Math.random(), colorIndex: ci, a: null, b: null };
    this.pairs.push(pair);
    this.activePair = pair;
    this.game.bus.emit('portals:changed');
    return pair;
  }

  removePair(pair) {
    for (const k of ['a', 'b']) if (pair[k]) this.destroyPortal(pair[k]);
    this.pairs = this.pairs.filter((p) => p !== pair);
    if (this.activePair === pair) this.activePair = this.pairs[this.pairs.length - 1] || null;
    this.game.bus.emit('portals:changed');
  }

  destroyPortal(p) {
    this.game.scene.remove(p.group);
    p.group.traverse((o) => {
      if (o.material) o.material.dispose();
    });
  }

  placePortal(which, point, normal) {
    if (!this.activePair) this.newPair();
    const pair = this.activePair;
    const other = pair[which === 'a' ? 'b' : 'a'];
    if (other && other.pos.distanceTo(point) < PORTAL_R * 2.2) {
      this.game.bus.emit('toast', { text: '兩個傳送門太靠近了', kind: 'warn' });
      return null;
    }
    const n = normal.clone().normalize();
    point = point.clone();
    if (Math.abs(n.y) < 0.7) {
      // 牆面上的傳送門：抬高到底緣不會埋進地面
      const t = this.game.terrain;
      const ground = t.heightAt(point.x + n.x * 1.2, point.z + n.z * 1.2);
      point.y = Math.max(point.y, ground + PORTAL_R + 0.15);
    }
    if (pair[which]) this.destroyPortal(pair[which]);
    // 建立穩定的框架：讓傳送門的「上方」盡量對齊世界上方
    const upHint = Math.abs(n.y) > 0.9 ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(0, 1, 0);
    const xAxis = new THREE.Vector3().crossVectors(upHint, n).normalize();
    const yAxis = new THREE.Vector3().crossVectors(n, xAxis).normalize();
    const quat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAxis, yAxis, n));
    const color = this.pairColors[pair.colorIndex][which === 'a' ? 0 : 1];
    const group = new THREE.Group();
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(PORTAL_R, 48),
      new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Color(color) }, uTime: { value: 0 }, uLinked: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
        fragmentShader: portalFS,
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const ring = new THREE.Mesh(new THREE.TorusGeometry(PORTAL_R, 0.09, 8, 48), new THREE.MeshBasicMaterial({ color }));
    group.add(disc, ring);
    group.position.copy(point).addScaledVector(n, 0.06);
    group.quaternion.copy(quat);
    this.game.scene.add(group);
    const portal = { pos: group.position.clone(), normal: n, quat, group, disc, color, which, pair };
    pair[which] = portal;
    this.game.effects.ring(portal.pos, n, color, 3, 0.6);
    this.game.effects.burst(portal.pos, color, 40, 5);
    this.game.bus.emit('sfx', 'portal');
    this.game.bus.emit('portals:changed');
    this.game.stats.manipulations++;
    return portal;
  }

  /** 物理子步驟中檢查穿越。 */
  checkPortals() {
    const linked = this.pairs.filter((p) => p.a && p.b);
    if (!linked.length) return;
    const now = this.time;
    const player = this.game.player;
    for (const pair of linked) {
      for (const [P, Q] of [
        [pair.a, pair.b],
        [pair.b, pair.a],
      ]) {
        // 玩家
        if (now - (player.portalTime || -9) > 0.6) {
          if (this.crossing(P, player.body, CONFIG.player.radius)) {
            const R = this.transfer(P, Q, player.body, CONFIG.player.radius);
            player.portalTime = now;
            player.facing.applyQuaternion(R);
            this.game.camRig.rotateFrame(R);
            this.game.bus.emit('sfx', 'teleport');
          }
        }
        // 物體
        for (const e of this.game.objects.entities) {
          if (!e.isDynamic || this.game.objects.isStopped(e) || e.held) continue;
          if (now - (e.portalTime || -9) < 0.6) continue;
          const r = e.radius;
          if (r > PORTAL_R * 1.2) continue;
          if (this.crossing(P, e.body, r * 0.6)) {
            this.transfer(P, Q, e.body, r * 0.6);
            e.portalTime = now;
            this.game.bus.emit('sfx', 'teleport');
          }
        }
      }
    }
  }

  crossing(P, body, r) {
    const rel = new THREE.Vector3(body.position.x - P.pos.x, body.position.y - P.pos.y, body.position.z - P.pos.z);
    const d = rel.dot(P.normal);
    if (d > r + 0.35 || d < -1.2) return false;
    const lateral = rel.addScaledVector(P.normal, -d).length();
    if (lateral > PORTAL_R * 0.95) return false;
    const vn = body.velocity.x * P.normal.x + body.velocity.y * P.normal.y + body.velocity.z * P.normal.z;
    return vn < -0.2;
  }

  transfer(P, Q, body, r) {
    const R = Q.quat.clone().multiply(FLIP).multiply(P.quat.clone().invert());
    const rel = new THREE.Vector3(body.position.x - P.pos.x, body.position.y - P.pos.y, body.position.z - P.pos.z);
    rel.addScaledVector(P.normal, -rel.dot(P.normal)).applyQuaternion(R);
    const out = Q.pos.clone().add(rel).addScaledVector(Q.normal, r + 0.45);
    const ground = this.game.terrain.heightAt(out.x, out.z);
    if (out.y < ground + r + 0.1) out.y = ground + r + 0.1; // 出口不會陷入地形
    const v = new THREE.Vector3(body.velocity.x, body.velocity.y, body.velocity.z).applyQuaternion(R);
    const vn = v.dot(Q.normal);
    if (vn < 3) v.addScaledVector(Q.normal, 3 - vn);
    body.position.set(out.x, out.y, out.z);
    body.velocity.set(v.x, v.y, v.z);
    const bq = new THREE.Quaternion(body.quaternion.x, body.quaternion.y, body.quaternion.z, body.quaternion.w).premultiply(R);
    if (!body.fixedRotation) body.quaternion.set(bq.x, bq.y, bq.z, bq.w);
    body.aabbNeedsUpdate = true;
    this.game.effects.burst(P.pos, P.color, 18, 3);
    this.game.effects.burst(Q.pos, Q.color, 18, 3);
    return R;
  }

  // ---------- 區域變換 ----------
  selectRegion(center, radius) {
    this.clearRegion();
    const r = clamp(radius, 1, 14);
    const targets = this.game.objects.entities.filter((e) => !e.flags.anchored && e.mesh.position.distanceTo(center) <= r);
    const zones = this.game.zones.zones.filter((z) => z.owner === 'player' && z.center.distanceTo(center) <= r);
    const src = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 16), new THREE.MeshBasicMaterial({ color: 0x3ee8ff, wireframe: true, transparent: true, opacity: 0.25 }));
    src.position.copy(center);
    const dst = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 16), new THREE.MeshBasicMaterial({ color: 0xff9d3d, wireframe: true, transparent: true, opacity: 0.35 }));
    dst.position.copy(center);
    const ghostMat = new THREE.MeshBasicMaterial({ color: 0xff9d3d, wireframe: true, transparent: true, opacity: 0.6 });
    // 預覽用的線框分身（手動建立，避免複製帶有循環參照的 userData）
    const ghosts = targets.map((e) => {
      const g = new THREE.Group();
      e.mesh.updateMatrixWorld(true);
      const inv = e.mesh.matrixWorld.clone().invert();
      e.mesh.traverse((o) => {
        if (!o.isMesh || o.material?.blending === THREE.AdditiveBlending) return;
        const m = new THREE.Mesh(o.geometry, ghostMat);
        m.applyMatrix4(inv.clone().multiply(o.matrixWorld));
        g.add(m);
      });
      g.scale.copy(e.mesh.scale);
      this.game.scene.add(g);
      return g;
    });
    this.game.scene.add(src, dst);
    this.region = { center: center.clone(), radius: r, offset: new THREE.Vector3(), angle: 0, axis: 'y', targets, zones, src, dst, ghosts, ghostMat };
    this.updateRegionPreview();
    this.game.bus.emit('region:changed');
    return this.region;
  }

  regionRotation() {
    const reg = this.region;
    const axis = reg.axis === 'x' ? new THREE.Vector3(1, 0, 0) : reg.axis === 'z' ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
    return new THREE.Quaternion().setFromAxisAngle(axis, THREE.MathUtils.degToRad(reg.angle));
  }

  transformPoint(p, R) {
    const reg = this.region;
    return p.clone().sub(reg.center).applyQuaternion(R).add(reg.center).add(reg.offset);
  }

  updateRegionPreview() {
    const reg = this.region;
    if (!reg) return;
    const R = this.regionRotation();
    reg.dst.position.copy(reg.center).add(reg.offset);
    reg.targets.forEach((e, i) => {
      const g = reg.ghosts[i];
      g.position.copy(this.transformPoint(e.mesh.position, R));
      g.quaternion.copy(e.mesh.quaternion).premultiply(R);
    });
  }

  confirmRegion() {
    const reg = this.region;
    if (!reg) return 0;
    const R = this.regionRotation();
    const cq = new CANNON.Quaternion();
    for (const e of reg.targets) {
      if (e.removed) continue;
      const np = this.transformPoint(new THREE.Vector3().copy(e.body.position), R);
      const q = new THREE.Quaternion(e.body.quaternion.x, e.body.quaternion.y, e.body.quaternion.z, e.body.quaternion.w).premultiply(R);
      e.body.position.set(np.x, np.y, np.z);
      cq.set(q.x, q.y, q.z, q.w);
      e.body.quaternion.copy(cq);
      const v = new THREE.Vector3(e.body.velocity.x, e.body.velocity.y, e.body.velocity.z).applyQuaternion(R);
      e.body.velocity.set(v.x, v.y, v.z);
      e.body.aabbNeedsUpdate = true;
      if (e.userData.anchor) e.userData.anchor.copy(np);
      this.game.effects.burst(np, 0xff9d3d, 10, 2);
    }
    for (const z of reg.zones) this.game.zones.moveZone(z, this.transformPoint(z.center, R));
    const n = reg.targets.length;
    this.game.effects.ring(reg.dst.position, new THREE.Vector3(0, 1, 0), 0xff9d3d, reg.radius * 1.5, 0.8);
    this.game.bus.emit('sfx', 'portal');
    this.game.stats.manipulations++;
    this.clearRegion();
    return n;
  }

  clearRegion() {
    const reg = this.region;
    if (!reg) return;
    this.game.scene.remove(reg.src, reg.dst, ...reg.ghosts);
    reg.src.geometry.dispose();
    reg.dst.geometry.dispose();
    reg.ghostMat.dispose();
    this.region = null;
    this.game.bus.emit('region:changed');
  }

  update(dt) {
    this.time += dt;
    for (const pair of this.pairs) {
      for (const k of ['a', 'b']) {
        const p = pair[k];
        if (!p) continue;
        p.disc.material.uniforms.uTime.value = this.time;
        p.disc.material.uniforms.uLinked.value = pair.a && pair.b ? 1 : 0;
      }
    }
  }

  reset() {
    for (const p of [...this.pairs]) this.removePair(p);
    this.clearRegion();
  }
}
