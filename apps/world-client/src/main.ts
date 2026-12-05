import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { createWorldScene } from "./world/world-scene";
import { createSylvariaTerrain } from "./world/sylvaria-terrain";
import { updateSylvariaWind } from "./world/sylvaria-wind";
import { getSylvariaGroundHeight } from "./world/sylvaria-terrain";
import { loadAriaCharacter } from "./player/aria";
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
// Le personnage est placé près de la berge de l'étang de Sylvaria.
// Placement du personnage sur la berge est de l'étang de Sylvaria.
const ariaPreviewX = 22;
const ariaPreviewZ = 3;
const ariaGroundY = getSylvariaGroundHeight(ariaPreviewX, ariaPreviewZ);
const ariaPreviewTarget = new THREE.Vector3(ariaPreviewX, ariaGroundY + 0.9, ariaPreviewZ);
camera.position.set(ariaPreviewX + 6, ariaGroundY + 4, ariaPreviewZ + 8);
camera.lookAt(ariaPreviewTarget);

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
controls.minDistance = 3;
controls.maxDistance = 70;
controls.maxPolarAngle = Math.PI * 0.49;
controls.target.copy(ariaPreviewTarget);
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
let ariaMixer: THREE.AnimationMixer | null = null;
const clock = new THREE.Clock();

void loadAriaCharacter()
  .then(({ model, mixer, animationWarning }) => {
    model.position.set(ariaPreviewX, ariaGroundY, ariaPreviewZ);
    scene.add(model);
    ariaMixer = mixer;
    status.textContent = animationWarning
      ? `${sylvariaProfile.displayName} · personnage chargé · ${animationWarning}`
      : `${sylvariaProfile.displayName} · personnage chargé · idle et marche prêts.`;
  })
  .catch((error: unknown) => {
    console.error("Impossible de charger Aria :", error);
    status.textContent = `${sylvariaProfile.displayName} · erreur de chargement du personnage.`;
  });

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
  const delta = clock.getDelta();
  ariaMixer?.update(delta);
  const windTime = performance.now() * 0.001;
  updateSylvariaWind(windTime);
  if (pondWater) {
    const normalMap = pondWater.userData.normalMap as THREE.Texture | undefined;
    if (normalMap) {
      normalMap.offset.set(windTime * 0.0022, windTime * 0.0015);
    }
    const pondShader = pondWater.material.userData.pondShader as
      | { uniforms: { uPondTime?: { value: number } } }
      | undefined;
    if (pondShader?.uniforms.uPondTime) {
      pondShader.uniforms.uPondTime.value = windTime;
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
  ariaMixer?.stopAllAction();
  renderer.dispose();
}

window.addEventListener("pagehide", dispose, { once: true });
