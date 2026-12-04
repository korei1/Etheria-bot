import * as THREE from "three";
import { loadWorldModel } from "./world-scene";

export interface ContinentEnvironmentConfig {
  continentId: string;
  displayName: string;
  /** Chemin d'un modèle GLB validé pour ce continent. */
  modelUrl: string;
}

export interface LoadedContinentEnvironment {
  continentId: string;
  displayName: string;
  model: THREE.Object3D;
}

/**
 * Charge l'environnement d'un continent sans imposer de géographie commune.
 * Le modèle GLB porte lui-même le terrain, les reliefs et les décors validés.
 */
export async function loadContinentEnvironment(
  scene: THREE.Scene,
  config: ContinentEnvironmentConfig,
): Promise<LoadedContinentEnvironment> {
  const model = await loadWorldModel(scene, config.modelUrl);
  return {
    continentId: config.continentId,
    displayName: config.displayName,
    model,
  };
}
