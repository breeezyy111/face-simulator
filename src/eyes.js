import * as THREE from 'three';
import { H, foldD, faceZ, LID_EDGE, skinColor, browInfo } from './head.js';
import { clamp, lerp, smoothstep, rng, srgbToLinear } from './math.js';
import { buildStrandGeometry } from './strands.js';
import { makeEyeTexture } from './textures.js';

const DEG = Math.PI / 180;
const PHI_M = -57 * DEG;
const PHI_L = 63 * DEG;
const PHI_A = -88 * DEG;
const PHI_B = 86 * DEG;

const warpPeak = (t, peak) => Math.pow(t, Math.log(0.5) / Math.log(peak));
function margins(phi) {
  const t = (phi - PHI_M) / (PHI_L - PHI_M);
  const psiC = lerp(-2.5, 3.5, clamp(t, 0, 1)) * DEG;
  let up = 0;
  let lo = 0;
  if (t > 0 && t < 1) {
    up = 21 * DEG * Math.pow(Math.sin(Math.PI * warpPeak(t, 0.43)), 0.72);
    lo = 15 * DEG * Math.pow(Math.sin(Math.PI * warpPeak(t, 0.58)), 0.8);
  }
  const psiUp = psiC + up;
  const psiLo = psiC - lo;
  const psiClosed = psiLo + 0.28 * (psiUp - psiLo);
  return { t, psiUp, psiLo, psiClosed };
}
const dirOf = (phi, psi, out = [0, 0, 0]) => {
  out[0] = Math.sin(phi) * Math.cos(psi);
  out[1] = Math.sin(psi);
  out[2] = Math.cos(phi) * Math.cos(psi);
  return out;
};

// distance from the eye centre to the face skin along dir (side = +1 eye)
function faceDist(d) {
  const E = H.eye;
  const g = (t) => E.ez + t * d[2] - faceZ(E.ex + t * d[0], E.ey + t * d[1]);
  let lo = E.R;
  let hi = E.R + 4.5;
  if (g(lo) > 0) return lo;
  if (g(hi) < 0) return hi;
  for (let i = 0; i < 18; i++) {
    const m = (lo + hi) / 2;
    if (g(m) < 0) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}
const foldAt = (d, r) => foldD(r * d[0], r * d[1]);

// how far (in elevation) the lid shell extends: until it meets the skin rim
function shellEnd(phi, psiStart, dirSign) {
  const d = [0, 0, 0];
  const dAt = (psi) => {
    dirOf(phi, psi, d);
    return foldAt(d, faceDist(d));
  };
  if (dAt(psiStart) >= LID_EDGE) return psiStart;
  let a = psiStart;
  let b = psiStart;
  for (let i = 0; i < 90; i++) {
    b = a + dirSign * 1 * DEG;
    if (Math.abs(b) > 87 * DEG) return a;
    if (dAt(b) >= LID_EDGE) break;
    a = b;
  }
  for (let i = 0; i < 10; i++) {
    const m = (a + b) / 2;
    if (dAt(m) < LID_EDGE) a = m;
    else b = m;
  }
  return a;
}

function lidColor(f, upper, t) {
  // f = 0 at margin -> 1 at outer edge
  let c = upper ? [206, 156, 136] : [208, 158, 138];
  const margin = smoothstep(0.08, 0.0, f);
  c = c.map((v, i) => lerp(v, [188, 126, 116][i], margin));
  if (upper) c = c.map((v, i) => lerp(v, [172, 124, 110][i], smoothstep(0.45, 0.95, f) * 0.4));
  else c = c.map((v, i) => lerp(v, [172, 124, 118][i], smoothstep(0.2, 0.9, f) * 0.45));
  const corner = Math.max(smoothstep(0.12, 0.0, t), smoothstep(0.88, 1.0, t));
  c = c.map((v, i) => lerp(v, [184, 116, 110][i], corner * 0.5));
  return c.map(srgbToLinear);
}

function buildLid(side, upper) {
  const E = H.eye;
  const NS = 90;
  const NK = 24;
  const pos = [];
  const posC = [];
  const col = [];
  const idx = [];
  const d = [0, 0, 0];
  const T = upper ? 0.1 : 0.085;
  for (let i = 0; i <= NS; i++) {
    const phi = lerp(PHI_A, PHI_B, i / NS);
    const m = margins(phi);
    const psiM = upper ? m.psiUp : m.psiLo;
    const psiC = upper ? m.psiClosed : m.psiClosed - 0.4 * DEG;
    const end = shellEnd(phi, upper ? Math.max(psiM, m.psiClosed) : Math.min(psiM, m.psiClosed), upper ? 1 : -1);
    for (let k = 0; k <= NK; k++) {
      const f = Math.pow(k / NK, 1.5);
      const rIn = E.R + 0.004 + T * smoothstep(0, 0.1, f) + (upper ? 0.03 : 0.02) * smoothstep(0.05, 0.3, f);
      for (const [psi0, arr] of [[psiM, pos], [psiC, posC]]) {
        const psi = psi0 + (end - psi0) * f;
        dirOf(phi, psi, d);
        const rOut = faceDist(d);
        const blend = smoothstep(upper ? 0.42 : 0.3, 1.0, f);
        const zeroExt = Math.abs(end - psi0) < 1e-4 || Math.abs(end - psiM) < 1e-4;
        const rr = zeroExt ? rIn : k === NK ? rOut : Math.max(rIn, rIn + (rOut - rIn) * blend);
        arr.push(side * d[0] * rr, d[1] * rr, d[2] * rr);
      }
      {
        const lc = lidColor(f, upper, clamp(m.t, 0, 1));
        const px = pos[pos.length - 3];
        const py = pos[pos.length - 2];
        const pz = pos[pos.length - 1];
        const wx = side * E.ex + px;
        const wy = E.ey + py;
        const wz = E.ez + pz;
        const sc = skinColor(wx, wy, wz, {
          lip: 0, roll: 0, hair: 0, beard: 0,
          eyeD: foldD(Math.abs(wx) - E.ex, wy - E.ey),
          brow: browInfo(wx, wy, wz).m,
        }).map(srgbToLinear);
        const t = smoothstep(0.45, 1.0, f);
        const ao = 0.9;
        col.push(lerp(lc[0], sc[0], t) * ao, lerp(lc[1], sc[1], t) * ao * 0.98, lerp(lc[2], sc[2], t) * ao * 0.97);
      }
    }
  }
  const W = NK + 1;
  for (let i = 0; i < NS; i++) {
    for (let k = 0; k < NK; k++) {
      const a = i * W + k;
      const b = a + 1;
      const c = a + W;
      const e = c + 1;
      // orientation so normals face away from the eyeball
      let flip = upper ? side > 0 : side < 0;
      if (flip) idx.push(a, c, b, b, c, e);
      else idx.push(a, b, c, b, e, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(idx);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  const gc = new THREE.BufferGeometry();
  gc.setIndex(idx);
  gc.setAttribute('position', new THREE.Float32BufferAttribute(posC, 3));
  gc.computeVertexNormals();
  g.morphAttributes.position = [new THREE.Float32BufferAttribute(posC, 3)];
  g.morphAttributes.normal = [gc.getAttribute('normal')];
  // UVs for the pore map
  const uv = [];
  for (let i = 0; i <= NS; i++) for (let k = 0; k <= NK; k++) uv.push(i / NS * 2.5, k / NK * 1.2);
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

function buildLashes(side) {
  const E = H.eye;
  const R = rng(side > 0 ? 11 : 12);
  const strands = [];
  const d = [0, 0, 0];
  const rot = (p, axis, ang) => {
    // Rodrigues rotation about axis through origin
    const [kx, ky, kz] = axis;
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    const dot = kx * p[0] + ky * p[1] + kz * p[2];
    return [
      p[0] * c + (ky * p[2] - kz * p[1]) * s + kx * dot * (1 - c),
      p[1] * c + (kz * p[0] - kx * p[2]) * s + ky * dot * (1 - c),
      p[2] * c + (kx * p[1] - ky * p[0]) * s + kz * dot * (1 - c),
    ];
  };
  for (const upper of [true, false]) {
    const n = upper ? 75 : 34;
    for (let i = 0; i < n; i++) {
      const t = 0.05 + 0.9 * ((i + R() * 0.8) / n);
      const phi = lerp(PHI_M, PHI_L, t);
      const m = margins(phi);
      const psi = upper ? m.psiUp + 1.6 * DEG : m.psiLo - 1.4 * DEG;
      dirOf(phi, psi, d);
      const rr = E.R + (upper ? 0.085 : 0.07);
      const root = [d[0] * rr, d[1] * rr, d[2] * rr];
      const outward = [d[0], d[1], d[2]];
      const up = upper ? 1 : -1;
      const fan = (t - 0.5) * 0.9;
      let dir = [outward[0] * 0.8 + fan * 0.5, up * 0.45 + outward[1] * 0.3, outward[2] * 0.8];
      const len = upper ? 0.42 + 0.26 * Math.sin(Math.PI * t) + R() * 0.1 : 0.17 + 0.1 * Math.sin(Math.PI * t) + R() * 0.05;
      const seg = 6;
      const pts = [root];
      let p = root;
      for (let s = 1; s <= seg; s++) {
        const l = Math.hypot(dir[0], dir[1], dir[2]);
        const step = len / seg;
        p = [p[0] + (dir[0] / l) * step, p[1] + (dir[1] / l) * step, p[2] + (dir[2] / l) * step];
        pts.push(p);
        dir = [dir[0] * 0.9, dir[1] + up * 0.32, dir[2] * 0.88];
      }
      const axis = [Math.cos(phi), 0, -Math.sin(phi)];
      const dPsi = (upper ? m.psiClosed - m.psiUp : m.psiClosed - m.psiLo) ;
      // rotating about +axis increases elevation for this meridian
      const closed = pts.map((q) => rot(q, axis, -dPsi));
      const mir = (q) => [side * q[0], q[1], q[2]];
      const grey = R() < 0.12;
      const c = grey ? [0.25, 0.23, 0.22] : upper ? [0.02, 0.016, 0.014] : [0.05, 0.04, 0.035];
      strands.push({
        pts: pts.map(mir),
        open: closed.map(mir),
        n: mir(outward),
        side: mir([Math.cos(phi), 0, -Math.sin(phi)]),
        width: upper ? 0.021 : 0.014,
        color: c,
        rootDark: 0.2,
      });
    }
  }
  return buildStrandGeometry(strands, { morph: true });
}

export function buildEyes(skinMat, poreMap) {
  const E = H.eye;
  const irisAngle = Math.asin(0.58 / E.R);
  const eyeTex = makeEyeTexture(irisAngle);
  const eyeGeo = new THREE.SphereGeometry(E.R, 96, 64);
  eyeGeo.rotateX(Math.PI / 2);
  {
    const p = eyeGeo.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = p.getY(i);
      const z = p.getZ(i);
      const a = Math.acos(clamp(z / E.R, -1, 1));
      if (a < irisAngle) {
        const q = a / irisAngle;
        p.setZ(i, E.R * Math.cos(irisAngle) + 0.03 * (1 - q * q));
        const rr = Math.hypot(x, y);
        const target = E.R * Math.sin(irisAngle) * q;
        if (rr > 1e-6) {
          p.setX(i, (x / rr) * target);
          p.setY(i, (y / rr) * target);
        }
      }
    }
    eyeGeo.computeVertexNormals();
  }
  const eyeMat = new THREE.MeshPhysicalMaterial({
    map: eyeTex,
    roughness: 0.32,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
  });
  // cornea
  const lz = E.R * Math.cos(irisAngle);
  const lr = E.R * Math.sin(irisAngle);
  const apex = E.R + 0.09;
  const zc = (apex * apex - lr * lr - lz * lz) / (2 * (apex - lz));
  const Rc = apex - zc;
  const capAngle = Math.acos((lz - zc) / Rc) + 0.04;
  const corneaGeo = new THREE.SphereGeometry(Rc, 64, 24, 0, Math.PI * 2, 0, capAngle);
  corneaGeo.rotateX(Math.PI / 2);
  corneaGeo.translate(0, 0, zc - 0.004);
  const corneaMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    transmission: 1,
    thickness: 0.12,
    ior: 1.376,
    roughness: 0.0,
    metalness: 0,
    specularIntensity: 1,
    clearcoat: 1,
    clearcoatRoughness: 0,
    transparent: false,
  });

  const lidMat = skinMat;
  const lashMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide, envMapIntensity: 0.3 });
  const carMat = new THREE.MeshPhysicalMaterial({ color: 0xc77a74, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.1 });

  const group = new THREE.Group();
  const eyes = [];
  const lids = [];
  for (const side of [1, -1]) {
    const g = new THREE.Group();
    g.position.set(side * E.ex, E.ey, E.ez);
    const ball = new THREE.Group();
    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.castShadow = false;
    eye.receiveShadow = true;
    const cornea = new THREE.Mesh(corneaGeo, corneaMat);
    ball.add(eye, cornea);
    g.add(ball);
    eyes.push(ball);
    for (const upper of [true, false]) {
      const lg = buildLid(side, upper);
      const lid = new THREE.Mesh(lg, lidMat);
      lid.castShadow = true;
      lid.receiveShadow = true;
      lid.morphTargetInfluences = [0];
      g.add(lid);
      lids.push(lid);
    }
    const lashes = new THREE.Mesh(buildLashes(side), lashMat);
    lashes.morphTargetInfluences = [0];
    lashes.castShadow = true;
    g.add(lashes);
    lids.push(lashes);
    // caruncle
    const car = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), carMat);
    const m = margins(PHI_M + 6 * DEG);
    const d = dirOf(PHI_M + 7 * DEG, (m.psiUp + m.psiLo) / 2);
    car.scale.set(0.8, 1.2, 0.6);
    car.position.set(side * d[0] * (E.R - 0.03), d[1] * (E.R - 0.03), d[2] * (E.R - 0.03));
    g.add(car);
    group.add(g);
  }
  return { group, eyes, lids, poreMap };
}
