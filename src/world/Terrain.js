import * as THREE from 'three';
import { ASSETS } from '../core/Assets.js';
import * as CANNON from 'cannon-es';
import { CONFIG, clamp } from '../core/config.js';
import { MeshBVH, acceleratedRaycast } from 'three-mesh-bvh';

// 可即時修改的高度場地形：視覺網格與物理高度場共用同一份資料，
// 所以抬升／降低／挖坑後，角色與物體真的會站在新的地形上。
export class Terrain {
  constructor(scene, physics, heightFn) {
    const { samples, elementSize } = CONFIG.terrain;
    this.n = samples;
    this.es = elementSize;
    this.half = ((samples - 1) * elementSize) / 2;
    this.heights = new Float32Array(samples * samples);
    for (let i = 0; i < samples; i++) {
      for (let j = 0; j < samples; j++) {
        const { x, z } = this.toWorld(i, j);
        this.heights[i * samples + j] = heightFn(x, z);
      }
    }
    this.original = this.heights.slice();
    this.dirty = false;

    // ---- 物理 ----
    this.data = [];
    for (let i = 0; i < samples; i++) {
      const row = [];
      for (let j = 0; j < samples; j++) row.push(this.heights[i * samples + j]);
      this.data.push(row);
    }
    this.shape = new CANNON.Heightfield(this.data, {
      elementSize,
      minValue: CONFIG.terrain.minHeight - 5,
      maxValue: CONFIG.terrain.maxHeight + 5,
    });
    this.body = new CANNON.Body({ mass: 0, material: physics.terrainMaterial });
    this.body.addShape(this.shape);
    this.body.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    this.body.position.set(-this.half, 0, this.half);
    this.body.userData = { terrain: true };
    physics.world.addBody(this.body);

    // ---- 視覺 ----
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(samples * samples * 3);
    const col = new Float32Array(samples * samples * 3);
    for (let i = 0; i < samples; i++) {
      for (let j = 0; j < samples; j++) {
        const k = i * samples + j;
        const { x, z } = this.toWorld(i, j);
        pos[k * 3] = x;
        pos[k * 3 + 1] = this.heights[k];
        pos[k * 3 + 2] = z;
      }
    }
    const idx = [];
    for (let i = 0; i < samples - 1; i++) {
      for (let j = 0; j < samples - 1; j++) {
        const a = i * samples + j;
        const b = (i + 1) * samples + j;
        const c = i * samples + j + 1;
        const d = (i + 1) * samples + j + 1;
        idx.push(a, b, c, b, d, c);
      }
    }
    geo.setIndex(idx);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    // 世界座標 UV：讓岩地貼圖在整片地形上密度一致
    const uv = new Float32Array(samples * samples * 2);
    for (let k = 0; k < samples * samples; k++) {
      uv[k * 2] = pos[k * 3] / 9;
      uv[k * 2 + 1] = pos[k * 3 + 2] / 9;
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    this.geo = geo;
    // 地表貼圖：Babylon.js Assets「rockyGround」（CC BY 4.0）
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.95,
      metalness: 0.0,
      map: ASSETS.textures.ground || null,
      normalMap: ASSETS.textures.groundN || null,
      normalScale: new THREE.Vector2(1.2, 1.2),
    });
    mat.onBeforeCompile = (shader) => {
      // 在地形上疊加淡淡的「模擬網格」線，強化「現實是程式」的世界觀
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed,1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          vec2 g = abs(fract(vWPos.xz / 6.0 - 0.5) - 0.5) / fwidth(vWPos.xz / 6.0);
          float line = 1.0 - min(min(g.x, g.y), 1.0);
          float fade = smoothstep(140.0, 20.0, length(vWPos.xz));
          totalEmissiveRadiance += vec3(0.15, 0.55, 0.9) * line * 0.08 * fade;`
        );
    };
    this.mesh = new THREE.Mesh(geo, mat);
    // 鏡頭碰撞與準星每幀都要對地形做射線檢測：用 BVH 加速（否則要逐一檢查一萬多個三角形）
    this.mesh.raycast = acceleratedRaycast;
    this.mesh.receiveShadow = true;
    this.mesh.name = 'terrain';
    this.mesh.userData.terrain = true;
    scene.add(this.mesh);
    this.refreshVisual(true);
  }

  toWorld(i, j) {
    return { x: i * this.es - this.half, z: this.half - j * this.es };
  }

  heightAt(x, z) {
    const fi = (x + this.half) / this.es;
    const fj = (this.half - z) / this.es;
    const i = clamp(Math.floor(fi), 0, this.n - 2);
    const j = clamp(Math.floor(fj), 0, this.n - 2);
    const tx = clamp(fi - i, 0, 1);
    const tz = clamp(fj - j, 0, 1);
    const h = (a, b) => this.heights[a * this.n + b];
    // 與物理三角化一致
    if (tx + tz <= 1) return h(i, j) + (h(i + 1, j) - h(i, j)) * tx + (h(i, j + 1) - h(i, j)) * tz;
    return h(i + 1, j + 1) + (h(i, j + 1) - h(i + 1, j + 1)) * (1 - tx) + (h(i + 1, j) - h(i + 1, j + 1)) * (1 - tz);
  }

  inBounds(x, z) {
    return Math.abs(x) < this.half - 1 && Math.abs(z) < this.half - 1;
  }

  /**
   * 修改半徑內的頂點。fn(currentHeight, falloff, originalHeight, x, z) => newHeight
   * 回傳是否有改變。
   */
  modify(cx, cz, radius, fn) {
    const { minHeight, maxHeight } = CONFIG.terrain;
    const i0 = clamp(Math.floor((cx - radius + this.half) / this.es), 0, this.n - 1);
    const i1 = clamp(Math.ceil((cx + radius + this.half) / this.es), 0, this.n - 1);
    const j0 = clamp(Math.floor((this.half - (cz + radius)) / this.es), 0, this.n - 1);
    const j1 = clamp(Math.ceil((this.half - (cz - radius)) / this.es), 0, this.n - 1);
    let changed = false;
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        // 邊界保持封閉，避免玩家把世界邊緣挖穿
        if (i === 0 || j === 0 || i === this.n - 1 || j === this.n - 1) continue;
        const { x, z } = this.toWorld(i, j);
        const d = Math.hypot(x - cx, z - cz);
        if (d > radius) continue;
        const t = 1 - d / radius;
        const falloff = t * t * (3 - 2 * t);
        const k = i * this.n + j;
        const nv = clamp(fn(this.heights[k], falloff, this.original[k], x, z), minHeight, maxHeight);
        if (Math.abs(nv - this.heights[k]) > 1e-4) {
          this.heights[k] = nv;
          this.data[i][j] = nv;
          changed = true;
        }
      }
    }
    if (changed) {
      this.shape.update();
      this.dirty = true;
      // 喚醒附近物體，讓它們對新地形做出反應
      for (const b of this.body.world?.bodies || []) {
        if (b.type === CANNON.Body.DYNAMIC && Math.hypot(b.position.x - cx, b.position.z - cz) < radius + 4) b.wakeUp();
      }
      this.onModified?.(cx, cz, radius);
    }
    return changed;
  }

  refreshVisual(force = false) {
    if (!this.dirty && !force) return;
    this.dirty = false;
    const pos = this.geo.attributes.position.array;
    const col = this.geo.attributes.color.array;
    const c = new THREE.Color();
    const tex = !!ASSETS.textures.ground;
    const low = new THREE.Color(tex ? 0x5a5368 : 0x231f3d);
    const mid = new THREE.Color(tex ? 0x8a8798 : 0x3d4a66);
    const high = new THREE.Color(tex ? 0xd4d6e2 : 0x9aa3c2);
    const scar = new THREE.Color(tex ? 0xa070ff : 0x7a3fd0);
    for (let k = 0; k < this.heights.length; k++) {
      const h = this.heights[k];
      pos[k * 3 + 1] = h;
      const t = clamp((h + 10) / 40, 0, 1);
      c.copy(low).lerp(mid, clamp(t * 2, 0, 1)).lerp(high, clamp(t * 2 - 1, 0, 1));
      const diff = Math.abs(h - this.original[k]);
      if (diff > 0.2) c.lerp(scar, clamp(diff / 8, 0, 0.55)); // 被改造過的地形帶有紫色「改寫痕跡」
      if (h < -20) c.multiplyScalar(0.5);
      col[k * 3] = c.r;
      col[k * 3 + 1] = c.g;
      col[k * 3 + 2] = c.b;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
    this.geo.computeVertexNormals();
    this.geo.computeBoundingSphere();
    this.geo.computeBoundingBox();
    if (this.geo.boundsTree) this.geo.boundsTree.refit();
    else this.geo.boundsTree = new MeshBVH(this.geo);
  }

  restoreAll() {
    for (let i = 0; i < this.n; i++) for (let j = 0; j < this.n; j++) {
      const k = i * this.n + j;
      this.heights[k] = this.original[k];
      this.data[i][j] = this.original[k];
    }
    this.shape.update();
    this.dirty = true;
  }
}
