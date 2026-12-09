import * as THREE from 'three';
import { H, jawTransform } from './head.js';
import { smoothstep, srgbToLinear } from './math.js';

// Adds a jaw morph target to a geometry: weightFn(x,y,z) in [0,1].
function addJawMorph(g, weightFn) {
  const p = g.getAttribute('position');
  const out = new Float32Array(p.count * 3);
  const o = [0, 0, 0];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    jawTransform(x, y, z, weightFn(x, y, z), o);
    out[i * 3] = o[0];
    out[i * 3 + 1] = o[1];
    out[i * 3 + 2] = o[2];
  }
  const t = g.clone();
  t.setAttribute('position', new THREE.BufferAttribute(out, 3));
  t.computeVertexNormals();
  g.morphAttributes.position = [new THREE.BufferAttribute(out, 3)];
  g.morphAttributes.normal = [t.getAttribute('normal')];
}

function colorize(g, rgb) {
  const n = g.getAttribute('position').count;
  const c = new Float32Array(n * 3);
  const lin = rgb.map(srgbToLinear);
  for (let i = 0; i < n; i++) c.set(lin, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
}

function teethRow(upper) {
  const geos = [];
  const z0 = upper ? 9.05 : 8.82;
  const k = upper ? 0.19 : 0.21;
  const yEdge = upper ? H.ys - 0.28 : H.ys - 0.12;
  // half-widths, half-heights, half-depths per tooth from the midline
  const spec = upper
    ? [[0.43, 0.52, 0.16], [0.34, 0.46, 0.15], [0.38, 0.5, 0.24], [0.34, 0.42, 0.3], [0.33, 0.4, 0.32], [0.48, 0.38, 0.42]]
    : [[0.27, 0.44, 0.14], [0.29, 0.44, 0.15], [0.34, 0.47, 0.22], [0.33, 0.4, 0.29], [0.34, 0.38, 0.32], [0.5, 0.36, 0.42]];
  for (const side of [1, -1]) {
    let s = 0.01;
    for (const [w, h, d] of spec) {
      // walk along arc length of the arch z = z0 - k x^2
      let x = 0;
      let acc = 0;
      const target = s + w;
      while (acc < target) {
        const dx = 0.005;
        acc += Math.hypot(dx, 2 * k * x * dx);
        x += dx;
      }
      s += 2 * w + 0.025;
      const z = z0 - k * x * x;
      const g = new THREE.SphereGeometry(1, 18, 14);
      const p = g.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        // flatten into a boxy tooth shape
        const px = p.getX(i);
        const py = p.getY(i);
        const pz = p.getZ(i);
        const sq = (v) => Math.sign(v) * Math.pow(Math.abs(v), 0.7);
        p.setXYZ(i, sq(px) * w, sq(py) * h, sq(pz) * d);
      }
      g.computeVertexNormals();
      g.rotateY(Math.atan(2 * k * x) * side);
      g.translate(side * x, upper ? yEdge + h : yEdge - h, z);
      colorize(g, [226, 218, 196]);
      geos.push(g);
    }
  }
  // gums
  const pts = [];
  for (let i = -20; i <= 20; i++) {
    const x = (i / 20) * 2.75;
    pts.push(new THREE.Vector3(x, upper ? yEdge + 1.0 : yEdge - 0.9, z0 - k * x * x - 0.05));
  }
  const gum = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.42, 12, false);
  colorize(gum, [186, 92, 96]);
  geos.push(gum);
  return geos;
}

function merge(geos) {
  let n = 0;
  let ni = 0;
  for (const g of geos) {
    n += g.getAttribute('position').count;
    ni += g.index.count;
  }
  const pos = new Float32Array(n * 3);
  const nrm = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const idx = new Uint32Array(ni);
  let o = 0;
  let oi = 0;
  for (const g of geos) {
    const c = g.getAttribute('position').count;
    pos.set(g.getAttribute('position').array, o * 3);
    nrm.set(g.getAttribute('normal').array, o * 3);
    col.set(g.getAttribute('color').array, o * 3);
    const gi = g.index.array;
    for (let i = 0; i < gi.length; i++) idx[oi + i] = gi[i] + o;
    o += c;
    oi += gi.length;
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

export function buildMouth() {
  const group = new THREE.Group();
  const morphMeshes = [];

  // dark oral cavity (seen from inside)
  const cav = new THREE.SphereGeometry(1, 48, 32);
  cav.scale(2.75, 2.05, 3.05);
  cav.translate(0, H.ys - 0.2, 6.85);
  {
    const p = cav.getAttribute('position');
    const c = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const depth = smoothstep(9.5, 5, p.getZ(i));
      const r = 70 - 50 * depth;
      c.set([srgbToLinear(r), srgbToLinear(r * 0.32), srgbToLinear(r * 0.34)], i * 3);
    }
    cav.setAttribute('color', new THREE.BufferAttribute(c, 3));
  }
  addJawMorph(cav, (x, y) => smoothstep(H.ys + 0.4, H.ys - 0.6, y));
  const cavMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: THREE.BackSide });
  const cavity = new THREE.Mesh(cav, cavMat);
  group.add(cavity);
  morphMeshes.push(cavity);

  const toothMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.28,
    clearcoat: 0.6,
    clearcoatRoughness: 0.15,
  });
  const upper = new THREE.Mesh(merge(teethRow(true)), toothMat);
  group.add(upper);

  const lowerGeos = teethRow(false);
  // tongue
  const tg = new THREE.SphereGeometry(1, 40, 24);
  tg.scale(1.95, 0.6, 2.5);
  tg.translate(0, H.ys - 1.05, 7.15);
  colorize(tg, [176, 84, 86]);
  lowerGeos.push(tg);
  const lg = merge(lowerGeos);
  addJawMorph(lg, () => 1);
  const lowerMesh = new THREE.Mesh(lg, toothMat);
  group.add(lowerMesh);
  morphMeshes.push(lowerMesh);
  for (const m of morphMeshes) m.morphTargetInfluences = [0];
  return { group, morphMeshes };
}
