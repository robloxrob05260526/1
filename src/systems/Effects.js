import * as THREE from 'three';

const MAX_PARTICLES = 2400;

// 特效系統：所有粒子、衝擊波、光束都使用固定大小的物件池，不會無限建立。
export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.quality = 1;
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(MAX_PARTICLES * 3);
    this.col = new Float32Array(MAX_PARTICLES * 3);
    this.size = new Float32Array(MAX_PARTICLES);
    this.vel = new Float32Array(MAX_PARTICLES * 3);
    this.life = new Float32Array(MAX_PARTICLES);
    this.maxLife = new Float32Array(MAX_PARTICLES);
    this.drag = new Float32Array(MAX_PARTICLES);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 300 } },
      vertexShader: `attribute float size; attribute vec3 color; varying vec3 vC;
        void main(){ vC = color; vec4 mv = modelViewMatrix*vec4(position,1.0); gl_PointSize = size * (300.0 / -mv.z); gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `varying vec3 vC; void main(){ vec2 d = gl_PointCoord-0.5; float a = smoothstep(0.5,0.0,length(d)); if(a<0.01) discard; gl_FragColor = vec4(vC*a*1.6, a); }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
    this.cursor = 0;
    this.active = 0;

    this.rings = [];
    for (let i = 0; i < 14; i++) {
      const m = new THREE.Mesh(
        new THREE.RingGeometry(0.85, 1, 48),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })
      );
      m.visible = false;
      scene.add(m);
      this.rings.push({ mesh: m, life: 0, max: 1, radius: 1 });
    }
    this.beams = [];
    for (let i = 0; i < 16; i++) {
      const m = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.06, 1, 6, 1, true),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
      );
      m.visible = false;
      scene.add(m);
      this.beams.push({ mesh: m, life: 0, max: 1 });
    }
  }

  burst(p, color = 0x66ddff, count = 30, speed = 6, life = 0.9, size = 0.5, drag = 1.5) {
    const c = new THREE.Color(color);
    const n = Math.ceil(count * this.quality);
    for (let k = 0; k < n; k++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % MAX_PARTICLES;
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      const s = speed * (0.3 + Math.random() * 0.7);
      this.pos[i * 3] = p.x;
      this.pos[i * 3 + 1] = p.y;
      this.pos[i * 3 + 2] = p.z;
      this.vel[i * 3] = Math.sin(ph) * Math.cos(th) * s;
      this.vel[i * 3 + 1] = Math.cos(ph) * s;
      this.vel[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * s;
      this.col[i * 3] = c.r;
      this.col[i * 3 + 1] = c.g;
      this.col[i * 3 + 2] = c.b;
      this.size[i] = size * (0.5 + Math.random());
      this.life[i] = this.maxLife[i] = life * (0.6 + Math.random() * 0.4);
      this.drag[i] = drag;
    }
  }

  stream(from, to, color = 0xb26bff, count = 3) {
    // 能量流動：粒子從 from 飛向 to
    const c = new THREE.Color(color);
    for (let k = 0; k < count; k++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % MAX_PARTICLES;
      const t = 0.5;
      this.pos[i * 3] = from.x + (Math.random() - 0.5) * 0.4;
      this.pos[i * 3 + 1] = from.y + (Math.random() - 0.5) * 0.4;
      this.pos[i * 3 + 2] = from.z + (Math.random() - 0.5) * 0.4;
      this.vel[i * 3] = (to.x - from.x) / t;
      this.vel[i * 3 + 1] = (to.y - from.y) / t;
      this.vel[i * 3 + 2] = (to.z - from.z) / t;
      this.col[i * 3] = c.r;
      this.col[i * 3 + 1] = c.g;
      this.col[i * 3 + 2] = c.b;
      this.size[i] = 0.35;
      this.life[i] = this.maxLife[i] = t;
      this.drag[i] = 0;
    }
  }

  ring(p, normal, color = 0x66ddff, radius = 5, life = 0.6) {
    const r = this.rings.find((x) => x.life <= 0) || this.rings[0];
    r.mesh.position.copy(p);
    r.mesh.lookAt(p.clone().add(normal));
    r.mesh.material.color.set(color);
    r.mesh.visible = true;
    r.life = r.max = life;
    r.radius = radius;
  }

  beam(a, b, color = 0x66ddff, life = 0.35, width = 1) {
    const bm = this.beams.find((x) => x.life <= 0) || this.beams[0];
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    bm.mesh.position.copy(a).addScaledVector(dir, 0.5);
    bm.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    bm.mesh.scale.set(width, len, width);
    bm.mesh.material.color.set(color);
    bm.mesh.visible = true;
    bm.life = bm.max = life;
  }

  update(dt) {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (this.life[i] <= 0) {
        if (this.size[i] !== 0) this.size[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      const k = 1 - this.drag[i] * dt;
      this.vel[i * 3] *= k;
      this.vel[i * 3 + 1] *= k;
      this.vel[i * 3 + 2] *= k;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      if (this.life[i] <= 0) this.size[i] = 0;
      else this.size[i] *= 0.995;
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.size.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
    for (const r of this.rings) {
      if (r.life <= 0) continue;
      r.life -= dt;
      const t = 1 - r.life / r.max;
      r.mesh.scale.setScalar(0.2 + r.radius * t);
      r.mesh.material.opacity = (1 - t) * 0.9;
      if (r.life <= 0) r.mesh.visible = false;
    }
    for (const b of this.beams) {
      if (b.life <= 0) continue;
      b.life -= dt;
      b.mesh.material.opacity = Math.max(0, b.life / b.max);
      if (b.life <= 0) b.mesh.visible = false;
    }
  }
}
