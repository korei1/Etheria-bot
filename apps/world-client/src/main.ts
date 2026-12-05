import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { createWorldScene } from "./world/world-scene";
import { createSylvariaTerrain } from "./world/sylvaria-terrain";
import { sylvariaProfile } from "./world/sylvaria-profile";
import "./styles.css";

const canvas = document.querySelector<HTMLCanvasElement>("#world-canvas");
const status = document.querySelector<HTMLElement>("#engine-status");

if (!canvas || !status) {
  throw new Error("Éléments HTML requis introuvables pour initialiser Etheria.");
}

const { scene } = createWorldScene();
scene.add(createSylvariaTerrain());
const pondWater = scene.getObjectByName("Sylvaria_Pond_Water") as THREE.Mesh<
  THREE.BufferGeometry,
  THREE.MeshPhysicalMaterial
> | null;

const camera = new THREE.PerspectiveCamera(
  55,
  window.innerWidth / window.innerHeight,
  0.1,
  2_000,
);
camera.position.set(105, 72, 128);
camera.lookAt(0, 1, 0);

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  alpha: false,
  powerPreference: "high-performance",
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

// La surface conserve ses reflets spéculaires sans capture cubique en
// temps réel, trop coûteuse et responsable de saccades régulières.
if (pondWater?.material instanceof THREE.MeshPhysicalMaterial) {
  pondWater.material.envMap = null;
  pondWater.material.envMapIntensity = 0.35;
}

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.minDistance = 24;
controls.maxDistance = 260;
controls.maxPolarAngle = Math.PI * 0.49;
controls.target.set(0, 1, 0);
controls.update();

// Repères techniques uniquement, activés avec ?debug.
if (new URLSearchParams(window.location.search).has("debug")) {
  const grid = new THREE.GridHelper(40, 40, "#789080", "#35483d");
  grid.position.y = -0.02;
  scene.add(grid);
  scene.add(new THREE.AxesHelper(2));
}

const windMaterials = new Set<THREE.Material>();
scene.traverse((object) => {
  const mesh = object as THREE.Mesh;
  if (!mesh.isMesh || !mesh.material) return;
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  for (const material of materials) {
    if (material.userData.sylvariaWindShader) windMaterials.add(material);
    // onBeforeCompile est appelé au premier rendu : le shader est ensuite
    // récupéré depuis userData pendant les rafales.
  }
});

let animationFrame = 0;
let isDisposed = false;

function resize(): void {
  const width = window.innerWidth;
  const height = window.innerHeight;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
}

function render(): void {
  if (isDisposed) return;
  controls.update();
  const windTime = performance.now() * 0.001;
  // Le shader des feuillages reçoit une horloge commune : les rafales
  // surviennent par vagues courtes, séparées de périodes de calme.
  scene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      const windShader = material.userData.sylvariaWindShader as
        | { uniforms: { uSylvariaWindTime?: { value: number } } }
        | undefined;
      if (windShader?.uniforms.uSylvariaWindTime) {
        windShader.uniforms.uSylvariaWindTime.value = windTime;
      }
    }
  });
  if (pondWater) {
    const normalMap = pondWater.userData.normalMap as THREE.Texture | undefined;
    if (normalMap) {
      const elapsed = performance.now() * 0.001;
      normalMap.offset.set(elapsed * 0.0022, elapsed * 0.0015);
    }
    const pondShader = pondWater.material.userData.pondShader as
      | { uniforms: { uPondTime?: { value: number } } }
      | undefined;
    if (pondShader?.uniforms.uPondTime) {
      pondShader.uniforms.uPondTime.value = performance.now() * 0.001;
    }
  }
  renderer.render(scene, camera);
  animationFrame = window.requestAnimationFrame(render);
}

window.addEventListener("resize", resize);
status.textContent = `${sylvariaProfile.displayName} · terrain organique et forêt procédurale chargés.`;

render();

function dispose(): void {
  isDisposed = true;
  window.cancelAnimationFrame(animationFrame);
  window.removeEventListener("resize", resize);
  controls.dispose();
  renderer.dispose();
}

window.addEventListener("pagehide", dispose, { once: true });
