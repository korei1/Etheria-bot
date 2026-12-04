import * as THREE from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import {
  PlayerAnimationController,
  type PlayerAnimationClips,
  type PlayerSpecialAction,
} from "./player-animation";

/**
 * Animation files kept in the user's Etheria library.
 * Binary assets must be copied to the matching public path before runtime loading.
 */
export const CHARACTER_ANIMATION_ASSETS = {
  idle: { format: "fbx", url: "/assets/animations/idle_loop_blender.fbx" },
  walk: { format: "fbx", url: "/assets/animations/walk_loop_blender.fbx" },
  walk_carry: { format: "fbx", url: "/assets/animations/walk_carry_loop_blender(1).fbx" },
  jump: { format: "fbx", url: "/assets/animations/jump_loop_blender.fbx" },
  push: { format: "fbx", url: "/assets/animations/push_loop_blender.fbx" },
  sitting_idle: { format: "fbx", url: "/assets/animations/sitting_idle_loop_blender.fbx" },
  sitting_talking: { format: "fbx", url: "/assets/animations/sitting_talking_loop_blender.fbx" },
  spell_idle: { format: "fbx", url: "/assets/animations/spell_simple_idle_loop_blender.fbx" },
  spell_shoot: { format: "fbx", url: "/assets/animations/spell_simple_shoot_blender.fbx" },
  // Fatigue only. The injury animation is a separate asset and is not yet identified.
  fatigued_idle: { format: "fbx", url: "/assets/animations/zombie_idle_loop_blender.fbx" },
} as const;

export const SWORD_ANIMATION_ASSET = {
  format: "gltf",
  url: "/assets/animations/sword_regular_c_fit_anim_only.glb",
} as const;

export interface CharacterAnimationLibraryResult {
  controller: PlayerAnimationController;
  loaded: string[];
  failed: Array<{ id: string; url: string; reason: string }>;
}

const fbxLoader = new FBXLoader();
const gltfLoader = new GLTFLoader();

async function loadFbxClip(url: string): Promise<THREE.AnimationClip> {
  const source = await fbxLoader.loadAsync(url);
  const clip = source.animations[0];
  if (!clip) throw new Error(`Aucun clip d'animation trouvé dans ${url}`);
  return clip;
}

export async function loadCharacterAnimationLibrary(
  characterRoot: THREE.Object3D,
): Promise<CharacterAnimationLibraryResult> {
  const clips: PlayerAnimationClips = {};
  const loaded: string[] = [];
  const failed: CharacterAnimationLibraryResult["failed"] = [];
  const entries = Object.entries(CHARACTER_ANIMATION_ASSETS) as Array<
    [keyof typeof CHARACTER_ANIMATION_ASSETS, (typeof CHARACTER_ANIMATION_ASSETS)[keyof typeof CHARACTER_ANIMATION_ASSETS]]
  >;

  await Promise.all(entries.map(async ([id, asset]) => {
    try {
      clips[id] = await loadFbxClip(asset.url);
      loaded.push(id);
    } catch (error) {
      failed.push({
        id,
        url: asset.url,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }));

  return {
    controller: new PlayerAnimationController(characterRoot, clips),
    loaded,
    failed,
  };
}

export interface SwordAnimationAsset {
  root: THREE.Group;
  mixer: THREE.AnimationMixer;
  clips: THREE.AnimationClip[];
  actions: THREE.AnimationAction[];
}

export async function loadSwordAnimationAsset(): Promise<SwordAnimationAsset> {
  const gltf = await gltfLoader.loadAsync(SWORD_ANIMATION_ASSET.url);
  const mixer = new THREE.AnimationMixer(gltf.scene);
  const actions = gltf.animations.map((clip) => mixer.clipAction(clip));
  return { root: gltf.scene, mixer, clips: gltf.animations, actions };
}

export function playCharacterSpecialAction(
  controller: PlayerAnimationController,
  action: PlayerSpecialAction,
): boolean {
  return controller.playSpecialAction(action);
}
