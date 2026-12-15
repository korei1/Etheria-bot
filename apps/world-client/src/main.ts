import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { createWorldScene } from "./world/world-scene";
import { createSylvariaTerrain, getSylvariaGroundHeight } from "./world/sylvaria-terrain";
import { createSylvariaDeer } from "./world/sylvaria-deer";
import { updateSylvariaWind } from "./world/sylvaria-wind";
import { loadAriaCharacter } from "./player/aria";
import { sylvariaProfile } from "./world/sylvaria-profile";
import { CINEMATIC_INTRO_DURATION, createCinematicIntro } from "./world/cinematic-intro";
import { createCinematicTimeline } from "./world/cinematic-timeline";
import "./styles.css";

const canvas = document.querySelector<HTMLCanvasElement>("#world-canvas");
const status = document.querySelector<HTMLElement>("#engine-status");
const cinematicFade = document.querySelector<HTMLElement>("#cinematic-fade");
const cinematicSkip = document.querySelector<HTMLButtonElement>("#cinematic-skip");

if (!canvas || !status || !cinematicFade || !cinematicSkip) {
  throw new Error("Éléments HTML requis introuvables pour initialiser Etheria.");
}
const fadeLayer = cinematicFade as HTMLElement;
const cinematicSkipButton = cinematicSkip as HTMLButtonElement;

const { scene } = createWorldScene();
scene.add(createSylvariaTerrain());
scene.add(createSylvariaDeer(getSylvariaGroundHeight));
const pondWater = scene.getObjectByName("Sylvaria_Pond_Water") as THREE.Mesh<
  THREE.BufferGeometry,
  THREE.MeshPhysicalMaterial
> | null;

const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 2_000);
const cinematicIntro = createCinematicIntro(window.innerWidth / window.innerHeight);
const cinematicTimeline = createCinematicTimeline({ duration: CINEMATIC_INTRO_DURATION });
const shouldPlayIntro = new URLSearchParams(window.location.search).get("trailer") === "1";
let cinematicActive = shouldPlayIntro;
let cinematicElapsed = 0;
document.body.classList.toggle("cinematic-active", cinematicActive);
fadeLayer.style.opacity = cinematicActive ? "1" : "0";
cinematicSkipButton.hidden = !cinematicActive;
const ariaPreviewX = 18.7;
const ariaPreviewZ = 0;
const ariaGroundY = getSylvariaGroundHeight(ariaPreviewX, ariaPreviewZ);
const ariaPreviewTarget = new THREE.Vector3(ariaPreviewX, ariaGroundY + 0.9, ariaPreviewZ);

// Vue plongeante : la caméra reste au-dessus du personnage, avec une légère
// inclinaison pour conserver la profondeur du relief et permettre le déplacement.
camera.position.set(ariaPreviewX, ariaGroundY + 19, ariaPreviewZ + 8);
camera.lookAt(ariaPreviewTarget);

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  alpha: false,
  powerPreference: "high-performance",
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.25));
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
controls.enabled = !cinematicActive;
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
  if (cinematicActive && event.code === "Escape") {
    event.preventDefault();
    skipCinematic();
    return;
  }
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

function finishCinematic(): void {
  document.body.classList.remove("cinematic-active");
  fadeLayer.style.opacity = "0";
  cinematicSkipButton.hidden = true;
  controls.enabled = true;
  pressed.clear();
}

function skipCinematic(): void {
  if (!cinematicActive) return;
  cinematicTimeline.skip(undefined);
  cinematicElapsed = cinematicTimeline.elapsed;
  cinematicActive = false;
  finishCinematic();
}

cinematicSkipButton.addEventListener("click", skipCinematic);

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

function resize(): void {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  cinematicIntro.resize(window.innerWidth / window.innerHeight);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.25));
}

let animationFrame = 0;
let isDisposed = false;
const clock = new THREE.Clock();
const movementDirection = new THREE.Vector3();
const cameraForward = new THREE.Vector3();
const cameraRight = new THREE.Vector3();
const worldUp = new THREE.Vector3(0, 1, 0);
const desiredTarget = new THREE.Vector3();
let lastWindUpdate = 0;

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
  if (cinematicActive) {
    cinematicElapsed = cinematicTimeline.update(delta, undefined);
    const canContinue = cinematicIntro.update(cinematicElapsed);
    cinematicActive = !cinematicTimeline.completed && canContinue;
    fadeLayer.style.opacity = String(cinematicIntro.getFadeOpacity(cinematicElapsed));
    if (!cinematicActive) finishCinematic();
  } else {
    updateAriaMovement(delta);
  }
  ariaMixer?.update(delta);

  const windTime = performance.now() * 0.001;
  // Les éléments de décor n’ont pas besoin d’être recalculés à chaque image.
  // Une mise à jour à 30 Hz conserve un mouvement fluide tout en allégeant le CPU.
  if (windTime - lastWindUpdate >= 1 / 30) {
    updateSylvariaWind(windTime);
    lastWindUpdate = windTime;
  }
  if (pondWater && windTime - lastWindUpdate < 0.04) {
    const normalMap = pondWater.userData.normalMap as THREE.Texture | undefined;
    if (normalMap) normalMap.offset.set(windTime * 0.0022, windTime * 0.0015);
    const pondShader = pondWater.material.userData.pondShader as
      | { uniforms: { uPondTime?: { value: number } } }
      | undefined;
    if (pondShader?.uniforms.uPondTime) pondShader.uniforms.uPondTime.value = windTime;
  }
  if (cinematicActive) {
    const useMap = cinematicIntro.isMapScene(cinematicElapsed);
    renderer.render(useMap ? cinematicIntro.mapScene : scene, useMap ? cinematicIntro.mapCamera : cinematicIntro.camera);
  } else {
    renderer.render(scene, camera);
  }
  animationFrame = window.requestAnimationFrame(render);
}

window.addEventListener("resize", resize);
function onVisibilityChange(): void {
  if (document.hidden) {
    window.cancelAnimationFrame(animationFrame);
    return;
  }
  clock.getDelta();
  render();
}
document.addEventListener("visibilitychange", onVisibilityChange);
status.textContent = `${sylvariaProfile.displayName} · terrain et forêt chargés.`;
render();

function dispose(): void {
  isDisposed = true;
  window.cancelAnimationFrame(animationFrame);
  window.removeEventListener("resize", resize);
  document.removeEventListener("visibilitychange", onVisibilityChange);
  window.removeEventListener("keydown", onKeyDown);
  window.removeEventListener("keyup", onKeyUp);
  cinematicSkipButton.removeEventListener("click", skipCinematic);
  controls.dispose();
  ariaMixer?.stopAllAction();
  renderer.dispose();
}

window.addEventListener("pagehide", dispose, { once: true });
