import * as THREE from "three";

export interface SylvariaPondOptions {
  /** World-space position. The location is intentionally supplied by the caller. */
  x: number;
  z: number;
  /** Height of the surrounding bank before the basin is carved into terrain. */
  bankHeight: number;
  radiusX: number;
  radiusZ: number;
  /** Water depth below the bank edge. */
  depth?: number;
  /** Samples the carved terrain so marginal plants sit directly on the basin banks. */
  sampleGroundHeight?: (worldX: number, worldZ: number) => number;
  /** Optional irregularity seed for a repeatable shoreline. */
  seed?: number;
}

function pondHash(x: number, z: number, seed: number): number {
  const value = Math.sin(x * 127.1 + z * 311.7 + seed * 74.7) * 43758.5453123;
  return value - Math.floor(value);
}

function pondNoise(angle: number, seed: number): number {
  return (
    Math.sin(angle * 3 + seed * 0.73) * 0.035 +
    Math.sin(angle * 7 - seed * 0.41) * 0.018 +
    Math.cos(angle * 11 + seed * 0.19) * 0.009
  );
}

function createWaterGeometry(
  radiusX: number,
  radiusZ: number,
  seed: number,
): THREE.BufferGeometry {
  const segments = 96;
  const rings = 8;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  positions.push(0, 0, 0);
  uvs.push(0.5, 0.5);

  for (let ring = 1; ring <= rings; ring += 1) {
    const radius = ring / rings;
    for (let segment = 0; segment <= segments; segment += 1) {
      const angle = (segment / segments) * Math.PI * 2;
      const edgeNoise = 1 + pondNoise(angle, seed) * radius * radius;
      const x = Math.cos(angle) * radiusX * radius * edgeNoise;
      const z = Math.sin(angle) * radiusZ * radius * edgeNoise;
      positions.push(x, 0, z);
      uvs.push(0.5 + x / (radiusX * 2), 0.5 + z / (radiusZ * 2));

      if (ring === 1) {
        const current = 1 + segment;
        indices.push(0, current, current + 1);
      } else if (segment < segments) {
        const current = 1 + (ring - 1) * (segments + 1) + segment;
        const previous = current - (segments + 1);
        indices.push(previous, current, previous + 1, current, current + 1, previous + 1);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function createLilyPadGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.16);
  shape.bezierCurveTo(-0.12, 0.31, -0.39, 0.34, -0.47, 0.12);
  shape.bezierCurveTo(-0.57, -0.16, -0.31, -0.39, 0, -0.34);
  shape.bezierCurveTo(0.31, -0.39, 0.57, -0.16, 0.47, 0.12);
  shape.bezierCurveTo(0.39, 0.34, 0.12, 0.31, 0, 0.16);
  const geometry = new THREE.ShapeGeometry(shape, 18);
  geometry.rotateX(-Math.PI / 2);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function createReedLeafGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  const leaves = 5;
  for (let leaf = 0; leaf < leaves; leaf += 1) {
    const angle = (leaf / leaves) * Math.PI * 2;
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    const sideX = -dz;
    const sideZ = dx;
    const height = 0.62 + (leaf % 3) * 0.16;
    const bend = 0.12 + (leaf % 2) * 0.09;
    const base = positions.length / 3;
    positions.push(
      0, 0.02, 0,
      dx * bend * 0.35 + sideX * 0.035, height * 0.48, dz * bend * 0.35 + sideZ * 0.035,
      dx * bend * 0.35 - sideX * 0.035, height * 0.48, dz * bend * 0.35 - sideZ * 0.035,
      dx * bend, height, dz * bend,
    );
    indices.push(base, base + 1, base + 3, base, base + 3, base + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function createSubmergedPlantGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  for (let leaf = 0; leaf < 7; leaf += 1) {
    const angle = (leaf / 7) * Math.PI * 2;
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    const sideX = -dz;
    const sideZ = dx;
    const length = 0.34 + (leaf % 3) * 0.12;
    const width = 0.025 + (leaf % 2) * 0.008;
    const base = positions.length / 3;
    positions.push(
      0, 0, 0,
      dx * length * 0.45 + sideX * width, length * 0.5, dz * length * 0.45 + sideZ * width,
      dx * length * 0.45 - sideX * width, length * 0.5, dz * length * 0.45 - sideZ * width,
      dx * length, length, dz * length,
    );
    indices.push(base, base + 1, base + 3, base, base + 3, base + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function createAquaticPlants(
  radiusX: number,
  radiusZ: number,
  depth: number,
  seed: number,
  bankHeight: number,
  sampleGroundHeight?: (worldX: number, worldZ: number) => number,
  originX = 0,
  originZ = 0,
): THREE.Group {
  const plants = new THREE.Group();
  plants.name = "Sylvaria_Aquatic_Plants";
  const waterLevel = -depth * 0.34;
  const padMaterial = new THREE.MeshStandardMaterial({
    color: "#668b58",
    roughness: 0.88,
    side: THREE.DoubleSide,
  });
  const veinMaterial = new THREE.MeshStandardMaterial({ color: "#9bb47a", roughness: 1 });
  const reedMaterial = new THREE.MeshStandardMaterial({ color: "#748451", roughness: 0.96, side: THREE.DoubleSide });
  const submergedMaterial = new THREE.MeshStandardMaterial({
    color: "#466d55",
    roughness: 0.9,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  });

  // Floating pads are sparse and grouped loosely, leaving most of the water visible.
  const padGeometry = createLilyPadGeometry();
  const pads = new THREE.InstancedMesh(padGeometry, padMaterial, 18);
  const veinGeometry = new THREE.CylinderGeometry(0.003, 0.006, 0.34, 5);
  const veins = new THREE.InstancedMesh(veinGeometry, veinMaterial, 18);
  const dummy = new THREE.Object3D();
  for (let index = 0; index < 18; index += 1) {
    const angle = index * 2.399 + seed * 0.13;
    const radial = 0.18 + pondHash(index, seed, 11) * 0.48;
    const x = Math.cos(angle) * radiusX * radial;
    const z = Math.sin(angle) * radiusZ * radial;
    const scale = 0.48 + pondHash(index, seed, 17) * 0.43;
    dummy.position.set(x, waterLevel + 0.025 + pondHash(index, seed, 19) * 0.012, z);
    dummy.rotation.set(0, angle + pondHash(index, seed, 23), 0);
    dummy.scale.set(scale * 0.9, scale, scale);
    dummy.updateMatrix();
    pads.setMatrixAt(index, dummy.matrix);

    dummy.position.set(x, waterLevel + 0.033, z);
    dummy.rotation.set(Math.PI / 2, angle + Math.PI * 0.5, 0);
    dummy.scale.set(scale, scale, scale);
    dummy.updateMatrix();
    veins.setMatrixAt(index, dummy.matrix);
  }
  pads.instanceMatrix.needsUpdate = true;
  veins.instanceMatrix.needsUpdate = true;
  pads.castShadow = true;
  pads.receiveShadow = true;
  veins.castShadow = true;
  veins.receiveShadow = true;
  plants.add(pads, veins);

  // Reeds and rushes grow around the shallow margin, not in the pond centre.
  const reedGeometry = createReedLeafGeometry();
  const reedClusters = new THREE.InstancedMesh(reedGeometry, reedMaterial, 34);
  const reedStems = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.012, 0.021, 0.68, 6),
    reedMaterial,
    34,
  );
  for (let index = 0; index < 34; index += 1) {
    const angle = (index / 34) * Math.PI * 2 + pondHash(index, seed, 29) * 0.28;
    const radial = 0.94 + pondHash(index, seed, 31) * 0.12;
    const x = Math.cos(angle) * radiusX * radial;
    const z = Math.sin(angle) * radiusZ * radial;
    const height = 0.72 + pondHash(index, seed, 37) * 0.42;
    const clusterScale = 0.72 + pondHash(index, seed, 41) * 0.55;

    const bankY = (sampleGroundHeight?.(originX + x, originZ + z) ?? bankHeight) - bankHeight;
    dummy.position.set(x, bankY + 0.025, z);
    dummy.rotation.set(0, angle, 0);
    dummy.scale.setScalar(clusterScale);
    dummy.updateMatrix();
    reedClusters.setMatrixAt(index, dummy.matrix);

    dummy.position.set(x, bankY + height * 0.5, z);
    dummy.rotation.set(0, angle, 0);
    dummy.scale.set(1, height / 0.68, 1);
    dummy.updateMatrix();
    reedStems.setMatrixAt(index, dummy.matrix);
  }
  reedClusters.instanceMatrix.needsUpdate = true;
  reedStems.instanceMatrix.needsUpdate = true;
  reedClusters.castShadow = true;
  reedStems.castShadow = true;
  reedClusters.receiveShadow = true;
  reedStems.receiveShadow = true;
  plants.add(reedClusters, reedStems);

  // Fine submerged leaves rise from the bed and remain below the water surface.
  const submergedGeometry = createSubmergedPlantGeometry();
  const submerged = new THREE.InstancedMesh(submergedGeometry, submergedMaterial, 22);
  for (let index = 0; index < 22; index += 1) {
    const angle = index * 2.399 + seed * 0.37;
    const radial = 0.22 + pondHash(index, seed, 43) * 0.62;
    const x = Math.cos(angle) * radiusX * radial;
    const z = Math.sin(angle) * radiusZ * radial;
    const height = Math.min(0.8, depth * 0.42);
    dummy.position.set(x, -depth + 0.08, z);
    dummy.rotation.set(0, angle, 0);
    dummy.scale.set(0.75 + pondHash(index, seed, 47) * 0.55, height, 0.75 + pondHash(index, seed, 53) * 0.55);
    dummy.updateMatrix();
    submerged.setMatrixAt(index, dummy.matrix);
  }
  submerged.instanceMatrix.needsUpdate = true;
  submerged.castShadow = false;
  submerged.receiveShadow = true;
  submerged.renderOrder = 1;
  plants.add(submerged);
  return plants;
}

/**
 * Adds the water surface and aquatic plants to a basin already carved into
 * the terrain heightfield. No separate bottom or shoreline mesh is created.
 */
export function createSylvariaPond(options: SylvariaPondOptions): THREE.Group {
  const {
    x,
    z,
    bankHeight,
    radiusX,
    radiusZ,
    depth = 1.35,
    sampleGroundHeight,
    seed = 23,
  } = options;

  if (radiusX <= 0 || radiusZ <= 0 || depth <= 0) {
    throw new Error("Les dimensions et la profondeur de l'étang doivent être positives.");
  }

  const pond = new THREE.Group();
  pond.name = "Sylvaria_Pond";
  pond.position.set(x, bankHeight, z);
  pond.userData.waterLevel = -depth * 0.34;
  pond.userData.basinDepth = depth;

  const waterMaterial = new THREE.MeshPhysicalMaterial({
    color: "#668f8d",
    roughness: 0.13,
    metalness: 0.02,
    clearcoat: 0.95,
    clearcoatRoughness: 0.08,
    transparent: true,
    opacity: 0.94,
    depthWrite: true,
    side: THREE.DoubleSide,
  });
  const waterUniforms = { time: { value: 0 } };
  waterMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uEtheriaTime = waterUniforms.time;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform float uEtheriaTime;\nvarying vec3 vEtheriaWaterPosition;",
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
          float etheriaWaveA = sin(position.x * 0.43 + position.z * 0.21 + uEtheriaTime * 0.72);
          float etheriaWaveB = sin(position.z * 0.66 - position.x * 0.17 + uEtheriaTime * 0.51);
          float etheriaWaveC = sin((position.x + position.z) * 0.92 + uEtheriaTime * 0.34);
          transformed.y += etheriaWaveA * 0.026 + etheriaWaveB * 0.014 + etheriaWaveC * 0.006;
          vec4 etheriaWaterWorld = modelMatrix * vec4(transformed, 1.0);
          vEtheriaWaterPosition = etheriaWaterWorld.xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform float uEtheriaTime;\nvarying vec3 vEtheriaWaterPosition;",
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
          float etheriaRippleA = sin(vEtheriaWaterPosition.x * 1.8 + vEtheriaWaterPosition.z * 1.25 + uEtheriaTime * 0.72);
          float etheriaRippleB = sin(vEtheriaWaterPosition.z * 2.7 - vEtheriaWaterPosition.x * 0.85 - uEtheriaTime * 0.46);
          float etheriaRipple = (etheriaRippleA * 0.5 + etheriaRippleB * 0.5);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.53, 0.51), 0.12 + etheriaRipple * 0.055);
          diffuseColor.rgb += vec3(0.035, 0.052, 0.047) * max(0.0, etheriaRipple) * 0.18;`,
      );
  };
  waterMaterial.customProgramCacheKey = () => "etheria-sylvaria-ripple-water-v1";

  const water = new THREE.Mesh(
    createWaterGeometry(radiusX * 0.72, radiusZ * 0.72, seed),
    waterMaterial,
  );
  water.position.y = -depth * 0.34;
  water.renderOrder = 2;
  water.receiveShadow = true;
  water.castShadow = false;
  water.onBeforeRender = () => {
    waterUniforms.time.value = performance.now() * 0.001;
  };

  // The terrain heightfield itself forms the basin. Only water and aquatic
  // vegetation are added here, avoiding a separate floating shore or bottom.
  pond.add(water, createAquaticPlants(radiusX, radiusZ, depth, seed, bankHeight, sampleGroundHeight, x, z));
  return pond;
}
