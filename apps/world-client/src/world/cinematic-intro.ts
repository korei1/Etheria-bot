import * as THREE from "three";

const INTRO_DURATION = 12;
const BLACK_HOLD = 2;
const AERIAL_END = 5;
const DESCENT_END = 9;
const FADE_IN_END = 3;
const FADE_OUT_START = 11.55;

export interface CinematicIntro {
  camera: THREE.PerspectiveCamera;
  update: (elapsedSeconds: number) => boolean;
  getFadeOpacity: (elapsedSeconds: number) => number;
}

/**
 * Parcours de caméra de l'introduction.
 * Les coordonnées ne représentent que la scène de démonstration actuelle,
 * pas une carte ni un emplacement officiel de Sylvaria.
 */
export function createCinematicIntro(aspectRatio: number): CinematicIntro {
  const camera = new THREE.PerspectiveCamera(54, aspectRatio, 0.1, 2_000);

  const aerialStart = new THREE.Vector3(0, 142, 168);
  const aerialEnd = new THREE.Vector3(18, 108, 126);
  const descentStart = aerialEnd.clone();
  const descentEnd = new THREE.Vector3(87, 39, -28);
  const revealStart = descentEnd.clone();
  const revealEnd = new THREE.Vector3(104, 20, -35);

  const aerialLookStart = new THREE.Vector3(0, 0, 0);
  const aerialLookEnd = new THREE.Vector3(34, 1, -18);
  const descentLookStart = aerialLookEnd.clone();
  const clearingLook = new THREE.Vector3(104, 1, -72);

  const smooth = (value: number): number =>
    THREE.MathUtils.smoothstep(THREE.MathUtils.clamp(value, 0, 1), 0, 1);

  function update(elapsedSeconds: number): boolean {
    const elapsed = THREE.MathUtils.clamp(elapsedSeconds, 0, INTRO_DURATION);

    if (elapsed < BLACK_HOLD) {
      camera.position.copy(aerialStart);
      camera.lookAt(aerialLookStart);
      return true;
    }

    if (elapsed < AERIAL_END) {
      const t = smooth((elapsed - BLACK_HOLD) / (AERIAL_END - BLACK_HOLD));
      camera.position.lerpVectors(aerialStart, aerialEnd, t);
      camera.lookAt(new THREE.Vector3().lerpVectors(aerialLookStart, aerialLookEnd, t));
      return true;
    }

    if (elapsed < DESCENT_END) {
      const t = smooth((elapsed - AERIAL_END) / (DESCENT_END - AERIAL_END));
      camera.position.lerpVectors(descentStart, descentEnd, t);
      camera.lookAt(new THREE.Vector3().lerpVectors(descentLookStart, clearingLook, t));
      return true;
    }

    const t = smooth((elapsed - DESCENT_END) / (INTRO_DURATION - DESCENT_END));
    camera.position.lerpVectors(revealStart, revealEnd, t);
    camera.lookAt(clearingLook);
    return elapsed < INTRO_DURATION;
  }

  function getFadeOpacity(elapsedSeconds: number): number {
    if (elapsedSeconds <= BLACK_HOLD) return 1;
    if (elapsedSeconds < FADE_IN_END) {
      return 1 - smooth((elapsedSeconds - BLACK_HOLD) / (FADE_IN_END - BLACK_HOLD));
    }
    if (elapsedSeconds >= FADE_OUT_START) {
      return smooth((elapsedSeconds - FADE_OUT_START) / (INTRO_DURATION - FADE_OUT_START));
    }
    return 0;
  }

  return { camera, update, getFadeOpacity };
}
