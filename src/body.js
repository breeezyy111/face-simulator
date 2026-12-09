import * as THREE from 'three';
import { monotone } from './math.js';
import { makeFabricNormalMap } from './textures.js';

// Shoulders and a crew-neck sweater so the head isn't floating.
export function buildBody() {
  const Y0 = 4.0;
  const sh = (pts) => monotone(pts.map(([y, v]) => [y + Y0, v]));
  const A = sh([[-62, 21], [-40, 21.5], [-33, 21.1], [-29, 19.2], [-26.5, 15.2], [-24.2, 10.8], [-22.6, 8.3], [-21.6, 7.6]]);
  const F = sh([[-62, 11.5], [-40, 11.5], [-30, 10.0], [-26, 8.8], [-23.5, 7.7], [-21.6, 7.2]]);
  const B = sh([[-62, 11.5], [-40, 11.2], [-30, 9.8], [-26, 8.6], [-23.5, 7.4], [-21.6, 6.9]]);
  const COLS = 160;
  const ROWS = 90;
  const pos = [];
  const uv = [];
  const idx = [];
  for (let i = 0; i <= ROWS; i++) {
    const y = -21.6 + Y0 - (40.4 * i) / ROWS;
    for (let j = 0; j <= COLS; j++) {
      const th = (j / COLS) * Math.PI * 2;
      const s = Math.sin(th);
      const c = Math.cos(th);
      const a = A(y);
      const d = c >= 0 ? F(y) : B(y);
      const n = 2.6;
      let r = Math.pow(Math.pow(Math.abs(s / a), n) + Math.pow(Math.abs(c / d), n), -1 / n);
      // soft folds
      r += 0.12 * Math.sin(th * 9 + y * 0.3) * Math.min(1, Math.max(0, -22 + Y0 - y) / 6);
      pos.push(r * s, y, r * c - 0.6);
      uv.push((j / COLS) * 30, y / 1.6);
    }
  }
  const W = COLS + 1;
  for (let i = 0; i < ROWS; i++) {
    for (let j = 0; j < COLS; j++) {
      const a = i * W + j;
      const b = a + 1;
      const c = a + W;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(idx);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  const fabric = makeFabricNormalMap();
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0x1d2430,
    roughness: 0.92,
    sheen: 1,
    sheenRoughness: 0.6,
    sheenColor: new THREE.Color(0x4a5568),
    normalMap: fabric,
    normalScale: new THREE.Vector2(0.6, 0.6),
    side: THREE.DoubleSide,
  });
  const torso = new THREE.Mesh(g, mat);
  torso.castShadow = true;
  torso.receiveShadow = true;

  // ribbed crew-neck band: a rounded-rectangle profile swept around the neck
  const NA = 160;
  const prof = [];
  const PW = 0.62; // radial thickness
  const PH = 1.5; // band height
  for (let k = 0; k <= 24; k++) {
    const t = (k / 24) * Math.PI * 2;
    const ct = Math.cos(t);
    const st = Math.sin(t);
    const e = 0.45;
    prof.push([Math.sign(ct) * Math.pow(Math.abs(ct), e) * PW * 0.5, Math.sign(st) * Math.pow(Math.abs(st), e) * PH * 0.5]);
  }
  const cpos = [];
  const cuv = [];
  const cidx = [];
  for (let j = 0; j <= NA; j++) {
    const th = (j / NA) * Math.PI * 2;
    const s = Math.sin(th);
    const c = Math.cos(th);
    const a = 7.45;
    const d = c >= 0 ? 7.1 : 6.75;
    const r = Math.pow(Math.pow(Math.abs(s / a), 2.4) + Math.pow(Math.abs(c / d), 2.4), -1 / 2.4);
    const yc = -21.7 + Y0 - 0.9 * Math.max(0, c) ** 2;
    for (let k = 0; k < prof.length; k++) {
      const rr = r + prof[k][0] + 0.03 * Math.sin(th * 140);
      cpos.push(rr * s, yc + prof[k][1], rr * c - 0.6);
      cuv.push(j / NA * 140, k / 24);
    }
  }
  const PL = prof.length;
  for (let j = 0; j < NA; j++) {
    for (let k = 0; k < PL - 1; k++) {
      const a = j * PL + k;
      const b = a + 1;
      const c = a + PL;
      const d = c + 1;
      cidx.push(a, b, c, b, d, c);
    }
  }
  const cg = new THREE.BufferGeometry();
  cg.setIndex(cidx);
  cg.setAttribute('position', new THREE.Float32BufferAttribute(cpos, 3));
  cg.setAttribute('uv', new THREE.Float32BufferAttribute(cuv, 2));
  cg.computeVertexNormals();
  const cmat = mat.clone();
  cmat.color = new THREE.Color(0x222a36);
  const collar = new THREE.Mesh(cg, cmat);
  collar.castShadow = true;
  collar.receiveShadow = true;
  const group = new THREE.Group();
  group.add(torso, collar);
  return group;
}
