// Draws one car on one circuit, between two physics ticks, at any refresh rate.
import * as THREE from 'three';
import { SURFACE, type CarParams, type CarState, type RacingLine, type Track } from '../shared/types.ts';
import type { Tier, View } from '../settings.ts';
import { clamp } from '../input/mapping.ts';
import { RADIUS } from '../sim/params.ts';
import { newHit } from '../track/index.ts';
import { buildCar, type CarModel } from './carModel.ts';
import { Marks, Smoke } from './effects.ts';
import { Pace } from './pace.ts';
import { QUALITY, pickTier, type Quality } from './tiers.ts';
import { SUN, buildWorld, type World } from './world.ts';

export const CAMERAS = ['Chase', 'Above the driver', 'Cockpit'] as const;

/** The part of the car's state that the picture needs, copied after every tick. */
export interface Pose {
  pos: THREE.Vector3;
  rot: THREE.Quaternion;
  steer: number;
  travel: number[];
  angle: number[];
}
export const newPose = (): Pose => ({ pos: new THREE.Vector3(), rot: new THREE.Quaternion(), steer: 0, travel: [0, 0, 0, 0], angle: [0, 0, 0, 0] });
export function readPose(c: CarState, out: Pose): void {
  out.pos.set(c.pos[0], c.pos[1], c.pos[2]);
  out.rot.set(c.rot[0], c.rot[1], c.rot[2], c.rot[3]);
  out.steer = c.steer;
  for (let i = 0; i < 4; i++) {
    out.travel[i] = c.wheels[i].travel;
    out.angle[i] = c.wheels[i].angle;
  }
}

export interface Hud { gear: string; speed: number; delta: string; lights: number }

export class Renderer {
  readonly gl: THREE.WebGLRenderer;
  readonly gpu: string;
  tier: Tier;
  scale = 1;
  readonly pace = new Pace();
  /** Tests hold the resolution still. */
  govern = true;
  private q: Quality;
  private world!: World;
  private car!: CarModel;
  private marks!: Marks;
  private smoke!: Smoke;
  private blob!: THREE.Mesh;
  private target!: THREE.WebGLRenderTarget;
  private readonly camera = new THREE.PerspectiveCamera(64, 1, 0.06, 4000);
  private readonly screen = new THREE.Scene();
  private readonly flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly blit: THREE.ShaderMaterial;
  private readonly wheelAt = [0, 1, 2, 3].map(() => new THREE.Vector3());
  private readonly now = newPose();
  private yaw = 0;
  private fov = 64;
  private push = 0;
  private shakeT = 0;
  private settle = true;
  private hold = 2;
  private wait = 3;
  private width = 0;
  private height = 0;
  private readonly head = new THREE.Vector3();
  private readonly track: Track;
  private line: RacingLine;
  private params: Readonly<CarParams>;

  constructor(canvas: HTMLCanvasElement, track: Track, line: RacingLine, params: Readonly<CarParams>, tier: Tier | 'auto') {
    this.track = track;
    this.line = line;
    this.params = params;
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: false });
    const raw = this.gl.getContext();
    const info = raw.getExtension('WEBGL_debug_renderer_info');
    this.gpu = String(raw.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : raw.RENDERER));
    this.tier = tier === 'auto' ? pickTier(this.gpu) : tier;
    this.q = QUALITY[this.tier];
    this.gl.info.autoReset = false;
    this.gl.toneMapping = THREE.NoToneMapping;
    this.blit = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false,
      uniforms: { uMap: { value: null }, uScale: { value: 1 }, uBlur: { value: 0 }, uCentre: { value: new THREE.Vector2(0.5, 0.5) } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `varying vec2 vUv; uniform sampler2D uMap; uniform float uScale, uBlur; uniform vec2 uCentre;
        vec3 film(vec3 x) { x *= 0.82; return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
        void main() {
          vec2 top = vec2(uScale) - 0.001;
          vec3 c;
          if (uBlur > 0.001) {
            // The edges streak away from the point the car drives at. The middle stays sharp.
            vec2 d = vUv - uCentre;
            float k = smoothstep(0.16, 0.75, length(d)) * uBlur;
            c = vec3(0.0);
            for (int i = 0; i < 6; i++) c += texture2D(uMap, min((vUv - d * k * (float(i) / 5.0)) * uScale, top)).rgb;
            c /= 6.0;
          } else c = texture2D(uMap, min(vUv * uScale, top)).rgb;
          vec2 e = vUv - 0.5;
          c *= 1.0 - dot(e, e) * 0.35;
          gl_FragColor = vec4(film(c), 1.0);
          #include <colorspace_fragment>
        }`,
    });
    const tri = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.blit);
    tri.frustumCulled = false;
    this.screen.add(tri);
    this.build();
  }

  /** Another picture tier, a new car set-up for the racing line, or both. */
  rebuild(tier: Tier | 'auto', line: RacingLine, params: Readonly<CarParams>): void {
    this.tier = tier === 'auto' ? pickTier(this.gpu) : tier;
    this.q = QUALITY[this.tier];
    this.line = line;
    this.params = params;
    this.world.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      for (const x of m.material ? [m.material].flat() : []) {
        (x as THREE.MeshLambertMaterial).map?.dispose();
        x.dispose();
      }
    });
    this.world.scene.environment?.dispose();
    this.world.sun.dispose();
    this.width = 0;
    this.build();
  }

  /** The car changed: new speeds on the same line. */
  setLine(line: RacingLine, params: Readonly<CarParams>): void {
    this.line = line;
    this.params = params;
    this.world.line.traverse((o) => {
      const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
      if (!g) return;
      const { aS, aV } = g.attributes;
      for (let i = 0; i < aS.count; i++) aV.setX(i, line.speed[Math.round(aS.getX(i) / this.track.step) % this.track.n]);
      aV.needsUpdate = true;
    });
  }

  private build(): void {
    const q = this.q;
    this.scale = 1;
    this.world = buildWorld(this.track, this.line, q);
    const { scene, sun } = this.world;
    this.gl.shadowMap.enabled = q.shadow > 0;
    this.gl.shadowMap.type = THREE.PCFShadowMap;
    if (q.shadow) {
      sun.castShadow = true;
      sun.shadow.mapSize.set(q.shadow, q.shadow);
      const c = sun.shadow.camera;
      c.left = c.bottom = -5;
      c.right = c.top = 5;
      c.near = 1;
      c.far = 40;
      sun.shadow.bias = -0.0008;
      sun.shadow.normalBias = 0.015;
    }
    if (q.shiny) {
      // The sky itself is the reflection, so nothing has to be loaded.
      const pm = new THREE.PMREMGenerator(this.gl);
      const s = new THREE.Scene();
      s.add(scene.getObjectByName('sky')!.clone());
      const dirt = new THREE.Mesh(new THREE.CircleGeometry(400, 24), new THREE.MeshBasicMaterial({ color: 0x4e5054 }));
      dirt.rotation.x = -Math.PI / 2;
      dirt.position.y = -2;
      s.add(dirt);
      scene.environment = pm.fromScene(s, 0.02, 0.1, 5000).texture;
      scene.environmentIntensity = 0.7;
      pm.dispose();
    }
    this.car = buildCar(q.shiny, this.params.cgHeight, this.params.weightFront);
    scene.add(this.car.root);
    this.marks = new Marks();
    this.smoke = new Smoke(q.smoke);
    scene.add(this.marks.mesh, this.smoke.mesh);
    // A soft dark patch under the car. On the light tier it is the only shadow.
    const patch = new THREE.PlaneGeometry(6.2, 2.7);
    patch.rotateX(-Math.PI / 2);
    this.blob = new THREE.Mesh(patch, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
      uniforms: { uDark: { value: q.shadow ? 0.45 : 0.72 } },
      vertexShader: 'varying vec2 vP; void main() { vP = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec2 vP; uniform float uDark; void main() { vec2 e = smoothstep(vec2(1.0), vec2(0.45), abs(vP)); gl_FragColor = vec4(0.0, 0.0, 0.0, e.x * e.y * uDark); }',
    }));
    scene.add(this.blob);
    this.settle = true;
    this.pace.forget();
  }

  private resize(): void {
    const w = innerWidth, h = innerHeight;
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    const dpr = Math.min(devicePixelRatio || 1, Math.max(1, this.q.lines / h));
    // Fewer lines than the window has: draw small and let the browser stretch it.
    const ratio = Math.min(dpr, this.q.lines / h);
    this.gl.setPixelRatio(ratio);
    this.gl.setSize(w, h, false);
    const size = this.gl.getDrawingBufferSize(new THREE.Vector2());
    this.target?.dispose();
    this.target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: this.q.msaa, stencilBuffer: false });
    this.blit.uniforms.uMap.value = this.target.texture;
    this.camera.aspect = w / h;
  }

  get size(): string {
    return this.target ? `${Math.round(this.target.width * this.scale)} x ${Math.round(this.target.height * this.scale)}` : '';
  }

  /** Put the camera in place at once, after a reset. */
  cut(): void {
    this.settle = true;
  }

  draw(prev: Pose, next: Pose, mix: number, c: CarState, dt: number, cam: number, view: View, showLine: boolean, back: boolean, hud: Hud): void {
    this.resize();
    this.pace.add(dt);
    if (this.govern) this.steady(dt);
    const p = this.now;
    p.pos.lerpVectors(prev.pos, next.pos, mix);
    p.rot.slerpQuaternions(prev.rot, next.rot, mix);
    p.steer = prev.steer + (next.steer - prev.steer) * mix;
    const { root, wheels } = this.car;
    root.position.copy(p.pos);
    root.quaternion.copy(p.rot);
    for (let i = 0; i < 4; i++) {
      let turn = next.angle[i] - prev.angle[i];
      if (turn < -Math.PI) turn += Math.PI * 2;
      if (turn > Math.PI) turn -= Math.PI * 2;
      const w = wheels[i];
      w.position.y = RADIUS - this.params.cgHeight + prev.travel[i] + (next.travel[i] - prev.travel[i]) * mix;
      w.rotation.set(0, i < 2 ? -p.steer : 0, 0);
      w.children[0].rotation.z = -(prev.angle[i] + turn * mix);
    }
    this.car.wheelRim.rotation.x = p.steer * 6;
    root.updateMatrixWorld();
    for (let i = 0; i < 4; i++) wheels[i].getWorldPosition(this.wheelAt[i]);
    this.car.helmet.visible = cam !== 2;
    (this.car.brakeLight.material as THREE.MeshBasicMaterial).color.setHex(c.brake > 0.05 ? 0xff2a18 : 0x3a0505);
    if (cam > 0) this.car.screen.draw(hud.gear, hud.speed, hud.delta, hud.lights);

    if (dt > 0) {
      this.marks.add(c, this.wheelAt, this.track);
      this.smoke.update(c, this.wheelAt, Math.min(dt, 0.05));
    }
    this.blob.position.set(p.pos.x, p.pos.y - this.params.cgHeight + 0.012, p.pos.z);
    this.blob.quaternion.copy(p.rot);
    const { sun, line, lineShader } = this.world;
    line.visible = showLine;
    lineShader.uniforms.uS.value = c.s;
    const speed = Math.hypot(c.vel[0], c.vel[1], c.vel[2]);
    lineShader.uniforms.uV.value = speed;
    if (this.q.shadow) {
      sun.target.position.copy(p.pos);
      sun.position.copy(p.pos).addScaledVector(SUN, 20);
    }
    this.look(p, c, speed, dt, cam, view, back);

    const gl = this.gl;
    gl.info.reset();
    const w = Math.round(this.target.width * this.scale), h = Math.round(this.target.height * this.scale);
    this.target.viewport.set(0, 0, w, h);
    this.target.scissor.set(0, 0, w, h);
    this.target.scissorTest = this.scale < 1;
    gl.setRenderTarget(this.target);
    gl.render(this.world.scene, this.camera);
    gl.setRenderTarget(null);
    this.blit.uniforms.uScale.value = this.scale;
    this.blit.uniforms.uBlur.value = this.q.blur ? view.blur * 0.11 * clamp((speed - 25) / 65, 0, 1) : 0;
    gl.render(this.screen, this.flat);
  }

  private look(p: Pose, c: CarState, speed: number, dt: number, cam: number, view: View, back: boolean): void {
    const camera = this.camera;
    const f = new THREE.Vector3(1, 0, 0).applyQuaternion(p.rot);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(p.rot);
    const nose = Math.atan2(f.z, f.x);
    // Chase: follows a mix of where the nose points and where the car goes, so a slide is seen from outside.
    const goes = speed > 6 ? Math.atan2(c.vel[2], c.vel[0]) : nose;
    let slide = Math.atan2(Math.sin(goes - nose), Math.cos(goes - nose));
    if (Math.abs(slide) > 1.4) slide = 0;
    const want = nose + slide * 0.55;
    const gap = Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw));
    this.yaw += this.settle ? gap : gap * (1 - Math.exp(-dt * (7 + speed * 0.06)));
    const fast = clamp(speed / 92, 0, 1);
    const fov = view.fov + fast * fast * 15;
    this.fov += (fov - this.fov) * (this.settle ? 1 : 1 - Math.exp(-dt * 4));
    this.push += (clamp(c.g[0], -6, 3) - this.push) * (this.settle ? 1 : 1 - Math.exp(-dt * 6));
    this.settle = false;
    this.shakeT += dt;
    let rough = 0;
    for (const w of c.wheels) if (w.surface !== SURFACE.tarmac && w.load > 0) rough += 0.25;
    const amp = view.shake * (fast * fast * 0.006 + rough * Math.min(1, speed / 30) * 0.022);
    const t = this.shakeT;
    const sx = amp * (Math.sin(t * 71) + Math.sin(t * 113 + 1)), sy = amp * (Math.sin(t * 89 + 2) + Math.sin(t * 131));
    if (cam === 0) {
      const d = view.distance + fast * 0.7 + this.push * 0.09;
      const a = back ? this.yaw + Math.PI : this.yaw;
      camera.position.set(p.pos.x - Math.cos(a) * d, p.pos.y + 1.32 + sy, p.pos.z - Math.sin(a) * d);
      this.track.probe(camera.position.x, camera.position.z, c.s, HIT);
      if (Math.abs(HIT.d) < 40) camera.position.y = Math.max(camera.position.y, HIT.y + 0.7);
      camera.up.set(0, 1, 0);
      camera.lookAt(p.pos.x + Math.cos(a) * 5, p.pos.y + 0.42 + sy * 0.5, p.pos.z + Math.sin(a) * 5 + sx * 0.3);
    } else {
      const cockpit = cam === 2;
      const cg = this.params.cgHeight;
      // The head leans against the forces, a few centimetres.
      const h = this.head;
      h.x += (-this.push * 0.008 - h.x) * Math.min(1, dt * 12);
      h.z += (-clamp(c.g[2], -6, 6) * 0.009 - h.z) * Math.min(1, dt * 9);
      camera.position.set(cockpit ? -0.1 + h.x : -0.62, (cockpit ? 0.765 : 1.14) - cg + sy * 0.6, cockpit ? h.z + sx * 0.3 : 0).applyQuaternion(p.rot).add(p.pos);
      const glance = cockpit ? p.steer * 0.35 : 0;
      const dir = new THREE.Vector3(back ? -1 : 1, cockpit ? -0.055 : -0.12, Math.sin(glance)).applyQuaternion(p.rot);
      camera.up.copy(up);
      camera.lookAt(dir.add(camera.position));
    }
    camera.fov = this.fov + (cam === 2 ? 6 : 0);
    camera.updateProjectionMatrix();
  }

  /** Lowers the resolution when the display's pace is missed, and tries again later. */
  private steady(dt: number): void {
    const budget = this.pace.budget(0);
    const avg = this.pace.average;
    this.hold -= dt;
    if (dt > 0.1 || this.hold > 0) return;
    if (avg > budget * 1.12 && this.scale > this.q.least) {
      this.scale = Math.max(this.q.least, this.scale * 0.92);
      this.hold = 0.5;
      this.wait = Math.min(40, this.wait * 1.5);
    } else if (avg < budget * 1.03 && this.scale < 1) {
      this.scale = Math.min(1, this.scale * 1.05);
      this.hold = this.wait;
    } else this.hold = 0.25;
  }
}
const HIT = newHit();
