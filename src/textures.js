import * as THREE from 'three';
import { rng, fbm3, noise3, clamp, smoothstep, lerp } from './math.js';

// Tileable pore/micro-wrinkle normal map.
export function makePoreNormalMap(size = 512) {
  const h = new Float32Array(size * size);
  const R = rng(7);
  // fine noise
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      // tileable by sampling a torus in 4D -> approximate with periodic 3D trick
      const a = u * Math.PI * 2;
      const b = v * Math.PI * 2;
      const n =
        fbm3(Math.cos(a) * 6 + 10, Math.sin(a) * 6 + Math.cos(b) * 6, Math.sin(b) * 6, 3) * 0.35;
      h[y * size + x] = n;
    }
  }
  // pores
  const nPores = Math.floor(size * size * 0.012);
  for (let k = 0; k < nPores; k++) {
    const cx = R() * size;
    const cy = R() * size;
    const r = 0.8 + R() * 1.6;
    const depth = 0.35 + R() * 0.6;
    const ri = Math.ceil(r * 2);
    for (let dy = -ri; dy <= ri; dy++) {
      for (let dx = -ri; dx <= ri; dx++) {
        const d2 = (dx * dx + dy * dy) / (r * r);
        if (d2 > 4) continue;
        const xx = (Math.floor(cx) + dx + size) % size;
        const yy = (Math.floor(cy) + dy + size) % size;
        h[yy * size + xx] -= depth * Math.exp(-d2 * 1.5);
      }
    }
  }
  // fine criss-cross skin lines
  for (let k = 0; k < 70; k++) {
    let x = R() * size;
    let y = R() * size;
    const ang = R() * Math.PI;
    const len = 20 + R() * 60;
    const dx = Math.cos(ang);
    const dy = Math.sin(ang);
    for (let t = 0; t < len; t++) {
      const xx = (Math.floor(x + dx * t) + size) % size;
      const yy = (Math.floor(y + dy * t) + size) % size;
      h[yy * size + xx] -= 0.08;
    }
  }
  const data = new Uint8Array(size * size * 4);
  const strength = 2.2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const l = h[y * size + ((x - 1 + size) % size)];
      const r = h[y * size + ((x + 1) % size)];
      const u = h[((y - 1 + size) % size) * size + x];
      const d = h[((y + 1) % size) * size + x];
      let nx = (l - r) * strength;
      let ny = (d - u) * strength;
      let nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;
      const i = (y * size + x) * 4;
      data[i] = (nx * 0.5 + 0.5) * 255;
      data[i + 1] = (ny * 0.5 + 0.5) * 255;
      data[i + 2] = (nz * 0.5 + 0.5) * 255;
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

// Eyeball colour map. Rows map to the polar angle from the front of the eye
// (row 0 = front pole), columns to the angle around the optical axis.
export function makeEyeTexture(irisAngle) {
  const W = 1024;
  const Hh = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = Hh;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(W, Hh);
  const R = rng(21);
  // radial iris fibres
  const fib = new Float32Array(W);
  for (let i = 0; i < W; i++) fib[i] = R();
  const veins = [];
  for (let k = 0; k < 28; k++) veins.push({ a: R() * Math.PI * 2, w: 0.01 + R() * 0.02, f: R() * 10 });
  const pupil = 0.36;
  for (let row = 0; row < Hh; row++) {
    const polar = (row / Hh) * Math.PI;
    const rr = polar / irisAngle; // 1 at limbus
    for (let colI = 0; colI < W; colI++) {
      const az = (colI / W) * Math.PI * 2;
      let c;
      if (rr < 1.02) {
        if (rr < pupil) {
          c = [4, 4, 5];
        } else {
          const t = (rr - pupil) / (1 - pupil);
          const f1 = fib[colI];
          const f2 = fib[(colI * 7) % W];
          const n = fbm3(Math.cos(az) * rr * 6, Math.sin(az) * rr * 6, rr * 3, 4);
          // blue-grey iris with an amber collarette
          let base = [86, 112, 128];
          const outer = [52, 70, 84];
          base = base.map((v, i) => lerp(v, outer[i], smoothstep(0.55, 1.0, t)));
          const coll = Math.exp(-(((t - 0.22) / 0.12) ** 2));
          base = base.map((v, i) => lerp(v, [150, 122, 74][i], coll * 0.55));
          const fibre = 0.75 + 0.35 * (f1 * 0.6 + f2 * 0.4) + 0.35 * n;
          c = base.map((v) => v * fibre);
          // crypts
          const cr = noise3(Math.cos(az) * 9, Math.sin(az) * 9, t * 8);
          if (cr > 0.45) c = c.map((v) => v * 0.65);
          // pupil ruff and limbal ring
          c = c.map((v) => v * (1 - 0.7 * smoothstep(0.08, 0.0, t)));
          c = c.map((v) => v * (1 - 0.75 * smoothstep(0.82, 1.0, rr)));
        }
      } else {
        // sclera
        const t = (polar - irisAngle) / (Math.PI / 2);
        let s = [236, 228, 220];
        s = s.map((v, i) => lerp(v, [222, 196, 188][i], smoothstep(0.2, 1.2, t)));
        let vein = 0;
        for (const v of veins) {
          const wig = v.a + 0.08 * Math.sin(polar * 12 + v.f) + 0.04 * Math.sin(polar * 31 + v.f);
          let d = Math.abs(((az - wig + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
          vein += Math.exp(-((d / v.w) ** 2)) * smoothstep(0.15, 0.9, t);
        }
        s = s.map((v, i) => lerp(v, [176, 60, 58][i], clamp(vein * 0.45, 0, 0.6)));
        // limbus blend
        s = s.map((v, i) => lerp(v, [120, 120, 125][i], smoothstep(1.12, 1.0, rr) * 0.6));
        c = s;
      }
      const i = (row * W + colI) * 4;
      img.data[i] = clamp(c[0], 0, 255);
      img.data[i + 1] = clamp(c[1], 0, 255);
      img.data[i + 2] = clamp(c[2], 0, 255);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// Soft woven fabric normal map for the shirt.
export function makeFabricNormalMap(size = 256) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const a = Math.sin((x / size) * Math.PI * 2 * 32);
      const b = Math.sin((y / size) * Math.PI * 2 * 32);
      const nx = 0.25 * Math.cos((x / size) * Math.PI * 2 * 32) * (b > 0 ? 1 : 0.4);
      const ny = 0.25 * Math.cos((y / size) * Math.PI * 2 * 32) * (a > 0 ? 1 : 0.4);
      const l = Math.hypot(nx, ny, 1);
      const i = (y * size + x) * 4;
      data[i] = (nx / l * 0.5 + 0.5) * 255;
      data[i + 1] = (ny / l * 0.5 + 0.5) * 255;
      data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// Skin material: physical material + per-vertex roughness + wrapped,
// red-shifted diffuse to fake subsurface scattering.
export function makeSkinMaterial(poreMap, opts = {}) {
  const mat = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: opts.roughness ?? 0.52,
    metalness: 0,
    normalMap: poreMap,
    normalScale: new THREE.Vector2(0.26, 0.26),
    sheen: 0.2,
    sheenRoughness: 0.55,
    sheenColor: new THREE.Color(0.85, 0.45, 0.38),
    clearcoat: 0.12,
    clearcoatRoughness: 0.4,
    specularIntensity: 0.55,
    side: opts.side ?? THREE.FrontSide,
  });
  const useRough = opts.vertexRoughness !== false;
  mat.onBeforeCompile = (shader) => {
    if (useRough) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aRough;\nvarying float vRough;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRough = aRough;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vRough;')
        .replace(
          '#include <roughnessmap_fragment>',
          '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor * vRough, 0.08, 1.0);',
        );
    }
    const wrapFn = `
vec3 skinWrap( float d ) {
  vec3 w = vec3( 0.42, 0.16, 0.10 );
  return clamp( ( vec3( d ) + w ) / ( 1.0 + w ), 0.0, 1.0 ) * mix( vec3( 1.0 ), vec3( 1.06, 0.97, 0.95 ), 1.0 - clamp( d, 0.0, 1.0 ) );
}
`;
    const chunk = THREE.ShaderChunk.lights_physical_pars_fragment.replace(
      'reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );',
      'reflectedLight.directDiffuse += skinWrap( dot( geometryNormal, directLight.direction ) ) * directLight.color * diffuseBRDF * ( 1.0 - F );',
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_physical_pars_fragment>',
      wrapFn + chunk,
    );
  };
  mat.customProgramCacheKey = () => 'skin' + (useRough ? 'R' : '');
  return mat;
}
