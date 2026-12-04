import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

export interface WorldScene {
  scene: THREE.Scene;
  ambientLight: THREE.HemisphereLight;
  sunLight: THREE.DirectionalLight;
}

export function createWorldScene(): WorldScene {
  const scene = new THREE.Scene();

  // Atmosphère humide et brumeuse, sans créer de géographie fictive.
  const mistColor = new THREE.Color("#aebbb0");
  scene.background = mistColor;
  scene.fog = new THREE.FogExp2(mistColor, 0.006);

  const ambientLight = new THREE.HemisphereLight("#e3eadf", "#46564a", 1.55);
  scene.add(ambientLight);

  const sunLight = new THREE.DirectionalLight("#fff1d9", 2.0);
  sunLight.position.set(12, 18, 8);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.left = -180;
  sunLight.shadow.camera.right = 180;
  sunLight.shadow.camera.top = 180;
  sunLight.shadow.camera.bottom = -180;
  scene.add(sunLight);

  return { scene, ambientLight, sunLight };
}

export async function loadWorldModel(
  scene: THREE.Scene,
  modelUrl: string,
): Promise<THREE.Object3D> {
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(modelUrl);
  const model = gltf.scene;

  model.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      object.castShadow = true;
      object.receiveShadow = true;
    }
  });

  scene.add(model);
  return model;
}
