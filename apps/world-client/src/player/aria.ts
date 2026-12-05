import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";

const ARIA_MODEL_URL = "/assets/characters/annomotion-1203_1__rigged_blender__1_.glb";
const IDLE_URL = "/assets/animations/idle_loop_blender.fbx";
const WALK_URL = "/assets/animations/walk_loop_blender.fbx";
const TARGET_CHARACTER_HEIGHT = 1.7;

export interface AriaCharacter {
  model: THREE.Group;
  mixer: THREE.AnimationMixer;
  idle: THREE.AnimationAction | null;
  walk: THREE.AnimationAction | null;
  animationWarning: string | null;
}

export async function loadAriaCharacter(): Promise<AriaCharacter> {
  const gltfLoader = new GLTFLoader();
  const fbxLoader = new FBXLoader();

  // Le modèle doit rester visible même si un fichier d'animation échoue.
  const gltf = await gltfLoader.loadAsync(ARIA_MODEL_URL);
  const sourceModel = gltf.scene;
  sourceModel.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      object.castShadow = true;
      // Évite que les ombres propres au rig assombrissent toute la peau
      // ou les vêtements sur certains angles de lumière.
      object.receiveShadow = false;
      object.frustumCulled = false;

      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        if (material instanceof THREE.MeshStandardMaterial) {
          // Le GLB embarque déjà ses textures : on conserve leur dessin et
          // on rétablit une base blanche pour ne pas les multiplier par du noir.
          material.color.set("#ffffff");
          if (material.map) material.map.colorSpace = THREE.SRGBColorSpace;
          material.metalness = 0;
          material.roughness = Math.max(material.roughness, 0.72);
          material.side = THREE.DoubleSide;
          material.needsUpdate = true;
        }
      }
    }
  });

  // Normalise la taille du modèle et aligne ses pieds sur le sol.
  const originalBounds = new THREE.Box3().setFromObject(sourceModel);
  const originalHeight = originalBounds.max.y - originalBounds.min.y;
  if (Number.isFinite(originalHeight) && originalHeight > 0.0001) {
    sourceModel.scale.multiplyScalar(TARGET_CHARACTER_HEIGHT / originalHeight);
  }
  const scaledBounds = new THREE.Box3().setFromObject(sourceModel);
  sourceModel.position.y -= scaledBounds.min.y;

  const model = new THREE.Group();
  model.name = "Aria";
  model.add(sourceModel);

  const mixer = new THREE.AnimationMixer(sourceModel);
  const [idleResult, walkResult] = await Promise.allSettled([
    fbxLoader.loadAsync(IDLE_URL),
    fbxLoader.loadAsync(WALK_URL),
  ]);

  const idleClip = idleResult.status === "fulfilled" ? idleResult.value.animations[0] : undefined;
  const walkClip = walkResult.status === "fulfilled" ? walkResult.value.animations[0] : undefined;
  const idle = idleClip ? mixer.clipAction(idleClip) : null;
  const walk = walkClip ? mixer.clipAction(walkClip) : null;

  idle?.setLoop(THREE.LoopRepeat, Infinity);
  walk?.setLoop(THREE.LoopRepeat, Infinity);
  idle?.play();

  const missingAnimations = [
    !idleClip ? "idle" : null,
    !walkClip ? "marche" : null,
  ].filter((value): value is string => value !== null);

  model.userData.animationActions = { idle, walk };
  return {
    model,
    mixer,
    idle,
    walk,
    animationWarning: missingAnimations.length
      ? `Animations indisponibles : ${missingAnimations.join(", ")}. Le personnage reste affiché.`
      : null,
  };
}
