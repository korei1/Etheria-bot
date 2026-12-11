import * as THREE from "three";

const INTRO_DURATION = 12;

/**
 * Caméra indépendante de la caméra de jeu.
 * Les coordonnées décrivent uniquement le parcours de la caméra dans le prototype,
 * pas une géographie officielle de Sylvaria.
 */
export interface CinematicIntro {
  camera: THREE.PerspectiveCamera;
  update: (elapsedSeconds: number) => boolean;
}

export function createCinematicIntro(aspectRatio: number): CinematicIntro {
  const camera = new THREE.PerspectiveCamera(54, aspectRatio, 0.1, 2_000);
  camera.position.set(0, 112, 150);

  const positionPath = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 112, 150),
    new THREE.Vector3(-30, 82, 105),
    new THREE.Vector3(-22, 38, 63),
    new THREE.Vector3(8, 18, 35),
    new THREE.Vector3(42, 13, 8),
    new THREE.Vector3(70, 18, -18),
  ]);

  const lookPath = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(-5, 2, 4),
    new THREE.Vector3(0, 2, 0),
    new THREE.Vector3(12, 3, 0),
    new THREE.Vector3(38, 2, -10),
    new THREE.Vector3(70, 2, -20),
  ]);

  const smoothProgress = (value: number): number =>
    THREE.MathUtils.smoothstep(value, 0, 1);

  function update(elapsedSeconds: number): boolean {
    const rawProgress = THREE.MathUtils.clamp(elapsedSeconds / INTRO_DURATION, 0, 1);
    const progress = smoothProgress(rawProgress);
    camera.position.copy(positionPath.getPointAt(progress));
    camera.lookAt(lookPath.getPointAt(progress));
    return rawProgress < 1;
  }

  return { camera, update };
}
