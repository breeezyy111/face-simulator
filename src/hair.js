import * as THREE from 'three';
import {
  H, surfaceFrame, hairMask, browInfo, jawWeight, jawTransform, openPosition, headWeight,
} from './head.js';
import { clamp, lerp, smoothstep, rng, srgbToLinear, fbm3 } from './math.js';
import { buildStrandGeometry } from './strands.js';

const lin = (c) => c.map(srgbToLinear);
const DARK = lin([36, 28, 23]);
const MID = lin([74, 60, 50]);
const GREY = lin([150, 145, 140]);
const WHITE = lin([190, 186, 182]);

// Area-weighted random sampling of points on the face mesh.
function makeSampler(face, weightFn) {
  const { pos, param, index } = face;
  const nT = index.length / 3;
  const cum = new Float64Array(nT);
  let total = 0;
  for (let t = 0; t < nT; t++) {
    const a = index[t * 3];
    const b = index[t * 3 + 1];
    const c = index[t * 3 + 2];
    const ux = pos[b * 3] - pos[a * 3];
    const uy = pos[b * 3 + 1] - pos[a * 3 + 1];
    const uz = pos[b * 3 + 2] - pos[a * 3 + 2];
    const vx = pos[c * 3] - pos[a * 3];
    const vy = pos[c * 3 + 1] - pos[a * 3 + 1];
    const vz = pos[c * 3 + 2] - pos[a * 3 + 2];
    const area =
      0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    const w = (weightFn(a) + weightFn(b) + weightFn(c)) / 3;
    total += area * w;
    cum[t] = total;
  }
  return (R) => {
    const r = R() * total;
    let lo = 0;
    let hi = nT - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] < r) lo = mid + 1;
      else hi = mid;
    }
    const a = index[lo * 3];
    const b = index[lo * 3 + 1];
    const c = index[lo * 3 + 2];
    let u = R();
    let v = R();
    if (u + v > 1) {
      u = 1 - u;
      v = 1 - v;
    }
    const w = 1 - u - v;
    const th = param[a * 4] * w + param[b * 4] * u + param[c * 4] * v;
    const y = param[a * 4 + 1] * w + param[b * 4 + 1] * u + param[c * 4 + 1] * v;
    return { theta: th, y, part: param[a * 4 + 2] };
  };
}

// Grow one strand across the surface in (theta, y) parameter space.
function grow(root, comb, len, segs, hmax, opts = {}) {
  let th = root.theta;
  let y = root.y;
  const pts = [];
  let n0 = null;
  let free = null;
  for (let i = 0; i <= segs; i++) {
    const f = i / segs;
    if (free) {
      free.p = [free.p[0] + free.d[0] * free.step, free.p[1] + free.d[1] * free.step, free.p[2] + free.d[2] * free.step];
      free.d = [free.d[0], free.d[1] - 0.15, free.d[2]];
      const l = Math.hypot(...free.d);
      free.d = free.d.map((v) => v / l);
      pts.push(free.p);
      continue;
    }
    const fr = surfaceFrame(th, y, root.part);
    if (!n0) n0 = fr.n;
    const h = 0.012 + hmax * Math.sin(Math.min(1, f * 1.5) * Math.PI * 0.5);
    const p = [fr.p[0] + fr.n[0] * h, fr.p[1] + fr.n[1] * h, fr.p[2] + fr.n[2] * h];
    pts.push(p);
    if (i === segs) break;
    const c = comb(fr.p, fr.n, f);
    const step = len / segs;
    const { tx, ty } = fr;
    const a11 = tx[0] * tx[0] + tx[1] * tx[1] + tx[2] * tx[2];
    const a12 = tx[0] * ty[0] + tx[1] * ty[1] + tx[2] * ty[2];
    const a22 = ty[0] * ty[0] + ty[1] * ty[1] + ty[2] * ty[2];
    const b1 = (tx[0] * c[0] + tx[1] * c[1] + tx[2] * c[2]) * step;
    const b2 = (ty[0] * c[0] + ty[1] * c[1] + ty[2] * c[2]) * step;
    const det = a11 * a22 - a12 * a12;
    if (Math.abs(det) < 1e-9) break;
    let dth = (b1 * a22 - b2 * a12) / det;
    let dy = (a11 * b2 - a12 * b1) / det;
    // cap step in y (near-horizontal surfaces such as under the chin)
    if (Math.abs(dy) > step * 1.5) {
      dth *= (step * 1.5) / Math.abs(dy);
      dy = Math.sign(dy) * step * 1.5;
    }
    const ny = y + dy;
    if (opts.yMin !== undefined && ny < opts.yMin) {
      // leave the surface and hang freely
      const l = Math.hypot(c[0], c[1], c[2]);
      free = { p, d: [c[0] / l, c[1] / l, c[2] / l], step };
      continue;
    }
    th += dth;
    y = ny;
  }
  return { pts, n: n0 };
}

function pickColor(R, greyFrac) {
  const r = R();
  let c;
  if (r < greyFrac * 0.3) c = WHITE;
  else if (r < greyFrac) c = GREY;
  else if (r < greyFrac + 0.25) c = MID;
  else c = DARK;
  const k = 0.85 + R() * 0.3;
  return [c[0] * k, c[1] * k, c[2] * k];
}

export function buildScalpHair(face, count = 60000) {
  const R = rng(101);
  const sample = makeSampler(face, (i) => {
    const m = hairMaskAt(face, i);
    return m;
  });
  const strands = [];
  const partX = 2.5;
  for (let k = 0; k < count; k++) {
    const root = sample(R);
    const fr = surfaceFrame(root.theta, root.y, root.part);
    const [x, y, z] = fr.p;
    const m = hairMask(x, y, z);
    if (R() > m) continue;
    const top = smoothstep(4.5, 9.5, y) * smoothstep(-8, -2, z);
    const crown = smoothstep(-2, -7, z) * smoothstep(5, 10, y);
    const jitter = [fbm3(x * 0.4, y * 0.4, z * 0.4, 2), fbm3(x * 0.4 + 9, y * 0.4, z * 0.4, 2)];
    const h0 = (R() - 0.5) * 0.4;
    const h1 = (R() - 0.5) * 0.4;
    const comb = (p, n, f) => {
      const [px, py, pz] = p;
      let d;
      if (px < partX) d = [-0.6 - 0.2 * f, -0.12, -0.55];
      else d = [0.95, -0.35, -0.25];
      const side = [Math.sign(px) * 0.15, -1, -0.45];
      const back = [0, -1, -0.1];
      const tp = smoothstep(4.5, 9.0, py);
      d = [lerp(side[0], d[0], tp), lerp(side[1], d[1], tp), lerp(side[2], d[2], tp)];
      const bk = smoothstep(-3, -7, pz) * smoothstep(8, 4, py);
      d = [lerp(d[0], back[0], bk), lerp(d[1], back[1], bk), lerp(d[2], back[2], bk)];
      d[0] += jitter[0] * 0.5 + h0 * f;
      d[2] += jitter[1] * 0.5 + h1 * f;
      return d;
    };
    const edge = smoothstep(0.2, 1, m);
    const lenBase = lerp(1.1, 3.4, top) + crown * 0.4;
    const len = lenBase * (0.55 + 0.45 * edge) * (0.8 + R() * 0.4);
    const hmax = (lerp(0.12, 0.62, top) + 0.1 * crown) * (0.4 + R() * 0.8) * edge;
    const s = grow(root, comb, len, 5, hmax);
    const temple = smoothstep(4, 7, Math.abs(x)) * smoothstep(7, 2, y);
    const grey = 0.1 + 0.28 * temple;
    strands.push({
      pts: s.pts,
      n: s.n,
      width: 0.028 + R() * 0.01,
      jitter: 0.3,
      color: pickColor(R, grey),
      rootDark: 0.7,
    });
  }
  return buildStrandGeometry(strands);
}

function hairMaskAt(face, i) {
  const p = face.pos;
  return hairMask(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
}

export function buildBeard(face, count = 66000) {
  const R = rng(202);
  const sample = makeSampler(face, (i) => face.param[i * 4 + 3]);
  const strands = [];
  for (let k = 0; k < count; k++) {
    const root = sample(R);
    const fr = surfaceFrame(root.theta, root.y, root.part);
    const [x, y, z] = fr.p;
    const ax = Math.abs(x);
    const sx = Math.sign(x) || 1;
    const mustache = root.part > 0 && z > 6.5 && ax < 3.2 && y > H.ys;
    const chin = smoothstep(-8.5, -11, y) * smoothstep(5, 8.5, z);
    const under = smoothstep(-11.3, -12.6, y) * smoothstep(1.5, 6, z);
    const jit = fbm3(x * 0.8, y * 0.8, z * 0.8, 2);
    const a0 = (R() - 0.5) * 0.9;
    const a1 = (R() - 0.5) * 0.6;
    const ph = R() * 6.28;
    const wv = 0.15 + R() * 0.25;
    const comb = (p, n, f) => {
      const [px, py, pz] = p;
      if (mustache) return [sx * (0.5 + 0.3 * f) + a0 * 0.4 * f, -1, 0.3];
      let d = [sx * 0.12 + jit * 0.45 + a0 * f + wv * Math.sin(ph + f * 7), -1, 0.2 + a1 * f];
      const u = smoothstep(-11.0, -12.6, py) * smoothstep(1.5, 6, pz);
      d = [lerp(d[0], 0.15 * sx, u), lerp(d[1], -0.35, u), lerp(d[2], -1, u)];
      return d;
    };
    const bm = face.param ? 1 : 1;
    void bm;
    let len;
    let hmax;
    if (mustache) {
      len = 0.75 + R() * 0.35;
      hmax = 0.12 + R() * 0.12;
    } else {
      len = lerp(1.1, 1.85, chin) * (0.6 + R() * 0.7);
      len = lerp(len, 1.0 + R() * 0.4, under);
      hmax = lerp(0.2, 0.62, chin) * (0.45 + R() * 0.8);
    }
    const s = grow(root, comb, len, 6, hmax, mustache ? { yMin: H.ys + 0.12 } : {});
    // jaw-open positions: rigidly follow the root
    const rootP = fr.p;
    const w = jawWeight(rootP[0], rootP[1], rootP[2], root.part);
    const ro = openPosition(rootP[0], rootP[1], rootP[2], root.part, [0, 0, 0]);
    const rj = jawTransform(rootP[0], rootP[1], rootP[2], w, [0, 0, 0]);
    const off = [ro[0] - rj[0], ro[1] - rj[1], ro[2] - rj[2]];
    const open = s.pts.map((q) => {
      const t = jawTransform(q[0], q[1], q[2], w, [0, 0, 0]);
      return [t[0] + off[0], t[1] + off[1], t[2] + off[2]];
    });
    const grey = 0.16 + 0.12 * chin;
    strands.push({
      pts: s.pts,
      open,
      n: s.n,
      width: 0.022 + R() * 0.009,
      jitter: 0.45,
      color: pickColor(R, grey),
      rootDark: 0.65,
      skin: headWeight(rootP[1], rootP[2]),
    });
  }
  return buildStrandGeometry(strands, { morph: true, skinned: true });
}

export function buildBrows(face, count = 2600) {
  const R = rng(303);
  const sample = makeSampler(face, (i) => {
    const p = face.pos;
    return browInfo(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]).m;
  });
  const strands = [];
  for (let k = 0; k < count; k++) {
    const root = sample(R);
    const fr = surfaceFrame(root.theta, root.y, root.part);
    const [x, y, z] = fr.p;
    const bi = browInfo(x, y, z);
    if (R() > bi.m) continue;
    const sx = Math.sign(x) || 1;
    const t = bi.t;
    const above = clamp((y - bi.yc) / 0.3, -1, 1);
    const comb = (p, n, f) => {
      const lat = lerp(0.2, 1, smoothstep(0.0, 0.4, t));
      let up = lerp(1, 0.12, smoothstep(0.0, 0.45, t));
      up -= 0.35 * smoothstep(0.55, 1, t) + 0.25 * above * smoothstep(0.2, 0.6, t);
      return [sx * lat, up, 0.05];
    };
    const len = lerp(0.85, 0.65, t) * (0.75 + R() * 0.5);
    const s = grow(root, comb, len, 4, 0.05 + R() * 0.08);
    strands.push({
      pts: s.pts,
      n: s.n,
      width: 0.03 + R() * 0.01,
      color: pickColor(R, 0.12),
      rootDark: 0.4,
    });
  }
  return buildStrandGeometry(strands);
}
