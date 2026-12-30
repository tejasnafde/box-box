// The grey circuit and its surroundings, built from the same samples the car drives on.
import * as THREE from 'three';
import type { RacingLine, Track } from '../shared/types.ts';
import { KERB_WIDTH, newHit } from '../track/index.ts';
import type { Quality } from './tiers.ts';

const SUN = new THREE.Vector3(-0.45, 0.62, 0.38).normalize();
export { SUN };
export const FOG = 0xc3ccd4;

/** Repeatable scatter, for looks only. */
function dice(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function paint(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d')!);
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function speckle(c: CanvasRenderingContext2D, w: number, h: number, base: number, spread: number, seed: number, warm = 0): void {
  const r = dice(seed);
  const img = c.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const v = base + (r() + r() - 1) * spread;
    img.data.set([v + warm, v + warm * 0.6, v, 255], i * 4);
  }
  c.putImageData(img, 0, 0);
}

type Column = (i: number) => number;
interface Strip {
  track: Track;
  columns: Column[];
  /** Height above the surface. */
  lift?: number;
  u?: (d: number, col: number) => number;
  /** Metres per repeat of the texture along the road. */
  repeat?: number;
  colour?: (i: number, d: number, out: THREE.Color) => void;
  /** Leave out the stretch after this sample. */
  skip?: (i: number) => boolean;
  every?: number;
  height?: (i: number, d: number, col: number, ground: number) => number;
}

const hit = newHit();

/** A band along the circuit, split in pieces so that what is behind the camera is not drawn. */
function strip(s: Strip, material: THREE.Material, pieces = 16): THREE.Group {
  const { track, columns } = s;
  const every = s.every ?? 2;
  const rows = Math.ceil(track.n / every);
  const group = new THREE.Group();
  const w = columns.length;
  const c = new THREE.Color();
  const row = (r: number, pos: number[], uv: number[], col: number[]): void => {
    const i = (r * every) % track.n;
    const h = track.heading[i];
    const nx = -Math.sin(h), nz = Math.cos(h);
    for (let j = 0; j < w; j++) {
      const d = columns[j](i);
      const x = track.x[i] + nx * d, z = track.z[i] + nz * d;
      track.probe(x, z, i * track.step, hit);
      // Inside a tight corner the far verge folds over itself; there the surface is found by hand.
      const ground = Math.abs(hit.d - d) < 0.5 ? hit.y : track.y[i] + track.tilt[i] * d;
      pos.push(x, s.height ? s.height(i, d, j, ground) : ground + (s.lift ?? 0), z);
      uv.push(s.u ? s.u(d, j) : j / (w - 1), (r * every * track.step) / (s.repeat ?? 8));
      if (s.colour) {
        s.colour(i, d, c);
        col.push(c.r, c.g, c.b);
      }
    }
  };
  const per = Math.ceil(rows / pieces);
  for (let k = 0; k < rows; k += per) {
    const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
    const m = Math.min(per, rows - k);
    for (let r = 0; r <= m; r++) row(k + r, pos, uv, col);
    for (let r = 0; r < m; r++) {
      if (s.skip?.(((k + r) * every) % track.n)) continue;
      for (let j = 0; j < w - 1; j++) {
        const a = r * w + j;
        idx.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
      }
    }
    if (!idx.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    if (s.colour) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, material);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }
  return group;
}

const flat = (map: THREE.Texture | null, extra: THREE.MeshLambertMaterialParameters = {}): THREE.MeshLambertMaterial => new THREE.MeshLambertMaterial({ map, ...extra });

export interface World {
  scene: THREE.Scene;
  sun: THREE.DirectionalLight;
  line: THREE.Object3D;
  lineShader: THREE.ShaderMaterial;
}

export function buildWorld(track: Track, line: RacingLine, q: Quality): World {
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(FOG, q.far * 0.25, q.far);
  scene.add(new THREE.HemisphereLight(0xcfdceb, 0x77756c, 1.7));
  const sun = new THREE.DirectionalLight(0xfff1da, 2.6);
  sun.position.copy(SUN).multiplyScalar(100);
  scene.add(sun, sun.target);

  const W = track.def.halfWidth;
  const V = W + track.def.verge;
  /** Never past the centre of a tight bend. */
  const reach = (side: number, d: number): Column => (i) => {
    const k = track.curve[i] * side;
    return side * (k > 1e-4 ? Math.min(d, 0.9 / k) : d);
  };

  // Road: worn grey, darker where the cars run, white edges.
  const asphalt = paint(512, 512, (c) => {
    speckle(c, 512, 512, 122, 34, 7);
    const r = dice(3);
    c.globalAlpha = 0.07;
    for (let i = 0; i < 60; i++) {
      c.fillStyle = r() > 0.5 ? '#000' : '#fff';
      c.fillRect(r() * 512, r() * 512, 30 + r() * 120, 60 + r() * 220);
    }
    c.globalAlpha = 0.3;
    c.fillStyle = '#26272a';
    c.fillRect(0, 250, 512, 2); // a joint across the road every few metres: it shows the speed
    c.globalAlpha = 0.92;
    c.fillStyle = '#f2f2ee';
    c.fillRect(4, 0, 7, 512);
    c.fillRect(501, 0, 7, 512);
  });
  const cols = 13;
  scene.add(strip({
    track, columns: Array.from({ length: cols }, (_, j) => () => -W + (2 * W * j) / (cols - 1)), repeat: 14,
    colour: (i, d, out) => {
      const off = Math.abs(d - line.offset[i]);
      const rubber = Math.max(0, 1 - off / 2.4) * (0.16 + Math.min(0.2, Math.abs(line.curve[i]) * 9));
      out.setScalar(1 - rubber);
    },
  }, flat(asphalt, { vertexColors: true })));

  // Kerbs
  const stripes = paint(4, 64, (c) => {
    c.fillStyle = '#e9e7e2';
    c.fillRect(0, 0, 4, 64);
    c.fillStyle = '#b4322a';
    c.fillRect(0, 0, 4, 32);
  });
  stripes.magFilter = THREE.NearestFilter;
  const kerbs = flat(stripes, { side: THREE.DoubleSide });
  for (const side of [-1, 1]) {
    const h = side < 0 ? track.kerbL : track.kerbR;
    const at = [0, 0.49, 1.0, KERB_WIDTH, KERB_WIDTH + 0.5].map((d): Column => () => side * (W + d));
    scene.add(strip({ track, columns: side < 0 ? at.reverse() : at, every: 1, repeat: 3, lift: 0.004, skip: (i) => h[i] < 0.004 }, kerbs, 12));
  }

  // Verge: grass, gravel or tarmac run-off
  const ground = paint(256, 256, (c) => speckle(c, 256, 256, 205, 60, 11));
  const verge = flat(ground, { vertexColors: true });
  const kinds = [new THREE.Color(0x63704f), new THREE.Color(0xa99f88), new THREE.Color(0x77797c)];
  for (const side of [-1, 1]) {
    const run = side < 0 ? track.runL : track.runR;
    const at = [0, 0.7, 1.9, 4, 8, track.def.verge].map((d) => reach(side, W + d));
    scene.add(strip({
      track, columns: side < 0 ? at.reverse() : at, repeat: 5, u: (d) => d / 5, lift: -0.004,
      colour: (i, _d, out) => void out.copy(kinds[run[i]]),
    }, verge));
  }

  // Barrier: grey blocks with dark joints, a coloured top band, and a fence above
  const blocks = paint(128, 64, (c) => {
    speckle(c, 128, 64, 168, 26, 5);
    c.fillStyle = '#33363b';
    c.fillRect(0, 0, 128, 3);
    c.fillStyle = '#e2ae17';
    c.fillRect(48, 0, 16, 64);
    c.fillStyle = '#4a4d52';
    c.fillRect(0, 0, 3, 64);
  });
  const wall = flat(blocks, { side: THREE.DoubleSide });
  const fold = (side: number) => (i: number): boolean => track.curve[i] * side * V > 0.85;
  for (const side of [-1, 1]) {
    const at: Column[] = [() => side * V, () => side * V];
    const g = strip({ track, columns: at, every: 2, repeat: 8, skip: fold(side), u: (_d, j) => j, height: (_i, _d, j, y) => y - 0.2 + j * 1.25 }, wall);
    // The picture runs along the wall, so turn its axes.
    g.traverse((o) => {
      const uv = (o as THREE.Mesh).geometry?.attributes.uv;
      if (uv) for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i), uv.getX(i));
    });
    scene.add(g);
  }

  land(scene, track, V, q);
  furniture(scene, track, V, line);
  sky(scene, q);

  // The racing line, coloured by how soon the car has to brake for it.
  const lineShader = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    uniforms: { uS: { value: 0 }, uV: { value: 0 }, uLength: { value: track.length }, uBrake: { value: 30 } },
    vertexShader: `attribute float aS; attribute float aV; varying float vNeed; varying float vFade; varying float vS; varying float vSide;
      uniform float uS, uV, uLength, uBrake;
      void main() {
        float ahead = mod(aS - uS + uLength * 0.5, uLength) - uLength * 0.5;
        // How hard the car would have to brake from its speed now, against what it can do.
        vNeed = (uV * uV - aV * aV) / (2.0 * max(ahead, 4.0)) / (uBrake * (0.45 + 0.55 * min(1.0, uV * uV / 4900.0)));
        vFade = smoothstep(3.0, 9.0, ahead) * (1.0 - smoothstep(120.0, 230.0, ahead));
        vS = aS; vSide = uv.x;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `varying float vNeed; varying float vFade; varying float vS; varying float vSide;
      void main() {
        vec3 go = vec3(0.05, 0.62, 0.28), lift = vec3(0.95, 0.62, 0.03), stop = vec3(0.86, 0.06, 0.03);
        vec3 c = mix(go, lift, smoothstep(0.25, 0.6, vNeed));
        c = mix(c, stop, smoothstep(0.65, 0.95, vNeed));
        float arrow = step(fract(vS / 5.0 + abs(vSide - 0.5) * 0.35), 0.55);
        float a = vFade * arrow * 0.72;
        if (a < 0.02) discard;
        gl_FragColor = vec4(c, a);
      }`,
  });
  const lineGroup = strip({ track, columns: [(i) => line.offset[i] - 0.28, (i) => line.offset[i], (i) => line.offset[i] + 0.28], every: 2, lift: 0.02 }, lineShader, 24);
  // The piece order is by distance, so its samples can be found again from the texture coordinate.
  lineGroup.traverse((o) => {
    const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    if (!g) return;
    const n = g.attributes.uv.count;
    const s = new Float32Array(n), v = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      s[i] = g.attributes.uv.getY(i) * 8;
      v[i] = line.speed[Math.round(s[i] / track.step) % track.n];
    }
    g.setAttribute('aS', new THREE.BufferAttribute(s, 1));
    g.setAttribute('aV', new THREE.BufferAttribute(v, 1));
    (o as THREE.Mesh).receiveShadow = false;
  });
  scene.add(lineGroup);
  return { scene, sun, line: lineGroup, lineShader };
}

/** Rolling land that meets the circuit. */
function land(scene: THREE.Scene, track: Track, V: number, q: Quality): void {
  const near: number[] = [];
  for (let i = 0; i < track.n; i += 12) near.push(i);
  const size = 2600, cells = 104;
  const cx = 480, cz = 440;
  const g = new THREE.PlaneGeometry(size, size, cells, cells);
  g.rotateX(-Math.PI / 2);
  g.translate(cx, 0, cz);
  const pos = g.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let k = 0; k < pos.count; k++) {
    const x = pos.getX(k), z = pos.getZ(k);
    let sum = 0, w = 0, best = 1e12;
    for (const i of near) {
      const d2 = (x - track.x[i]) ** 2 + (z - track.z[i]) ** 2 + 1;
      if (d2 < best) best = d2;
      const f = 1 / (d2 * d2);
      sum += track.y[i] * f;
      w += f;
    }
    const away = Math.sqrt(best);
    const out = Math.max(0, away - 120);
    const hills = Math.min(1, out / 500) * (22 + 16 * Math.sin(x * 0.0061) * Math.cos(z * 0.0047) + 12 * Math.sin(x * 0.013 + z * 0.009));
    pos.setY(k, sum / w - (away < V + 26 ? 1.9 : 0.6) + hills);
    c.setHex(0x66724f).lerp(new THREE.Color(0x4c5a44), Math.min(1, out / 300));
    c.multiplyScalar(0.93 + 0.14 * Math.abs(Math.sin(x * 0.02) * Math.cos(z * 0.027)));
    c.toArray(col, k * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.matrixAutoUpdate = false;
  scene.add(mesh);

  // Trees: two crossed cones are plenty at this distance.
  const r = dice(21);
  const heightAt = (x: number, z: number): number => {
    const u = ((x - cx) / size + 0.5) * cells, v = ((z - cz) / size + 0.5) * cells;
    const i = Math.max(0, Math.min(cells - 1, Math.floor(u))), j = Math.max(0, Math.min(cells - 1, Math.floor(v)));
    const at = (a: number, b: number): number => pos.getY(b * (cells + 1) + a);
    const fu = u - i, fv = v - j;
    return (at(i, j) * (1 - fu) + at(i + 1, j) * fu) * (1 - fv) + (at(i, j + 1) * (1 - fu) + at(i + 1, j + 1) * fu) * fv;
  };
  const tree = new THREE.IcosahedronGeometry(1, 1);
  tree.scale(1, 1.5, 1);
  tree.translate(0, 1.5, 0);
  const trees = new THREE.InstancedMesh(tree, new THREE.MeshLambertMaterial({ flatShading: true }), q.trees);
  const m = new THREE.Matrix4(), e = new THREE.Euler(), quat = new THREE.Quaternion();
  let made = 0;
  for (let t = 0; made < q.trees && t < 40000; t++) {
    const i = Math.floor(r() * track.n);
    const side = r() > 0.5 ? 1 : -1;
    const d = side * (V + 9 + r() * r() * 170);
    const x = track.x[i] - Math.sin(track.heading[i]) * d, z = track.z[i] + Math.cos(track.heading[i]) * d;
    let ok = true;
    for (const k of near) if ((x - track.x[k]) ** 2 + (z - track.z[k]) ** 2 < (V + 8) ** 2) { ok = false; break; }
    if (!ok) continue;
    const s = 2.2 + r() * 2.6;
    m.compose(new THREE.Vector3(x, heightAt(x, z) - 0.5, z), quat.setFromEuler(e.set(0, r() * 6, 0)), new THREE.Vector3(s, s * (0.8 + r() * 0.5), s));
    trees.setMatrixAt(made, m);
    trees.setColorAt(made++, c.setHSL(0.22 + r() * 0.08, 0.22 + r() * 0.1, 0.22 + r() * 0.1));
  }
  trees.count = made;
  trees.computeBoundingSphere();
  scene.add(trees);
}

/** Marker boards, lamp posts, stands and the start gantry: things that rush past. */
function furniture(scene: THREE.Scene, track: Track, V: number, line: RacingLine): void {
  const at = (s: number, d: number): { x: number; y: number; z: number; h: number } => {
    const i = ((Math.round(s / track.step) % track.n) + track.n) % track.n;
    const h = track.heading[i];
    return { x: track.x[i] - Math.sin(h) * d, y: track.y[i] + track.tilt[i] * d, z: track.z[i] + Math.cos(h) * d, h };
  };
  const m = new THREE.Matrix4(), up = new THREE.Vector3(0, 1, 0), quat = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);

  // Lamp posts every 45 m, on both sides
  const post = new THREE.BoxGeometry(0.16, 9, 0.16);
  post.translate(0, 4.5, 0);
  const spots: { x: number; y: number; z: number; h: number }[] = [];
  for (let s = 0; s < track.length; s += 45) for (const side of [-1, 1]) {
    const i = Math.round(s / track.step) % track.n;
    if (track.curve[i] * side * V < 0.8) spots.push(at(s + (side > 0 ? 22 : 0), side * (V + 0.7)));
  }
  const posts = new THREE.InstancedMesh(post, new THREE.MeshLambertMaterial({ color: 0x54585e }), spots.length);
  spots.forEach((p, i) => posts.setMatrixAt(i, m.compose(new THREE.Vector3(p.x, p.y, p.z), quat.setFromAxisAngle(up, -p.h), one)));
  scene.add(posts);

  // Distance boards before each heavy stop. Counted from where the car has to be slow, so the
  // numbers mean the same thing at every corner.
  const board = new THREE.BoxGeometry(0.08, 1.5, 1.15);
  for (const c of track.corners) {
    const from = Math.round(c.from / track.step);
    const slow = Math.min(...Array.from({ length: Math.round((c.to - c.from) / track.step) }, (_, k) => line.speed[(from + k) % track.n]));
    let fast = 0;
    for (let k = 40; k < 260; k++) fast = Math.max(fast, line.speed[(from - k + track.n) % track.n]);
    if (fast - slow < 30) continue;
    for (const n of [150, 100, 50]) {
      const map = paint(128, 160, (g) => {
        g.fillStyle = '#f4f4ef';
        g.fillRect(0, 0, 128, 160);
        g.fillStyle = '#16181b';
        g.font = '800 62px ui-sans-serif, system-ui, sans-serif';
        g.textAlign = 'center';
        g.fillText(String(n), 64, 74);
        for (let k = 0; k < n / 50; k++) g.fillRect(14, 96 + k * 19, 100, 11);
      });
      const mesh = new THREE.Mesh(board, new THREE.MeshLambertMaterial({ map }));
      const p = at(c.from - n, -c.side * (track.def.halfWidth + 3));
      mesh.position.set(p.x, p.y + 1.15, p.z);
      mesh.rotation.y = -p.h;
      scene.add(mesh);
    }
  }

  // Start line and gantry
  const chequer = paint(64, 16, (g) => {
    for (let x = 0; x < 16; x++) for (let y = 0; y < 4; y++) {
      g.fillStyle = (x + y) % 2 ? '#f5f5f2' : '#151618';
      g.fillRect(x * 4, y * 4, 4, 4);
    }
  });
  chequer.magFilter = THREE.NearestFilter;
  const start = at(0, 0);
  const mark = new THREE.Mesh(new THREE.PlaneGeometry(track.def.halfWidth * 2, 1.2), new THREE.MeshLambertMaterial({ map: chequer, polygonOffset: true, polygonOffsetFactor: -2 }));
  mark.rotation.order = 'YXZ';
  mark.rotation.set(-Math.PI / 2, -start.h - Math.PI / 2, 0);
  mark.position.set(start.x, start.y + 0.015, start.z);
  scene.add(mark);
  const steel = new THREE.MeshLambertMaterial({ color: 0x2c2f34 });
  const gantry = new THREE.Group();
  const beam = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.3, V * 2), steel);
  beam.position.y = 7.6;
  gantry.add(beam);
  for (const s of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.7, 8, 0.7), steel);
    leg.position.set(0, 4, s * (V + 0.2));
    gantry.add(leg);
  }
  gantry.position.set(start.x, start.y, start.z);
  gantry.rotation.y = -start.h;
  scene.add(gantry);

  // Stands: stepped rows with specks for people
  const crowd = paint(256, 128, (g) => {
    g.fillStyle = '#7d8187';
    g.fillRect(0, 0, 256, 128);
    const r = dice(9);
    for (let y = 4; y < 128; y += 16) {
      g.fillStyle = '#5c6066';
      g.fillRect(0, y + 10, 256, 4);
      for (let x = 0; x < 256; x += 5) if (r() > 0.35) {
        g.fillStyle = ['#d8d6cf', '#9d3b33', '#37475c', '#c9a13a', '#2b2d31', '#7f95a8'][Math.floor(r() * 6)];
        g.fillRect(x, y, 4, 9);
      }
    }
  });
  const rows = new THREE.BoxGeometry(60, 0.3, 17);
  const stands = [-160, -80, 60, 140, 700, 790, 2230, 3080];
  const face = new THREE.MeshLambertMaterial({ map: crowd });
  const mesh = new THREE.InstancedMesh(rows, face, stands.length * 2);
  let k = 0;
  for (const s of stands) for (const side of [-1, 1]) {
    const i = ((Math.round(s / track.step) % track.n) + track.n) % track.n;
    if (Math.abs(track.curve[i]) > 0.002) continue;
    const p = at(s, side * (V + 11));
    // Do not stand on another part of the circuit.
    const clash = Array.from({ length: Math.floor(track.n / 10) }, (_, j) => j * 10).some((j) => Math.abs(j - i) > 60 && Math.abs(j - i) < track.n - 60 && (track.x[j] - p.x) ** 2 + (track.z[j] - p.z) ** 2 < 45 ** 2);
    if (clash) continue;
    quat.setFromAxisAngle(up, -p.h).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), side * -0.5));
    mesh.setMatrixAt(k++, m.compose(new THREE.Vector3(p.x, p.y + 5.2, p.z), quat, one));
  }
  mesh.count = k;
  scene.add(mesh);
}

function sky(scene: THREE.Scene, q: Quality): void {
  const dome = new THREE.Mesh(new THREE.SphereGeometry(q.far * 1.6, 24, 12), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uSun: { value: SUN }, uFog: { value: new THREE.Color(FOG) } },
    vertexShader: 'varying vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0); gl_Position = p.xyww; }',
    fragmentShader: `varying vec3 vD; uniform vec3 uSun, uFog;
      void main() {
        vec3 d = normalize(vD);
        vec3 c = mix(uFog, vec3(0.18, 0.36, 0.62), pow(clamp(d.y, 0.0, 1.0), 0.55));
        float s = max(dot(d, uSun), 0.0);
        c += vec3(1.0, 0.82, 0.55) * (pow(s, 900.0) * 6.0 + pow(s, 12.0) * 0.16);
        gl_FragColor = vec4(c, 1.0);
      }`,
  }));
  dome.frustumCulled = false;
  dome.renderOrder = -1;
  dome.name = 'sky';
  scene.add(dome);
}
