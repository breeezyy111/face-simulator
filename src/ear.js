import * as THREE from 'three';
import { clamp, smoothstep, gauss, g2, srgbToLinear, mixRGB, fbm3 } from './math.js';

// Procedural ear: a thin "pillow" whose front face carries helix, antihelix,
// concha, tragus and lobe relief. Built for the right side, mirrored for left.

function outline(phi) {
  const c = Math.cos(phi);
  const s = Math.sin(phi);
  let ra = 1.72;
  if (c < 0) ra *= 1.08;
  if (s < 0) ra *= 1 - 0.36 * s * s;
  const rb = s > 0 ? 3.1 : 3.0;
  return [ra * c, rb * s];
}

function relief(rho, phi, a, b) {
  const c = Math.cos(phi);
  const s = Math.sin(phi);
  const lobe = smoothstep(-0.7, -0.92, s);
  const notch = smoothstep(0.45, 0.8, c) * smoothstep(0.25, -0.2, s);
  const helix = (1 - lobe) * (1 - notch);
  let h = 0;
  h += 0.4 * gauss(rho - 0.9, 0.075) * helix;
  h += 0.12 * smoothstep(0.8, 1.0, rho) * helix;
  const back = smoothstep(0.45, 0.0, c) * smoothstep(-0.75, -0.4, s);
  h -= 0.24 * gauss(rho - 0.76, 0.07) * back;
  h += 0.34 * gauss(rho - 0.6, 0.09) * smoothstep(0.4, 0.05, c) * smoothstep(-0.8, -0.45, s);
  // superior crus of the antihelix
  h += 0.2 * gauss(rho - 0.55, 0.1) * smoothstep(0.2, 0.7, s) * smoothstep(-0.2, 0.3, c);
  h -= 0.85 * g2(a - 0.32, b + 0.35, 0.72, 0.98);
  h -= 1.1 * g2(a - 0.72, b + 0.45, 0.2, 0.26);
  h += 0.5 * g2(a - 1.32, b + 0.55, 0.27, 0.42);
  h += 0.3 * g2(a - 0.08, b + 1.42, 0.35, 0.28);
  h += 0.28 * g2(a - 0.55, b - 0.55, 0.72, 0.15);
  h += 0.18 * lobe * (1 - rho * rho);
  return h;
}

export function buildEar(side) {
  const NP = 120;
  const NF = 44;
  const NRIM = 10;
  const NB = 16;
  const th = 0.36;
  const rows = [];
  for (let i = 0; i <= NF; i++) rows.push({ kind: 'f', rho: i / NF });
  for (let i = 1; i < NRIM; i++) rows.push({ kind: 'r', beta: (Math.PI * i) / NRIM });
  for (let i = NB; i >= 0; i--) rows.push({ kind: 'b', rho: i / NB });
  const pos = [];
  const col = [];
  const uv = [];
  const pt = (row, phi) => {
    const o = outline(phi);
    if (row.kind === 'f' || row.kind === 'b') {
      const a = o[0] * row.rho;
      const b = o[1] * row.rho;
      if (row.kind === 'f') {
        const h = relief(row.rho, phi, a, b);
        return [a, b, th / 2 + h, h];
      }
      return [a, b, -th / 2 - 0.12 * (1 - row.rho * row.rho), 0];
    }
    const hf = relief(1, phi, o[0], o[1]);
    const top = th / 2 + hf;
    const bot = -th / 2;
    const mid = (top + bot) / 2;
    const rr = (top - bot) / 2;
    const l = Math.hypot(o[0], o[1]);
    const ox = o[0] / l;
    const oy = o[1] / l;
    return [o[0] + ox * rr * 0.8 * Math.sin(row.beta), o[1] + oy * rr * 0.8 * Math.sin(row.beta), mid + rr * Math.cos(row.beta), 0];
  };
  // orientation
  const m = new THREE.Matrix4();
  m.makeRotationY(-24 * (Math.PI / 180));
  m.multiply(new THREE.Matrix4().makeRotationX(-14 * (Math.PI / 180)));
  const v = new THREE.Vector3();
  for (let r = 0; r < rows.length; r++) {
    for (let j = 0; j <= NP; j++) {
      const phi = (j / NP) * Math.PI * 2;
      const [a, b, n, h] = pt(rows[r], phi);
      // local axes: a -> +z (anterior), b -> +y, n -> +x (lateral)
      v.set(n, b, a).applyMatrix4(m);
      v.x += 7.0;
      v.y += -1.95;
      v.z += -1.15;
      pos.push(side * v.x, v.y, v.z);
      // colour
      let c = [206, 160, 144];
      const rho = rows[r].rho ?? 1;
      c = mixRGB(c, [200, 132, 120], 0.45 * smoothstep(0.7, 1.0, rho) + (rows[r].kind === 'r' ? 0.4 : 0));
      if (rows[r].kind === 'f') {
        const occ = clamp(-h * 0.7, 0, 0.6);
        c = mixRGB(c, [120, 70, 62], occ);
        c = mixRGB(c, [40, 20, 18], smoothstep(-0.7, -1.2, h));
      }
      const nz = 1 + 0.05 * fbm3(a * 1.3, b * 1.3, r * 0.1, 3);
      col.push(srgbToLinear(c[0] * nz), srgbToLinear(c[1] * nz), srgbToLinear(c[2] * nz));
      uv.push(a / 2, b / 2);
    }
  }
  const W = NP + 1;
  const idx = [];
  for (let r = 0; r < rows.length - 1; r++) {
    for (let j = 0; j < NP; j++) {
      const a = r * W + j;
      const b = a + W;
      const c = a + 1;
      const d = b + 1;
      // local (a,b,n) -> world (z,y,x) is a reflection, so flip the winding
      if (side > 0) idx.push(a, c, b, c, d, b);
      else idx.push(a, b, c, c, b, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(idx);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  // weld the seam column normals
  const nrm = g.getAttribute('normal');
  for (let r = 0; r < rows.length; r++) {
    const a = r * W;
    const b = r * W + NP;
    const x = nrm.getX(a) + nrm.getX(b);
    const y = nrm.getY(a) + nrm.getY(b);
    const z = nrm.getZ(a) + nrm.getZ(b);
    const l = Math.hypot(x, y, z) || 1;
    nrm.setXYZ(a, x / l, y / l, z / l);
    nrm.setXYZ(b, x / l, y / l, z / l);
  }
  return g;
}
