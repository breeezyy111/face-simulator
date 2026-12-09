import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { H, buildFace } from './head.js';
import { makePoreNormalMap, makeSkinMaterial } from './textures.js';
import { buildEyes } from './eyes.js';
import { buildEar } from './ear.js';
import { buildMouth } from './mouth.js';
import { buildScalpHair, buildBeard, buildBrows } from './hair.js';
import { makeHairMaterial } from './strands.js';
import { buildBody } from './body.js';

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('view');
const loadingText = document.querySelector('#loading span');
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
let tStep = performance.now();
const step = async (msg) => {
  if (params.has('debug')) console.log('step', msg, (performance.now() - tStep).toFixed(0));
  tStep = performance.now();
  loadingText.textContent = msg;
  await nextFrame();
};

// ------------------------------------------------------------------ renderer
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.42;

const camera = new THREE.PerspectiveCamera(22, window.innerWidth / window.innerHeight, 1, 1000);
let camDist = Number(params.get("dist") ?? 100);
const camTarget = new THREE.Vector3(0, -5.2, 0);
function placeCamera() {
  const aspect = window.innerWidth / window.innerHeight;
  const d = camDist * (aspect < 0.9 ? 0.9 / aspect : 1);
  camera.position.set(0, -2.6, d);
  camera.lookAt(camTarget);
}
placeCamera();

// ------------------------------------------------------------------ lights
const key = new THREE.DirectionalLight(0xffefe0, 2.7);
key.position.set(42, 30, 34);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.camera.left = -20;
key.shadow.camera.right = 20;
key.shadow.camera.top = 20;
key.shadow.camera.bottom = -24;
key.shadow.camera.near = 10;
key.shadow.camera.far = 140;
key.shadow.bias = -0.0003;
key.shadow.normalBias = 0.03;
key.shadow.radius = 3;
scene.add(key);
const fill = new THREE.DirectionalLight(0xc9d8ff, 0.4);
fill.position.set(-40, 6, 26);
scene.add(fill);
const rim = new THREE.DirectionalLight(0xe8f0ff, 1.5);
rim.position.set(-22, 26, -40);
scene.add(rim);
const rim2 = new THREE.DirectionalLight(0xffe4cc, 0.7);
rim2.position.set(30, 10, -35);
scene.add(rim2);
scene.add(new THREE.HemisphereLight(0xdfe7ff, 0x40302a, 0.32));

// ------------------------------------------------------------------ build
let ready = false;
const state = {
  mouthT: 0,
  mouthTarget: 0,
  speed: 1,
  loop: false,
  yaw: 0,
  pitch: 0,
  yawVel: 0,
  pitchVel: 0,
  blinkT: -1,
  nextBlink: 1.5,
  gazeT: 0,
  gaze: new THREE.Vector2(),
  gazeTarget: new THREE.Vector2(),
};
const morphTargets = [];
const lidMeshes = [];
let eyeBalls = [];
let headBone;

async function build() {
  await step('Sculpting face…');
  const pores = makePoreNormalMap();
  const skinMat = makeSkinMaterial(pores);
  const face = buildFace();

  const faceMesh = new THREE.SkinnedMesh(face.geometry, skinMat);
  faceMesh.castShadow = true;
  faceMesh.receiveShadow = true;
  faceMesh.frustumCulled = false;
  const rootBone = new THREE.Bone();
  headBone = new THREE.Bone();
  headBone.position.copy(H.headPivot);
  rootBone.add(headBone);
  faceMesh.add(rootBone);
  scene.add(faceMesh);
  scene.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton([rootBone, headBone]);
  faceMesh.bind(skeleton);
  faceMesh.morphTargetInfluences = [0];
  morphTargets.push(faceMesh);

  const headGroup = new THREE.Group();
  headGroup.position.copy(H.headPivot).negate();
  headBone.add(headGroup);

  await step('Placing eyes…');
  const lidMat = makeSkinMaterial(pores, { vertexRoughness: false, roughness: 0.48 });
  const eyes = buildEyes(lidMat, pores);
  headGroup.add(eyes.group);
  lidMeshes.push(...eyes.lids);
  eyeBalls = eyes.eyes;

  const earMat = makeSkinMaterial(pores, { vertexRoughness: false, roughness: 0.5 });
  for (const side of [1, -1]) {
    const ear = new THREE.Mesh(buildEar(side), earMat);
    ear.castShadow = true;
    ear.receiveShadow = true;
    headGroup.add(ear);
  }

  const mouth = buildMouth();
  headGroup.add(mouth.group);
  morphTargets.push(...mouth.morphMeshes);

  scene.add(buildBody());

  await step('Growing beard…');
  const hairMat = makeHairMaterial({ roughness: 0.62 });
  const beard = new THREE.SkinnedMesh(buildBeard(face, Number(params.get('beard') ?? 110000)), hairMat);
  beard.castShadow = true;
  beard.receiveShadow = true;
  beard.frustumCulled = false;
  scene.add(beard);
  beard.bind(skeleton, new THREE.Matrix4());
  beard.morphTargetInfluences = [0];
  morphTargets.push(beard);

  await step('Combing hair…');
  const hair = new THREE.Mesh(buildScalpHair(face, Number(params.get('hair') ?? 80000)), hairMat);
  hair.castShadow = true;
  hair.receiveShadow = true;
  headGroup.add(hair);
  const brows = new THREE.Mesh(buildBrows(face), hairMat);
  brows.castShadow = true;
  headGroup.add(brows);

  // test hooks
  if (params.has('open')) state.mouthT = state.mouthTarget = Number(params.get('open'));
  if (params.has('yaw')) state.yaw = (Number(params.get('yaw')) * Math.PI) / 180;
  if (params.has('pitch')) state.pitch = (Number(params.get('pitch')) * Math.PI) / 180;
  if (params.has('blink')) state.nextBlink = 1e9;
  if (params.has('lids')) state.forceLids = Number(params.get('lids'));

  await step('done');
  document.getElementById('loading').classList.add('hidden');
  document.getElementById('panel').classList.remove('hidden');
  ready = true;
}

// ------------------------------------------------------------------ UI
const ui = {
  open: document.getElementById('btnOpen'),
  close: document.getElementById('btnClose'),
  speed: document.getElementById('speed'),
  speedVal: document.getElementById('speedVal'),
  loop: document.getElementById('loop'),
  meter: document.getElementById('meterFill'),
};
ui.open.addEventListener('click', () => {
  state.loop = false;
  ui.loop.checked = false;
  state.mouthTarget = 1;
});
ui.close.addEventListener('click', () => {
  state.loop = false;
  ui.loop.checked = false;
  state.mouthTarget = 0;
});
ui.speed.addEventListener('input', () => {
  state.speed = Number(ui.speed.value);
  ui.speedVal.textContent = `${state.speed.toFixed(1)}×`;
});
ui.loop.addEventListener('change', () => {
  state.loop = ui.loop.checked;
  if (state.loop) state.mouthTarget = state.mouthT > 0.5 ? 0 : 1;
});

const keys = new Set();
window.addEventListener('keydown', (e) => {
  if (e.key.startsWith('Arrow')) {
    keys.add(e.key);
    e.preventDefault();
  } else if (e.key === 'r' || e.key === 'R') {
    state.resetting = true;
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.key));
window.addEventListener('blur', () => keys.clear());
canvas.addEventListener(
  'wheel',
  (e) => {
    camDist = THREE.MathUtils.clamp(camDist * Math.exp(e.deltaY * 0.001), 45, 160);
    placeCamera();
    e.preventDefault();
  },
  { passive: false },
);
window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  placeCamera();
});

// ------------------------------------------------------------------ loop
const ease = (t) => t * t * (3 - 2 * t);
const clock = new THREE.Timer();
const YAW_MAX = THREE.MathUtils.degToRad(75);
const PITCH_MAX = THREE.MathUtils.degToRad(28);

function update(dt) {
  // mouth
  const rate = 1.4 * state.speed;
  if (state.mouthT < state.mouthTarget) state.mouthT = Math.min(state.mouthTarget, state.mouthT + rate * dt);
  else if (state.mouthT > state.mouthTarget) state.mouthT = Math.max(state.mouthTarget, state.mouthT - rate * dt);
  if (state.loop && state.mouthT === state.mouthTarget) state.mouthTarget = 1 - state.mouthTarget;
  const m = ease(state.mouthT);
  for (const mesh of morphTargets) mesh.morphTargetInfluences[0] = m;
  ui.meter.style.width = `${(m * 100).toFixed(1)}%`;

  // head rotation from arrow keys (with a little inertia)
  const turn = 1.7;
  const tYaw = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0);
  const tPitch = (keys.has('ArrowDown') ? 1 : 0) - (keys.has('ArrowUp') ? 1 : 0);
  if (tYaw || tPitch) state.resetting = false;
  const k = 1 - Math.exp(-dt * 10);
  state.yawVel += (tYaw * turn - state.yawVel) * k;
  state.pitchVel += (tPitch * turn * 0.7 - state.pitchVel) * k;
  state.yaw = THREE.MathUtils.clamp(state.yaw + state.yawVel * dt, -YAW_MAX, YAW_MAX);
  state.pitch = THREE.MathUtils.clamp(state.pitch + state.pitchVel * dt, -PITCH_MAX, PITCH_MAX);
  if (state.resetting) {
    const r = 1 - Math.exp(-dt * 5);
    state.yaw += (0 - state.yaw) * r;
    state.pitch += (0 - state.pitch) * r;
    if (Math.abs(state.yaw) + Math.abs(state.pitch) < 1e-3) state.resetting = false;
  }
  headBone.rotation.set(state.pitch, state.yaw, 0, 'YXZ');

  // blinking
  state.nextBlink -= dt;
  if (state.nextBlink <= 0 && state.blinkT < 0) {
    state.blinkT = 0;
    state.nextBlink = 2 + Math.random() * 4.5;
  }
  let b = 0;
  if (state.blinkT >= 0) {
    state.blinkT += dt / 0.2;
    b = state.blinkT < 0.4 ? state.blinkT / 0.4 : Math.max(0, 1 - (state.blinkT - 0.4) / 0.6);
    if (state.blinkT >= 1) state.blinkT = -1;
  }
  if (state.forceLids !== undefined) b = state.forceLids;
  for (const l of lidMeshes) l.morphTargetInfluences[0] = ease(b);

  // small eye saccades
  state.gazeT -= dt;
  if (state.gazeT <= 0) {
    state.gazeT = 0.8 + Math.random() * 2.5;
    state.gazeTarget.set((Math.random() - 0.5) * 0.12, (Math.random() - 0.5) * 0.06);
  }
  state.gaze.lerp(state.gazeTarget, 1 - Math.exp(-dt * 25));
  for (const e of eyeBalls) e.rotation.set(-state.gaze.y, state.gaze.x, 0);
}

build().then(() => {
  let frames = 0;
  renderer.setAnimationLoop(() => {
    clock.update();
    const dt = Math.min(clock.getDelta(), 0.05);
    if (!ready) return;
    update(dt);
    renderer.render(scene, camera);
    if (++frames === 2) window.__ready = true;
  });
});
