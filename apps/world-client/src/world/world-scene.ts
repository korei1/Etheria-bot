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
  const mistColor = new THREE.Color("#cbd4c6");
  scene.background = mistColor;
  scene.fog = new THREE.FogExp2(mistColor, 0.00175);

  // Une lumière hémisphérique adoucit les zones à l'ombre, mais ne crée
  // aucune ombre concurrente. La lumière directionnelle ci-dessous est
  // l'unique source qui définit la direction de toutes les ombres portées.
  const ambientLight = new THREE.HemisphereLight("#f0f5e9", "#66745a", 1.28);
  scene.add(ambientLight);

  const sunLight = new THREE.DirectionalLight("#fff2d8", 2.25);
  sunLight.position.set(-92, 138, 76);
  sunLight.target.position.set(0, 0, 0);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.left = -230;
  sunLight.shadow.camera.right = 230;
  sunLight.shadow.camera.top = 230;
  sunLight.shadow.camera.bottom = -230;
  sunLight.shadow.camera.near = 1;
  sunLight.shadow.camera.far = 480;
  sunLight.shadow.bias = -0.00004;
  sunLight.shadow.normalBias = 0.014;
  sunLight.shadow.radius = 1;
  sunLight.shadow.camera.updateProjectionMatrix();
  sunLight.shadow.autoUpdate = true;
  scene.add(sunLight, sunLight.target);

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
