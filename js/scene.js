import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { $ } from './config.js';

/* ============================================================
   RENDERER / SCENE / CAMERA
   ============================================================ */
const container = $('#scene');
const deviceDpr = window.devicePixelRatio || 1;
const renderer = new THREE.WebGLRenderer({
  antialias: deviceDpr < 1.5,
  alpha: false,
  powerPreference: 'high-performance'
});
// Cap the backing store: retina screens gain little above 1.5x but pay a lot in fill rate.
renderer.setPixelRatio(Math.min(deviceDpr, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.04;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#d8d4c4');
const baseFog = new THREE.Fog('#e6d8c2', 56, 150);
scene.fog = baseFog;
// Keep the fog behind the restaurant instead of washing it out. Portrait
// cameras sit farther back, so the thresholds follow the camera distance.
function updateFogForDistance(dist) {
  baseFog.near = Math.max(50, dist + 20);
  baseFog.far = baseFog.near + 104;
}

// Golden-hour sky gradient with a soft sun glow instead of a flat fill. It is
// a single unlit draw call, so the extra atmosphere costs almost nothing.
const SUN_POS = new THREE.Vector3(13, 20, 15);
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  fog: false,
  uniforms: {
    topColor: { value: new THREE.Color('#5d8fbe') },
    midColor: { value: new THREE.Color('#bdd5dd') },
    bottomColor: { value: new THREE.Color('#f7d8a8') },
    sunDir: { value: SUN_POS.clone().normalize() },
    sunColor: { value: new THREE.Color('#ffd39a') }
  },
  vertexShader: /* glsl */`
    varying vec3 vDir;
    void main() {
      vDir = normalize(position);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */`
    uniform vec3 topColor;
    uniform vec3 midColor;
    uniform vec3 bottomColor;
    uniform vec3 sunColor;
    uniform vec3 sunDir;
    varying vec3 vDir;
    void main() {
      float h = clamp(vDir.y * 0.5 + 0.5, 0.0, 1.0);
      vec3 col = mix(bottomColor, midColor, smoothstep(0.02, 0.26, h));
      col = mix(col, topColor, smoothstep(0.26, 0.72, h));
      float sun = max(dot(vDir, normalize(sunDir)), 0.0);
      col += sunColor * pow(sun, 26.0) * 0.6;
      col += sunColor * pow(sun, 5.0) * 0.07;
      gl_FragColor = vec4(col, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(170, 32, 16), skyMat);
sky.frustumCulled = false;
sky.renderOrder = -1000;
scene.add(sky);

// Soft image-based lighting gives the brass, glass and marble believable
// micro-reflections. It is generated once and reused by every material.
const pmrem = new THREE.PMREMGenerator(renderer);
const roomEnv = new RoomEnvironment();
const envRT = pmrem.fromScene(roomEnv, 0.04);
const environmentTexture = envRT.texture;
// The PMREM bake is attached only to the shiny materials (brass, glass,
// marble...). Using it as a scene-wide environment makes every wall and floor
// pay for a reflection lookup that is invisible there.
scene.environment = null;
roomEnv.dispose();
pmrem.dispose();

const camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.1, 200);
const CAM_VIEW = { yaw: 0.45, pitch: 0.54, dist: 45, x: 0, y: 0.4, z: 3.6 };
function cameraFitDist() {
  const aspect = window.innerWidth / Math.max(1, window.innerHeight);
  const boost = Math.max(0, CAM_VIEW.dist - 45);
  if (aspect >= 1.5) return CAM_VIEW.dist;
  if (aspect >= 1.1) return 52 + boost * 1.35;
  // Portrait screens need extra pull-back so the east wing is not cropped.
  return 68 + boost * 2.3;
}
const camRig = {
  target: new THREE.Vector3(CAM_VIEW.x, CAM_VIEW.y, CAM_VIEW.z),
  goal: new THREE.Vector3(CAM_VIEW.x, CAM_VIEW.y, CAM_VIEW.z),
  yaw: CAM_VIEW.yaw,
  goalYaw: CAM_VIEW.yaw,
  pitch: CAM_VIEW.pitch,
  goalPitch: CAM_VIEW.pitch,
  dist: CAM_VIEW.dist,
  goalDist: CAM_VIEW.dist,
  minDist: 13,
  maxDist: 140,
  orbit: 0
};
function placeCamera() {
  const h = Math.cos(camRig.pitch) * camRig.dist;
  camera.position.set(
    camRig.target.x + Math.sin(camRig.yaw) * h,
    camRig.target.y + Math.sin(camRig.pitch) * camRig.dist,
    camRig.target.z + Math.cos(camRig.yaw) * h
  );
  camera.lookAt(camRig.target);
  updateFogForDistance(camRig.dist);
}
function resetCameraView(instant = false) {
  camRig.goalYaw = CAM_VIEW.yaw;
  camRig.goalPitch = CAM_VIEW.pitch;
  camRig.goalDist = cameraFitDist();
  camRig.goal.set(CAM_VIEW.x, CAM_VIEW.y, CAM_VIEW.z);
  if (instant) {
    camRig.yaw = camRig.goalYaw;
    camRig.pitch = camRig.goalPitch;
    camRig.dist = camRig.goalDist;
    camRig.target.copy(camRig.goal);
    placeCamera();
  }
}
placeCamera();

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  resetCameraView(false);
});

const world = new THREE.Group();
scene.add(world);
const envGroup = new THREE.Group();
world.add(envGroup);


/* ============================================================
   LIGHTS
   ============================================================ */
const hemi = new THREE.HemisphereLight('#dceaf6', '#8f6f52', 0.78);
scene.add(hemi);
const ambient = new THREE.AmbientLight('#ffddb8', 0.11);
scene.add(ambient);

// Warm late-afternoon key light: a lower angle paints long soft shadows across
// the tiled room and gives the facade real depth.
const sun = new THREE.DirectionalLight('#ffe2b8', 2.48);
sun.position.copy(SUN_POS);
sun.castShadow = true;
// Small screens get a cheaper shadow map; the visual difference is minimal at that size.
const shadowRes = Math.min(window.innerWidth, window.innerHeight) < 720 ? 1024 : 2048;
sun.shadow.mapSize.set(shadowRes, shadowRes);
sun.shadow.camera.left = -23;
sun.shadow.camera.right = 23;
sun.shadow.camera.top = 23;
sun.shadow.camera.bottom = -23;
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 62;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.024;
scene.add(sun);
const sunTarget = new THREE.Object3D();
sunTarget.position.set(0, 0, 0);
scene.add(sunTarget);
sun.target = sunTarget;

// Cool sky bounce from the street side lifts the shaded faces and balances the
// warm key light. It casts no shadows, so it stays cheap in both profiles.
const fill = new THREE.DirectionalLight('#a5c8ea', 0.3);
fill.position.set(-12, 8, -10);
scene.add(fill);

const pointLights = [];
function addPointLight(x, y, z, color, intensity, distance) {
  const l = new THREE.PointLight(color, intensity, distance, 1.85);
  l.position.set(x, y, z);
  scene.add(l);
  pointLights.push(l);
  return l;
}
addPointLight(-6.2, 2.5, 4.2, '#ffbc6e', 15, 12.5);
addPointLight(6.2, 2.5, 4.2, '#ffbc6e', 15, 12.5);
addPointLight(0, 2.7, -6.1, '#ffddb0', 12.5, 10.5);
addPointLight(0, 2.3, 9.3, '#ffc583', 10, 9.5);

/* Two explicit visual profiles. "quality" turns every expensive feature on
   (image-based reflections on shiny materials, all point lights, soft shadows
   cached between layout changes); "performance" keeps the same palette, sky
   and fog but drops point lights, reflections and shadows, and compensates
   with a brighter hemisphere + a warm fill direction so the room still reads
   warm instead of flat grey. */
function applySceneQuality(mode) {
  const performance = mode === 'performance';
  // Reflections live on the materials that actually show them (see
  // applyEnvironmentReflections); the global slot always stays empty.
  scene.environment = null;
  sky.visible = true;
  scene.fog = baseFog;
  for (const light of pointLights) light.visible = !performance;
  fill.visible = true;
  fill.intensity = performance ? 0.38 : 0.3;
  // Compensate the removed interior lamps so the performance profile keeps
  // the same warm mood without paying for five point lights per fragment.
  hemi.intensity = performance ? 0.94 : 0.78;
  hemi.color.set(performance ? '#ffeacf' : '#dceaf6');
  hemi.groundColor.set(performance ? '#96704f' : '#8f6f52');
  ambient.intensity = performance ? 0.22 : 0.11;
  ambient.color.set(performance ? '#ffe3c0' : '#ffddb8');
  renderer.shadowMap.enabled = !performance;
  sun.castShadow = !performance;
  sun.intensity = performance ? 2.32 : 2.48;
  if (sun.shadow.map) {
    sun.shadow.map.dispose();
    sun.shadow.map = null;
  }
  if (!performance) {
    const limit = renderer.capabilities.maxTextureSize || 2048;
    const res = Math.min(limit, Math.min(window.innerWidth, window.innerHeight) < 720 ? 1024 : 2048);
    sun.shadow.mapSize.set(res, res);
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  }
  renderer.shadowMap.needsUpdate = !performance;
  renderer.toneMappingExposure = performance ? 1.01 : 1.04;
}

export {
  renderer, scene, camera, CAM_VIEW, cameraFitDist, camRig, placeCamera, resetCameraView,
  world, envGroup, hemi, ambient, sun, sunTarget, shadowRes, addPointLight, applySceneQuality,
  environmentTexture
};
