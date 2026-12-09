import * as THREE from 'three';

// Builds flat ribbon geometry for hair-like strands.
// strand = {
//   pts: [[x,y,z], ...]       polyline from root to tip
//   open?: [[x,y,z], ...]     same points in morph target state
//   n: [x,y,z]                surface normal at the root (ribbons lie flat on it)
//   side?: [x,y,z]            optional explicit ribbon width direction
//   width: number             root width
//   color: [r,g,b]            linear colour of the tip
//   rootDark?: number         0..1 darkening at the root (fake occlusion)
//   skin?: number             head-bone weight (for skinned strands)
// }
export function buildStrandGeometry(strands, { morph = false, skinned = false } = {}) {
  let nVerts = 0;
  let nTris = 0;
  for (const s of strands) {
    nVerts += s.pts.length * 2;
    nTris += (s.pts.length - 1) * 2;
  }
  const pos = new Float32Array(nVerts * 3);
  const nrm = new Float32Array(nVerts * 3);
  const col = new Float32Array(nVerts * 3);
  const mpos = morph ? new Float32Array(nVerts * 3) : null;
  const si = skinned ? new Uint16Array(nVerts * 4) : null;
  const sw = skinned ? new Float32Array(nVerts * 4) : null;
  const idx = nVerts > 65535 ? new Uint32Array(nTris * 3) : new Uint16Array(nTris * 3);
  let v = 0;
  let t = 0;
  const tan = [0, 0, 0];
  const side = [0, 0, 0];
  const emit = (arr, P, sideV, w, base) => {
    arr[base] = P[0] + sideV[0] * w;
    arr[base + 1] = P[1] + sideV[1] * w;
    arr[base + 2] = P[2] + sideV[2] * w;
    arr[base + 3] = P[0] - sideV[0] * w;
    arr[base + 4] = P[1] - sideV[1] * w;
    arr[base + 5] = P[2] - sideV[2] * w;
  };
  let seed = 12345;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296 - 0.5;
  };
  for (const s of strands) {
    const m = s.pts.length;
    let n = s.n;
    if (s.jitter) {
      const j = s.jitter;
      n = [n[0] + rnd() * j, n[1] + rnd() * j, n[2] + rnd() * j];
      const l = Math.hypot(n[0], n[1], n[2]) || 1;
      n = [n[0] / l, n[1] / l, n[2] / l];
    }
    const start = v;
    for (let i = 0; i < m; i++) {
      const a = s.pts[Math.max(0, i - 1)];
      const b = s.pts[Math.min(m - 1, i + 1)];
      tan[0] = b[0] - a[0];
      tan[1] = b[1] - a[1];
      tan[2] = b[2] - a[2];
      if (s.side) {
        side[0] = s.side[0];
        side[1] = s.side[1];
        side[2] = s.side[2];
      } else {
        side[0] = tan[1] * n[2] - tan[2] * n[1];
        side[1] = tan[2] * n[0] - tan[0] * n[2];
        side[2] = tan[0] * n[1] - tan[1] * n[0];
      }
      const l = Math.hypot(side[0], side[1], side[2]) || 1;
      side[0] /= l;
      side[1] /= l;
      side[2] /= l;
      const f = i / (m - 1);
      const w = (s.width * 0.5) * (1 - Math.pow(f, 1.6) * 0.92);
      emit(pos, s.pts[i], side, w, v * 3);
      if (mpos) emit(mpos, s.open[i], side, w, v * 3);
      for (let k = 0; k < 2; k++) {
        nrm[(v + k) * 3] = n[0];
        nrm[(v + k) * 3 + 1] = n[1];
        nrm[(v + k) * 3 + 2] = n[2];
        const dark = 1 - (s.rootDark ?? 0.6) * Math.pow(1 - f, 2);
        const hl = 1 + 0.12 * f;
        col[(v + k) * 3] = s.color[0] * dark * hl;
        col[(v + k) * 3 + 1] = s.color[1] * dark * hl;
        col[(v + k) * 3 + 2] = s.color[2] * dark * hl;
        if (skinned) {
          si[(v + k) * 4] = 0;
          si[(v + k) * 4 + 1] = 1;
          sw[(v + k) * 4] = 1 - s.skin;
          sw[(v + k) * 4 + 1] = s.skin;
        }
      }
      v += 2;
    }
    for (let i = 0; i < m - 1; i++) {
      const a = start + i * 2;
      idx[t++] = a;
      idx[t++] = a + 1;
      idx[t++] = a + 2;
      idx[t++] = a + 1;
      idx[t++] = a + 3;
      idx[t++] = a + 2;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (mpos) g.morphAttributes.position = [new THREE.BufferAttribute(mpos, 3)];
  if (skinned) {
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  }
  g.computeBoundingSphere();
  if (g.boundingSphere) g.boundingSphere.radius += 6;
  return g;
}

export function makeHairMaterial(opts = {}) {
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: opts.roughness ?? 0.5,
    metalness: 0,
    side: THREE.DoubleSide,
    envMapIntensity: 0.6,
  });
  // Soft, sheen-like hair shading: blend the surface normal toward the view
  // direction a little so ribbons don't go black at grazing angles.
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      '#include <normal_fragment_maps>\nnormal = normalize( mix( normal, vec3( 0.0, 0.0, 1.0 ), 0.25 ) );',
    );
  };
  mat.customProgramCacheKey = () => 'hair';
  return mat;
}
