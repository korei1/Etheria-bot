import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";

const ARIA_MODEL_URL = "/assets/characters/annomotion-1203_1__rigged_blender__1_.glb";
const IDLE_URL = "/assets/animations/idle_loop_blender.fbx";
const WALK_URL = "/assets/animations/walk_loop_blender.fbx";

export interface AriaCharacter {
  model: THREE.Group;
  mixer: THREE.AnimationMixer;
  idle: THREE.AnimationAction;
  walk: THREE.AnimationAction;
}

export async function loadAriaCharacter(): Promise<AriaCharacter> {
  const gltfLoader = new GLTFLoader();
  const fbxLoader = new FBXLoader();

  const [gltf, idleSource, walkSource] = await Promise.all([
    gltfLoader.loadAsync(ARIA_MODEL_URL),
    fbxLoader.loadAsync(IDLE_URL),
    fbxLoader.loadAsync(WALK_URL),
  ]);

  const model = gltf.scene;
  model.name = "Aria";
  model.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      object.castShadow = true;
      object.receiveShadow = true;
    }
  });

  const idleClip = idleSource.animations[0];
  const walkClip = walkSource.animations[0];
  if (!idleClip || !walkClip) {
    throw new Error("Les animations idle et walk d'Aria sont introuvables.");
  }

  const mixer = new THREE.AnimationMixer(model);
  const idle = mixer.clipAction(idleClip);
  const walk = mixer.clipAction(walkClip);
  idle.setLoop(THREE.LoopRepeat, Infinity);
  walk.setLoop(THREE.LoopRepeat, Infinity);
  idle.play();

  model.userData.animationActions = { idle, walk };
  return { model, mixer, idle, walk };
}
