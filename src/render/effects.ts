// Tyre marks and smoke, driven by how far each tyre slides.
import * as THREE from 'three';
import { SURFACE, type CarState, type Track } from '../shared/types.ts';
import { newHit } from '../track/index.ts';
import { RADIUS } from '../sim/params.ts';
import { clamp } from '../input/mapping.ts';

const MARKS = 1400;

export class Marks {
  readonly mesh: THREE.Mesh;
  private readonly pos = new Float32Array(MARKS * 4 * 3);
  private readonly alpha = new Float32Array(MARKS * 4);
  private next = 0;
  private readonly prev: ({ l: number[]; r: number[]; a: number } | null)[] = [null, null, null, null];
  private readonly hit = newHit();
  constructor() {
    const g = new THREE.BufferGeometry();
    const idx: number[] = [];
    for (let i = 0; i < MARKS; i++) idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
      vertexShader: 'attribute float aAlpha; varying float vA; void main() { vA = aAlpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying float vA; void main() { gl_FragColor = vec4(0.012, 0.012, 0.014, vA); }',
    }));
    this.mesh.frustumCulled = false;
  }

  /** at: world place of each wheel's centre. */
  add(c: CarState, at: readonly THREE.Vector3[], track: Track): void {
    let changed = false;
    for (let i = 0; i < 4; i++) {
      const w = c.wheels[i];
      const a = w.load > 300 && w.surface !== SURFACE.grass && w.surface !== SURFACE.gravel ? clamp((w.slide - 1.15) * 0.5, 0, 0.62) : 0;
      if (a <= 0.02) {
        this.prev[i] = null;
        continue;
      }
      const p = at[i];
      const old = this.prev[i];
      const speed = Math.hypot(c.vel[0], c.vel[2]) || 1;
      const sx = (-c.vel[2] / speed) * (i < 2 ? 0.13 : 0.17), sz = (c.vel[0] / speed) * (i < 2 ? 0.13 : 0.17);
      const ground = (x: number, z: number): number => {
        track.probe(x, z, c.s, this.hit);
        return this.hit.y + 0.008;
      };
      const l = [p.x - sx, ground(p.x - sx, p.z - sz), p.z - sz], r = [p.x + sx, ground(p.x + sx, p.z + sz), p.z + sz];
      if (old) {
        const far = Math.hypot(l[0] - old.l[0], l[2] - old.l[2]);
        if (far < 0.35) continue;
        if (far < 12) {
          const k = this.next;
          this.pos.set([...old.l, ...old.r, ...l, ...r], k * 12);
          this.alpha.set([old.a, old.a, a, a], k * 4);
          this.next = (k + 1) % MARKS;
          changed = true;
        }
      }
      this.prev[i] = { l, r, a };
    }
    if (changed) {
      this.mesh.geometry.attributes.position.needsUpdate = true;
      this.mesh.geometry.attributes.aAlpha.needsUpdate = true;
    }
  }
}

export class Smoke {
  readonly mesh: THREE.InstancedMesh;
  private readonly life: Float32Array;
  private readonly data: Float32Array;
  private readonly tint: Float32Array;
  private readonly vel: Float32Array;
  private next = 0;
  private owed = [0, 0, 0, 0];
  private readonly count: number;
  constructor(count: number) {
    this.count = count;
    const g = new THREE.PlaneGeometry(1, 1);
    this.data = new Float32Array(count * 4);
    this.tint = new Float32Array(count * 4);
    this.life = new Float32Array(count);
    this.vel = new Float32Array(count * 3);
    g.setAttribute('aAt', new THREE.InstancedBufferAttribute(this.data, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aTint', new THREE.InstancedBufferAttribute(this.tint, 4).setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: `attribute vec4 aAt; attribute vec4 aTint; varying vec2 vP; varying vec4 vC;
        void main() { vP = uv * 2.0 - 1.0; vC = aTint; vec4 p = viewMatrix * vec4(aAt.xyz, 1.0); p.xy += position.xy * aAt.w; gl_Position = projectionMatrix * p; }`,
      fragmentShader: 'varying vec2 vP; varying vec4 vC; void main() { float a = max(0.0, 1.0 - dot(vP, vP)); gl_FragColor = vec4(vC.rgb, vC.a * a * a); }',
    }), count);
    this.mesh.frustumCulled = false;
  }

  update(c: CarState, at: readonly THREE.Vector3[], dt: number): void {
    const speed = Math.hypot(c.vel[0], c.vel[2]);
    for (let i = 0; i < 4; i++) {
      const w = c.wheels[i];
      const loose = w.surface === SURFACE.grass || w.surface === SURFACE.gravel;
      const amount = w.load < 200 ? 0 : loose ? clamp(speed / 30, 0, 1) * 22 : clamp((w.slide - 1.7) * 0.6, 0, 1) * clamp((speed + Math.abs(w.spin) * RADIUS) / 25, 0, 1) * 34;
      this.owed[i] += amount * dt;
      while (this.owed[i] >= 1) {
        this.owed[i]--;
        const k = this.next;
        this.next = (k + 1) % this.count;
        this.life[k] = 1;
        const p = at[i];
        this.data.set([p.x + (Math.random() - 0.5) * 0.3, p.y - 0.24, p.z + (Math.random() - 0.5) * 0.3, 0.5], k * 4);
        this.tint.set(loose ? (w.surface === SURFACE.gravel ? [0.42, 0.36, 0.27, 0.5] : [0.2, 0.19, 0.12, 0.45]) : [0.75, 0.76, 0.78, 0.3], k * 4);
        this.vel.set([c.vel[0] * 0.25 + Math.random() - 0.5, 0.7 + Math.random() * 0.7, c.vel[2] * 0.25 + Math.random() - 0.5], k * 3);
      }
    }
    let alive = false;
    for (let k = 0; k < this.count; k++) {
      if (this.life[k] <= 0) continue;
      alive = true;
      this.life[k] -= dt / 1.3;
      const slow = Math.exp(-2.5 * dt);
      for (let j = 0; j < 3; j++) this.data[k * 4 + j] += this.vel[k * 3 + j] * dt;
      this.vel[k * 3] *= slow;
      this.vel[k * 3 + 2] *= slow;
      this.data[k * 4 + 3] += dt * 2.4;
      this.tint[k * 4 + 3] *= Math.exp(-2.2 * dt);
      if (this.life[k] <= 0) this.data[k * 4 + 3] = 0;
    }
    this.mesh.visible = alive;
    if (alive) {
      this.mesh.geometry.attributes.aAt.needsUpdate = true;
      this.mesh.geometry.attributes.aTint.needsUpdate = true;
    }
  }
}
