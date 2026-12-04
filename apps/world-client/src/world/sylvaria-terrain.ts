import * as THREE from "three";
import { createHeightfieldTerrain } from "./terrain";

const WORLD_SIZE = 160;
const TERRAIN_SEGMENTS = 220;

function hash(x: number, z: number, seed: number): number {
  const value = Math.sin(x * 127.1 + z * 311.7 + seed * 74.7) * 43758.5453123;
  return value - Math.floor(value);
}

function smooth(value: number): number {
  return value * value * (3 - 2 * value);
}

function valueNoise(x: number, z: number, seed: number): number {
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const tx = smooth(x - x0);
  const tz = smooth(z - z0);
  const a = hash(x0, z0, seed);
  const b = hash(x0 + 1, z0, seed);
  const c = hash(x0, z0 + 1, seed);
  const d = hash(x0 + 1, z0 + 1, seed);
  const top = THREE.MathUtils.lerp(a, b, tx);
  const bottom = THREE.MathUtils.lerp(c, d, tx);
  return THREE.MathUtils.lerp(top, bottom, tz) * 2 - 1;
}

function fbm(x: number, z: number, seed: number): number {
  let total = 0;
  let amplitude = 0.55;
  let frequency = 1;
  let normalizer = 0;

  for (let octave = 0; octave < 5; octave += 1) {
    total += valueNoise(x * frequency, z * frequency, seed + octave * 19) * amplitude;
    normalizer += amplitude;
    amplitude *= 0.5;
    frequency *= 2.03;
  }

  return total / normalizer;
}

/**
 * Relief de base de Sylvaria : ondulations naturelles et vallonnements doux.
 * Il s'agit d'une base de travail procédurale, pas d'une carte géographique
 * définitive. Aucun lieu nommé, cours d'eau, falaise ou camp n'est positionné ici.
 */
function sampleRelief(x: number, z: number): number {
  const warpX = fbm(x * 1.7 + 8, z * 1.7 - 3, 11) * 0.22;
  const warpZ = fbm(x * 1.7 - 5, z * 1.7 + 6, 29) * 0.22;
  const broad = fbm((x + warpX) * 2.15, (z + warpZ) * 2.15, 41);
  const rolling = fbm((x + warpX) * 5.2, (z + warpZ) * 5.2, 73);
  const fine = fbm(x * 13.5, z * 13.5, 101);
  return broad * 4.8 + rolling * 1.15 + fine * 0.22;
}

function createGroundTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");

  if (!context) {
    throw new Error("Impossible de créer la texture du sol de Sylvaria.");
  }

  const image = context.createImageData(size, size);
  const palette = [
    [67, 83, 57],
    [78, 91, 61],
    [91, 99, 67],
    [105, 99, 70],
    [58, 76, 54],
  ];

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const v = y / size;
      const large = fbm(u * 7, v * 7, 13);
      const medium = fbm(u * 29, v * 29, 37);
      const grain = hash(x, y, 59) * 2 - 1;
      const blend = THREE.MathUtils.clamp((large * 0.65 + medium * 0.27 + grain * 0.08 + 1) / 2, 0, 0.999);
      const paletteIndex = Math.floor(blend * palette.length);
      const nextIndex = Math.min(paletteIndex + 1, palette.length - 1);
      const amount = blend * palette.length - paletteIndex;
      const colorA = palette[paletteIndex];
      const colorB = palette[nextIndex];
      const offset = (y * size + x) * 4;

      for (let channel = 0; channel < 3; channel += 1) {
        const base = THREE.MathUtils.lerp(colorA[channel], colorB[channel], amount);
        image.data[offset + channel] = THREE.MathUtils.clamp(base + grain * 7, 0, 255);
      }
      image.data[offset + 3] = 255;
    }
  }

  context.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(5, 5);
  texture.anisotropy = 8;
  return texture;
}

function createCanopyGeometry(seed: number, conifer: boolean): THREE.BufferGeometry {
  const geometry = new THREE.SphereGeometry(1, 24, 18);
  const position = geometry.getAttribute("position");

  for (let index = 0; index < position.count; index += 1) {
    const x = position.getX(index);
    const y = position.getY(index);
    const z = position.getZ(index);
    const irregularity =
      1 +
      Math.sin(x * 8 + seed) * 0.035 +
      Math.cos(z * 11 - seed * 0.7) * 0.035 +
      Math.sin((x + z) * 14 + seed * 1.3) * 0.022;

    let taper = 1;
    if (conifer) {
      const vertical = (y + 1) * 0.5;
      taper = 1.02 - vertical * 0.72;
    }

    position.setXYZ(
      index,
      x * irregularity * taper,
      y * irregularity,
      z * irregularity * taper,
    );
  }

  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function createTree(
  seed: number,
  height: number,
  conifer: boolean,
  leafMaterial: THREE.MeshStandardMaterial,
  trunkMaterial: THREE.MeshStandardMaterial,
): THREE.Group {
  const tree = new THREE.Group();
  const trunkHeight = height * 0.62;
  const trunkGeometry = new THREE.CylinderGeometry(
    height * 0.024,
    height * 0.052,
    trunkHeight,
    10,
    5,
  );
  const trunkPosition = trunkGeometry.getAttribute("position");

  for (let index = 0; index < trunkPosition.count; index += 1) {
    const x = trunkPosition.getX(index);
    const y = trunkPosition.getY(index);
    const z = trunkPosition.getZ(index);
    const bend = Math.sin((y / trunkHeight + 0.5) * 2.1 + seed) * height * 0.012;
    trunkPosition.setXYZ(index, x + bend, y, z + Math.cos(seed) * bend * 0.35);
  }

  trunkGeometry.computeVertexNormals();
  trunkGeometry.computeBoundingBox();
  trunkGeometry.computeBoundingSphere();
  const trunk = new THREE.Mesh(trunkGeometry, trunkMaterial);
  trunk.position.y = trunkHeight * 0.5;
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  tree.add(trunk);

  const canopy = new THREE.Mesh(
    createCanopyGeometry(seed, conifer),
    leafMaterial,
  );
  canopy.scale.set(
    height * (conifer ? 0.39 : 0.48),
    height * (conifer ? 0.52 : 0.40),
    height * (conifer ? 0.39 : 0.48),
  );
  canopy.position.y = trunkHeight + height * 0.22;
  canopy.castShadow = true;
  canopy.receiveShadow = true;
  tree.add(canopy);

  if (!conifer) {
    const upperCanopy = new THREE.Mesh(
      createCanopyGeometry(seed + 17, false),
      leafMaterial,
    );
    upperCanopy.scale.set(height * 0.27, height * 0.25, height * 0.29);
    upperCanopy.position.set(height * 0.12, trunkHeight + height * 0.43, -height * 0.06);
    upperCanopy.castShadow = true;
    tree.add(upperCanopy);
  }

  return tree;
}

function createForest(seed: number): THREE.Group {
  const forest = new THREE.Group();
  forest.name = "Sylvaria_Organic_Forest";

  const leafMaterials = [
    new THREE.MeshStandardMaterial({ color: "#526d43", roughness: 0.96 }),
    new THREE.MeshStandardMaterial({ color: "#60794a", roughness: 0.96 }),
    new THREE.MeshStandardMaterial({ color: "#465f3d", roughness: 0.98 }),
    new THREE.MeshStandardMaterial({ color: "#718052", roughness: 0.96 }),
  ];
  const trunkMaterial = new THREE.MeshStandardMaterial({
    color: "#594638",
    roughness: 1,
  });

  const spacing = 8.5;
  let treeIndex = 0;

  for (let z = -WORLD_SIZE / 2 + 5; z < WORLD_SIZE / 2 - 5; z += spacing) {
    for (let x = -WORLD_SIZE / 2 + 5; x < WORLD_SIZE / 2 - 5; x += spacing) {
      const jitterX = (hash(treeIndex, seed, 3) - 0.5) * 10;
      const jitterZ = (hash(treeIndex, seed, 7) - 0.5) * 10;
      const worldX = x + jitterX;
      const worldZ = z + jitterZ;
      const normalizedX = worldX / WORLD_SIZE;
      const normalizedZ = worldZ / WORLD_SIZE;
      const groundY = sampleRelief(normalizedX, normalizedZ);
      const slopeX = sampleRelief(normalizedX + 0.006, normalizedZ) - groundY;
      const slopeZ = sampleRelief(normalizedX, normalizedZ + 0.006) - groundY;
      const slope = Math.hypot(slopeX, slopeZ);

      if (hash(treeIndex, seed, 13) > 0.70 || slope > 0.42) {
        treeIndex += 1;
        continue;
      }

      const conifer = hash(treeIndex, seed, 19) > 0.58;
      const height = 13 + hash(treeIndex, seed, 23) * 10;
      const materialIndex = Math.floor(hash(treeIndex, seed, 31) * leafMaterials.length);
      const tree = createTree(
        treeIndex + seed,
        height,
        conifer,
        leafMaterials[materialIndex],
        trunkMaterial,
      );
      tree.position.set(worldX, groundY - 0.15, worldZ);
      tree.rotation.y = hash(treeIndex, seed, 43) * Math.PI * 2;
      const scale = 0.82 + hash(treeIndex, seed, 47) * 0.46;
      tree.scale.setScalar(scale);
      forest.add(tree);
      treeIndex += 1;
    }
  }

  return forest;
}



function createFernGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];

  for (let leaf = 0; leaf < 9; leaf += 1) {
    const angle = (leaf / 9) * Math.PI * 2;
    const length = 0.58 + (leaf % 3) * 0.12;
    const rise = 0.24 + (leaf % 4) * 0.07;
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    const px = -dz * 0.075;
    const pz = dx * 0.075;
    const base = positions.length / 3;

    positions.push(
      0, 0.08, 0,
      dx * length * 0.55 + px, rise * 0.55, dz * length * 0.55 + pz,
      dx * length * 0.55 - px, rise * 0.55, dz * length * 0.55 - pz,
      dx * length, rise, dz * length,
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

function createIrregularRockGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.IcosahedronGeometry(1, 2);
  const position = geometry.getAttribute("position");

  for (let index = 0; index < position.count; index += 1) {
    const x = position.getX(index);
    const y = position.getY(index);
    const z = position.getZ(index);
    const variation = 1 + valueNoise(x * 3.8 + 4, z * 3.8 - 2, 83) * 0.17;
    const verticalSeed = Math.round((y + 1) * 1000);
    const verticalVariation = 0.86 + hash(
      Math.round((x + 1) * 1000),
      Math.round((z + 1) * 1000),
      verticalSeed,
    ) * 0.18;
    position.setXYZ(index, x * variation, y * variation * verticalVariation, z * variation);
  }

  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function createShrubGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.IcosahedronGeometry(1, 2);
  const position = geometry.getAttribute("position");

  for (let index = 0; index < position.count; index += 1) {
    const x = position.getX(index);
    const y = position.getY(index);
    const z = position.getZ(index);
    const irregularity = 1 + Math.sin(x * 8 + z * 5) * 0.075 + valueNoise(x * 5, z * 5, 97) * 0.08;
    position.setXYZ(index, x * irregularity, y * irregularity * 0.82, z * irregularity);
  }

  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function addNaturalInstances(
  parent: THREE.Group,
  geometry: THREE.BufferGeometry,
  material: THREE.MeshStandardMaterial,
  count: number,
  seed: number,
  minScale: number,
  maxScale: number,
  yOffset: number,
): void {
  const instances = new THREE.InstancedMesh(geometry, material, count);
  const dummy = new THREE.Object3D();
  let placed = 0;

  for (let index = 0; index < count * 2 && placed < count; index += 1) {
    const x = (hash(index, seed, 5) - 0.5) * (WORLD_SIZE - 8);
    const z = (hash(index, seed, 11) - 0.5) * (WORLD_SIZE - 8);
    const nx = x / WORLD_SIZE;
    const nz = z / WORLD_SIZE;
    const groundY = sampleRelief(nx, nz);
    const slopeX = sampleRelief(nx + 0.006, nz) - groundY;
    const slopeZ = sampleRelief(nx, nz + 0.006) - groundY;

    if (Math.hypot(slopeX, slopeZ) > 0.62) continue;

    const scale = minScale + hash(index, seed, 19) * (maxScale - minScale);
    dummy.position.set(x, groundY + yOffset * scale, z);
    dummy.rotation.set(
      (hash(index, seed, 23) - 0.5) * 0.45,
      hash(index, seed, 29) * Math.PI * 2,
      (hash(index, seed, 31) - 0.5) * 0.45,
    );
    dummy.scale.set(
      scale * (0.75 + hash(index, seed, 37) * 0.65),
      scale * (0.7 + hash(index, seed, 41) * 0.55),
      scale * (0.75 + hash(index, seed, 43) * 0.65),
    );
    dummy.updateMatrix();
    instances.setMatrixAt(placed, dummy.matrix);
    if (instances.instanceColor) {
      instances.setColorAt(placed, new THREE.Color().setHSL(
        0.25 + hash(index, seed, 47) * 0.08,
        0.16 + hash(index, seed, 53) * 0.18,
        0.28 + hash(index, seed, 59) * 0.2,
      ));
    }
    placed += 1;
  }

  instances.count = placed;
  instances.instanceMatrix.needsUpdate = true;
  if (instances.instanceColor) instances.instanceColor.needsUpdate = true;
  instances.castShadow = false;
  instances.receiveShadow = true;
  parent.add(instances);
}

function createFallenLogs(seed: number): THREE.Group {
  const group = new THREE.Group();
  group.name = "Sylvaria_Fallen_Timber";
  const wood = new THREE.MeshStandardMaterial({ color: "#594638", roughness: 1 });
  const moss = new THREE.MeshStandardMaterial({ color: "#526b43", roughness: 1 });
  const logGeometry = new THREE.CylinderGeometry(0.28, 0.38, 1, 9, 3);
  const mossGeometry = new THREE.SphereGeometry(1, 8, 6);

  for (let index = 0; index < 28; index += 1) {
    const x = (hash(index, seed, 3) - 0.5) * (WORLD_SIZE - 14);
    const z = (hash(index, seed, 7) - 0.5) * (WORLD_SIZE - 14);
    const nx = x / WORLD_SIZE;
    const nz = z / WORLD_SIZE;
    const groundY = sampleRelief(nx, nz);
    const length = 2.8 + hash(index, seed, 13) * 4.5;
    const log = new THREE.Mesh(logGeometry, wood);
    log.scale.set(1, length, 1);
    log.rotation.set(
      (hash(index, seed, 17) - 0.5) * 0.16,
      hash(index, seed, 19) * Math.PI * 2,
      Math.PI / 2 + (hash(index, seed, 23) - 0.5) * 0.18,
    );
    log.position.set(x, groundY + 0.28, z);
    log.castShadow = true;
    log.receiveShadow = true;
    group.add(log);

    if (index % 2 === 0) {
      const mossPatch = new THREE.Mesh(mossGeometry, moss);
      mossPatch.scale.set(length * 0.22, 0.12, 0.34);
      mossPatch.position.set(x + 0.3, groundY + 0.54, z - 0.2);
      mossPatch.rotation.y = log.rotation.y;
      group.add(mossPatch);
    }
  }

  return group;
}

function createForestFloor(seed: number): THREE.Group {
  const floor = new THREE.Group();
  floor.name = "Sylvaria_Forest_Floor";

  const rockMaterial = new THREE.MeshStandardMaterial({ color: "#77766a", roughness: 1 });
  const shrubMaterial = new THREE.MeshStandardMaterial({ color: "#526d43", roughness: 1 });
  const fernMaterial = new THREE.MeshStandardMaterial({
    color: "#587d48",
    side: THREE.DoubleSide,
    roughness: 0.94,
  });
  const mushroomStem = new THREE.MeshStandardMaterial({ color: "#c5b99d", roughness: 1 });
  const mushroomCap = new THREE.MeshStandardMaterial({ color: "#80664e", roughness: 0.95 });

  addNaturalInstances(floor, createIrregularRockGeometry(), rockMaterial, 190, seed + 1, 0.25, 1.15, 0.2);
  addNaturalInstances(floor, createShrubGeometry(), shrubMaterial, 230, seed + 2, 0.45, 1.25, 0.62);
  addNaturalInstances(floor, createFernGeometry(), fernMaterial, 260, seed + 3, 0.8, 1.7, 0.02);

  const stemGeometry = new THREE.CylinderGeometry(0.035, 0.055, 0.28, 7);
  const capGeometry = new THREE.SphereGeometry(1, 10, 7);
  const stems = new THREE.InstancedMesh(stemGeometry, mushroomStem, 70);
  const caps = new THREE.InstancedMesh(capGeometry, mushroomCap, 70);
  const dummy = new THREE.Object3D();
  let mushroomCount = 0;

  for (let index = 0; index < 140 && mushroomCount < 70; index += 1) {
    const x = (hash(index, seed + 9, 3) - 0.5) * (WORLD_SIZE - 10);
    const z = (hash(index, seed + 9, 7) - 0.5) * (WORLD_SIZE - 10);
    const groundY = sampleRelief(x / WORLD_SIZE, z / WORLD_SIZE);
    const scale = 0.55 + hash(index, seed + 9, 13) * 0.9;

    dummy.position.set(x, groundY + 0.14 * scale, z);
    dummy.rotation.y = hash(index, seed + 9, 17) * Math.PI * 2;
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    stems.setMatrixAt(mushroomCount, dummy.matrix);

    dummy.position.y = groundY + 0.31 * scale;
    dummy.scale.set(0.16 * scale, 0.095 * scale, 0.16 * scale);
    dummy.updateMatrix();
    caps.setMatrixAt(mushroomCount, dummy.matrix);
    mushroomCount += 1;
  }

  stems.count = mushroomCount;
  caps.count = mushroomCount;
  stems.instanceMatrix.needsUpdate = true;
  caps.instanceMatrix.needsUpdate = true;
  floor.add(stems, caps);
  floor.add(createFallenLogs(seed + 11));
  return floor;
}

export function createSylvariaTerrain(): THREE.Group {
  const group = new THREE.Group();
  group.name = "Sylvaria_Environment_Base";

  const sampleCount = (TERRAIN_SEGMENTS + 1) ** 2;
  const heights = new Float32Array(sampleCount);

  for (let z = 0; z <= TERRAIN_SEGMENTS; z += 1) {
    for (let x = 0; x <= TERRAIN_SEGMENTS; x += 1) {
      const normalizedX = x / TERRAIN_SEGMENTS - 0.5;
      const normalizedZ = z / TERRAIN_SEGMENTS - 0.5;
      heights[z * (TERRAIN_SEGMENTS + 1) + x] = sampleRelief(normalizedX, normalizedZ);
    }
  }

  const groundTexture = createGroundTexture();
  const groundMaterial = new THREE.MeshStandardMaterial({
    map: groundTexture,
    bumpMap: groundTexture,
    bumpScale: 0.12,
    roughness: 0.98,
    metalness: 0,
  });

  const terrain = createHeightfieldTerrain(
    {
      width: WORLD_SIZE,
      depth: WORLD_SIZE,
      segmentsX: TERRAIN_SEGMENTS,
      segmentsZ: TERRAIN_SEGMENTS,
      heights,
    },
    groundMaterial,
  );
  terrain.name = "Sylvaria_Natural_Rolling_Terrain";
  group.add(terrain);
  group.add(createForest(307));
  group.add(createForestFloor(619));

  return group;
}
