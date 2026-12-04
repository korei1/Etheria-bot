import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import "./styles.css";

const canvas = document.querySelector<HTMLCanvasElement>("#world-canvas");
const status = document.querySelector<HTMLElement>("#engine-status");

if (!canvas || !status) {
  throw new Error("Éléments HTML requis introuvables pour initialiser Etheria.");
}

const scene = new THREE.Scene();
scene.background = new THREE.Color("#101914");

const camera = new THREE.PerspectiveCamera(
  55,
  window.innerWidth / window.innerHeight,
  0.1,
  2_000,
);
camera.position.set(7, 5, 9);
camera.lookAt(0, 0, 0);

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

const hemisphereLight = new THREE.HemisphereLight("#dce9df", "#26352d", 1.8);
scene.add(hemisphereLight);

const keyLight = new THREE.DirectionalLight("#fff1d8", 2.2);
keyLight.position.set(8, 12, 6);
scene.add(keyLight);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.minDistance = 2;
controls.maxDistance = 80;
controls.maxPolarAngle = Math.PI * 0.49;
controls.target.set(0, 1, 0);
controls.update();

// Helpers réservés à l'inspection technique : ils ne représentent pas le décor canonique.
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

  // Le delta est conservé pour les futurs systèmes animés, sans simuler de gameplay ici.
  clock.getDelta();
  controls.update();
  renderer.render(scene, camera);
  animationFrame = window.requestAnimationFrame(render);
}

window.addEventListener("resize", resize);
status.textContent = "Moteur Three.js prêt. En attente des données et ressources du monde.";
render();

function dispose(): void {
  isDisposed = true;
  window.cancelAnimationFrame(animationFrame);
  window.removeEventListener("resize", resize);
  controls.dispose();
  renderer.dispose();
}

window.addEventListener("pagehide", dispose, { once: true });
