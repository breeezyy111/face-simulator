// Procedural head: an analytic surface r(theta, y) around the vertical axis,
// sculpted with anatomical features, plus a jaw "open" morph target.
// Units are centimetres. y = 0 at eye level, +z faces forward, +x is the
// subject's left (viewer's right).

import * as THREE from 'three';
import {
  clamp, lerp, smoothstep, gauss, g2, g3, monotone, fbm3, noise3, srgbToLinear,
  mixRGB, bezierSampler,
} from './math.js';

export const H = {
  yTop: 12.4,
  yBot: -30,
  ys: -7.0, // lip seam height
  hw: 2.45, // half mouth width
  eye: { ex: 3.2, ey: 0.1, ez: 7.45, R: 1.22, Rl: 1.33 },
  fold: { uc: 0.0, vc: 0.12, ru: 1.27, rvUp: 1.02, rvLo: 0.9, n: 2.3 },
  jaw: { py: -1.8, pz: -0.8, angle: 0.27, fwd: 1.05, down: 0.22 },
  headPivot: new THREE.Vector3(0, -5, -1.5),
};

// ---------------------------------------------------------------- profiles
const F = monotone([
  [-30, 6.1], [-20, 6.0], [-15.5, 5.4], [-13.8, 4.7], [-13.1, 4.55], [-12.6, 5.6], [-12.15, 7.3],
  [-11.75, 8.55], [-11.0, 9.3], [-10.2, 9.7], [-9.3, 9.3], [-8.6, 9.45], [-7.0, 9.85], [-5.8, 9.95],
  [-5.0, 9.75], [-4.0, 9.5], [-2.0, 9.3], [-0.5, 9.35], [0.8, 9.75], [2.0, 10.25], [3.0, 10.3],
  [5.0, 10.05], [7.0, 9.45], [9.0, 8.35], [10.5, 6.7], [11.5, 4.6], [12.1, 2.4], [12.4, 0.0],
]);
const A = monotone([
  [-30, 7.2], [-19, 7.0], [-14, 6.2], [-11.5, 6.05], [-9, 6.25], [-6.5, 6.65], [-4, 7.0],
  [-1.5, 7.25], [1, 7.45], [4, 7.75], [6, 7.6], [8, 7.05], [9.5, 6.25], [10.8, 4.9], [11.7, 3.1],
  [12.2, 1.4], [12.4, 0],
]);
const B = monotone([
  [-30, 6.0], [-20, 5.9], [-12, 5.3], [-8, 5.6], [-5.5, 7.3], [-3, 8.95], [0, 10.0], [3, 10.5],
  [6, 10.1], [8.5, 8.85], [10.3, 6.85], [11.5, 4.6], [12.1, 2.5], [12.4, 0],
]);
const N = monotone([
  [-30, 2.0], [-14, 2.05], [-9, 2.15], [-2, 2.3], [3, 2.45], [8, 2.3], [12.4, 2.0],
]);

const NH = monotone([
  [-5.2, 0], [-4.9, 0.55], [-4.6, 1.5], [-4.25, 2.2], [-3.8, 2.5], [-3.1, 2.3], [-2.2, 1.85],
  [-1.2, 1.38], [0, 0.85], [0.7, 0.45], [1.4, 0.12], [2.0, 0],
]);
const NW = monotone([
  [-5.2, 1.15], [-4.5, 1.3], [-3.8, 1.25], [-2.8, 1.02], [-1.5, 0.88], [0, 0.84], [1.0, 1.0], [2, 1.3],
]);

const nasolabial = bezierSampler([1.95, -4.35], [3.45, -5.9], [3.25, -8.6]);

export function baseRadius(s, c, y) {
  const a = A(y);
  const d = c >= 0 ? F(y) : B(y);
  if (a < 1e-4 || d < 1e-4) return 0;
  const n = N(y);
  return Math.pow(Math.pow(Math.abs(s / a), n) + Math.pow(Math.abs(c / d), n), -1 / n);
}

// ---------------------------------------------------------------- lips
export function lipUpper(ax, y) {
  const hw = H.hw;
  if (ax > hw + 0.2) return [0, 0];
  const q = clamp(ax / hw, 0, 1);
  const width = Math.sqrt(Math.max(0, 1 - q * q));
  let hU = (0.6 - 0.09 * gauss(ax, 0.22) + 0.05 * gauss(ax - 0.5, 0.25)) * width;
  hU = Math.max(hU, 0.03);
  const amp = 0.72 * Math.pow(Math.max(0, 1 - q * q), 0.7);
  const dy = y - H.ys;
  const v = dy / hU;
  let shape;
  if (v < 0.45) shape = 0.6 + 0.4 * Math.sin((Math.PI / 2) * Math.max(0, v) / 0.45);
  else if (v < 1) shape = 1 - 0.25 * ((v - 0.45) / 0.55) ** 2;
  else shape = 0.75 * Math.exp(-(((dy - hU) / 0.5) ** 2));
  const ridge = 0.05 * gauss(dy - hU, 0.06) * width;
  const mask = smoothstep(1.08, 0.95, v) * smoothstep(hw + 0.05, hw - 0.25, ax) * (dy >= -0.01 ? 1 : 0);
  return [amp * shape + ridge, mask];
}
export function lipLower(ax, y) {
  const hw = H.hw;
  if (ax > hw + 0.2) return [0, 0];
  const q = clamp(ax / hw, 0, 1);
  let hL = 0.85 * Math.pow(Math.max(0, 1 - q * q), 0.55);
  hL = Math.max(hL, 0.03);
  const amp = 0.7 * Math.pow(Math.max(0, 1 - q * q), 0.6);
  const dy = H.ys - y;
  const v = dy / hL;
  let shape;
  if (v < 0.5) shape = 0.55 + 0.45 * Math.sin((Math.PI / 2) * Math.max(0, v) / 0.5);
  else if (v < 1) shape = 1 - 0.35 * ((v - 0.5) / 0.5) ** 2;
  else shape = 0.65 * Math.exp(-(((dy - hL) / 0.7) ** 2));
  const mask = smoothstep(1.08, 0.95, v) * smoothstep(hw + 0.05, hw - 0.25, ax) * (dy >= -0.01 ? 1 : 0);
  return [amp * shape, mask];
}
export const lipRollDepth = (ax) => {
  const Lm = 1 - smoothstep(H.hw - 0.45, H.hw + 0.05, ax);
  const q = clamp(ax / H.hw, 0, 1);
  return 0.72 * Lm * (0.55 + 0.45 * (1 - q * q));
};

// ---------------------------------------------------------------- eyes
export function foldD(u, v) {
  const f = H.fold;
  const du = u - f.uc;
  const dv = v - f.vc;
  const rv = dv > 0 ? f.rvUp : f.rvLo;
  const rho = Math.pow(Math.pow(Math.abs(du / f.ru), f.n) + Math.pow(Math.abs(dv / rv), f.n), 1 / f.n);
  const ang = Math.atan2(Math.abs(dv) / rv, Math.abs(du) / f.ru);
  return (rho - 1) * lerp(f.ru, rv, ang / (Math.PI / 2));
}
// Inside the eyelid fold the skin dives behind the eyelid shells (see eyes.js),
// which ramp from the eyeball out to meet the skin exactly at d = LID_EDGE.
export const LID_EDGE = 0.05;
function eyeSkinZ(zFace, u, v) {
  const d = foldD(u, v);
  if (d >= LID_EDGE) return zFace;
  return Math.max(zFace + 4 * (d - LID_EDGE), H.eye.ez - 0.4);
}

// ---------------------------------------------------------------- features
function features(x, y, z0, part) {
  const ax = Math.abs(x);
  let d = 0;
  const front = smoothstep(2, 6, z0);

  // nose
  if (z0 > 5 && y > -5.6 && y < 2.3) {
    const w = NW(y);
    const t = ax / w;
    if (t < 1) d += NH(y) * (1 - t * t) ** 2;
    d += 0.35 * g2(ax, y + 3.75, 0.72, 0.5);
    d += 0.8 * g2(ax - 1.45, y + 4.3, 0.68, 0.62);
    const ring = Math.sqrt((ax - 1.5) ** 2 + (y + 4.3) ** 2);
    d -= 0.08 * gauss(ring - 0.78, 0.16) * smoothstep(-5.0, -3.6, y + 0.0 * ax) ;
    d -= 0.5 * g2(ax - 0.6, y + 4.78, 0.3, 0.17);
    d += 0.08 * g2(ax, y + 1.0, 0.5, 0.6);
  }
  if (front > 0) {
    // brows, glabella, forehead
    d += front * (0.55 * g2(ax - 3.0, y - 1.85, 2.0, 0.75) + 0.2 * g2(ax - 4.8, y - 1.6, 0.8, 0.8));
    d += front * 0.25 * g2(ax, y - 1.7, 1.0, 0.9);
    // frontal bossing
    d += front * 0.15 * g2(ax - 2.6, y - 5.2, 2.0, 1.6);
    // under-eye bags + tear trough
    d += front * (0.24 * g2(ax - 3.3, y + 0.95, 0.95, 0.36) - 0.1 * g2(ax - 3.0, y + 1.42, 0.8, 0.13));
    // cheeks
    d += 0.5 * g3(ax - 4.7, y + 1.9, z0 - 6.6, 1.5, 0.95, 2.5);
    d += front * 0.32 * g2(ax - 3.4, y + 3.5, 1.4, 1.3);
    // nasolabial fold
    const nl = nasolabial(ax, y);
    if (nl.d < 1.5) {
      const fade = smoothstep(0, 0.12, nl.t) * smoothstep(1.0, 0.75, nl.t);
      const sd = nl.d * nl.side;
      d += front * fade * (-0.15 * gauss(nl.d, 0.14) + 0.2 * gauss(sd - 0.35, 0.45) * smoothstep(-0.1, 0.25, sd));
    }
    // philtrum
    d += front * g2(0, y + 5.6, 1, 0.45) * (-0.12 * gauss(x, 0.27) + 0.07 * gauss(ax - 0.42, 0.15));
    // mouth corners
    d -= front * 0.3 * g2(ax - H.hw - 0.05, y - H.ys, 0.32, 0.32);
    // lips
    if (part > 0) d += front * lipUpper(ax, y)[0];
    else d += front * lipLower(ax, y)[0];
    // chin
    d += front * 0.3 * g2(x, y + 10.3, 1.7, 1.0);
    // forehead wrinkles
    if (y > 3.5 && y < 7) {
      let wr = 0;
      for (const [y0, k] of [[4.35, 0.3], [5.2, 1.7], [6.0, 2.9]]) {
        const yl = y0 + 0.14 * Math.sin(x * 0.55 + k) + 0.05 * Math.sin(x * 1.7 + k * 2);
        wr += gauss(y - yl, 0.085);
      }
      d -= front * 0.024 * wr * gauss(x, 3.4);
    }
    // frown lines
    d -= front * 0.03 * g2(ax - 0.45, y - 2.3, 0.07, 0.7);
    // crow's feet
    const cx = ax - (H.eye.ex + 1.5);
    const cy = y - H.eye.ey;
    if (cx > -0.2 && cx < 1.3 && Math.abs(cy) < 1.0) {
      let cf = 0;
      for (const a of [-0.45, -0.1, 0.25, 0.55]) {
        const dist = Math.abs(cy - Math.tan(a) * cx);
        cf += gauss(dist, 0.05);
      }
      d -= front * 0.022 * cf * smoothstep(-0.1, 0.25, cx) * smoothstep(1.3, 0.6, cx);
    }
  }
  // temple hollow, jaw angle
  d -= 0.45 * g3(ax - 6.6, y - 2.5, z0 - 3.5, 1.0, 1.6, 2.0);
  d += 0.35 * g3(ax - 5.6, y + 8.6, z0 + 0.4, 1.2, 1.2, 1.6);
  // neck: Adam's apple, sternocleidomastoid
  d += smoothstep(1, 4, z0) * 0.5 * g2(x, y + 15.3, 0.7, 1.0);
  {
    const t = clamp((y + 6) / (-25 + 6), 0, 1);
    const lx = lerp(5.4, 1.3, t);
    const lz = lerp(-2.2, 4.0, t);
    d += 0.35 * g2(ax - lx, z0 - lz, 1.2, 1.4) * smoothstep(-7, -10, y) * smoothstep(-28, -22, y);
  }
  return d;
}

// Full surface position at (theta, y). part: +1 upper (above lip seam), -1
// lower. roll in [0,1] curls the lips inward (only for rows at the seam).
const out3 = [0, 0, 0];
export function surface(theta, y, part = y >= H.ys ? 1 : -1, roll = 0, out = out3, eye = true) {
  const s = Math.sin(theta);
  const c = Math.cos(theta);
  const r0 = baseRadius(s, c, y);
  const z0 = r0 * c;
  let r = r0 + features(r0 * s, y, z0, part);
  // eye sockets (iterate since x moves with r)
  if (eye && c > 0.3 && y > -3.4 && y < 3.6) {
    const zFace = r * c;
    let rr = r;
    for (let it = 0; it < 3; it++) {
      const x = rr * s;
      const u = Math.abs(x) - H.eye.ex;
      const zt = eyeSkinZ(zFace, u, y - H.eye.ey);
      rr = zt / c;
    }
    r = rr;
  }
  if (roll > 0) {
    const ax = Math.abs(r * s);
    r -= (lipRollDepth(ax) * Math.pow(roll, 0.7)) / Math.max(c, 0.3);
  }
  out[0] = r * s;
  out[1] = y;
  out[2] = r * c;
  return out;
}

// z of the face skin (without the eye sockets) at (x, y), for the front of the head.
const tmpF = [0, 0, 0];
export function faceZ(x, y) {
  let th = Math.atan2(x, 9);
  for (let i = 0; i < 6; i++) {
    surface(th, y, 1, 0, tmpF, false);
    th += (x - tmpF[0]) / Math.max(tmpF[2], 1);
  }
  surface(th, y, 1, 0, tmpF, false);
  return tmpF[2];
}

// ---------------------------------------------------------------- jaw
export function jawWeight(x, y, z, part) {
  const ax = Math.abs(x);
  const wSeam = 1 - 0.55 * smoothstep(0, H.hw + 0.8, ax);
  const zF = smoothstep(-4.5, -0.5, z);
  if (part < 0) {
    const t = smoothstep(0, 2.8, H.ys - y);
    let w = lerp(wSeam, 1, t) * zF;
    const yJ = lerp(-9.0, -11.9, smoothstep(-0.5, 8, z));
    w *= 1 - smoothstep(0, 2.6, yJ - y);
    return w;
  }
  const C = smoothstep(H.hw - 0.35, H.hw + 0.1, ax);
  const dy = Math.max(0, y - H.ys);
  return C * wSeam * Math.exp(-((dy / 1.4) ** 2)) * zF;
}
export function jawTransform(x, y, z, w, out = [0, 0, 0]) {
  const J = H.jaw;
  const a = J.angle * w;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const dy = y - J.py;
  const dz = z - J.pz;
  out[0] = x;
  out[1] = J.py + dy * ca - dz * sa - J.down * w;
  out[2] = J.pz + dy * sa + dz * ca + J.fwd * w;
  return out;
}
// Mouth-open position of a skin point.
export function openPosition(x, y, z, part, out = [0, 0, 0], roll = 0) {
  let w = jawWeight(x, y, z, part);
  if (roll > 0) {
    // the inner lip surfaces turn to follow the teeth instead of staying flat
    const k = lipRollDepth(Math.abs(x)) * Math.pow(roll, 0.7);
    y += part > 0 ? 0.55 * k : -0.75 * k;
    z += 0.45 * k;
  }
  jawTransform(x, y, z, w, out);
  const ax = Math.abs(x);
  // the lower lip stretches back over the teeth as the jaw drops
  if (part < 0) out[2] -= 0.55 * w * Math.exp(-(((H.ys - y) / 1.3) ** 2)) * smoothstep(5, 8, z);
  // corners pull in a little, upper lip lifts a little
  const corner = g2(ax - H.hw, y - H.ys, 1.0, 1.2) * smoothstep(3, 7, z);
  out[0] -= Math.sign(x) * 0.28 * corner;
  if (part > 0) {
    const C = smoothstep(H.hw - 0.35, H.hw + 0.1, ax);
    out[1] += 0.16 * (1 - C) * Math.exp(-(((y - H.ys) / 0.9) ** 2)) * smoothstep(5, 8, z);
  }
  return out;
}

export function headWeight(y, z) {
  return smoothstep(-18, -10.5, y + 0.3 * z);
}

// ---------------------------------------------------------------- masks
const HAIRLINE = monotone([
  [0, 7.6], [18, 8.0], [28, 8.75], [40, 8.45], [52, 6.9], [62, 3.6], [70, 0.6], [75, -1.4],
  [80, -1.6], [83, 0.5], [86, 2.4], [100, 2.7], [110, 1.4], [118, -2.5], [128, -5.6], [140, -6.7],
  [180, -6.7],
]);
const BEARDTOP = monotone([
  [0, -4.98], [8, -5.02], [14, -5.05], [20, -4.75], [32, -3.65], [45, -2.65], [60, -1.65], [72, -1.0],
  [78, -0.9], [83, -1.4], [88, -5.6], [96, -9.0], [110, -11], [180, -11],
]);
const BEARDBOT = monotone([
  [0, -13.7], [30, -13.2], [60, -12.4], [90, -10.6], [110, -10.2], [180, -10.2],
]);

export function hairMask(x, y, z) {
  const th = (Math.abs(Math.atan2(x, z)) * 180) / Math.PI;
  const n = 0.25 * fbm3(x * 0.6, y * 0.6, z * 0.6, 3);
  const yl = HAIRLINE(th) + n;
  return smoothstep(yl - 0.3, yl + 0.45, y);
}
export function beardMask(x, y, z) {
  const th = (Math.abs(Math.atan2(x, z)) * 180) / Math.PI;
  const n = 0.3 * fbm3(x * 0.7 + 7, y * 0.7, z * 0.7, 3);
  const yt = BEARDTOP(th) + n;
  const yb = BEARDBOT(th) + n * 1.5;
  let m = smoothstep(yt + 0.25, yt - 0.35, y) * smoothstep(yb - 0.7, yb + 0.5, y);
  const ax = Math.abs(x);
  m *= 1 - Math.max(lipUpper(ax, y)[1], lipLower(ax, y)[1]);
  // clear a thin margin above the upper lip and below the lower lip
  if (z > 6) {
    const [, mu] = lipUpper(ax, y - 0.12);
    const [, ml] = lipLower(ax, y + 0.1);
    m *= 1 - Math.max(mu, ml);
  }
  // under the nose: keep the columella/nostril area clean
  m *= 1 - smoothstep(-5.15, -4.85, y) * smoothstep(5, 8, z) * smoothstep(2.4, 1.6, ax);
  return clamp(m, 0, 1);
}
export function browInfo(x, y, z) {
  const ax = Math.abs(x);
  const t = (ax - 1.05) / 3.9;
  if (t < -0.15 || t > 1.15 || z < 5) return { m: 0, t: 0 };
  const tc = clamp(t, 0, 1);
  const yc = 1.5 + 0.42 * Math.pow(Math.sin(Math.PI * clamp(tc * 0.9 + 0.05, 0, 1)), 0.8) - 0.15 * tc;
  const half = lerp(0.36, 0.17, tc);
  const n = 0.06 * noise3(ax * 3, y * 3, 1);
  const m =
    smoothstep(half + 0.08, half - 0.06, Math.abs(y - yc + n)) *
    smoothstep(-0.15, 0.05, t) *
    smoothstep(1.15, 0.95, t);
  return { m, t: tc, yc };
}

// ---------------------------------------------------------------- mesh
const COLS = 360;
const ROLL_ROWS = 7;
const ROLL_EPS = 0.011;
const thetaOf = (s) => {
  const sig = s - 0.5;
  return 2 * Math.PI * sig - 0.42 * Math.sin(2 * Math.PI * sig);
};

function makeRows() {
  // equal arc-length rows with extra density on the face
  const samples = 6000;
  const ys = [];
  const cum = [0];
  let prev = null;
  for (let i = 0; i <= samples; i++) {
    const y = H.yTop - ((H.yTop - H.yBot) * i) / samples;
    const pf = surface(0, y, y >= H.ys ? 1 : -1, 0, [0, 0, 0])[2];
    const pb = -surface(Math.PI, y, 1, 0, [0, 0, 0])[2];
    const pa = surface(Math.PI / 2, y, 1, 0, [0, 0, 0])[0];
    if (prev) {
      const dy = prev.y - y;
      const ds = Math.sqrt(
        dy * dy + 0.5 * (pf - prev.pf) ** 2 + 0.25 * (pa - prev.pa) ** 2 + 0.25 * (pb - prev.pb) ** 2,
      );
      const dens = y > -14 && y < 3 ? 1.7 : y < -17 ? 0.55 : 1.0;
      cum.push(cum[cum.length - 1] + ds * dens);
    }
    ys.push(y);
    prev = { y, pf, pa, pb };
  }
  const total = cum[cum.length - 1];
  const nRows = 560;
  const rows = [];
  let k = 0;
  for (let i = 0; i <= nRows; i++) {
    const target = (total * i) / nRows;
    while (k < cum.length - 2 && cum[k + 1] < target) k++;
    const t = (target - cum[k]) / Math.max(1e-9, cum[k + 1] - cum[k]);
    rows.push(lerp(ys[k], ys[k + 1], clamp(t, 0, 1)));
  }
  const upper = [];
  const lower = [];
  for (const y of rows) {
    if (y > H.ys + 0.09) upper.push({ y, roll: 0 });
    else if (y < H.ys - 0.09) lower.push({ y, roll: 0 });
  }
  for (let k2 = 1; k2 <= ROLL_ROWS; k2++)
    upper.push({ y: H.ys + ROLL_EPS * (ROLL_ROWS - k2), roll: k2 / ROLL_ROWS });
  for (let k2 = ROLL_ROWS; k2 >= 1; k2--)
    lower.unshift({ y: H.ys - ROLL_EPS * (ROLL_ROWS - k2), roll: k2 / ROLL_ROWS });
  // arc-length v coordinate for UVs
  const all = [...upper, ...lower];
  let acc = 0;
  const p = [0, 0, 0];
  let last = null;
  for (const r of all) {
    surface(0.35, r.y, 1, 0, p);
    if (last) acc += Math.hypot(p[1] - last[1], p[2] - last[2]);
    r.v = acc;
    last = [p[0], p[1], p[2]];
  }
  return { upper, lower };
}

export function skinColor(x, y, z, info) {
  const ax = Math.abs(x);
  const th = Math.abs(Math.atan2(x, z));
  let c = [212, 168, 150];
  const n1 = fbm3(x * 0.35, y * 0.35, z * 0.35, 4);
  const n2 = fbm3(x * 1.6 + 3, y * 1.6, z * 1.6, 3);
  const n3 = fbm3(x * 0.9 + 11, y * 0.9, z * 0.9, 3);
  // forehead / neck tones
  c = mixRGB(c, [224, 174, 146], smoothstep(3, 7, y) * 0.6);
  c = mixRGB(c, [222, 170, 148], smoothstep(-13, -18, y) * 0.6);
  // ruddiness: cheeks, nose, chin, ears
  let red = 0.55 * g2(ax - 3.9, y + 2.6, 1.9, 1.6) * smoothstep(3, 7, z);
  red += 0.5 * g2(ax, y + 3.4, 1.4, 1.6) * smoothstep(9, 11, z);
  red += 0.35 * g2(ax - 1.5, y + 4.3, 0.7, 0.6) * smoothstep(8, 10, z);
  red += 0.2 * g2(ax, y - 2.0, 1.5, 1.2) * smoothstep(8, 10, z);
  red += 0.15 * (n1 + 0.5) + 0.12 * Math.max(0, n2) + 0.25 * smoothstep(0.05, 0.4, n3) * smoothstep(4, 8, z);
  // broken capillaries around the nose wings
  red += 0.3 * g2(ax - 1.9, y + 3.9, 0.7, 0.6) * smoothstep(7, 9, z) * (0.5 + n2);
  c = mixRGB(c, [202, 128, 114], clamp(red, 0, 0.6));
  // under-eye darkness
  c = mixRGB(c, [176, 128, 124], 0.45 * g2(ax - 3.25, y + 0.95, 1.0, 0.45) * smoothstep(5, 8, z));
  // eye fold shading
  if (info.eyeD !== undefined && info.eyeD < 0.6) c = mixRGB(c, [168, 120, 106], 0.3 * smoothstep(0.6, -0.05, info.eyeD));
  // lips
  if (info.lip > 0) c = mixRGB(c, [170, 104, 98], info.lip * 0.9);
  if (info.roll > 0) {
    const L = 1 - smoothstep(H.hw - 0.4, H.hw + 0.05, ax);
    c = mixRGB(c, [150, 62, 64], L * smoothstep(0, 0.5, info.roll));
    c = mixRGB(c, [96, 34, 38], L * smoothstep(0.6, 1.0, info.roll) * 0.7);
  }
  // nostrils
  c = mixRGB(c, [80, 38, 34], 0.6 * g2(ax - 0.62, y + 4.82, 0.24, 0.14) * smoothstep(8, 10, z));
  // stubble / beard shadow
  const bm = info.beard;
  if (bm > 0) c = mixRGB(c, [92, 76, 70], bm * (0.62 + 0.12 * n2));
  // scalp under hair
  const hm = info.hair;
  if (hm > 0) c = mixRGB(c, [62, 50, 43], hm * 0.9);
  // eyebrow skin
  if (info.brow > 0) c = mixRGB(c, [96, 74, 64], info.brow * 0.65);
  // mottling and small spots
  // sallow / olive patches and slight unevenness
  c = mixRGB(c, [196, 162, 132], 0.25 * smoothstep(-0.1, 0.35, -n3));
  const l = 1 + 0.06 * n1 + 0.03 * n2;
  const spot = smoothstep(0.55, 0.75, noise3(x * 2.1, y * 2.1, z * 2.1)) * (1 - hm) * (1 - bm);
  c = mixRGB(c, [180, 124, 106], spot * 0.12);
  c = [c[0] * l, c[1] * l, c[2] * l];
  void th;
  return c;
}

export function buildFace() {
  const { upper, lower } = makeRows();
  const cols = COLS + 1;
  const parts = [
    { rows: upper, part: 1 },
    { rows: lower, part: -1 },
  ];
  let nV = 0;
  for (const p of parts) nV += p.rows.length * cols;
  const pos = new Float32Array(nV * 3);
  const posOpen = new Float32Array(nV * 3);
  const uv = new Float32Array(nV * 2);
  const col = new Float32Array(nV * 3);
  const rough = new Float32Array(nV);
  const skinIndex = new Uint16Array(nV * 4);
  const skinWeight = new Float32Array(nV * 4);
  const param = new Float32Array(nV * 4); // theta, y, part, beard mask
  const info = new Float32Array(nV * 4); // lip, roll, eyeD, hair mask
  const index = [];
  const p = [0, 0, 0];
  const o = [0, 0, 0];
  let base = 0;
  const partInfo = [];
  for (const P of parts) {
    const nR = P.rows.length;
    partInfo.push({ base, nR });
    for (let i = 0; i < nR; i++) {
      const row = P.rows[i];
      for (let j = 0; j < cols; j++) {
        const s = j / COLS;
        const th = thetaOf(s);
        const vi = base + i * cols + j;
        surface(th, row.y, P.part, row.roll, p);
        pos.set(p, vi * 3);
        openPosition(p[0], p[1], p[2], P.part, o, row.roll);
        posOpen.set(o, vi * 3);
        uv[vi * 2] = (s * 34.6) / 2.2;
        uv[vi * 2 + 1] = row.v / 2.2;
        param[vi * 4] = th;
        param[vi * 4 + 1] = row.y;
        param[vi * 4 + 2] = P.part;
        const ax = Math.abs(p[0]);
        let lip = 0;
        if (p[2] > 6) lip = P.part > 0 ? lipUpper(ax, row.y)[1] : lipLower(ax, row.y)[1];
        info[vi * 4] = lip;
        info[vi * 4 + 1] = row.roll;
        info[vi * 4 + 2] =
          p[2] > 5 && row.y > -2.6 && row.y < 3 ? foldD(ax - H.eye.ex, row.y - H.eye.ey) : 9;
        info[vi * 4 + 3] = hairMask(p[0], p[1], p[2]);
        param[vi * 4 + 3] = beardMask(p[0], p[1], p[2]) * (row.roll > 0 ? 1 - lipRollDepth(Math.abs(p[0])) : 1);
        const hw = headWeight(p[1], p[2]);
        skinIndex[vi * 4] = 0;
        skinIndex[vi * 4 + 1] = 1;
        skinWeight[vi * 4] = 1 - hw;
        skinWeight[vi * 4 + 1] = hw;
      }
    }
    for (let i = 0; i < nR - 1; i++) {
      for (let j = 0; j < COLS; j++) {
        const a = base + i * cols + j;
        const b = a + 1;
        const c = a + cols;
        const d = c + 1;
        index.push(a, c, b, b, c, d);
      }
    }
    base += nR * cols;
  }

  const geo = new THREE.BufferGeometry();
  geo.setIndex(index);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));

  const fixNormals = (positions) => {
    const g = new THREE.BufferGeometry();
    g.setIndex(index);
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    g.computeVertexNormals();
    const nrm = g.getAttribute('normal').array;
    const avg = (a, b) => {
      const x = nrm[a * 3] + nrm[b * 3];
      const y = nrm[a * 3 + 1] + nrm[b * 3 + 1];
      const z = nrm[a * 3 + 2] + nrm[b * 3 + 2];
      const l = Math.hypot(x, y, z) || 1;
      nrm[a * 3] = nrm[b * 3] = x / l;
      nrm[a * 3 + 1] = nrm[b * 3 + 1] = y / l;
      nrm[a * 3 + 2] = nrm[b * 3 + 2] = z / l;
    };
    for (const { base: b0, nR } of partInfo) {
      for (let i = 0; i < nR; i++) avg(b0 + i * cols, b0 + i * cols + COLS);
    }
    // pole
    for (let j = 0; j < cols; j++) nrm.set([0, 1, 0], j * 3);
    // lip roll rows outside the mouth: use the normal of the skin around them
    const up = partInfo[0];
    const lo = partInfo[1];
    const rAbove = up.base + (up.nR - ROLL_ROWS - 1) * cols;
    const rBelow = lo.base + ROLL_ROWS * cols;
    for (let j = 0; j < cols; j++) {
      const na = [nrm[(rAbove + j) * 3], nrm[(rAbove + j) * 3 + 1], nrm[(rAbove + j) * 3 + 2]];
      const nb = [nrm[(rBelow + j) * 3], nrm[(rBelow + j) * 3 + 1], nrm[(rBelow + j) * 3 + 2]];
      const ax = Math.abs(positions[(rAbove + j) * 3]);
      const L = 1 - smoothstep(H.hw - 0.3, H.hw + 0.15, ax);
      const fixRow = (vi) => {
        const t = 1 - L;
        let x = lerp(nrm[vi * 3], na[0] + nb[0], t);
        let y = lerp(nrm[vi * 3 + 1], na[1] + nb[1], t);
        let z = lerp(nrm[vi * 3 + 2], na[2] + nb[2], t);
        const l = Math.hypot(x, y, z) || 1;
        nrm[vi * 3] = x / l;
        nrm[vi * 3 + 1] = y / l;
        nrm[vi * 3 + 2] = z / l;
      };
      for (let k = 0; k < ROLL_ROWS; k++) {
        fixRow(up.base + (up.nR - 1 - k) * cols + j);
        fixRow(lo.base + k * cols + j);
      }
    }
    return nrm;
  };
  const nBase = fixNormals(pos);
  const nOpen = fixNormals(posOpen);
  geo.setAttribute('normal', new THREE.BufferAttribute(nBase, 3));
  geo.morphAttributes.position = [new THREE.BufferAttribute(posOpen, 3)];
  geo.morphAttributes.normal = [new THREE.BufferAttribute(nOpen, 3)];
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));

  // cavity "ambient occlusion" from the grid laplacian
  const ao = new Float32Array(nV).fill(1);
  for (const { base: b0, nR } of partInfo) {
    for (let i = 0; i < nR; i++) {
      for (let j = 0; j < cols; j++) {
        const vi = b0 + i * cols + j;
        let occ = 0;
        for (const [k, gain] of [[2, 6], [6, 1.6], [14, 0.5]]) {
          const i0 = Math.max(0, i - k);
          const i1 = Math.min(nR - 1, i + k);
          const j0 = (j - k + COLS) % COLS;
          const j1 = (j + k) % COLS;
          const ids = [b0 + i0 * cols + j, b0 + i1 * cols + j, b0 + i * cols + j0, b0 + i * cols + j1];
          let mx = 0;
          let my = 0;
          let mz = 0;
          for (const id of ids) {
            mx += pos[id * 3];
            my += pos[id * 3 + 1];
            mz += pos[id * 3 + 2];
          }
          mx = mx / 4 - pos[vi * 3];
          my = my / 4 - pos[vi * 3 + 1];
          mz = mz / 4 - pos[vi * 3 + 2];
          const conc = mx * nBase[vi * 3] + my * nBase[vi * 3 + 1] + mz * nBase[vi * 3 + 2];
          occ += Math.max(0, conc) * gain;
        }
        ao[vi] = 1 - clamp(occ, 0, 0.4);
      }
    }
  }

  // colours + roughness
  for (let vi = 0; vi < nV; vi++) {
    const x = pos[vi * 3];
    const y = pos[vi * 3 + 1];
    const z = pos[vi * 3 + 2];
    const bi = browInfo(x, y, z);
    const c = skinColor(x, y, z, {
      lip: info[vi * 4],
      roll: info[vi * 4 + 1],
      eyeD: info[vi * 4 + 2],
      hair: info[vi * 4 + 3],
      beard: param[vi * 4 + 3],
      brow: bi.m,
    });
    const a = ao[vi];
    col[vi * 3] = srgbToLinear(c[0]) * a;
    col[vi * 3 + 1] = srgbToLinear(c[1]) * Math.pow(a, 1.12);
    col[vi * 3 + 2] = srgbToLinear(c[2]) * Math.pow(a, 1.15);
    const ax = Math.abs(x);
    let r = 1.0;
    r -= 0.22 * g2(ax, y + 2.8, 1.3, 2.4) * smoothstep(8, 10.5, z); // shiny nose
    r -= 0.15 * g2(ax, y - 4.5, 3.5, 2.5) * smoothstep(7, 9, z); // forehead
    r -= 0.3 * info[vi * 4]; // lips
    r -= 0.45 * smoothstep(0.2, 0.8, info[vi * 4 + 1]); // wet inner lips
    r += 0.15 * param[vi * 4 + 3];
    rough[vi] = r;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aRough', new THREE.BufferAttribute(rough, 1));
  geo.computeBoundingSphere();
  geo.boundingSphere.radius += 6;

  return { geometry: geo, pos, posOpen, normals: nBase, param, index, nV };
}

// Numerical surface frame at (theta, y) for strand growth.
export function surfaceFrame(theta, y, part) {
  const p = surface(theta, y, part, 0, [0, 0, 0]);
  const e = 0.004;
  const pt = surface(theta + e, y, part, 0, [0, 0, 0]);
  const py = surface(theta, y - e * 4, part, 0, [0, 0, 0]);
  const tx = [(pt[0] - p[0]) / e, (pt[1] - p[1]) / e, (pt[2] - p[2]) / e];
  const ty = [(py[0] - p[0]) / (-e * 4), (py[1] - p[1]) / (-e * 4), (py[2] - p[2]) / (-e * 4)];
  // normal = tx x ty points outward (theta toward +x at the front, y up)
  let n = [tx[1] * ty[2] - tx[2] * ty[1], tx[2] * ty[0] - tx[0] * ty[2], tx[0] * ty[1] - tx[1] * ty[0]];
  const l = Math.hypot(n[0], n[1], n[2]) || 1;
  n = [n[0] / l, n[1] / l, n[2] / l];
  return { p, tx, ty, n };
}
