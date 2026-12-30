// A plain open-wheel car made of simple shapes, in one mesh with painted vertices plus four wheels.
// Our own drawing, after no real car. Stage 2 replaces it.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RADIUS, TRACK_FRONT, TRACK_REAR, WHEELBASE } from '../sim/params.ts';

const PAINT = 0xf0b400, DARK = 0x17181b, WHITE = 0xe9e9e4, TYRE = 0x141416, RIM = 0x6f747c;

function tint(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const c = new THREE.Color(hex);
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g.index ? g.toNonIndexed() : g;
}

/** Rings: x, bottom, top, half width, squareness 0..1, shift to the right. */
type Ring = [number, number, number, number, number, number?];
function loft(rings: Ring[], hex: number, sides = 20): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  for (const [x, y0, y1, w, sq, z = 0] of rings) {
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      const e = 1 - sq * 0.62;
      const c = Math.cos(a), s = Math.sin(a);
      pos.push(x, (y0 + y1) / 2 + (Math.sign(s) * Math.abs(s) ** e * (y1 - y0)) / 2, z + Math.sign(c) * Math.abs(c) ** e * w);
    }
  }
  for (let r = 0; r < rings.length - 1; r++) {
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides, a = r * sides + i, b = r * sides + j, c = a + sides, d = b + sides;
      idx.push(a, b, c, b, d, c);
    }
  }
  for (const [r, flip] of [[0, false], [rings.length - 1, true]] as const) {
    for (let i = 1; i < sides - 1; i++) {
      const b = r * sides;
      idx.push(b, b + (flip ? i : i + 1), b + (flip ? i + 1 : i));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // Rings run from front to back or back to front: make sure the outside is outside.
  g.computeBoundingBox();
  const n = g.attributes.normal, p = g.attributes.position, mid = (rings[0][5] ?? 0);
  let out = 0;
  for (let i = 0; i < n.count; i++) out += n.getZ(i) * (p.getZ(i) - mid);
  if (out < 0) {
    for (let i = 0; i < idx.length; i += 3) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]];
    g.setIndex(idx);
    g.computeVertexNormals();
  }
  return tint(g, hex);
}

function box(x: number, y: number, z: number, l: number, h: number, w: number, hex: number, pitch = 0, yaw = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(l, h, w);
  g.rotateZ(pitch);
  g.rotateY(yaw);
  g.translate(x, y, z);
  return tint(g, hex);
}

function rod(a: [number, number, number], b: [number, number, number], r: number, hex: number, sides = 6): THREE.BufferGeometry {
  const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b);
  const d = to.clone().sub(from);
  const g = new THREE.CylinderGeometry(r, r, d.length(), sides);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  const m = from.add(to).multiplyScalar(0.5);
  g.translate(m.x, m.y, m.z);
  return tint(g, hex);
}

function wheel(width: number): THREE.BufferGeometry {
  const w = width / 2, R = RADIUS;
  const tyre = new THREE.LatheGeometry([[0.235, -w], [0.3, -w], [0.345, -w * 0.9], [R, -w * 0.62], [R, w * 0.62], [0.345, w * 0.9], [0.3, w], [0.235, w]].map(([x, y]) => new THREE.Vector2(x, y)), 36);
  tyre.rotateX(Math.PI / 2);
  const parts = [tint(tyre, TYRE)];
  for (const s of [-1, 1]) {
    const band = new THREE.RingGeometry(0.268, 0.288, 36, 1, 0.3, 5.2);
    if (s < 0) band.rotateY(Math.PI);
    band.translate(0, 0, s * (w + 0.001));
    parts.push(tint(band, PAINT));
    const disc = new THREE.CylinderGeometry(0.24, 0.24, 0.01, 28);
    disc.rotateX(Math.PI / 2);
    disc.translate(0, 0, s * (w - 0.045));
    parts.push(tint(disc, 0x24262a));
    for (let i = 0; i < 5; i++) {
      const spoke = new THREE.BoxGeometry(0.2, 0.03, 0.012);
      spoke.translate(0.12, 0, s * (w - 0.034));
      spoke.rotateZ((i * Math.PI * 2) / 5);
      parts.push(tint(spoke, RIM));
    }
  }
  return mergeGeometries(parts)!;
}

export interface CarModel {
  root: THREE.Group;
  wheels: THREE.Group[];
  /** Hidden in the cockpit view. */
  helmet: THREE.Object3D;
  wheelRim: THREE.Object3D;
  screen: { draw(gear: string, speed: number, delta: string, lights: number): void };
  brakeLight: THREE.Mesh;
}

export function buildCar(shiny: boolean, cg: number, weightFront: number): CarModel {
  const lf = WHEELBASE * (1 - weightFront), lr = WHEELBASE * weightFront;
  const v = (h: number): number => h - cg; // heights are given from the ground
  const parts: THREE.BufferGeometry[] = [];
  // Nose and tub
  parts.push(loft([[lf + 1.02, v(0.17), v(0.24), 0.09, 0.3], [lf + 0.95, v(0.15), v(0.28), 0.13, 0.4], [lf + 0.45, v(0.17), v(0.4), 0.17, 0.5], [lf - 0.1, v(0.15), v(0.53), 0.23, 0.6], [lf - 0.75, v(0.1), v(0.61), 0.31, 0.6], [0.62, v(0.07), v(0.62), 0.37, 0.6]], PAINT));
  // Around the driver: open at the top, so two walls and a floor
  parts.push(loft([[0.66, v(0.07), v(0.62), 0.37, 0.6], [0.5, v(0.07), v(0.5), 0.39, 0.6], [-0.35, v(0.07), v(0.5), 0.41, 0.6], [-0.5, v(0.07), v(0.66), 0.4, 0.5]], DARK));
  for (const s of [-1, 1]) {
    parts.push(loft([[0.68, v(0.42), v(0.61), 0.05, 0.4, s * 0.33], [0.2, v(0.4), v(0.64), 0.06, 0.4, s * 0.36], [-0.4, v(0.4), v(0.7), 0.07, 0.4, s * 0.35], [-0.62, v(0.4), v(0.72), 0.07, 0.4, s * 0.3]], PAINT, 12));
    // Sidepods
    parts.push(loft([[0.42, v(0.24), v(0.52), 0.2, 0.8, s * 0.56], [0.25, v(0.18), v(0.56), 0.25, 0.7, s * 0.55], [-0.5, v(0.12), v(0.53), 0.25, 0.6, s * 0.5], [-1.1, v(0.1), v(0.38), 0.17, 0.5, s * 0.33], [-1.55, v(0.1), v(0.26), 0.08, 0.4, s * 0.2]], PAINT));
    parts.push(box(0.43, v(0.4), s * 0.56, 0.02, 0.17, 0.3, DARK));
    parts.push(box(0.05, v(0.45), s * 0.795, 0.9, 0.035, 0.02, WHITE));
    // Mirrors
    parts.push(rod([0.62, v(0.62), s * 0.36], [0.66, v(0.7), s * 0.58], 0.012, DARK), box(0.66, v(0.71), s * 0.62, 0.05, 0.07, 0.19, PAINT));
    // Front wing: four blades and an end plate
    for (let i = 0; i < 4; i++) parts.push(box(lf + 0.98 - i * 0.125, v(0.085 + i * 0.045), s * 0.53, 0.14, 0.012, 0.86 - i * 0.06, i === 0 ? WHITE : DARK, 0.12 + i * 0.12, s * -0.1));
    parts.push(box(lf + 0.78, v(0.17), s * 0.965, 0.55, 0.2, 0.014, PAINT));
    // Floor edge fences
    parts.push(box(0.85, v(0.17), s * 0.62, 0.55, 0.17, 0.012, DARK, 0, s * -0.16));
    // Rear wing end plates
    parts.push(box(-lr - 0.58, v(0.66), s * 0.5, 0.52, 0.52, 0.014, PAINT));
    // Suspension
    const f = TRACK_FRONT - 0.17, r = TRACK_REAR - 0.2;
    for (const [dx, h] of [[0.22, 0.42], [-0.28, 0.4], [0.2, 0.22], [-0.3, 0.2]] as const) parts.push(rod([lf + dx, v(h + 0.05), s * 0.18], [lf, v(h < 0.3 ? 0.24 : 0.48), s * f], 0.014, DARK));
    parts.push(rod([lf - 0.05, v(0.5), s * 0.2], [lf, v(0.22), s * f], 0.012, DARK));
    for (const [dx, h] of [[0.35, 0.4], [-0.15, 0.38], [0.35, 0.2], [-0.12, 0.18]] as const) parts.push(rod([-lr + dx, v(h), s * 0.12], [-lr, v(h < 0.3 ? 0.24 : 0.47), s * r], 0.015, DARK));
    parts.push(rod([-lr, v(0.34), s * 0.1], [-lr, v(0.36), s * r], 0.025, DARK));
  }
  // Floor, engine cover with its intake, fin, tail
  parts.push(box(-0.35, v(0.065), 0, 2.75, 0.03, 1.5, DARK), box(1.2, v(0.07), 0, 0.5, 0.03, 0.8, DARK));
  parts.push(box(-lr - 0.35, v(0.17), 0, 0.5, 0.03, 0.95, DARK, -0.28));
  parts.push(loft([[-0.42, v(0.62), v(0.97), 0.13, 0.3], [-0.62, v(0.45), v(0.98), 0.17, 0.3], [-1.1, v(0.2), v(0.82), 0.19, 0.3], [-1.7, v(0.18), v(0.55), 0.13, 0.3], [-lr - 0.3, v(0.2), v(0.4), 0.07, 0.3]], PAINT));
  parts.push(box(-0.425, v(0.86), 0, 0.02, 0.17, 0.18, DARK));
  parts.push(box(-1.35, v(0.76), 0, 0.85, 0.2, 0.014, WHITE, -0.22));
  // Rear wing
  parts.push(box(-lr - 0.5, v(0.84), 0, 0.3, 0.02, 1.0, DARK, 0.12), box(-lr - 0.72, v(0.9), 0, 0.17, 0.016, 1.0, PAINT, 0.6), box(-lr - 0.5, v(0.42), 0, 0.2, 0.014, 1.0, DARK, 0.25));
  parts.push(rod([-lr - 0.35, v(0.3), 0], [-lr - 0.5, v(0.83), 0], 0.022, DARK));
  // Halo
  const hoop = new THREE.CatmullRomCurve3([[-0.45, 0.72, -0.32], [-0.15, 0.92, -0.33], [0.2, 0.985, -0.27], [0.42, 0.99, 0], [0.2, 0.985, 0.27], [-0.15, 0.92, 0.33], [-0.45, 0.72, 0.32]].map(([a, b, c]) => new THREE.Vector3(a, v(b), c)));
  parts.push(tint(new THREE.TubeGeometry(hoop, 28, 0.027, 8), DARK), rod([0.42, v(0.985), 0], [0.8, v(0.6), 0], 0.016, DARK, 8));

  const material = (rough: number, metal: number): THREE.Material => (shiny ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: metal }) : new THREE.MeshLambertMaterial({ vertexColors: true }));
  const root = new THREE.Group();
  const paint = material(0.32, 0.1);
  const rubber = material(0.75, 0);
  const body = new THREE.Mesh(mergeGeometries(parts)!, paint);
  body.castShadow = true;
  root.add(body);

  const wheels: THREE.Group[] = [];
  const frontShape = wheel(0.305), rearShape = wheel(0.4);
  for (let i = 0; i < 4; i++) {
    const g = new THREE.Group();
    const m = new THREE.Mesh(i < 2 ? frontShape : rearShape, rubber);
    m.castShadow = true;
    g.add(m);
    g.position.set(i < 2 ? lf : -lr, RADIUS - cg, (i & 1 ? 1 : -1) * (i < 2 ? TRACK_FRONT : TRACK_REAR));
    root.add(g);
    wheels.push(g);
  }

  const helmet = new THREE.Mesh(mergeGeometries([tint(new THREE.SphereGeometry(0.145, 20, 14), WHITE), tint(new THREE.SphereGeometry(0.148, 20, 6, -1.0, 2.0, 1.25, 0.5), 0x101114)])!, paint);
  helmet.position.set(-0.18, v(0.73), 0);
  root.add(helmet);

  // Steering wheel with a small screen
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const c2 = canvas.getContext('2d')!;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const rim = new THREE.Group();
  const grip = [box(0, 0, 0, 0.03, 0.13, 0.2, DARK), box(0, 0.01, -0.125, 0.035, 0.15, 0.035, 0x2b2d31), box(0, 0.01, 0.125, 0.035, 0.15, 0.035, 0x2b2d31), box(0, 0.068, 0, 0.03, 0.02, 0.2, 0x2b2d31)];
  for (const [a, b, col] of [[-0.03, -0.075, 0xd33a2c], [-0.045, -0.045, 0x2f8fdd], [-0.03, 0.075, 0x37b24d], [-0.045, 0.045, 0xe8c021]] as const) grip.push(box(-0.018, a, b, 0.012, 0.014, 0.014, col));
  rim.add(new THREE.Mesh(mergeGeometries(grip)!, rubber));
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.115, 0.058), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
  face.rotation.y = -Math.PI / 2;
  face.position.set(-0.017, 0.028, 0);
  rim.add(face);
  rim.position.set(0.36, v(0.61), 0);
  root.add(rim);

  const brakeLight = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.07, 0.05), new THREE.MeshBasicMaterial({ color: 0x3a0505 }));
  brakeLight.position.set(-lr - 0.62, v(0.32), 0);
  root.add(brakeLight);

  let shown = '';
  return {
    root, wheels, helmet, wheelRim: rim, brakeLight,
    screen: {
      draw(gear, speed, delta, lights) {
        const key = `${gear}|${speed}|${delta}|${lights}`;
        if (key === shown) return;
        shown = key;
        c2.fillStyle = '#050607';
        c2.fillRect(0, 0, 256, 128);
        for (let i = 0; i < 15; i++) {
          c2.fillStyle = i >= lights ? '#1c1e22' : i < 5 ? '#33c25a' : i < 10 ? '#e2342b' : '#3f6df2';
          c2.fillRect(8 + i * 16, 6, 12, 10);
        }
        c2.fillStyle = '#fff';
        c2.textAlign = 'center';
        c2.font = '700 84px ui-sans-serif, system-ui, sans-serif';
        c2.fillText(gear, 128, 104);
        c2.font = '600 32px ui-sans-serif, system-ui, sans-serif';
        c2.fillText(String(speed), 48, 92);
        c2.fillStyle = delta.startsWith('-') ? '#4be07c' : '#ff8b7d';
        c2.font = '600 26px ui-sans-serif, system-ui, sans-serif';
        c2.fillText(delta, 210, 90);
        tex.needsUpdate = true;
      },
    },
  };
}
