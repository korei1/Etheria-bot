import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { createWorldScene } from "./world/world-scene";
import { createSylvariaTerrain, getSylvariaGroundHeight } from "./world/sylvaria-terrain";
import { updateSylvariaWind } from "./world/sylvaria-wind";
import { loadAriaCharacter } from "./player/aria";
import { sylvariaProfile } from "./world/sylvaria-profile";
import "./styles.css";

const canvas = document.querySelector<HTMLCanvasElement>("#world-canvas");
const status = document.querySelector<HTMLElement>("#engine-status");
const animationButtons = document.querySelectorAll<HTMLButtonElement>("[data-animation]");
const movementButtons = document.querySelectorAll<HTMLButtonElement>("[data-move]");

if (!canvas || !status) {
  throw new Error("Éléments HTML requis introuvables pour initialiser Etheria.");
}

const { scene } = createWorldScene();
scene.add(createSylvariaTerrain());
const pondWater = scene.getObjectByName("Sylvaria_Pond_Water") as THREE.Mesh<
  THREE.BufferGeometry,
  THREE.MeshPhysicalMaterial
> | null;

const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 2_000);
const ariaPreviewX = 18.7;
const ariaPreviewZ = 0;
const ariaGroundY = getSylvariaGroundHeight(ariaPreviewX, ariaPreviewZ);
const ariaPreviewTarget = new THREE.Vector3(ariaPreviewX, ariaGroundY + 0.9, ariaPreviewZ);
camera.position.set(ariaPreviewX + 4, ariaGroundY + 2.8, ariaPreviewZ + 5.5);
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
renderer.toneMappingExposure = 1.12;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

// Lumière de remplissage locale : elle révèle Aria sans éclaircir toute la forêt.
const ariaFillLight = new THREE.PointLight("#fff1df", 38, 11, 2);
ariaFillLight.position.set(ariaPreviewX + 2.4, ariaGroundY + 3.8, ariaPreviewZ + 3.2);
scene.add(ariaFillLight);

if (pondWater?.material instanceof THREE.MeshPhysicalMaterial) {
  pondWater.material.envMap = null;
  pondWater.material.envMapIntensity = 0.35;
}

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.minDistance = 3;
controls.maxDistance = 45;
controls.maxPolarAngle = Math.PI * 0.49;
controls.target.copy(ariaPreviewTarget);
controls.update();

const pressed = new Set<string>();
const movementKeys: Record<string, string> = {
  KeyW: "forward", ArrowUp: "forward",
  KeyS: "back", ArrowDown: "back",
  KeyA: "left", ArrowLeft: "left",
  KeyD: "right", ArrowRight: "right",
};

function setMovement(key: string, active: boolean): void {
  if (active) pressed.add(key);
  else pressed.delete(key);
}

function onKeyDown(event: KeyboardEvent): void {
  const direction = movementKeys[event.code];
  if (!direction) return;
  event.preventDefault();
  setMovement(direction, true);
}

function onKeyUp(event: KeyboardEvent): void {
  const direction = movementKeys[event.code];
  if (direction) setMovement(direction, false);
}

window.addEventListener("keydown", onKeyDown);
window.addEventListener("keyup", onKeyUp);
window.addEventListener("blur", () => pressed.clear());

for (const button of movementButtons) {
  const direction = button.dataset.move;
  if (!direction) continue;
  button.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    setMovement(direction, true);
  });
  const release = () => setMovement(direction, false);
  button.addEventListener("pointerup", release);
  button.addEventListener("pointercancel", release);
  button.addEventListener("lostpointercapture", release);
}

let ariaMixer: THREE.AnimationMixer | null = null;
let ariaModel: THREE.Group | null = null;
let idleAction: THREE.AnimationAction | null = null;
let walkAction: THREE.AnimationAction | null = null;
let activeAction: THREE.AnimationAction | null = null;

function playAriaAnimation(name: "idle" | "walk"): void {
  const next = name === "walk" ? walkAction : idleAction;
  if (!next || next === activeAction) return;
  next.reset();
  next.enabled = true;
  next.setEffectiveTimeScale(1);
  next.setEffectiveWeight(1);
  next.fadeIn(0.22);
  activeAction?.fadeOut(0.22);
  next.play();
  activeAction = next;
  for (const button of animationButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.animation === name));
  }
}

void loadAriaCharacter()
  .then(({ model, mixer, idle, walk, animationWarning }) => {
    model.position.set(ariaPreviewX, ariaGroundY, ariaPreviewZ);
    scene.add(model);
    ariaModel = model;
    ariaMixer = mixer;
    idleAction = idle;
    walkAction = walk;
    playAriaAnimation("idle");
    status.textContent = animationWarning
      ? `${sylvariaProfile.displayName} · ${animationWarning}`
      : `${sylvariaProfile.displayName} · repos et marche disponibles.`;
  })
  .catch((error: unknown) => {
    console.error("Impossible de charger Aria :", error);
    status.textContent = `${sylvariaProfile.displayName} · erreur de chargement du personnage.`;
  });

for (const button of animationButtons) {
  button.addEventListener("click", () => {
    const name = button.dataset.animation;
    if (name === "idle" || name === "walk") playAriaAnimation(name);
  });
}

function resize(): void {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
}

let animationFrame = 0;
let isDisposed = false;
const clock = new THREE.Clock();
const movementDirection = new THREE.Vector3();
const cameraForward = new THREE.Vector3();
const cameraRight = new THREE.Vector3();
const worldUp = new THREE.Vector3(0, 1, 0);
const desiredTarget = new THREE.Vector3();

function updateAriaMovement(delta: number): void {
  if (!ariaModel) return;
  const forward = Number(pressed.has("forward")) - Number(pressed.has("back"));
  const sideways = Number(pressed.has("right")) - Number(pressed.has("left"));
  movementDirection.set(0, 0, 0);

  if (forward !== 0 || sideways !== 0) {
    camera.getWorldDirection(cameraForward);
    cameraForward.y = 0;
    cameraForward.normalize();
    cameraRight.crossVectors(cameraForward, worldUp).normalize();
    movementDirection.addScaledVector(cameraForward, forward);
    movementDirection.addScaledVector(cameraRight, sideways);
    movementDirection.normalize();

    // Le clip de marche est joué à sa vitesse d'origine. On ne le détourne
    // pas pour simuler une course qui demanderait un vrai clip dédié.
    ariaModel.position.addScaledVector(movementDirection, 2.15 * delta);
    ariaModel.position.y = getSylvariaGroundHeight(ariaModel.position.x, ariaModel.position.z);
    ariaModel.rotation.y = Math.atan2(movementDirection.x, movementDirection.z);
    playAriaAnimation("walk");
  } else {
    playAriaAnimation("idle");
  }

  desiredTarget.set(ariaModel.position.x, ariaModel.position.y + 0.9, ariaModel.position.z);
  controls.target.lerp(desiredTarget, 1 - Math.exp(-4.5 * delta));
  ariaFillLight.position.set(
    ariaModel.position.x + 2.4,
    ariaModel.position.y + 3.8,
    ariaModel.position.z + 3.2,
  );
}

function render(): void {
  if (isDisposed) return;
  controls.update();
  const delta = Math.min(clock.getDelta(), 0.05);
  updateAriaMovement(delta);
  ariaMixer?.update(delta);

  const windTime = performance.now() * 0.001;
  updateSylvariaWind(windTime);
  if (pondWater) {
    const normalMap = pondWater.userData.normalMap as THREE.Texture | undefined;
    if (normalMap) normalMap.offset.set(windTime * 0.0022, windTime * 0.0015);
    const pondShader = pondWater.material.userData.pondShader as
      | { uniforms: { uPondTime?: { value: number } } }
      | undefined;
    if (pondShader?.uniforms.uPondTime) pondShader.uniforms.uPondTime.value = windTime;
  }
  renderer.render(scene, camera);
  animationFrame = window.requestAnimationFrame(render);
}

window.addEventListener("resize", resize);
status.textContent = `${sylvariaProfile.displayName} · terrain et forêt chargés.`;
render();

function dispose(): void {
  isDisposed = true;
  window.cancelAnimationFrame(animationFrame);
  window.removeEventListener("resize", resize);
  window.removeEventListener("keydown", onKeyDown);
  window.removeEventListener("keyup", onKeyUp);
  controls.dispose();
  ariaMixer?.stopAllAction();
  renderer.dispose();
}

window.addEventListener("pagehide", dispose, { once: true });
