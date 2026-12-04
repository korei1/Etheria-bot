import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { createWorldScene } from "./world/world-scene";
import { loadContinentEnvironment } from "./world/continent-environment";
import { sylvariaProfile } from "./world/sylvaria-profile";
import "./styles.css";

const canvas = document.querySelector<HTMLCanvasElement>("#world-canvas");
const status = document.querySelector<HTMLElement>("#engine-status");

if (!canvas || !status) {
  throw new Error("Éléments HTML requis introuvables pour initialiser Etheria.");
}

const { scene } = createWorldScene();

const camera = new THREE.PerspectiveCamera(
  55,
  window.innerWidth / window.innerHeight,
  0.1,
  2_000,
);
camera.position.set(7, 5, 9);
camera.lookAt(0, 1, 0);

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  alpha: false,
  powerPreference: "high-performance",
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.minDistance = 2;
controls.maxDistance = 120;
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

const clock = new THREE.Clock();
let animationFrame = 0;
let isDisposed = false;

function resize(): void {
  const width = window.innerWidth;
  const height = window.innerHeight;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
}

function render(): void {
  if (isDisposed) return;
  clock.getDelta();
  controls.update();
  renderer.render(scene, camera);
  animationFrame = window.requestAnimationFrame(render);
}

window.addEventListener("resize", resize);
status.textContent = `${sylvariaProfile.displayName} · moteur 3D prêt. Chargement de l'environnement…`;

render();

void loadContinentEnvironment(scene, {
  continentId: sylvariaProfile.id,
  displayName: sylvariaProfile.displayName,
  modelUrl: "/assets/worlds/sylvaria/sylvaria.glb",
})
  .then((environment) => {
    status.textContent = `${environment.displayName} · environnement chargé.`;
  })
  .catch(() => {
    status.textContent =
      `Scène prête. Le modèle 3D validé de ${sylvariaProfile.displayName} n'est pas encore installé.`;
  });

function dispose(): void {
  isDisposed = true;
  window.cancelAnimationFrame(animationFrame);
  window.removeEventListener("resize", resize);
  controls.dispose();
  renderer.dispose();
}

window.addEventListener("pagehide", dispose, { once: true });
