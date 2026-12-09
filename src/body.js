import * as THREE from 'three';
import { monotone, smoothstep, fbm3, lerp } from './math.js';
import { makeFabricNormalMap } from './textures.js';

// Shoulders dressed in a collared, button-up oxford shirt.

const Y0 = 4.0;
const TZ = -0.6; // torso centre offset in z
const sh = (pts) => monotone(pts.map(([y, v]) => [y + Y0, v]));
const TA = sh([[-62, 21], [-40, 21.5], [-33, 21.1], [-29, 19.2], [-26.5, 15.2], [-24.2, 10.8], [-22.6, 8.3], [-21.6, 7.6]]);
const TF = sh([[-62, 11.5], [-40, 11.5], [-30, 10.0], [-26, 8.8], [-23.5, 7.7], [-21.6, 7.2]]);
const TB = sh([[-62, 11.5], [-40, 11.2], [-30, 9.8], [-26, 8.6], [-23.5, 7.4], [-21.6, 6.9]]);
const TOP = -21.6 + Y0;

function superR(s, c, a, f, b, n) {
  const d = c >= 0 ? f : b;
  return Math.pow(Math.pow(Math.abs(s / a), n) + Math.pow(Math.abs(c / d), n), -1 / n);
}
// torso radius (around x = 0, z = TZ) at angle th, height y, with fabric folds
export function torsoR(th, y) {
  const s = Math.sin(th);
  const c = Math.cos(th);
  let r = superR(s, c, TA(y), TF(y), TB(y), 2.6);
  const below = smoothstep(TOP, TOP - 6, y);
  r += below * 0.22 * fbm3(s * 2.2, y * 0.18, c * 2.2, 3);
  // drape: folds from the shoulders down toward the chest
  r += below * 0.12 * Math.sin(th * 11 + y * 0.25) * smoothstep(0.2, 0.8, Math.abs(s));
  return r;
}

function grid(nu, nv, fn) {
  const pos = [];
  const uv = [];
  const idx = [];
  for (let i = 0; i <= nv; i++) {
    for (let j = 0; j <= nu; j++) {
      const p = fn(j / nu, i / nv);
      pos.push(p[0], p[1], p[2]);
      uv.push(p[3] ?? j / nu, p[4] ?? i / nv);
    }
  }
  const W = nu + 1;
  for (let i = 0; i < nv; i++) {
    for (let j = 0; j < nu; j++) {
      const a = i * W + j;
      idx.push(a, a + W, a + 1, a + 1, a + W, a + W + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(idx);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

export function buildBody() {
  const fabric = makeFabricNormalMap();
  fabric.repeat.set(1, 1);
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xa9bcd4,
    roughness: 0.88,
    sheen: 0.6,
    sheenRoughness: 0.7,
    sheenColor: new THREE.Color(0xdde6f2),
    normalMap: fabric,
    normalScale: new THREE.Vector2(0.35, 0.35),
    side: THREE.DoubleSide,
  });
  const group = new THREE.Group();
  const add = (g, m = mat) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  // torso
  add(
    grid(200, 110, (u, v) => {
      const th = u * Math.PI * 2;
      const y = TOP - 40.4 * v;
      const r = torsoR(th, y);
      return [r * Math.sin(th), y, r * Math.cos(th) + TZ, u * 12, y * 0.3];
    }),
  );

  // collar stand around the neck, open a little at the front
  const gap = 0.13;
  const standR = (th) => superR(Math.sin(th), Math.cos(th), 7.3, 6.35, 6.15, 2.3);
  const standBase = (th) => TOP - 0.3 - 0.9 * Math.max(0, Math.cos(th)) ** 2;
  const standTop = (th) => standBase(th) + 2.2 - 0.6 * Math.max(0, Math.cos(th)) ** 2;
  add(
    grid(160, 8, (u, v) => {
      const g = lerp(0.04, 0.24, v);
      const th = g + u * (Math.PI * 2 - 2 * g);
      const y = lerp(standBase(th), standTop(th), v);
      const r = standR(th) + 0.05 * Math.sin(v * Math.PI);
      return [r * Math.sin(th), y, r * Math.cos(th), u * 10, v * 0.3];
    }),
  );

  // collar leaf folded down over the stand onto the shoulders, with points
  add(
    grid(160, 14, (u, v) => {
      const th = 0.2 + u * (Math.PI * 2 - 0.4);
      const signed = th > Math.PI ? th - Math.PI * 2 : th;
      const front = Math.max(0, Math.cos(th));
      const r0 = standR(th) + 0.14;
      const y0 = standTop(th) + 0.05;
      const len = 3.0 + 2.6 * front ** 5;
      const th1 = th + Math.sign(signed) * 0.3 * front ** 6;
      const y1 = y0 - len;
      const r1 = torsoR(th1, y1) + 0.12;
      const t = v;
      const thv = lerp(th, th1, t);
      const y = lerp(y0, y1, t) + 0.35 * Math.sin(Math.PI * t);
      let r = lerp(r0, r1 - (Math.cos(thv) * TZ), t) + 0.55 * Math.sin(Math.PI * Math.min(1, t * 1.6)) * (1 - t * 0.5);
      // keep the leaf outside the shirt body
      const rt = torsoR(thv, y) + 0.1;
      const x = r * Math.sin(thv);
      const z = r * Math.cos(thv);
      const rr = Math.hypot(x, z - TZ);
      if (rr < rt) r *= rt / rr;
      return [r * Math.sin(thv), y, r * Math.cos(thv), u * 10, v * 0.5];
    }),
  );

  // button placket and buttons
  const placket = grid(6, 60, (u, v) => {
    const x = lerp(-1.5, 1.5, u);
    const y = TOP - 1.4 - 36 * v;
    const th = Math.asin(Math.max(-1, Math.min(1, x / 8)));
    const r = torsoR(th, y) + 0.09;
    return [r * Math.sin(th), y, r * Math.cos(th) + TZ, u * 0.4, y * 0.3];
  });
  add(placket);
  const btnMat = new THREE.MeshPhysicalMaterial({ color: 0xeeeae2, roughness: 0.25, clearcoat: 0.6 });
  const btnGeo = new THREE.CylinderGeometry(0.5, 0.5, 0.22, 24);
  btnGeo.rotateX(Math.PI / 2);
  for (const y of [TOP - 4.2, TOP - 11.5, TOP - 18.8, TOP - 26]) {
    const r = torsoR(0, y) + 0.2;
    const b = new THREE.Mesh(btnGeo, btnMat);
    b.position.set(0, y, r + TZ);
    b.castShadow = true;
    group.add(b);
  }
  return group;
}
