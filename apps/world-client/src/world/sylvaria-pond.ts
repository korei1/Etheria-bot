import * as THREE from "three";
import { enableSylvariaGustWind } from "./sylvaria-wind";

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
    Math.sin(angle * 3 + seed * 0.73) * 0.052 +
    Math.sin(angle * 7 - seed * 0.41) * 0.027 +
    Math.cos(angle * 11 + seed * 0.19) * 0.014
  );
}


function createWaterNormalTexture(): THREE.DataTexture {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      const nx = Math.sin(u * 3 + Math.sin(v * 2) * 0.8) * 0.22 +
        Math.sin(v * 5 + u * 0.7) * 0.09;
      const ny = Math.cos(v * 4 + Math.sin(u * 2) * 0.7) * 0.2 +
        Math.cos(u * 6 - v * 0.5) * 0.08;
      const normal = new THREE.Vector3(nx, ny, 1).normalize();
      const offset = (y * size + x) * 4;
      data[offset] = Math.round((normal.x * 0.5 + 0.5) * 255);
      data[offset + 1] = Math.round((normal.y * 0.5 + 0.5) * 255);
      data[offset + 2] = Math.round((normal.z * 0.5 + 0.5) * 255);
      data[offset + 3] = 255;
    }
  }

  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(3, 3);
  texture.needsUpdate = true;
  return texture;
}

function createWaterGeometry(
  radiusX: number,
  radiusZ: number,
  seed: number,
): THREE.BufferGeometry {
  const segments = 160;
  const rings = 20;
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
        indices.push(0, current + 1, current);
      } else if (segment < segments) {
        const current = 1 + (ring - 1) * (segments + 1) + segment;
        const previous = current - (segments + 1);
        indices.push(previous, previous + 1, current, current, previous + 1, current + 1);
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
  // Feuille de nénuphar avec échancrure, nervure centrale et un léger galbe.
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(0.13, 0.12);
  shape.bezierCurveTo(0.28, 0.34, 0.55, 0.31, 0.57, 0.02);
  shape.bezierCurveTo(0.6, -0.29, 0.31, -0.48, 0.02, -0.43);
  shape.bezierCurveTo(-0.3, -0.49, -0.59, -0.22, -0.52, 0.08);
  shape.bezierCurveTo(-0.47, 0.35, -0.19, 0.38, 0, 0.19);
  shape.lineTo(0, 0);

  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.04,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: 0.012,
    bevelThickness: 0.018,
    curveSegments: 20,
  });
  geometry.rotateX(-Math.PI / 2);
  const position = geometry.getAttribute("position");
  for (let index = 0; index < position.count; index += 1) {
    const x = position.getX(index);
    const z = position.getZ(index);
    const radial = Math.min(1, Math.hypot(x, z) / 0.62);
    const cup = (1 - radial * radial) * 0.018;
    position.setY(index, position.getY(index) + cup);
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function createReedLeafGeometry(): THREE.BufferGeometry {
  // Rubans foliaires courbés et effilés : plusieurs feuilles par touffe,
  // avec une largeur et une inclinaison légèrement différentes.
  const positions: number[] = [];
  const indices: number[] = [];
  const leaves = 7;
  const steps = 9;
  const across = 2;

  for (let leaf = 0; leaf < leaves; leaf += 1) {
    const angle = (leaf / leaves) * Math.PI * 2;
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    const sideX = -dz;
    const sideZ = dx;
    const height = 0.68 + (leaf % 4) * 0.15;
    const bend = 0.10 + (leaf % 3) * 0.065;
    const width = 0.026 + (leaf % 3) * 0.008;
    const base = positions.length / 3;

    for (let step = 0; step <= steps; step += 1) {
      const t = step / steps;
      const profile = Math.pow(Math.sin(Math.PI * (0.08 + t * 0.92)), 0.72);
      const centerX = dx * (0.025 + bend * t * t);
      const centerZ = dz * (0.025 + bend * t * t);
      const centerY = 0.025 + height * t;
      for (let acrossIndex = 0; acrossIndex <= across; acrossIndex += 1) {
        const lateral = acrossIndex - 1;
        const ridge = (1 - Math.abs(lateral)) * 0.012;
        positions.push(
          centerX + sideX * lateral * width * profile,
          centerY + ridge,
          centerZ + sideZ * lateral * width * profile,
        );
      }
    }

    for (let step = 0; step < steps; step += 1) {
      for (let acrossIndex = 0; acrossIndex < across; acrossIndex += 1) {
        const a = base + step * (across + 1) + acrossIndex;
        const b = a + across + 1;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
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
  enableSylvariaGustWind(reedMaterial, 0.36);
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
  const veinGeometry = new THREE.CylinderGeometry(0.0025, 0.005, 0.36, 5);
  const veins = new THREE.InstancedMesh(veinGeometry, veinMaterial, 54);
  const dummy = new THREE.Object3D();
  for (let index = 0; index < 18; index += 1) {
    const angle = index * 2.399 + seed * 0.13;
    // Keep every pad comfortably inside the actual water mesh (radius 0.68),
    // with enough clearance for the full leaf shape instead of only its centre.
    const radial = 0.14 + pondHash(index, seed, 11) * 0.38;
    const x = Math.cos(angle) * radiusX * radial;
    const z = Math.sin(angle) * radiusZ * radial;
    const scale = 0.48 + pondHash(index, seed, 17) * 0.43;
    dummy.position.set(x, waterLevel + 0.075 + pondHash(index, seed, 19) * 0.012, z);
    dummy.rotation.set(0, angle + pondHash(index, seed, 23), 0);
    dummy.scale.set(scale * 0.9, scale, scale);
    dummy.updateMatrix();
    pads.setMatrixAt(index, dummy.matrix);

    for (let vein = 0; vein < 3; vein += 1) {
      dummy.position.set(x, waterLevel + 0.092, z);
      dummy.rotation.set(Math.PI / 2, angle + vein * Math.PI / 3, 0);
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();
      veins.setMatrixAt(index * 3 + vein, dummy.matrix);
    }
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
  const shorelineReedCount = 42;
  const shallowWaterReedCount = 14;
  const totalReedCount = shorelineReedCount + shallowWaterReedCount;
  const reedClusters = new THREE.InstancedMesh(reedGeometry, reedMaterial, totalReedCount);
  const reedStemGeometry = new THREE.CylinderGeometry(0.006, 0.014, 0.82, 8, 4);
  const reedStems = new THREE.InstancedMesh(reedStemGeometry, reedMaterial, totalReedCount * 2);
  for (let index = 0; index < totalReedCount; index += 1) {
    const inShallowWater = index >= shorelineReedCount;
    const localIndex = inShallowWater ? index - shorelineReedCount : index;
    const localCount = inShallowWater ? shallowWaterReedCount : shorelineReedCount;
    const angle = (localIndex / localCount) * Math.PI * 2 + pondHash(index, seed, 29) * (inShallowWater ? 0.42 : 0.28);
    // Most clumps follow the irregular bank; a smaller number sit just inside
    // the waterline, rooted in the sloping shallows rather than floating.
    const radial = inShallowWater
      ? 0.49 + pondHash(index, seed, 31) * 0.10
      : 0.94 + pondHash(index, seed, 31) * 0.12;
    const x = Math.cos(angle) * radiusX * radial;
    const z = Math.sin(angle) * radiusZ * radial;
    const clusterScale = 0.82 + pondHash(index, seed, 41) * 0.58;
    const bankY = (sampleGroundHeight?.(originX + x, originZ + z) ?? bankHeight) - bankHeight;
    // Inner clumps are rooted well inside the water footprint. Their stems
    // rise from the submerged basin floor and their leaves clearly emerge
    // above the water surface.
    const leafHeightScale = inShallowWater ? 1.9 + pondHash(index, seed, 43) * 0.32 : 1;
    const stemHeight = inShallowWater
      ? 2.15 + pondHash(index, seed, 37) * 0.45
      : 0.82 + pondHash(index, seed, 37) * 0.5;

    dummy.position.set(x, bankY + 0.025, z);
    dummy.rotation.set(0, angle, 0);
    dummy.scale.set(clusterScale, clusterScale * leafHeightScale, clusterScale);
    dummy.updateMatrix();
    reedClusters.setMatrixAt(index, dummy.matrix);

    for (let stem = 0; stem < 2; stem += 1) {
      const stemAngle = angle + stem * Math.PI + pondHash(index, seed, 59 + stem) * 0.5;
      const stemOffset = 0.045 + stem * 0.035;
      const stemX = x + Math.cos(stemAngle) * stemOffset;
      const stemZ = z + Math.sin(stemAngle) * stemOffset;
      const individualStemHeight = stemHeight * (0.82 + stem * 0.16);
      dummy.position.set(stemX, bankY + individualStemHeight * 0.5, stemZ);
      dummy.rotation.set(
        Math.cos(stemAngle) * 0.075,
        stemAngle,
        -Math.sin(stemAngle) * 0.075,
      );
      dummy.scale.set(1, individualStemHeight / 0.82, 1);
      dummy.updateMatrix();
      reedStems.setMatrixAt(index * 2 + stem, dummy.matrix);
    }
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

  const waterNormalMap = createWaterNormalTexture();
  const waterMaterial = new THREE.MeshPhysicalMaterial({
    color: "#587364",
    roughness: 0.24,
    metalness: 0,
    clearcoat: 0.42,
    clearcoatRoughness: 0.2,
    transmission: 0.035,
    thickness: 0.22,
    ior: 1.333,
    attenuationColor: new THREE.Color("#526b5b"),
    attenuationDistance: 2.8,
    envMapIntensity: 0.55,
    normalMap: waterNormalMap,
    normalScale: new THREE.Vector2(0.095, 0.095),
    side: THREE.DoubleSide,
    shadowSide: THREE.DoubleSide,
  });
  waterMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uPondTime = { value: 0 };
    shader.vertexShader = shader.vertexShader.replace(
      "#include <common>",
      "#include <common>\nuniform float uPondTime;",
    );
    shader.vertexShader = shader.vertexShader.replace(
      "#include <begin_vertex>",
      `vec3 transformed = vec3(position);
       float pondWaveA = sin(position.x * 0.34 + position.z * 0.19 + uPondTime * 0.62) * 0.012;
       float pondWaveB = cos(position.z * 0.41 - position.x * 0.13 - uPondTime * 0.48) * 0.008;
       float pondWaveC = sin((position.x - position.z) * 0.72 + uPondTime * 0.37) * 0.004;
       transformed.y += pondWaveA + pondWaveB + pondWaveC;`,
    );
    waterMaterial.userData.pondShader = shader;
  };
  waterMaterial.customProgramCacheKey = () => "sylvaria-pond-waves-v3";
  const water = new THREE.Mesh(
    createWaterGeometry(radiusX * 0.68, radiusZ * 0.68, seed),
    waterMaterial,
  );
  water.name = "Sylvaria_Pond_Water";
  water.position.y = -depth * 0.34;
  water.receiveShadow = true;
  water.castShadow = false;
  water.userData.normalMap = waterNormalMap;
  water.userData.waterMaterial = waterMaterial;

  // The terrain heightfield itself forms the basin. Only water and aquatic
  // vegetation are added here, avoiding a separate floating shore or bottom.
  pond.add(water, createAquaticPlants(radiusX, radiusZ, depth, seed, bankHeight, sampleGroundHeight, x, z));
  return pond;
}
