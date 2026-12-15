import * as THREE from "three";

export const CINEMATIC_INTRO_DURATION = 32;
const INTRO_DURATION = CINEMATIC_INTRO_DURATION;
const WORLD_INTRO_END = 12;
const BLACK_HOLD = 2;
const AERIAL_END = 5;
const DESCENT_END = 9;
const FADE_IN_END = 3;
const TRANSITION_START = 11.55;
const MAP_FADE_END = 12.55;
const FADE_OUT_START = 31.4;

export interface CinematicIntro {
  camera: THREE.PerspectiveCamera;
  mapScene: THREE.Scene;
  mapCamera: THREE.OrthographicCamera;
  update: (elapsedSeconds: number) => boolean;
  getFadeOpacity: (elapsedSeconds: number) => number;
  isMapScene: (elapsedSeconds: number) => boolean;
  resize: (aspectRatio: number) => void;
}

type MapKeyframe = {
  time: number;
  x: number;
  y: number;
  zoom: number;
};

// Coordonnées normalisées à partir du planisphère original (1200 × 900).
// Elles servent uniquement au cadrage cinématique, pas à définir une géographie.
const MAP_KEYFRAMES: MapKeyframe[] = [
  { time: 12, x: 0, y: 0, zoom: 1 },
  { time: 14, x: -1.1, y: 0.9, zoom: 1.48 }, // Sylvaria
  { time: 17, x: 0.2, y: 2.55, zoom: 1.5 }, // Nivéria
  { time: 20, x: 1.7, y: 1.35, zoom: 1.48 }, // Solméria
  { time: 23, x: 1.65, y: -1.65, zoom: 1.48 }, // Thalasséa
  { time: 26, x: -0.1, y: -2.35, zoom: 1.5 }, // Ignéria
  { time: 29, x: -2.25, y: 2.55, zoom: 1.62 }, // Arcanthia
  { time: 31.2, x: 0, y: 0, zoom: 1 },
  { time: INTRO_DURATION, x: 0, y: 0, zoom: 1 },
];

const smooth = (value: number): number =>
  THREE.MathUtils.smoothstep(THREE.MathUtils.clamp(value, 0, 1), 0, 1);

function mapPoint(px: number, py: number): THREE.Vector2 {
  return new THREE.Vector2(px / 100 - 6, 4.5 - py / 100);
}

function createMapScene(): THREE.Scene {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#e9e1ce");

  const material = new THREE.MeshBasicMaterial({
    color: "#ffffff",
    toneMapped: false,
  });
  const atlas = new THREE.Mesh(new THREE.PlaneGeometry(12, 9), material);
  atlas.position.z = 0;
  atlas.name = "Etheria_Official_Atlas";
  scene.add(atlas);

  // Le fichier est conservé sans retouche. Le voile masque seulement Umbrelune,
  // qui ne doit pas être révélée dans une bande-annonce publique.
  const hiddenLand = new THREE.Shape();
  const coverPoints = [
    [0, 525], [48, 514], [96, 518], [145, 535], [194, 555],
    [240, 578], [284, 603], [320, 635], [340, 682], [344, 742],
    [333, 805], [350, 900], [0, 900],
  ];
  coverPoints.forEach(([px, py], index) => {
    const point = mapPoint(px, py);
    if (index === 0) hiddenLand.moveTo(point.x, point.y);
    else hiddenLand.lineTo(point.x, point.y);
  });
  hiddenLand.closePath();

  const concealment = new THREE.Mesh(
    new THREE.ShapeGeometry(hiddenLand),
    new THREE.MeshBasicMaterial({ color: "#e9e1ce", toneMapped: false }),
  );
  concealment.position.z = 0.04;
  concealment.renderOrder = 2;
  concealment.name = "Umbrelune_Public_Map_Concealment";
  scene.add(concealment);

  // Le PNG est servi comme texte Base64 pour rester compatible avec l'API
  // de dépôt utilisée pour ce projet, puis décodé côté navigateur.
  void fetch("/assets/maps/etheria-world-atlas.png.b64")
    .then((response) => {
      if (!response.ok) throw new Error("Atlas Etheria introuvable.");
      return response.text();
    })
    .then((encoded) => {
      const texture = new THREE.TextureLoader().load(`data:image/png;base64,${encoded.trim()}`);
      texture.colorSpace = THREE.SRGBColorSpace;
      material.map = texture;
      material.needsUpdate = true;
    })
    .catch((error: unknown) => {
      console.error("Impossible de charger le planisphère d’Etheria :", error);
    });

  return scene;
}

/**
 * Parcours cinématique en deux temps :
 * 1. découverte de la forêt de Sylvaria (0–12 s) ;
 * 2. survol du planisphère public (12–32 s).
 * Les coordonnées de caméra sont des cadrages de réalisation, pas des données
 * géographiques supplémentaires.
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

  const mapScene = createMapScene();
  const mapCamera = new THREE.OrthographicCamera(-6, 6, 4.5, -4.5, 0.1, 100);
  mapCamera.position.set(0, 0, 20);
  mapCamera.lookAt(0, 0, 0);

  function resize(nextAspectRatio: number): void {
    camera.aspect = nextAspectRatio;
    camera.updateProjectionMatrix();
    const viewHeight = Math.max(9, 12 / nextAspectRatio);
    const viewWidth = viewHeight * nextAspectRatio;
    mapCamera.left = -viewWidth / 2;
    mapCamera.right = viewWidth / 2;
    mapCamera.top = viewHeight / 2;
    mapCamera.bottom = -viewHeight / 2;
    mapCamera.updateProjectionMatrix();
  }

  resize(aspectRatio);

  function updateMapCamera(elapsed: number): void {
    let index = 0;
    while (index < MAP_KEYFRAMES.length - 2 && elapsed > MAP_KEYFRAMES[index + 1].time) {
      index += 1;
    }
    const from = MAP_KEYFRAMES[index];
    const to = MAP_KEYFRAMES[index + 1];
    const t = smooth((elapsed - from.time) / (to.time - from.time));
    const x = THREE.MathUtils.lerp(from.x, to.x, t);
    const y = THREE.MathUtils.lerp(from.y, to.y, t);
    mapCamera.zoom = THREE.MathUtils.lerp(from.zoom, to.zoom, t);
    mapCamera.position.set(x, y, 20);
    mapCamera.lookAt(x, y, 0);
    mapCamera.updateProjectionMatrix();
  }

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

    if (elapsed < WORLD_INTRO_END) {
      const t = smooth((elapsed - DESCENT_END) / (WORLD_INTRO_END - DESCENT_END));
      camera.position.lerpVectors(revealStart, revealEnd, t);
      camera.lookAt(clearingLook);
      return true;
    }

    updateMapCamera(elapsed);
    return elapsed < INTRO_DURATION;
  }

  function getFadeOpacity(elapsedSeconds: number): number {
    if (elapsedSeconds <= BLACK_HOLD) return 1;
    if (elapsedSeconds < FADE_IN_END) {
      return 1 - smooth((elapsedSeconds - BLACK_HOLD) / (FADE_IN_END - BLACK_HOLD));
    }
    if (elapsedSeconds >= TRANSITION_START && elapsedSeconds < WORLD_INTRO_END) {
      return smooth((elapsedSeconds - TRANSITION_START) / (WORLD_INTRO_END - TRANSITION_START));
    }
    if (elapsedSeconds >= WORLD_INTRO_END && elapsedSeconds < MAP_FADE_END) {
      return 1 - smooth((elapsedSeconds - WORLD_INTRO_END) / (MAP_FADE_END - WORLD_INTRO_END));
    }
    if (elapsedSeconds >= FADE_OUT_START) {
      return smooth((elapsedSeconds - FADE_OUT_START) / (INTRO_DURATION - FADE_OUT_START));
    }
    return 0;
  }

  return {
    camera,
    mapScene,
    mapCamera,
    update,
    getFadeOpacity,
    isMapScene: (elapsed) => elapsed >= WORLD_INTRO_END,
    resize,
  };
}
