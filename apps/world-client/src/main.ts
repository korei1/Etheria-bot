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

// Une capture cubique fournit les reflets du paysage sans le rendu planar
// de l'ancien Water, qui produisait une séparation artificielle de la surface.
const pondReflectionTarget = new THREE.WebGLCubeRenderTarget(512, {
  generateMipmaps: true,
  minFilter: THREE.LinearMipmapLinearFilter,
  type: THREE.HalfFloatType,
});
const pondReflectionCamera = new THREE.CubeCamera(0.1, 220, pondReflectionTarget);
scene.add(pondReflectionCamera);
if (pondWater?.material instanceof THREE.MeshPhysicalMaterial) {
  pondWater.material.envMap = pondReflectionTarget.texture;
  pondWater.material.envMapIntensity = 0.95;
  pondWater.material.needsUpdate = true;
}
const pondReflectionPosition = new THREE.Vector3();
let pondReflectionFrame = 0;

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
  if (pondWater) {
    const normalMap = pondWater.userData.normalMap as THREE.Texture | undefined;
    if (normalMap) {
      const elapsed = performance.now() * 0.001;
      normalMap.offset.set(elapsed * 0.012, elapsed * 0.008);
    }
    const pondShader = pondWater.material.userData.pondShader as
      | { uniforms: { uPondTime?: { value: number } } }
      | undefined;
    if (pondShader?.uniforms.uPondTime) {
      pondShader.uniforms.uPondTime.value = performance.now() * 0.001;
    }
    // Rafraîchissement régulier des reflets, en masquant temporairement l'eau
    // pour éviter qu'elle ne se reflète elle-même.
    pondReflectionFrame += 1;
    if (pondReflectionFrame % 3 === 0) {
      pondWater.getWorldPosition(pondReflectionPosition);
      pondReflectionCamera.position.copy(pondReflectionPosition);
      pondReflectionCamera.position.y += 0.12;
      pondWater.visible = false;
      try {
        pondReflectionCamera.update(renderer, scene);
      } finally {
        pondWater.visible = true;
      }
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
