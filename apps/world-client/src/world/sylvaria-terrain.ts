import * as THREE from "three";
import { createHeightfieldTerrain } from "./terrain";
import { createSylvariaPond } from "./sylvaria-pond";
import { enableSylvariaGustWind, registerSylvariaTreeWind } from "./sylvaria-wind";

const WORLD_SIZE = 720;
const VALLEY_FLOOR_SIZE = 400;
const TERRAIN_SEGMENTS = 720;

const POND_LAYOUT = { x: 0, z: 0, radiusX: 17, radiusZ: 13, depth: 2.8 };
const MEADOW_LAYOUT = { x: -108, z: 58, radiusX: 52, radiusZ: 37 };
const CLEARING_LAYOUT = { x: 104, z: -72, radiusX: 39, radiusZ: 30 };

function hash(x: number, z: number, seed: number): number {
  // Integer mixing avoids millions of expensive sine calls during world generation.
  let value =
    Math.imul(x | 0, 0x1e35a7bd) ^
    Math.imul(z | 0, 0x94d049bb) ^
    Math.imul(seed | 0, 0x369dea0f);
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
  value ^= value >>> 16;
  return (value >>> 0) / 4294967295;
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

  for (let octave = 0; octave < 3; octave += 1) {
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
function sampleBaseRelief(x: number, z: number): number {
  // Large-scale warping breaks up regular noise patterns and creates
  // connected hill systems rather than a uniformly undulating plane.
  const warpX = fbm(x * 1.25 + 8, z * 1.25 - 3, 11) * 0.34;
  const warpZ = fbm(x * 1.25 - 5, z * 1.25 + 6, 29) * 0.34;
  const wx = x + warpX;
  const wz = z + warpZ;

  // Une forme régionale lente donne de vraies masses de terrain,
  // tandis que les fréquences suivantes sculptent les collines et leurs épaules.
  const regional = fbm(wx * 0.78 - 4, wz * 0.78 + 7, 37);
  const broad = fbm(wx * 1.55, wz * 1.55, 41);
  const hillMass = fbm(wx * 3.15, wz * 3.15, 61);
  const shoulder = fbm(wx * 5.6, wz * 5.6, 73);
  const ridgeNoise = fbm(wx * 2.45 + 17, wz * 2.45 - 9, 89);
  const fine = fbm(x * 14, z * 14, 101);

  // Ridged noise creates long irregular crests and sloping shoulders.
  const ridges = 1 - Math.abs(ridgeNoise);
  // Broad low areas add shallow basins without placing named rivers or lakes.
  const basinNoise = fbm(wx * 1.8 - 13, wz * 1.8 + 5, 113);
  const basins = Math.pow(Math.max(0, 1 - Math.abs(basinNoise)), 2);

  return (
    regional * 7.5 +
    broad * 14.5 +
    hillMass * 7.8 +
    shoulder * 2.6 +
    (ridges - 0.5) * 6.8 -
    basins * 2.2 +
    fine * 0.6
  );
}

function ellipseInfluence(
  worldX: number,
  worldZ: number,
  centerX: number,
  centerZ: number,
  radiusX: number,
  radiusZ: number,
): number {
  const distance = Math.sqrt(
    ((worldX - centerX) / radiusX) ** 2 +
    ((worldZ - centerZ) / radiusZ) ** 2,
  );
  return 1 - THREE.MathUtils.smoothstep(distance, 0.82, 1.18);
}

function getOpenHabitatInfluence(worldX: number, worldZ: number): number {
  return Math.max(
    ellipseInfluence(worldX, worldZ, MEADOW_LAYOUT.x, MEADOW_LAYOUT.z, MEADOW_LAYOUT.radiusX, MEADOW_LAYOUT.radiusZ),
    ellipseInfluence(worldX, worldZ, CLEARING_LAYOUT.x, CLEARING_LAYOUT.z, CLEARING_LAYOUT.radiusX, CLEARING_LAYOUT.radiusZ),
    ellipseInfluence(worldX, worldZ, POND_LAYOUT.x, POND_LAYOUT.z, POND_LAYOUT.radiusX * 1.62, POND_LAYOUT.radiusZ * 1.72),
  );
}

function sampleRelief(x: number, z: number): number {
  const worldX = x * WORLD_SIZE;
  const worldZ = z * WORLD_SIZE;
  // Keep the already-built 400 x 400 valley floor at its original world scale.
  let height = sampleBaseRelief(worldX / VALLEY_FLOOR_SIZE, worldZ / VALLEY_FLOOR_SIZE);

  // The first relief remains a ring of modest foothills around the valley.
  const edgeDistance = Math.max(Math.abs(worldX), Math.abs(worldZ));
  const foothillRise = THREE.MathUtils.smoothstep(edgeDistance, 178, 252);
  const foothillNoise = fbm(worldX * 0.013 + 21, worldZ * 0.013 - 8, 521);
  const foothillRidges = 1 - Math.abs(fbm(worldX * 0.021 - 17, worldZ * 0.021 + 13, 523));
  height += foothillRise * (19 + foothillNoise * 7 + foothillRidges * 9);

  // A second, much higher and rockier mountain chain rises behind the foothills.
  // The ridge is deliberately irregular, with sharp crests and steep shoulders.
  const outerRise = THREE.MathUtils.smoothstep(edgeDistance, 226, 326);
  const mountainNoise = fbm(worldX * 0.009 + 41, worldZ * 0.009 - 29, 541);
  const sharpRidges = 1 - Math.abs(fbm(worldX * 0.018 - 37, worldZ * 0.018 + 19, 547));
  const peakNoise = Math.max(0, fbm(worldX * 0.027 + 13, worldZ * 0.027 - 7, 557));
  const mountainMass = outerRise * (62 + mountainNoise * 18 + sharpRidges * 34 + peakNoise * 22);

  // The eastern excavation is now cut into the outer mountain chain, not the foothills.
  // The southern natural entrance remains a separate, open low pass.
  const easternCut = ellipseInfluence(worldX, worldZ, 332, -2, 55, 34);
  const southernPass = ellipseInfluence(worldX, worldZ, 0, 334, 68, 52);
  const mountainRemaining = THREE.MathUtils.clamp(1 - easternCut * 0.99 - southernPass * 0.99, 0, 1);
  height += mountainMass * mountainRemaining;

  // The meadow and clearing follow the terrain, with only a slight softening of relief.
  const meadow = ellipseInfluence(worldX, worldZ, MEADOW_LAYOUT.x, MEADOW_LAYOUT.z, MEADOW_LAYOUT.radiusX, MEADOW_LAYOUT.radiusZ);
  const clearing = ellipseInfluence(worldX, worldZ, CLEARING_LAYOUT.x, CLEARING_LAYOUT.z, CLEARING_LAYOUT.radiusX, CLEARING_LAYOUT.radiusZ);
  const meadowBase = sampleBaseRelief(MEADOW_LAYOUT.x / VALLEY_FLOOR_SIZE, MEADOW_LAYOUT.z / VALLEY_FLOOR_SIZE);
  const clearingBase = sampleBaseRelief(CLEARING_LAYOUT.x / VALLEY_FLOOR_SIZE, CLEARING_LAYOUT.z / VALLEY_FLOOR_SIZE);
  height = THREE.MathUtils.lerp(height, meadowBase, meadow * 0.16);
  height = THREE.MathUtils.lerp(height, clearingBase, clearing * 0.12);

  // Basin profile shared with the pond mesh: a short flat bed and a
  // continuous sloping bank that reaches the surrounding terrain at its edge.
  const pondAngle = Math.atan2(worldZ / POND_LAYOUT.radiusZ, worldX / POND_LAYOUT.radiusX);
  const edgeNoise =
    Math.sin(pondAngle * 3 + 127 * 0.73) * 0.035 +
    Math.sin(pondAngle * 7 - 127 * 0.41) * 0.018 +
    Math.cos(pondAngle * 11 + 127 * 0.19) * 0.009;
  const shorelineRadius = 1 + edgeNoise;
  const pondDistance =
    Math.sqrt(
      (worldX / POND_LAYOUT.radiusX) ** 2 +
      (worldZ / POND_LAYOUT.radiusZ) ** 2,
    ) / shorelineRadius;
  // Le rivage est irrégulier : petites avancées et anses, sans contour
  // elliptique parfait ni bourrelet artificiel sur le pourtour.
  const shorelineNoise =
    Math.sin(pondAngle * 3 + 127 * 0.73) * 0.052 +
    Math.sin(pondAngle * 7 - 127 * 0.41) * 0.027 +
    Math.cos(pondAngle * 11 + 127 * 0.19) * 0.014;
  const localDistance = pondDistance + shorelineNoise;
  // Une pente large et continue forme des hauts-fonds avant le fond plus profond.
  const basinProgress = THREE.MathUtils.clamp((localDistance - 0.19) / 0.86, 0, 1);
  const basin = 1 - basinProgress * basinProgress * (3 - 2 * basinProgress);
  height -= POND_LAYOUT.depth * basin;
  return height;
}

function createProceduralTexture(
  size: number,
  palette: number[][],
  repeat: number,
  seed: number,
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");

  if (!context) {
    throw new Error("Impossible de créer une texture procédurale de Sylvaria.");
  }

  const image = context.createImageData(size, size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const v = y / size;
      const broad = fbm(u * 5.5, v * 5.5, seed);
      const patches = fbm(u * 19, v * 19, seed + 17);
      const grain = fbm(u * 83, v * 83, seed + 37);
      const speckle = hash(x, y, seed + 59) * 2 - 1;
      const blend = THREE.MathUtils.clamp(
        (broad * 0.46 + patches * 0.32 + grain * 0.14 + speckle * 0.08 + 1) / 2,
        0,
        0.999,
      );
      const palettePosition = blend * (palette.length - 1);
      const paletteIndex = Math.floor(palettePosition);
      const amount = palettePosition - paletteIndex;
      const colorA = palette[paletteIndex];
      const colorB = palette[Math.min(paletteIndex + 1, palette.length - 1)];
      const offset = (y * size + x) * 4;

      for (let channel = 0; channel < 3; channel += 1) {
        const base = THREE.MathUtils.lerp(colorA[channel], colorB[channel], amount);
        image.data[offset + channel] = THREE.MathUtils.clamp(base + grain * 8 + speckle * 4, 0, 255);
      }
      image.data[offset + 3] = 255;
    }
  }

  context.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  texture.anisotropy = 16;
  return texture;
}

function createGroundTexture(): THREE.CanvasTexture {
  return createProceduralTexture(
    1024,
    [
      [61, 85, 49],
      [74, 101, 55],
      [88, 117, 61],
      [105, 127, 68],
      [120, 136, 76],
      [70, 96, 55],
      [91, 117, 68],
      [110, 130, 79],
    ],
    22,
    13,
  );
}


function createGroundNormalTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Impossible de créer la texture de relief du sol.");

  const image = context.createImageData(size, size);
  const heightAt = (x: number, y: number): number =>
    fbm(x * 0.035, y * 0.035, 401) * 0.52 +
    fbm(x * 0.11, y * 0.11, 433) * 0.22 +
    fbm(x * 0.31, y * 0.31, 467) * 0.08;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (heightAt(x + 1, y) - heightAt(x - 1, y)) * 3.8;
      const dy = (heightAt(x, y + 1) - heightAt(x, y - 1)) * 3.8;
      const normal = new THREE.Vector3(-dx, -dy, 1).normalize();
      const offset = (y * size + x) * 4;
      image.data[offset] = Math.round((normal.x * 0.5 + 0.5) * 255);
      image.data[offset + 1] = Math.round((normal.y * 0.5 + 0.5) * 255);
      image.data[offset + 2] = Math.round((normal.z * 0.5 + 0.5) * 255);
      image.data[offset + 3] = 255;
    }
  }

  context.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(22, 22);
  texture.anisotropy = 16;
  return texture;
}

function createCanopyGeometry(seed: number, conifer: boolean, coniferVariant = 0): THREE.BufferGeometry {
  // Conifers keep their layered, tapered needle masses. Broadleaf trees use
  // separate blades so their foliage reads as leaves instead of smooth blobs.
  if (conifer) {
    // Quatre profils de conifères : épicéa dense, sapin élancé, pin plus ouvert,
    // et jeune conifère étroit. Les irrégularités sont propres à chaque arbre.
    const radialSegments = 64;
    const verticalSegments = 32;
    const type = coniferVariant % 4;
    const individualTaper = 0.86 + hash(Math.floor(seed), type, 211) * 0.30;
    const individualBranching = 0.78 + hash(Math.floor(seed), type, 223) * 0.55;
    const taper = [0.78, 1.34, 0.62, 1.02][type] * individualTaper;
    const branchStrength = [0.075, 0.078, 0.105, 0.066][type] * individualBranching;
    const tierFrequency = [7, 11, 5, 8][type] + (hash(Math.floor(seed), type, 227) > 0.58 ? 1 : 0);
    const positions: number[] = [];
    const indices: number[] = [];

    for (let row = 0; row <= verticalSegments; row += 1) {
      const t = row / verticalSegments;
      const y = t * 2 - 1;
      const mainProfile = Math.pow(Math.max(0.001, 1 - t), taper);
      for (let segment = 0; segment <= radialSegments; segment += 1) {
        const angle = segment / radialSegments * Math.PI * 2;
        const branchWave =
          Math.sin(angle * 9 + seed * 0.17 + t * 5.2) * branchStrength +
          Math.sin(angle * 17 - seed * 0.11 + t * 2.8) * branchStrength * 0.38;
        const tierBreak = Math.pow(
          Math.max(0, Math.sin(t * Math.PI * tierFrequency + seed * 0.08)),
          type === 2 ? 3 : type === 1 ? 7 : 5,
        ) * (type === 2 ? 0.12 : type === 1 ? 0.105 : 0.065);
        const asymmetry = Math.sin(angle * 2 + seed * 0.13) * 0.035 +
          Math.cos(angle * 5 - seed * 0.09) * 0.018;
        const radius = Math.max(0.012, mainProfile * (0.91 + branchWave + tierBreak + asymmetry));
        const lean = Math.sin(t * 2.2 + seed * 0.07) * t * 0.035;
        positions.push(Math.cos(angle) * radius + lean, y, Math.sin(angle) * radius);
        if (row < verticalSegments && segment < radialSegments) {
          const a = row * (radialSegments + 1) + segment;
          const b = a + radialSegments + 1;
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

  const positions: number[] = [];
  const indices: number[] = [];
  const leafCount = 260;
  const longitudinalSteps = 6;
  const widthSteps = 2;
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));

  for (let leaf = 0; leaf < leafCount; leaf += 1) {
    // Fibonacci distribution covers the crown without a visible latitude grid.
    const y = 1 - ((leaf + 0.5) / leafCount) * 2;
    const radial = Math.sqrt(Math.max(0, 1 - y * y));
    const angle = leaf * goldenAngle + seed * 0.017;
    const normal = new THREE.Vector3(Math.cos(angle) * radial, y, Math.sin(angle) * radial).normalize();
    const reference = Math.abs(normal.y) > 0.88
      ? new THREE.Vector3(1, 0, 0)
      : new THREE.Vector3(0, 1, 0);
    const tangent = new THREE.Vector3().crossVectors(reference, normal).normalize();
    const side = new THREE.Vector3().crossVectors(normal, tangent).normalize();
    const twist = hash(leaf, seed, 151) * Math.PI * 2;
    const direction = tangent.clone().multiplyScalar(Math.cos(twist))
      .addScaledVector(side, Math.sin(twist)).normalize();
    const widthAxis = new THREE.Vector3().crossVectors(normal, direction).normalize();
    const length = 0.34 + hash(leaf, seed, 157) * 0.17;
    const width = 0.082 + hash(leaf, seed, 163) * 0.042;
    const base = positions.length / 3;

    for (let step = 0; step <= longitudinalSteps; step += 1) {
      const t = step / longitudinalSteps;
      const widthProfile = Math.pow(Math.sin(Math.PI * t), 0.72);
      const center = normal.clone().multiplyScalar(0.94 + Math.sin(Math.PI * t) * 0.045)
        .addScaledVector(direction, (t - 0.42) * length);
      for (let across = 0; across <= widthSteps; across += 1) {
        const lateral = (across / widthSteps) * 2 - 1;
        const ridge = (1 - Math.abs(lateral)) * 0.012;
        const vertex = center.clone()
          .addScaledVector(widthAxis, lateral * width * widthProfile)
          .addScaledVector(normal, ridge);
        positions.push(vertex.x, vertex.y, vertex.z);
      }
    }

    for (let step = 0; step < longitudinalSteps; step += 1) {
      for (let across = 0; across < widthSteps; across += 1) {
        const a = base + step * (widthSteps + 1) + across;
        const b = a + widthSteps + 1;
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

function createTaperedTube(
  curve: THREE.CatmullRomCurve3,
  segments: number,
  radialSegments: number,
  startRadius: number,
  endRadius: number,
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(segments, false);
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= segments; i += 1) {
    const t = i / segments;
    const point = curve.getPointAt(t);
    const radius = THREE.MathUtils.lerp(startRadius, endRadius, Math.pow(t, 0.82));
    for (let j = 0; j <= radialSegments; j += 1) {
      const angle = (j / radialSegments) * Math.PI * 2;
      const normal = frames.normals[i].clone().multiplyScalar(Math.cos(angle))
        .addScaledVector(frames.binormals[i], Math.sin(angle));
      const vertex = point.clone().addScaledVector(normal, radius);
      positions.push(vertex.x, vertex.y, vertex.z);
      if (i < segments && j < radialSegments) {
        const a = i * (radialSegments + 1) + j;
        const b = a + radialSegments + 1;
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

function mergeTreeGeometries(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  let vertexOffset = 0;

  for (const part of parts) {
    const position = part.getAttribute("position");
    const normal = part.getAttribute("normal");
    for (let index = 0; index < position.count; index += 1) {
      positions.push(position.getX(index), position.getY(index), position.getZ(index));
      if (normal) normals.push(normal.getX(index), normal.getY(index), normal.getZ(index));
      else normals.push(0, 1, 0);
    }
    const sourceIndex = part.getIndex();
    if (sourceIndex) {
      for (let index = 0; index < sourceIndex.count; index += 1) {
        indices.push(sourceIndex.getX(index) + vertexOffset);
      }
    } else {
      for (let index = 0; index < position.count; index += 1) {
        indices.push(vertexOffset + index);
      }
    }
    vertexOffset += position.count;
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  merged.setIndex(indices);
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

function createTree(
  seed: number,
  height: number,
  conifer: boolean,
  leafMaterial: THREE.MeshStandardMaterial,
  trunkMaterial: THREE.MeshStandardMaterial,
): THREE.Group {
  const tree = new THREE.Group();
  const archetype = Math.abs(Math.floor(seed)) % 6;
  // Broadleaf silhouettes: oak, birch, willow, old tree, beech and maple.
  const trunkHeight = height * (conifer ? 0.76 : archetype === 1 ? 0.72 : archetype === 2 ? 0.54 : archetype === 3 ? 0.66 : archetype === 4 ? 0.62 : archetype === 5 ? 0.64 : 0.58);
  const baseRadius = height * (archetype === 3 ? 0.085 : archetype === 1 ? 0.032 : archetype === 2 ? 0.047 : archetype === 4 ? 0.05 : archetype === 5 ? 0.061 : 0.058);
  const topRadius = height * (conifer ? 0.012 : archetype === 3 ? 0.028 : archetype === 1 ? 0.014 : archetype === 4 ? 0.017 : 0.019);
  const treeTrunkMaterial = trunkMaterial.clone();
  if (!conifer && archetype === 1) treeTrunkMaterial.color.set("#d8d2bd");
  if (!conifer && archetype === 2) treeTrunkMaterial.color.set("#74604a");
  if (!conifer && archetype === 3) treeTrunkMaterial.color.set("#786044");
  const trunkGeometry = new THREE.CylinderGeometry(topRadius, baseRadius, trunkHeight, 20, 12);
  const trunkPosition = trunkGeometry.getAttribute("position");

  for (let index = 0; index < trunkPosition.count; index += 1) {
    const x = trunkPosition.getX(index);
    const y = trunkPosition.getY(index);
    const z = trunkPosition.getZ(index);
    const t = (y / trunkHeight) + 0.5;
    const bend = Math.sin(t * 2.4 + seed * 0.17) * height * (0.008 + archetype * 0.002);
    const sweep = Math.sin(t * 4.1 + seed) * height * 0.003;
    trunkPosition.setXYZ(index, x + bend + sweep, y, z + Math.cos(seed * 0.11) * bend * 0.42);
  }
  trunkGeometry.computeVertexNormals();
  trunkGeometry.applyMatrix4(new THREE.Matrix4().makeTranslation(0, trunkHeight * 0.5, 0));
  const woodyParts: THREE.BufferGeometry[] = [trunkGeometry];

  // The main roots begin inside the root flare, then widen and settle into the soil.
  if (!conifer) {
    const rootCount = 3 + Math.floor(hash(seed, 7, 31) * 3);
    for (let i = 0; i < rootCount; i += 1) {
      const angle = (i / rootCount) * Math.PI * 2 + hash(i, seed, 37) * 0.48;
      const dx = Math.cos(angle);
      const dz = Math.sin(angle);
      const length = height * (0.105 + hash(i, seed, 41) * 0.075);
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(dx * baseRadius * 0.35, height * 0.105, dz * baseRadius * 0.35),
        new THREE.Vector3(dx * baseRadius * 1.05, height * 0.066, dz * baseRadius * 1.05),
        new THREE.Vector3(dx * length * 0.58, height * 0.026, dz * length * 0.58),
        new THREE.Vector3(dx * length, height * 0.008, dz * length),
      ]);
      woodyParts.push(createTaperedTube(curve, 14, 8, height * 0.027, height * 0.0022));
    }
  }

  const branchCount = conifer ? 0 : (archetype === 1 ? 4 : archetype === 4 ? 5 + Math.floor(hash(seed, 13, 53) * 2) : archetype === 5 ? 6 + Math.floor(hash(seed, 13, 53) * 2) : 4 + Math.floor(hash(seed, 13, 53) * 2));
  for (let i = 0; i < branchCount; i += 1) {
    const angle = (i / branchCount) * Math.PI * 2 + hash(i, seed, 59) * 0.72;
    const startY = trunkHeight * (0.46 + hash(i, seed, 61) * (archetype === 1 ? 0.43 : 0.38));
    const length = height * (archetype === 1 ? 0.13 : archetype === 2 ? 0.25 : archetype === 3 ? 0.23 : 0.18 + hash(i, seed, 67) * 0.12);
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    const start = new THREE.Vector3(dx * topRadius * 0.35, startY, dz * topRadius * 0.35);
    const branchRise = archetype === 2 ? -0.18 : archetype === 1 ? 0.42 : archetype === 3 ? 0.24 : 0.32;
    const end = new THREE.Vector3(dx * length, startY + length * (branchRise + hash(i, seed, 71) * (archetype === 2 ? 0.12 : 0.2)), dz * length);
    const middle = start.clone().lerp(end, 0.53);
    middle.y += length * 0.1;
    const branchCurve = new THREE.CatmullRomCurve3([start, middle, end]);
    woodyParts.push(createTaperedTube(branchCurve, 12, 7, height * 0.019, height * 0.0028));

    // Fine twigs grow out of the parent branch instead of floating beside it.
    for (let fork = 0; fork < 1; fork += 1) {
      const t = 0.58;
      const forkStart = branchCurve.getPointAt(t);
      const forkAngle = angle + (hash(i, seed, 73) > 0.5 ? -0.68 : 0.68);
      const forkEnd = forkStart.clone().add(new THREE.Vector3(
        Math.cos(forkAngle) * length * 0.32,
        length * 0.2,
        Math.sin(forkAngle) * length * 0.32,
      ));
      const forkCurve = new THREE.CatmullRomCurve3([
        forkStart,
        forkStart.clone().lerp(forkEnd, 0.55).add(new THREE.Vector3(0, length * 0.035, 0)),
        forkEnd,
      ]);
      woodyParts.push(createTaperedTube(forkCurve, 8, 6, height * 0.007, height * 0.0012));
    }
  }

  const wood = new THREE.Mesh(mergeTreeGeometries(woodyParts), treeTrunkMaterial);
  wood.castShadow = true;
  wood.receiveShadow = true;
  tree.add(wood);

  const coniferVariant = conifer ? Math.abs(Math.floor(seed / 3)) % 4 : 0;
  const canopyGeometry = createCanopyGeometry(seed, conifer, coniferVariant);
  const addCrown = (x: number, y: number, z: number, sx: number, sy: number, sz: number, rotation: number) => {
    const crown = new THREE.Mesh(canopyGeometry, leafMaterial);
    crown.position.set(x, y, z);
    crown.scale.set(sx, sy, sz);
    crown.rotation.y = rotation;
    // The full canopy casts a soft, readable foliage shadow onto the forest floor.
    crown.castShadow = true;
    crown.receiveShadow = true;
    tree.add(crown);
  };

  if (conifer) {
    // Les conifères sont construits branche par branche, et non comme des
    // cônes superposés. Chaque étage possède ses propres branches, courbures
    // et rameaux secondaires.
    const tierCounts = [9, 12, 7, 10];
    const tierOffset = Math.floor(hash(Math.floor(seed), coniferVariant, 101) * 5) - 2;
    const tiers = Math.max(5, tierCounts[coniferVariant] + tierOffset);
    const spreadFactor = 0.94 + hash(Math.floor(seed), coniferVariant, 103) * 0.34;
    const foliageParts: THREE.BufferGeometry[] = [];
    const needlePositions: number[] = [];
    const needleIndices: number[] = [];
    let needleVertexOffset = 0;
    const addNeedleCluster = (
      center: THREE.Vector3,
      outward: THREE.Vector3,
      tangent: THREE.Vector3,
      clusterSeed: number,
      sizeFactor = 1,
    ) => {
      const radial = outward.clone().normalize();
      const along = tangent.clone().normalize();
      let sideAxis = new THREE.Vector3().crossVectors(along, radial);
      if (sideAxis.lengthSq() < 0.0001) sideAxis = new THREE.Vector3(1, 0, 0);
      sideAxis.normalize();
      const depthAxis = new THREE.Vector3().crossVectors(radial, sideAxis).normalize();
      const needleCount = 5 + Math.floor(hash(clusterSeed, seed, 211) * 3);
      for (let needle = 0; needle < needleCount; needle += 1) {
        const angle = needle / needleCount * Math.PI * 2 +
          hash(needle, clusterSeed, 223) * 0.72;
        const direction = radial.clone().multiplyScalar(0.58)
          .addScaledVector(sideAxis, Math.cos(angle) * 0.48)
          .addScaledVector(depthAxis, Math.sin(angle) * 0.48)
          .add(new THREE.Vector3(0, 0.16 + hash(needle, clusterSeed, 227) * 0.24, 0))
          .normalize();
        const needleLength = height * (0.014 + hash(needle, clusterSeed, 229) * 0.009) * sizeFactor;
        const bladeWidth = needleLength * (0.16 + hash(needle, clusterSeed, 233) * 0.08);
        let widthAxis = new THREE.Vector3().crossVectors(direction, along);
        if (widthAxis.lengthSq() < 0.0001) widthAxis = new THREE.Vector3().crossVectors(direction, new THREE.Vector3(0, 1, 0));
        widthAxis.normalize();
        const base = center.clone().addScaledVector(direction, needleLength * 0.025);
        const middle = center.clone().addScaledVector(direction, needleLength * 0.52);
        const tip = center.clone().addScaledVector(direction, needleLength);
        const left = middle.clone().addScaledVector(widthAxis, bladeWidth);
        const right = middle.clone().addScaledVector(widthAxis, -bladeWidth);
        needlePositions.push(
          base.x, base.y, base.z,
          left.x, left.y, left.z,
          tip.x, tip.y, tip.z,
          right.x, right.y, right.z,
        );
        needleIndices.push(
          needleVertexOffset, needleVertexOffset + 1, needleVertexOffset + 2,
          needleVertexOffset, needleVertexOffset + 2, needleVertexOffset + 3,
        );
        needleVertexOffset += 4;
      }
    };
    const whorlRotation = hash(Math.floor(seed), coniferVariant, 109) * Math.PI * 2;
    const branchBaseLength = [0.39, 0.35, 0.46, 0.30][coniferVariant];
    const branchRise = [0.035, 0.095, -0.035, 0.14][coniferVariant];
    const branchDroop = [0.12, 0.035, 0.015, 0.025][coniferVariant];

    for (let tier = 0; tier < tiers; tier += 1) {
      const t = tier / Math.max(1, tiers - 1);
      const crownFactor = Math.pow(1 - t, coniferVariant === 2 ? 0.72 : 0.9);
      const branchCount = Math.max(6, [8, 9, 7, 7][coniferVariant] +
        Math.floor(hash(tier, Math.floor(seed), 113) * 4) - 1);
      const tierY = trunkHeight * (0.24 + t * (coniferVariant === 2 ? 0.94 : 0.88)) +
        (hash(tier, Math.floor(seed), 127) - 0.5) * height * 0.018;
      const tierLength = height * branchBaseLength * crownFactor * spreadFactor *
        (0.84 + hash(tier, Math.floor(seed), 131) * 0.34);

      for (let branch = 0; branch < branchCount; branch += 1) {
        const branchSeed = tier * 31 + branch;
        const angle = whorlRotation + (branch / branchCount) * Math.PI * 2 +
          (hash(branchSeed, seed, 137) - 0.5) * 0.34;
        const dx = Math.cos(angle);
        const dz = Math.sin(angle);
        const length = tierLength * (0.82 + hash(branchSeed, seed, 139) * 0.34);
        const start = new THREE.Vector3(dx * topRadius * 0.55, tierY, dz * topRadius * 0.55);
        const tipY = tierY + length * (branchRise - branchDroop * (0.35 + t * 0.65) +
          (hash(branchSeed, seed, 149) - 0.5) * 0.12);
        const end = new THREE.Vector3(dx * length, tipY, dz * length);
        const middle = start.clone().lerp(end, 0.52);
        middle.y += length * (coniferVariant === 0 ? -0.035 : 0.025) +
          (hash(branchSeed, seed, 151) - 0.5) * length * 0.08;
        middle.x += dx * length * 0.035;
        middle.z += dz * length * 0.035;
        const branchCurve = new THREE.CatmullRomCurve3([start, middle, end]);
        const branchRadius = height * (0.0085 + hash(branchSeed, seed, 157) * 0.0035);
        foliageParts.push(createTaperedTube(branchCurve, 10, 5, branchRadius, height * 0.001));

        // Les aiguilles sont regroupées le long de chaque branche mère :
        // elles se chevauchent pour former une couronne épaisse, sans masquer
        // la structure réelle des branches.
        const branchTangent = branchCurve.getTangentAt(0.5);
        for (let cluster = 0; cluster < 6; cluster += 1) {
          const along = 0.16 + cluster * 0.145;
          const needleAnchor = branchCurve.getPointAt(along);
          const radial = new THREE.Vector3(needleAnchor.x, 0, needleAnchor.z);
          if (radial.lengthSq() < 0.0001) radial.set(dx, 0, dz);
          addNeedleCluster(
            needleAnchor,
            radial,
            branchTangent,
            branchSeed * 17 + cluster,
            1.08 - t * 0.22,
          );
        }

        // Les rameaux partent réellement de la branche mère. Leur longueur,
        // leur inclinaison et leur nombre changent d'une branche à l'autre.
        const twigCount = 2 + Math.floor(hash(branchSeed, seed, 163) * 3);
        for (let twig = 0; twig < twigCount; twig += 1) {
          const along = 0.34 + (twig / Math.max(1, twigCount - 1)) * 0.48;
          const twigStart = branchCurve.getPointAt(along);
          const side = twig % 2 === 0 ? -1 : 1;
          const twigAngle = angle + side * (0.48 + hash(twig, branchSeed, 167) * 0.48);
          const twigLength = length * (0.19 + hash(twig, branchSeed, 173) * 0.13) *
            (1 - along * 0.28);
          const twigEnd = twigStart.clone().add(new THREE.Vector3(
            Math.cos(twigAngle) * twigLength,
            twigLength * (0.08 + branchRise - branchDroop * 0.35),
            Math.sin(twigAngle) * twigLength,
          ));
          const twigMiddle = twigStart.clone().lerp(twigEnd, 0.56);
          twigMiddle.y += twigLength * 0.035;
          const twigCurve = new THREE.CatmullRomCurve3([twigStart, twigMiddle, twigEnd]);
          foliageParts.push(createTaperedTube(
            twigCurve, 7, 4,
            branchRadius * (0.48 + hash(twig, branchSeed, 179) * 0.16),
            height * 0.00055,
          ));
          for (let cluster = 0; cluster < 2; cluster += 1) {
            const alongTwig = 0.36 + cluster * 0.38;
            const needleAnchor = twigCurve.getPointAt(alongTwig);
            const radial = new THREE.Vector3(needleAnchor.x, 0, needleAnchor.z);
            if (radial.lengthSq() < 0.0001) radial.set(dx, 0, dz);
            addNeedleCluster(
              needleAnchor,
              radial,
              twigCurve.getTangentAt(alongTwig),
              branchSeed * 29 + twig * 7 + cluster,
              0.82,
            );
          }
        }

        // De petits rameaux terminaux prolongent la silhouette en aiguilles
        // fines, avec des pointes orientées vers l'extérieur et légèrement haut.
        const sprayCount = 4 + Math.floor(hash(branchSeed, seed, 181) * 4);
        for (let spray = 0; spray < sprayCount; spray += 1) {
          const along = 0.48 + (spray / Math.max(1, sprayCount - 1)) * 0.48;
          const sprayStart = branchCurve.getPointAt(along);
          const sprayAngle = angle + (hash(spray, branchSeed, 191) - 0.5) * 1.15;
          const sprayLength = height * (0.045 + hash(spray, branchSeed, 193) * 0.035) *
            (1 - t * 0.38);
          const sprayEnd = sprayStart.clone().add(new THREE.Vector3(
            Math.cos(sprayAngle) * sprayLength,
            sprayLength * (0.18 + hash(spray, branchSeed, 197) * 0.42),
            Math.sin(sprayAngle) * sprayLength,
          ));
          const sprayCurve = new THREE.CatmullRomCurve3([
            sprayStart,
            sprayStart.clone().lerp(sprayEnd, 0.52).add(new THREE.Vector3(0, sprayLength * 0.08, 0)),
            sprayEnd,
          ]);
          foliageParts.push(createTaperedTube(
            sprayCurve, 5, 3, height * 0.0022, height * 0.00015,
          ));
        }
      }
    }

    const needleGeometry = new THREE.BufferGeometry();
    needleGeometry.setAttribute("position", new THREE.Float32BufferAttribute(needlePositions, 3));
    needleGeometry.setIndex(needleIndices);
    needleGeometry.computeVertexNormals();
    needleGeometry.computeBoundingBox();
    needleGeometry.computeBoundingSphere();
    foliageParts.push(needleGeometry);

    const foliage = new THREE.Mesh(mergeTreeGeometries(foliageParts), leafMaterial);
    foliage.castShadow = true;
    foliage.receiveShadow = true;
    tree.add(foliage);
  } else if (archetype === 1) {
    // Birch: a tall, slim crown and a light, straight trunk.
    addCrown(0, trunkHeight + height * 0.2, 0, height * 0.29, height * 0.43, height * 0.29, seed);
    addCrown(height * 0.045, trunkHeight + height * 0.4, -height * 0.025, height * 0.22, height * 0.27, height * 0.22, seed + 2);
  } else if (archetype === 2) {
    // Willow: low, wide foliage and long descending branch tips.
    for (let lobe = 0; lobe < 5; lobe += 1) {
      const angle = (lobe / 5) * Math.PI * 2 + hash(lobe, seed, 131) * 0.35;
      const radius = height * (0.31 + hash(lobe, seed, 137) * 0.08);
      addCrown(
        Math.cos(angle) * radius,
        trunkHeight + height * (0.04 + hash(lobe, seed, 139) * 0.07),
        Math.sin(angle) * radius,
        height * 0.31,
        height * 0.37,
        height * 0.31,
        angle,
      );
    }
    addCrown(0, trunkHeight + height * 0.16, 0, height * 0.29, height * 0.34, height * 0.29, seed * 0.13);
  } else if (archetype === 4) {
    // Beech: a dense, rounded crown with overlapping foliage masses.
    for (let lobe = 0; lobe < 7; lobe += 1) {
      const angle = (lobe / 7) * Math.PI * 2 + hash(lobe, seed, 181) * 0.38;
      const radius = height * (0.34 + hash(lobe, seed, 183) * 0.09);
      addCrown(Math.cos(angle) * radius, trunkHeight + height * (0.18 + hash(lobe, seed, 187) * 0.10), Math.sin(angle) * radius, height * 0.34, height * 0.34, height * 0.34, angle);
    }
    addCrown(0, trunkHeight + height * 0.31, 0, height * 0.38, height * 0.31, height * 0.38, seed * 0.13);
  } else if (archetype === 5) {
    // Maple: an irregular, wide crown with distinct lobes and a spreading silhouette.
    for (let lobe = 0; lobe < 7; lobe += 1) {
      const angle = (lobe / 7) * Math.PI * 2 + hash(lobe, seed, 191) * 0.62;
      const radius = height * (0.39 + hash(lobe, seed, 193) * 0.15);
      addCrown(Math.cos(angle) * radius, trunkHeight + height * (0.13 + hash(lobe, seed, 197) * 0.16), Math.sin(angle) * radius, height * (0.30 + hash(lobe, seed, 199) * 0.07), height * (0.28 + hash(lobe, seed, 201) * 0.07), height * (0.30 + hash(lobe, seed, 203) * 0.07), angle);
    }
    addCrown(0, trunkHeight + height * 0.28, 0, height * 0.31, height * 0.29, height * 0.31, seed * 0.13);
  } else {
    // Oak and giant old trees have broad, layered crowns; giants carry a heavier trunk.
    const spread = archetype === 3 ? 0.62 : 0.55;
    const lobeCount = archetype === 3 ? 6 : 5;
    for (let lobe = 0; lobe < lobeCount; lobe += 1) {
      const angle = (lobe / lobeCount) * Math.PI * 2 + hash(lobe, seed, 101) * 0.5;
      const radius = height * spread * (0.27 + hash(lobe, seed, 103) * 0.13);
      addCrown(
        Math.cos(angle) * radius,
        trunkHeight + height * (archetype === 3 ? 0.2 + hash(lobe, seed, 107) * 0.13 : 0.14 + hash(lobe, seed, 107) * 0.12),
        Math.sin(angle) * radius,
        height * (archetype === 3 ? 0.36 : 0.33 + hash(lobe, seed, 109) * 0.055),
        height * (archetype === 3 ? 0.34 : 0.3 + hash(lobe, seed, 113) * 0.05),
        height * (archetype === 3 ? 0.36 : 0.33 + hash(lobe, seed, 127) * 0.055),
        angle,
      );
    }
    addCrown(0, trunkHeight + height * (archetype === 3 ? 0.36 : 0.3), 0, height * (archetype === 3 ? 0.29 : 0.25), height * 0.26, height * (archetype === 3 ? 0.29 : 0.25), seed * 0.13);
  }

  return tree;
}

function createForest(seed: number): THREE.Group {
  const forest = new THREE.Group();
  forest.name = "Sylvaria_Organic_Forest";

  const foliageTexture = createProceduralTexture(256, [
    [55, 82, 47], [75, 105, 57], [98, 125, 70], [119, 139, 86],
  ], 5, 211);
  const barkTexture = createProceduralTexture(512, [
    [48, 34, 25], [76, 53, 37], [103, 76, 52], [62, 45, 33],
  ], 3, 223);
  const leafMaterials = [
    new THREE.MeshStandardMaterial({ color: "#a6bd89", map: foliageTexture, roughness: 0.98 }),
    new THREE.MeshStandardMaterial({ color: "#c0c995", map: foliageTexture, roughness: 0.98 }),
    new THREE.MeshStandardMaterial({ color: "#829f70", map: foliageTexture, roughness: 0.99 }),
    new THREE.MeshStandardMaterial({ color: "#c5c99f", map: foliageTexture, roughness: 0.98 }),
  ];
  for (const material of leafMaterials) enableSylvariaGustWind(material, 0.14);
  const coniferMaterials = [
    new THREE.MeshStandardMaterial({ color: "#456b4b", map: foliageTexture, roughness: 1, side: THREE.DoubleSide }),
    new THREE.MeshStandardMaterial({ color: "#365b43", map: foliageTexture, roughness: 1, side: THREE.DoubleSide }),
    new THREE.MeshStandardMaterial({ color: "#58734b", map: foliageTexture, roughness: 1, side: THREE.DoubleSide }),
    new THREE.MeshStandardMaterial({ color: "#294c3a", map: foliageTexture, roughness: 1, side: THREE.DoubleSide }),
  ];
  for (const material of coniferMaterials) enableSylvariaGustWind(material, 0.10);
  const trunkMaterial = new THREE.MeshStandardMaterial({
    color: "#c6b09a",
    map: barkTexture,
    bumpMap: barkTexture,
    bumpScale: 0.16,
    roughness: 1,
  });

  const spacing = 12.0;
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

      // Forest cover forms irregular patches, leaving natural openings and meadow-like clearings.
      const coverPatch = (fbm(normalizedX * 4.2 + 3, normalizedZ * 4.2 - 7, seed + 151) + 1) * 0.5;
      const localCover = 0.5 + coverPatch * 0.4;
      const openInfluence = getOpenHabitatInfluence(worldX, worldZ);
      // A soft edge boost thickens the tree line around meadows and clearings
      // without planting trees in their open centres.
      const forestEdgeBoost = 0.30 * 4 * openInfluence * (1 - openInfluence);
      const treeChance = Math.min(0.98, localCover * (1 - openInfluence) + forestEdgeBoost);
      if (hash(treeIndex, seed, 13) > treeChance || slope > 0.42) {
        treeIndex += 1;
        continue;
      }

      // Broadleaf trees dominate lower, sheltered ground; conifers become more common uphill.
      const elevationBand = THREE.MathUtils.clamp((groundY + 12) / 28, 0, 1);
      const coniferShare = 0.2 + elevationBand * 0.42;
      const conifer = hash(treeIndex, seed, 19) > 1 - coniferShare;
      const height = conifer
        ? 5.8 + hash(treeIndex, seed, 23) * 7.4
        : 8 + hash(treeIndex, seed, 23) * 5;
      const materialIndex = Math.floor(hash(treeIndex, seed, 31) * leafMaterials.length);
      const treeSeed = treeIndex + seed;
      const treeArchetype = Math.abs(Math.floor(treeSeed)) % 6;
      const tree = createTree(
        treeSeed,
        height,
        conifer,
        conifer ? coniferMaterials[materialIndex] : leafMaterials[materialIndex],
        trunkMaterial,
      );
      tree.position.set(worldX, groundY - 0.15, worldZ);
      tree.rotation.y = hash(treeIndex, seed, 43) * Math.PI * 2;
      const individualScale = conifer
        ? 0.76 + hash(treeIndex, seed, 47) * 0.48
        : 0.78 + hash(treeIndex, seed, 47) * 0.30;
      const scale = individualScale * (!conifer && treeArchetype === 3 ? 1.16 : 1);
      tree.scale.setScalar(scale);
      registerSylvariaTreeWind(tree, treeSeed, conifer ? 0.72 : 1);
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
  // Use a shared-vertex sphere mesh so vertex normals interpolate smoothly
  // across the surface instead of exposing the triangular faces of an icosahedron.
  const geometry = new THREE.SphereGeometry(1, 40, 28);
  const position = geometry.getAttribute("position");

  for (let index = 0; index < position.count; index += 1) {
    const x = position.getX(index);
    const y = position.getY(index);
    const z = position.getZ(index);
    // Large, soft deformations keep a natural stone silhouette without sharp,
    // repeating polygon-like planes.
    const broad = valueNoise(x * 3.1 + 4, z * 3.1 - 2, 83) * 0.095;
    const secondary = valueNoise(x * 7.5 + y * 2, z * 7.5 - y, 97) * 0.035;
    const strata = Math.sin(y * 8 + x * 2.2 - z * 2.5) * 0.012;
    const grain = valueNoise(x * 15 + y * 5, z * 15 - y * 4, 127) * 0.012;
    const radius = 1 + broad + secondary + strata + grain;
    const vertical = 0.82 + 0.10 * (1 - Math.abs(y)) +
      Math.sin(x * 3.5 + z * 2.8) * 0.018;
    position.setXYZ(index, x * radius, y * radius * vertical, z * radius);
  }

  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function createBerryPlants(seed: number): THREE.Group {
  const group = new THREE.Group();
  group.name = "Sylvaria_Berry_Bearing_Plants";

  const leafMaterial = new THREE.MeshStandardMaterial({
    color: "#82965d",
    map: createProceduralTexture(256, [[48, 73, 39], [76, 101, 52], [111, 124, 69]], 3, seed + 5),
    roughness: 1,
  });
  const berryMaterial = new THREE.MeshStandardMaterial({
    color: "#8f2638",
    roughness: 0.72,
    metalness: 0,
  });
  enableSylvariaGustWind(leafMaterial, 0.30);
  const bushGeometry = createShrubGeometry(Math.abs(Math.floor(seed)) % 4);
  const berriesGeometry = new THREE.SphereGeometry(0.095, 10, 8);
  const bushes = new THREE.InstancedMesh(bushGeometry, leafMaterial, 190);
  const berries = new THREE.InstancedMesh(berriesGeometry, berryMaterial, 190 * 9);
  const dummy = new THREE.Object3D();
  let bushCount = 0;
  let berryCount = 0;

  for (let index = 0; index < 380 && bushCount < 190; index += 1) {
    const x = (hash(index, seed, 3) - 0.5) * (WORLD_SIZE - 12);
    const z = (hash(index, seed, 7) - 0.5) * (WORLD_SIZE - 12);
    const groundY = sampleRelief(x / WORLD_SIZE, z / WORLD_SIZE);
    const slopeX = sampleRelief((x + 1.5) / WORLD_SIZE, z / WORLD_SIZE) - groundY;
    const slopeZ = sampleRelief(x / WORLD_SIZE, (z + 1.5) / WORLD_SIZE) - groundY;
    if (Math.hypot(slopeX, slopeZ) > 0.48) continue;
    if (hash(index, seed, 53) < getOpenHabitatInfluence(x, z)) continue;

    const scale = 0.62 + hash(index, seed, 13) * 0.68;
    const rotation = hash(index, seed, 17) * Math.PI * 2;
    dummy.position.set(x, groundY + 0.28 * scale, z);
    dummy.rotation.set(0, rotation, 0);
    dummy.scale.set(scale * 1.12, scale * 0.72, scale);
    dummy.updateMatrix();
    bushes.setMatrixAt(bushCount, dummy.matrix);

    // Small clusters sit around the outer foliage, not in a perfect ring.
    for (let berryIndex = 0; berryIndex < 9; berryIndex += 1) {
      const angle = (berryIndex / 9) * Math.PI * 2 + hash(index, seed, berryIndex + 23) * 0.55;
      const radius = scale * (0.34 + hash(index, seed, berryIndex + 37) * 0.23);
      const height = scale * (0.34 + hash(index, seed, berryIndex + 43) * 0.44);
      dummy.position.set(
        x + Math.cos(angle) * radius,
        groundY + height,
        z + Math.sin(angle) * radius,
      );
      const berryScale = 0.65 + hash(index, seed, berryIndex + 47) * 0.65;
      dummy.scale.setScalar(berryScale);
      dummy.rotation.set(0, angle, 0);
      dummy.updateMatrix();
      berries.setMatrixAt(berryCount, dummy.matrix);
      berryCount += 1;
    }
    bushCount += 1;
  }

  bushes.count = bushCount;
  berries.count = berryCount;
  bushes.instanceMatrix.needsUpdate = true;
  berries.instanceMatrix.needsUpdate = true;
  bushes.castShadow = true;
  bushes.receiveShadow = true;
  berries.castShadow = true;
  group.add(bushes, berries);
  return group;
}

function createBroadleafGroundCover(): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  for (let leaf = 0; leaf < 6; leaf += 1) {
    const angle = (leaf / 6) * Math.PI * 2;
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    const sideX = -dz * 0.11;
    const sideZ = dx * 0.11;
    const length = 0.38 + (leaf % 3) * 0.1;
    const base = positions.length / 3;
    positions.push(
      dx * 0.04 - sideX * 0.35, 0.035, dz * 0.04 - sideZ * 0.35,
      dx * length * 0.55 - sideX, 0.12 + (leaf % 2) * 0.035, dz * length * 0.55 - sideZ,
      dx * length * 0.55 + sideX, 0.12 + (leaf % 2) * 0.035, dz * length * 0.55 + sideZ,
      dx * length, 0.055, dz * length,
    );
    indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function createShrubGeometry(variant = 0): THREE.BufferGeometry {
  // One continuous, densely tessellated crown with uneven leaf-like lobes.
  // This keeps the silhouette organic without creating gaps between shells.
  const geometry = new THREE.IcosahedronGeometry(1, 5);
  const position = geometry.getAttribute("position");
  const lobeRotation = new THREE.Vector3(0, 1, 0);
  const lobes = [
    new THREE.Vector3(0.8, 0.25, 0.3),
    new THREE.Vector3(-0.65, 0.42, 0.55),
    new THREE.Vector3(0.1, 0.72, -0.68),
    new THREE.Vector3(-0.35, -0.18, -0.86),
    new THREE.Vector3(0.55, -0.48, -0.2),
    new THREE.Vector3(-0.8, -0.32, 0.25),
    new THREE.Vector3(0.02, -0.82, 0.56),
    new THREE.Vector3(0.72, 0.12, -0.68),
    new THREE.Vector3(-0.42, 0.82, 0.18),
  ].map((direction) => direction.normalize().applyAxisAngle(lobeRotation, variant * 0.41));
  const lobePower = [7, 11, 6, 9][variant % 4];
  const baseRadius = [0.79, 0.75, 0.84, 0.77][variant % 4];
  const verticalShape = [0.66, 0.88, 0.56, 0.76][variant % 4];

  for (let index = 0; index < position.count; index += 1) {
    const direction = new THREE.Vector3(
      position.getX(index), position.getY(index), position.getZ(index),
    ).normalize();
    let lobeInfluence = 0;
    for (const center of lobes) {
      const alignment = Math.max(0, direction.dot(center));
      lobeInfluence = Math.max(lobeInfluence, Math.pow(alignment, lobePower));
    }
    const broad = valueNoise(direction.x * (4 + variant) + 2, direction.z * (5 + variant) - 3, 97 + variant * 13) * 0.055;
    const leafRelief = Math.sin(direction.x * 31 + direction.y * 23) *
      Math.cos(direction.z * 29 - direction.y * 19) * 0.026;
    const fineLeafRelief = Math.sin(direction.x * 67 - direction.z * 51 + direction.y * 37) * 0.009;
    const radius = baseRadius + lobeInfluence * (0.22 + variant * 0.012) + broad + leafRelief + fineLeafRelief;
    position.setXYZ(
      index,
      direction.x * radius,
      direction.y * radius * verticalShape,
      direction.z * radius,
    );
  }

  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}


function createMossCushionGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.IcosahedronGeometry(1, 3);
  const position = geometry.getAttribute("position");
  for (let index = 0; index < position.count; index += 1) {
    const x = position.getX(index);
    const y = position.getY(index);
    const z = position.getZ(index);
    const irregularity = 1 +
      valueNoise(x * 5.2 + 11, z * 5.2 - 7, 521) * 0.12 +
      valueNoise(x * 13, z * 13, 523) * 0.035;
    const tuft = Math.max(0.72, 1 + valueNoise(x * 8, z * 8, 527) * 0.12);
    position.setXYZ(index, x * irregularity, y * 0.2 * tuft, z * irregularity * 0.88);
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
  castShadow = false,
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
    if (hash(index, seed, 61) < getOpenHabitatInfluence(x, z)) continue;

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
        0.38 + hash(index, seed, 59) * 0.16,
      ));
    }
    placed += 1;
  }

  instances.count = placed;
  instances.instanceMatrix.needsUpdate = true;
  if (instances.instanceColor) instances.instanceColor.needsUpdate = true;
  instances.castShadow = castShadow;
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

  for (let index = 0; index < 54; index += 1) {
    const x = (hash(index, seed, 3) - 0.5) * (WORLD_SIZE - 14);
    const z = (hash(index, seed, 7) - 0.5) * (WORLD_SIZE - 14);
    const nx = x / WORLD_SIZE;
    const nz = z / WORLD_SIZE;
    const groundY = sampleRelief(nx, nz);
    if (hash(index, seed, 29) < getOpenHabitatInfluence(x, z)) continue;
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

function createGrassGeometry(variant = 0): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  // Chaque profil possède une densité, une hauteur et une empreinte différentes.
  // Les huit profils sont réutilisés par instancing, sans créer une géométrie par touffe.
  const bladeCounts = [28, 38, 46, 56, 32, 42, 50, 60];
  const tuftRadii = [0.105, 0.135, 0.17, 0.205, 0.115, 0.155, 0.185, 0.225];
  const profile = variant % 8;
  const bladeCount = bladeCounts[profile];
  const tuftRadius = tuftRadii[profile];
  const archetype = profile % 4;

  for (let blade = 0; blade < bladeCount; blade += 1) {
    const fineBlade = archetype !== 3 || hash(blade, profile, 47) > 0.22;
    const angle = hash(blade, profile, 41) * Math.PI * 2;
    const radialDistance = Math.sqrt(hash(blade, profile, 43)) * tuftRadius;
    const rootX = Math.cos(angle) * radialDistance;
    const rootZ = Math.sin(angle) * radialDistance;
    const heightRanges = [
      [0.075, 0.23],
      [0.13, 0.34],
      [0.19, 0.47],
      [0.11, 0.42],
    ];
    const [minHeight, heightRange] = heightRanges[archetype];
    const height = minHeight + hash(blade, profile, 53) * heightRange;
    const leanBase = archetype === 1 ? 0.035 : archetype === 2 ? 0.065 : 0.09;
    const lean = leanBase + hash(blade, profile, 59) * (archetype === 0 ? 0.12 : 0.19);
    const curve = (hash(blade, profile, 61) - 0.5) * (archetype === 1 ? 0.025 : 0.075);
    const dx = Math.cos(angle + (hash(blade, profile, 67) - 0.5) * 1.1);
    const dz = Math.sin(angle + (hash(blade, profile, 67) - 0.5) * 1.1);
    const sideX = -dz;
    const sideZ = dx;
    const base = positions.length / 3;
    const widthFactor = fineBlade
      ? 0.075 + hash(blade, profile, 71) * 0.19
      : 0.46 + hash(blade, profile, 73) * 0.43;
    const widths = [
      0.105 * widthFactor,
      0.092 * widthFactor,
      0.066 * widthFactor,
      0.002 * widthFactor,
    ];

    for (let segment = 0; segment < 4; segment += 1) {
      const t = segment / 3;
      const bend = lean * t * t + Math.sin(t * Math.PI) * curve;
      const centerX = rootX + dx * bend;
      const centerZ = rootZ + dz * bend;
      const y = height * t;
      const width = widths[segment] * (1 - t * 0.18);
      positions.push(
        centerX - sideX * width, y, centerZ - sideZ * width,
        centerX + sideX * width, y, centerZ + sideZ * width,
      );
      if (segment < 3) {
        const a = base + segment * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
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
function createLeafLitterGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.quadraticCurveTo(0.13, 0.16, 0, 0.42);
  shape.quadraticCurveTo(-0.13, 0.16, 0, 0);
  const geometry = new THREE.ShapeGeometry(shape, 5);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}


function createWorldGrass(seed: number): THREE.Group {
  const group = new THREE.Group();
  group.name = "Sylvaria_Continuous_Grass_Cover";
  // Répartition aléatoire sur toute la surface : les profils se mélangent
  // sans rangées, tout en conservant la couverture dense existante.
  const count = 900000;
  const variantCount = 8;
  const capacityPerVariant = Math.ceil(count / variantCount * 1.12);
  const material = new THREE.MeshStandardMaterial({
    color: "#87965f",
    side: THREE.DoubleSide,
    roughness: 1,
  });
  enableSylvariaGustWind(material, 0.26);

  const grassMeshes = Array.from({ length: variantCount }, (_, variant) =>
    new THREE.InstancedMesh(createGrassGeometry(variant), material, capacityPerVariant),
  );
  const variantCounts = new Array<number>(variantCount).fill(0);
  const dummy = new THREE.Object3D();
  let placed = 0;

  for (let index = 0; index < count * 3 && placed < count; index += 1) {
    const x = (hash(index, seed, 3) - 0.5) * (WORLD_SIZE - 6);
    const z = (hash(index, seed, 7) - 0.5) * (WORLD_SIZE - 6);
    const pondDistance = Math.sqrt(
      ((x - POND_LAYOUT.x) / (POND_LAYOUT.radiusX * 0.92)) ** 2 +
      ((z - POND_LAYOUT.z) / (POND_LAYOUT.radiusZ * 0.92)) ** 2,
    );
    if (pondDistance < 0.88) continue;

    const nx = x / WORLD_SIZE;
    const nz = z / WORLD_SIZE;
    const groundY = sampleRelief(nx, nz);
    const slopeX = (sampleRelief(nx + 0.004, nz) - groundY) / 1.6;
    const slopeZ = (sampleRelief(nx, nz + 0.004) - groundY) / 1.6;
    const slope = Math.hypot(slopeX, slopeZ);
    const mountainEdge = Math.max(Math.abs(x), Math.abs(z));
    const inMountainBelt = mountainEdge > 232;
    // L'herbe subsiste sur les replats et les pentes modérées du massif.
    // Elle devient plus rare et plus courte à mesure que le relief se redresse.
    if (slope > 0.94) continue;
    if (inMountainBelt) {
      const steepnessLimit = mountainEdge > 292 ? 0.34 : 0.52;
      if (slope > steepnessLimit || hash(index, seed, 11) > (slope < 0.22 ? 0.76 : 0.28)) continue;
    } else if (hash(index, seed, 11) > 0.997) {
      continue;
    }

    const variant = Math.min(variantCount - 1, Math.floor(hash(index, seed, 79) * variantCount));
    const instanceIndex = variantCounts[variant];
    if (instanceIndex >= capacityPerVariant) continue;

    const open = getOpenHabitatInfluence(x, z);
    const mountainGrassScale = inMountainBelt ? 0.48 + hash(index, seed, 83) * 0.34 : 1;
    const scale = (0.72 + hash(index, seed, 13) * (0.34 + open * 0.12)) * mountainGrassScale;
    dummy.position.set(x, groundY + 0.012, z);
    dummy.rotation.set(
      Math.atan(slopeZ) * 0.55,
      hash(index, seed, 17) * Math.PI * 2,
      -Math.atan(slopeX) * 0.55,
    );
    dummy.scale.set(
      scale * (0.88 + hash(index, seed, 19) * 0.42),
      scale,
      scale * (0.88 + hash(index, seed, 23) * 0.42),
    );
    dummy.updateMatrix();
    grassMeshes[variant].setMatrixAt(instanceIndex, dummy.matrix);
    grassMeshes[variant].setColorAt(instanceIndex, new THREE.Color().setHSL(
      0.20 + hash(index, seed, 29) * 0.09,
      0.22 + hash(index, seed, 31) * 0.18,
      0.34 + hash(index, seed, 37) * 0.17,
    ));
    variantCounts[variant] += 1;
    placed += 1;
  }

  for (let variant = 0; variant < variantCount; variant += 1) {
    const grass = grassMeshes[variant];
    grass.count = variantCounts[variant];
    grass.instanceMatrix.needsUpdate = true;
    if (grass.instanceColor) grass.instanceColor.needsUpdate = true;
    grass.castShadow = false;
    grass.receiveShadow = true;
    group.add(grass);
  }
  return group;
}

function createMountainRockOutcrops(seed: number): THREE.Group {
  const group = new THREE.Group();
  group.name = "Sylvaria_Mountain_Rock_Outcrops";
  const geometry = createIrregularRockGeometry();
  const rockMaterials = [
    new THREE.MeshStandardMaterial({ color: "#777a78", roughness: 0.99 }),
    new THREE.MeshStandardMaterial({ color: "#88877f", roughness: 0.98 }),
    new THREE.MeshStandardMaterial({ color: "#656b69", roughness: 1 }),
  ];
  const count = 680;
  const meshes = rockMaterials.map((material) => new THREE.InstancedMesh(geometry, material, count));
  const counts = [0, 0, 0];
  const dummy = new THREE.Object3D();

  for (let index = 0; index < count * 5; index += 1) {
    const x = (hash(index, seed, 3) - 0.5) * (WORLD_SIZE - 12);
    const z = (hash(index, seed, 7) - 0.5) * (WORLD_SIZE - 12);
    const edge = Math.max(Math.abs(x), Math.abs(z));
    if (edge < 238 || edge > 350) continue;
    const nx = x / WORLD_SIZE;
    const nz = z / WORLD_SIZE;
    const groundY = sampleRelief(nx, nz);
    const slopeX = (sampleRelief(nx + 0.004, nz) - groundY) / 1.6;
    const slopeZ = (sampleRelief(nx, nz + 0.004) - groundY) / 1.6;
    const slope = Math.hypot(slopeX, slopeZ);
    if (slope < 0.10 || slope > 0.82) continue;
    const sizeFactor = 0.65 + hash(index, seed, 13) * 1.75;
    const materialIndex = Math.floor(hash(index, seed, 17) * rockMaterials.length);
    const instanceIndex = counts[materialIndex];
    if (instanceIndex >= count) continue;

    dummy.position.set(x, groundY + 0.18 * sizeFactor, z);
    dummy.rotation.set(
      (hash(index, seed, 19) - 0.5) * 0.36,
      hash(index, seed, 23) * Math.PI * 2,
      (hash(index, seed, 29) - 0.5) * 0.36,
    );
    dummy.scale.set(
      sizeFactor * (0.85 + hash(index, seed, 31) * 1.35),
      sizeFactor * (0.55 + hash(index, seed, 37) * 0.9),
      sizeFactor * (0.75 + hash(index, seed, 41) * 1.15),
    );
    dummy.updateMatrix();
    meshes[materialIndex].setMatrixAt(instanceIndex, dummy.matrix);
    counts[materialIndex] += 1;
  }

  for (let index = 0; index < meshes.length; index += 1) {
    meshes[index].count = counts[index];
    meshes[index].instanceMatrix.needsUpdate = true;
    meshes[index].castShadow = true;
    meshes[index].receiveShadow = true;
    group.add(meshes[index]);
  }
  return group;
}

function createFlowerPetalGeometry(): THREE.BufferGeometry {
  const lengthSegments = 7;
  const widthSegments = 5;
  const positions: number[] = [];
  const indices: number[] = [];

  for (let lengthIndex = 0; lengthIndex <= lengthSegments; lengthIndex += 1) {
    const t = lengthIndex / lengthSegments;
    const width = 0.052 * Math.pow(Math.sin(Math.PI * t), 0.72) * (0.78 + 0.22 * t);
    for (let widthIndex = 0; widthIndex <= widthSegments; widthIndex += 1) {
      const across = (widthIndex / widthSegments) * 2 - 1;
      const x = across * width;
      const y = t * 0.13;
      const cup = 0.018 * Math.sin(Math.PI * t) + 0.012 * across * across;
      positions.push(x, y, cup);
      if (lengthIndex < lengthSegments && widthIndex < widthSegments) {
        const a = lengthIndex * (widthSegments + 1) + widthIndex;
        const b = a + widthSegments + 1;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.rotateX(-Math.PI / 2);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function createWildflowers(seed: number): THREE.Group {
  const group = new THREE.Group();
  group.name = "Sylvaria_Wildflowers";
  const stemMaterial = new THREE.MeshStandardMaterial({ color: "#526c3f", roughness: 1 });
  enableSylvariaGustWind(stemMaterial, 0.10);
  const petalMaterial = new THREE.MeshStandardMaterial({
    color: "#eee6d0",
    roughness: 0.86,
    side: THREE.DoubleSide,
  });
  enableSylvariaGustWind(petalMaterial, 0.045);
  const centerMaterial = new THREE.MeshStandardMaterial({ color: "#d5b45e", roughness: 0.9 });
  const stemGeometry = new THREE.CylinderGeometry(0.009, 0.014, 0.24, 5);
  const petalGeometry = createFlowerPetalGeometry();
  const centerGeometry = new THREE.SphereGeometry(0.035, 8, 6);
  const stems = new THREE.InstancedMesh(stemGeometry, stemMaterial, 560);
  const centers = new THREE.InstancedMesh(centerGeometry, centerMaterial, 560);
  const dummy = new THREE.Object3D();
  const palette = ["#eee8d8", "#e7d9a8", "#d9c6d5", "#e2bdb0"];
  const petals = new THREE.InstancedMesh(petalGeometry, petalMaterial, 560 * 5);
  let flowerCount = 0;
  let petalCount = 0;

  for (let index = 0; index < 1120 && flowerCount < 560; index += 1) {
    const x = (hash(index, seed, 3) - 0.5) * (WORLD_SIZE - 12);
    const z = (hash(index, seed, 7) - 0.5) * (WORLD_SIZE - 12);
    // Flowers appear in loose patches, leaving most of the forest floor understated.
    if (hash(index, seed, 13) > 0.54) continue;
    const nx = x / WORLD_SIZE;
    const nz = z / WORLD_SIZE;
    const groundY = sampleRelief(nx, nz);
    const sx = sampleRelief(nx + 0.005, nz) - groundY;
    const sz = sampleRelief(nx, nz + 0.005) - groundY;
    if (Math.hypot(sx, sz) > 0.48) continue;
    if (hash(index, seed, 61) < getOpenHabitatInfluence(x, z)) continue;

    const scale = 0.65 + hash(index, seed, 17) * 0.85;
    const stemHeight = 0.18 + hash(index, seed, 19) * 0.24;
    dummy.position.set(x, groundY + stemHeight * 0.5, z);
    dummy.rotation.set(0, hash(index, seed, 23) * Math.PI * 2, 0);
    dummy.scale.set(1, stemHeight / 0.24, 1);
    dummy.updateMatrix();
    stems.setMatrixAt(flowerCount, dummy.matrix);

    const flowerType = Math.floor(hash(index, seed, 29) * palette.length);
    const petalColor = new THREE.Color(palette[flowerType]);
    for (let petal = 0; petal < 5; petal += 1) {
      const angle = (petal / 5) * Math.PI * 2 + hash(index, seed, petal + 31) * 0.18;
      const radius = 0.035 * scale;
      dummy.position.set(
        x + Math.cos(angle) * radius,
        groundY + stemHeight + 0.008 * scale,
        z + Math.sin(angle) * radius,
      );
      dummy.rotation.set(0, Math.PI * 0.5 - angle, (hash(index, seed, petal + 41) - 0.5) * 0.16);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      petals.setMatrixAt(petalCount, dummy.matrix);
      petals.setColorAt(petalCount, petalColor);
      petalCount += 1;
    }
    dummy.position.set(x, groundY + stemHeight + 0.012 * scale, z);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    centers.setMatrixAt(flowerCount, dummy.matrix);
    flowerCount += 1;
  }

  stems.count = flowerCount;
  centers.count = flowerCount;
  stems.instanceMatrix.needsUpdate = true;
  centers.instanceMatrix.needsUpdate = true;
  petals.count = petalCount;
  petals.instanceMatrix.needsUpdate = true;
  if (petals.instanceColor) petals.instanceColor.needsUpdate = true;
  stems.castShadow = true;
  centers.castShadow = true;
  petals.castShadow = true;
  stems.receiveShadow = true;
  centers.receiveShadow = true;
  petals.receiveShadow = true;
  group.add(stems, centers, petals);
  return group;
}

function createForestFloor(seed: number): THREE.Group {
  const floor = new THREE.Group();
  floor.name = "Sylvaria_Forest_Floor";

  const rockTexture = createProceduralTexture(512, [
    [65, 67, 61], [91, 91, 82], [119, 115, 101], [77, 82, 76],
  ], 4, 307);
  const shrubTexture = createProceduralTexture(512, [
    [40, 65, 35], [57, 82, 43], [78, 99, 53], [91, 108, 61],
  ], 4, 311);
  const mossTexture = createProceduralTexture(512, [
    [43, 69, 38], [61, 88, 47], [82, 107, 58], [104, 121, 72],
  ], 5, 317);
  const rockMaterial = new THREE.MeshStandardMaterial({
    color: "#c2bfb1",
    map: rockTexture,
    bumpMap: rockTexture,
    bumpScale: 0.19,
    roughness: 0.96,
  });
  const shrubMaterial = new THREE.MeshStandardMaterial({
    color: "#a9b98b",
    map: shrubTexture,
    bumpMap: shrubTexture,
    bumpScale: 0.075,
    roughness: 0.98,
  });
  enableSylvariaGustWind(shrubMaterial, 0.28);
  const mossMaterial = new THREE.MeshStandardMaterial({
    color: "#a2b17d",
    map: mossTexture,
    roughness: 1,
  });
  const fernMaterial = new THREE.MeshStandardMaterial({
    color: "#587d48",
    side: THREE.DoubleSide,
    roughness: 0.94,
  });
  enableSylvariaGustWind(fernMaterial, 0.32);
  const mushroomStem = new THREE.MeshStandardMaterial({ color: "#c5b99d", roughness: 1 });
  const mushroomCap = new THREE.MeshStandardMaterial({ color: "#80664e", roughness: 0.95 });
  const grassMaterial = new THREE.MeshStandardMaterial({
    color: "#718052",
    side: THREE.DoubleSide,
    roughness: 1,
  });
  enableSylvariaGustWind(grassMaterial, 0.26);
  const leafMaterials = [
    new THREE.MeshStandardMaterial({ color: "#786b4c", side: THREE.DoubleSide, roughness: 1 }),
    new THREE.MeshStandardMaterial({ color: "#5e6946", side: THREE.DoubleSide, roughness: 1 }),
    new THREE.MeshStandardMaterial({ color: "#8a7955", side: THREE.DoubleSide, roughness: 1 }),
  ];

  addNaturalInstances(floor, createBroadleafGroundCover(), new THREE.MeshStandardMaterial({
    color: "#819b63",
    side: THREE.DoubleSide,
    roughness: 1,
  }), 980, seed + 29, 0.65, 1.55, 0.015);
  // Low moss cushions fill the spaces between larger forest-floor plants.
  addNaturalInstances(floor, createMossCushionGeometry(), mossMaterial, 460, seed + 67, 0.24, 0.82, 0.035);
  addNaturalInstances(floor, createIrregularRockGeometry(), rockMaterial, 520, seed + 1, 0.22, 1.45, 0.2, true);
  // Tiny pebbles scatter naturally around roots, moss and clearings.
  addNaturalInstances(floor, createIrregularRockGeometry(), rockMaterial, 1150, seed + 73, 0.055, 0.22, 0.035);
  addNaturalInstances(floor, createIrregularRockGeometry(), rockMaterial, 110, seed + 17, 1.05, 2.65, 0.38, true);
  const shrubCounts = [170, 150, 155, 145];
  for (let variant = 0; variant < shrubCounts.length; variant += 1) {
    addNaturalInstances(
      floor,
      createShrubGeometry(variant),
      shrubMaterial,
      shrubCounts[variant],
      seed + 2 + variant * 17,
      0.32,
      0.92,
      0.62,
      true,
    );
  }
  // Extra low undergrowth: small shrubs stay below the player's waist.
  for (let variant = 0; variant < 4; variant += 1) {
    addNaturalInstances(
      floor,
      createShrubGeometry(variant),
      shrubMaterial,
      210,
      seed + 101 + variant * 13,
      0.16,
      0.42,
      0.12,
    );
  }
  addNaturalInstances(floor, createFernGeometry(), fernMaterial, 760, seed + 3, 0.62, 1.12, 0.02);
  addNaturalInstances(floor, createGrassGeometry(), grassMaterial, 10000, seed + 21, 0.30, 0.76, 0.01);

  const leafGeometry = createLeafLitterGeometry();
  for (let materialIndex = 0; materialIndex < leafMaterials.length; materialIndex += 1) {
    const leaves = new THREE.InstancedMesh(leafGeometry, leafMaterials[materialIndex], 420);
    const leafDummy = new THREE.Object3D();
    for (let index = 0; index < 420; index += 1) {
      const x = (hash(index, seed + 31 + materialIndex, 3) - 0.5) * (WORLD_SIZE - 8);
      const z = (hash(index, seed + 31 + materialIndex, 7) - 0.5) * (WORLD_SIZE - 8);
      const groundY = sampleRelief(x / WORLD_SIZE, z / WORLD_SIZE);
      if (hash(index, seed + materialIndex, 71) < getOpenHabitatInfluence(x, z)) continue;
      const scale = 0.35 + hash(index, seed + 31 + materialIndex, 13) * 0.9;
      leafDummy.position.set(x, groundY + 0.018, z);
      leafDummy.rotation.set(-Math.PI / 2, hash(index, seed + 31 + materialIndex, 17) * Math.PI * 2, 0);
      leafDummy.scale.set(scale, scale * (0.45 + hash(index, seed + 31 + materialIndex, 19) * 0.5), scale);
      leafDummy.updateMatrix();
      leaves.setMatrixAt(index, leafDummy.matrix);
    }
    leaves.instanceMatrix.needsUpdate = true;
    leaves.receiveShadow = true;
    floor.add(leaves);
  }

  const stemGeometry = new THREE.CylinderGeometry(0.035, 0.055, 0.28, 7);
  const capGeometry = new THREE.SphereGeometry(1, 10, 7);
  const stems = new THREE.InstancedMesh(stemGeometry, mushroomStem, 130);
  const caps = new THREE.InstancedMesh(capGeometry, mushroomCap, 130);
  const dummy = new THREE.Object3D();
  let mushroomCount = 0;

  for (let index = 0; index < 260 && mushroomCount < 130; index += 1) {
    const x = (hash(index, seed + 9, 3) - 0.5) * (WORLD_SIZE - 10);
    const z = (hash(index, seed + 9, 7) - 0.5) * (WORLD_SIZE - 10);
    const groundY = sampleRelief(x / WORLD_SIZE, z / WORLD_SIZE);
    if (hash(index, seed + 9, 29) < getOpenHabitatInfluence(x, z)) continue;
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
  floor.add(createBerryPlants(seed + 41));
  floor.add(createWildflowers(seed + 53));
  floor.add(createFallenLogs(seed + 11));
  return floor;
}

function createOpenHabitat(
  centerX: number,
  centerZ: number,
  radiusX: number,
  radiusZ: number,
  seed: number,
  grassCount: number,
  flowerCount: number,
  grassColor: string,
  minGrassScale: number,
  maxGrassScale: number,
): THREE.Group {
  const habitat = new THREE.Group();
  const grassMaterial = new THREE.MeshStandardMaterial({
    color: grassColor,
    side: THREE.DoubleSide,
    roughness: 1,
  });
  enableSylvariaGustWind(grassMaterial, 0.26);
  const grass = new THREE.InstancedMesh(createGrassGeometry(), grassMaterial, grassCount);
  const dummy = new THREE.Object3D();
  let placedGrass = 0;

  for (let index = 0; index < grassCount * 3 && placedGrass < grassCount; index += 1) {
    const x = centerX + (hash(index, seed, 3) - 0.5) * radiusX * 2;
    const z = centerZ + (hash(index, seed, 7) - 0.5) * radiusZ * 2;
    const ellipse = ((x - centerX) / radiusX) ** 2 + ((z - centerZ) / radiusZ) ** 2;
    if (ellipse > 0.94 || hash(index, seed, 11) > 0.88) continue;
    const groundY = sampleRelief(x / WORLD_SIZE, z / WORLD_SIZE);
    const scale = minGrassScale + hash(index, seed, 13) * (maxGrassScale - minGrassScale);
    dummy.position.set(x, groundY + 0.015, z);
    dummy.rotation.y = hash(index, seed, 17) * Math.PI * 2;
    dummy.scale.set(scale * (0.82 + hash(index, seed, 19) * 0.34), scale, scale * (0.82 + hash(index, seed, 23) * 0.34));
    dummy.updateMatrix();
    grass.setMatrixAt(placedGrass, dummy.matrix);
    grass.setColorAt(placedGrass, new THREE.Color().setHSL(
      0.22 + hash(index, seed, 29) * 0.08,
      0.2 + hash(index, seed, 31) * 0.2,
      0.34 + hash(index, seed, 37) * 0.18,
    ));
    placedGrass += 1;
  }
  grass.count = placedGrass;
  grass.instanceMatrix.needsUpdate = true;
  if (grass.instanceColor) grass.instanceColor.needsUpdate = true;
  habitat.add(grass);

  const stemMaterial = new THREE.MeshStandardMaterial({ color: "#637b48", roughness: 1 });
  enableSylvariaGustWind(stemMaterial, 0.10);
  const petalMaterial = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.9 });
  enableSylvariaGustWind(petalMaterial, 0.045);
  const centerMaterial = new THREE.MeshStandardMaterial({ color: "#d5b45e", roughness: 0.9 });
  const stems = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.008, 0.012, 0.22, 5), stemMaterial, flowerCount);
  const petals = new THREE.InstancedMesh(createFlowerPetalGeometry(), petalMaterial, flowerCount * 5);
  const centers = new THREE.InstancedMesh(new THREE.SphereGeometry(0.032, 8, 6), centerMaterial, flowerCount);
  const flowerPalette = ["#eee8d8", "#e7d9a8", "#d9c6d5", "#e2bdb0"];
  let placedFlowers = 0;
  let placedPetals = 0;

  for (let index = 0; index < flowerCount * 3 && placedFlowers < flowerCount; index += 1) {
    const x = centerX + (hash(index, seed + 43, 3) - 0.5) * radiusX * 1.9;
    const z = centerZ + (hash(index, seed + 43, 7) - 0.5) * radiusZ * 1.9;
    const ellipse = ((x - centerX) / radiusX) ** 2 + ((z - centerZ) / radiusZ) ** 2;
    if (ellipse > 0.9) continue;
    const groundY = sampleRelief(x / WORLD_SIZE, z / WORLD_SIZE);
    const scale = 0.6 + hash(index, seed + 43, 13) * 0.8;
    const stemHeight = 0.16 + hash(index, seed + 43, 17) * 0.15;
    dummy.position.set(x, groundY + stemHeight * 0.5, z);
    dummy.rotation.set(0, hash(index, seed + 43, 19) * Math.PI * 2, 0);
    dummy.scale.set(1, stemHeight / 0.22, 1);
    dummy.updateMatrix();
    stems.setMatrixAt(placedFlowers, dummy.matrix);

    const flowerColor = new THREE.Color(flowerPalette[Math.floor(hash(index, seed + 43, 23) * flowerPalette.length)]);
    for (let petal = 0; petal < 5; petal += 1) {
      const angle = petal / 5 * Math.PI * 2 + hash(index, seed + 43, petal + 29) * 0.16;
      dummy.position.set(x + Math.cos(angle) * 0.035 * scale, groundY + stemHeight + 0.008, z + Math.sin(angle) * 0.035 * scale);
      dummy.rotation.set(0, Math.PI * 0.5 - angle, (hash(index, seed + 43, petal + 37) - 0.5) * 0.16);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      petals.setMatrixAt(placedPetals, dummy.matrix);
      petals.setColorAt(placedPetals, flowerColor);
      placedPetals += 1;
    }
    dummy.position.set(x, groundY + stemHeight + 0.012, z);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    centers.setMatrixAt(placedFlowers, dummy.matrix);
    placedFlowers += 1;
  }
  stems.count = placedFlowers;
  centers.count = placedFlowers;
  petals.count = placedPetals;
  stems.instanceMatrix.needsUpdate = true;
  centers.instanceMatrix.needsUpdate = true;
  petals.instanceMatrix.needsUpdate = true;
  if (petals.instanceColor) petals.instanceColor.needsUpdate = true;
  stems.castShadow = true;
  petals.castShadow = true;
  centers.castShadow = true;
  stems.receiveShadow = true;
  petals.receiveShadow = true;
  centers.receiveShadow = true;
  habitat.add(stems, petals, centers);
  return habitat;
}

function createEasternRockfall(): THREE.Group {
  const group = new THREE.Group();
  group.name = "Sylvaria_Eastern_Pass_Rockfall";
  const geometry = createIrregularRockGeometry();
  const material = new THREE.MeshStandardMaterial({
    color: "#77796f",
    roughness: 0.98,
    metalness: 0,
  });
  // Several interlocking fallen blocks close the excavated eastern passage.
  // Their positions deliberately span the full width of the cut.
  const blocks = [
    { x: 323, z: -22, sx: 11.5, sy: 7.2, sz: 10.0, ry: 0.35 },
    { x: 331, z: -10, sx: 10.2, sy: 8.4, sz: 11.8, ry: 1.1 },
    { x: 318, z: 3, sx: 12.0, sy: 7.8, sz: 9.4, ry: 2.0 },
    { x: 332, z: 17, sx: 11.2, sy: 7.5, sz: 11.6, ry: 0.7 },
    { x: 315, z: 25, sx: 9.8, sy: 6.7, sz: 9.2, ry: 1.8 },
    { x: 340, z: 2, sx: 7.5, sy: 5.8, sz: 8.2, ry: 2.5 },
    { x: 326, z: 0, sx: 8.8, sy: 5.8, sz: 7.6, ry: 0.2 },
  ];
  for (const block of blocks) {
    const rock = new THREE.Mesh(geometry, material);
    const ground = sampleRelief(block.x / WORLD_SIZE, block.z / WORLD_SIZE);
    rock.position.set(block.x, ground + block.sy * 0.42, block.z);
    rock.rotation.set(0.08 * Math.sin(block.ry), block.ry, 0.06 * Math.cos(block.ry));
    rock.scale.set(block.sx, block.sy, block.sz);
    rock.castShadow = true;
    rock.receiveShadow = true;
    group.add(rock);
  }
  return group;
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
  const groundNormalTexture = createGroundNormalTexture();
  const groundMaterial = new THREE.MeshStandardMaterial({
    map: groundTexture,
    normalMap: groundNormalTexture,
    normalScale: new THREE.Vector2(0.38, 0.38),
    bumpMap: groundTexture,
    bumpScale: 0.12,
    roughness: 0.96,
    metalness: 0,
    vertexColors: true,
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

  // Teinte le relief selon l'altitude et la pente : sols plus humides dans
  // les creux, herbe sur les pentes douces, roche sur les ruptures de pente.
  const terrainGeometry = terrain.geometry;
  const terrainPositions = terrainGeometry.getAttribute("position");
  const terrainNormals = terrainGeometry.getAttribute("normal");
  const terrainColors = new Float32Array(terrainPositions.count * 3);
  let minHeight = Number.POSITIVE_INFINITY;
  let maxHeight = Number.NEGATIVE_INFINITY;
  for (let index = 0; index < heights.length; index += 1) {
    minHeight = Math.min(minHeight, heights[index]);
    maxHeight = Math.max(maxHeight, heights[index]);
  }
  const wetSoil = new THREE.Color("#899779");
  const forestSoil = new THREE.Color("#b4b58a");
  const highGrass = new THREE.Color("#c6c18f");
  const exposedStone = new THREE.Color("#d0cbbb");
  const meadowGrass = new THREE.Color("#a8b879");
  const clearingGrass = new THREE.Color("#b7bd83");

  for (let index = 0; index < terrainPositions.count; index += 1) {
    const elevation = THREE.MathUtils.clamp(
      (terrainPositions.getY(index) - minHeight) / Math.max(0.001, maxHeight - minHeight),
      0,
      1,
    );
    const steepness = THREE.MathUtils.clamp(1 - terrainNormals.getY(index), 0, 1);
    const color = wetSoil.clone().lerp(forestSoil, THREE.MathUtils.smoothstep(elevation, 0.08, 0.52));
    color.lerp(highGrass, THREE.MathUtils.smoothstep(elevation, 0.55, 0.88) * 0.42);
    color.lerp(exposedStone, THREE.MathUtils.smoothstep(steepness, 0.22, 0.62) * 0.78);
    const worldX = terrainPositions.getX(index);
    const worldZ = terrainPositions.getZ(index);
    const mountainEdge = Math.max(Math.abs(worldX), Math.abs(worldZ));
    // Transition progressive : les contreforts gardent leur couvert végétal,
    // les pentes raides et les hautes crêtes exposent davantage la roche.
    const mountainBlend = THREE.MathUtils.smoothstep(mountainEdge, 218, 306);
    const exposedSlope = THREE.MathUtils.smoothstep(steepness, 0.12, 0.48);
    const highExposure = THREE.MathUtils.smoothstep(elevation, 0.54, 0.88);
    const rockyMassif = mountainBlend * (0.18 + exposedSlope * 0.66 + highExposure * 0.16);
    const stoneVariation = valueNoise(worldX * 0.032, worldZ * 0.032, 569) * 0.11;
    const mountainStone = new THREE.Color("#777a78").offsetHSL(0, -0.055, stoneVariation);
    color.lerp(mountainStone, THREE.MathUtils.clamp(rockyMassif, 0, 0.92));
    const meadowMask = ellipseInfluence(worldX, worldZ, MEADOW_LAYOUT.x, MEADOW_LAYOUT.z, MEADOW_LAYOUT.radiusX, MEADOW_LAYOUT.radiusZ);
    const clearingMask = ellipseInfluence(worldX, worldZ, CLEARING_LAYOUT.x, CLEARING_LAYOUT.z, CLEARING_LAYOUT.radiusX, CLEARING_LAYOUT.radiusZ);
    color.lerp(meadowGrass, meadowMask * 0.78);
    color.lerp(clearingGrass, clearingMask * 0.72);
    // Fine soil variation breaks up broad colour bands without adding artificial patches.
    const soilVariation = valueNoise(worldX * 0.075, worldZ * 0.075, 401) * 0.045;
    color.offsetHSL(0, 0.025 + Math.abs(soilVariation) * 0.08, soilVariation);
    const offset = index * 3;
    terrainColors[offset] = color.r;
    terrainColors[offset + 1] = color.g;
    terrainColors[offset + 2] = color.b;
  }

  terrainGeometry.setAttribute("color", new THREE.BufferAttribute(terrainColors, 3));
  group.add(terrain);
  group.add(createEasternRockfall());
  group.add(createWorldGrass(733));
  group.add(createMountainRockOutcrops(761));
  group.add(createForest(307));
  group.add(createForestFloor(619));
  group.add(createOpenHabitat(
    MEADOW_LAYOUT.x, MEADOW_LAYOUT.z, MEADOW_LAYOUT.radiusX, MEADOW_LAYOUT.radiusZ,
    821, 6500, 260, "#829b58", 0.42, 0.82,
  ));
  group.add(createOpenHabitat(
    CLEARING_LAYOUT.x, CLEARING_LAYOUT.z, CLEARING_LAYOUT.radiusX, CLEARING_LAYOUT.radiusZ,
    947, 3500, 150, "#9aa66b", 0.34, 0.72,
  ));
  group.add(createSylvariaPond({
    x: POND_LAYOUT.x,
    z: POND_LAYOUT.z,
    bankHeight: sampleBaseRelief(0, 0),
    radiusX: POND_LAYOUT.radiusX,
    radiusZ: POND_LAYOUT.radiusZ,
    depth: POND_LAYOUT.depth,
    sampleGroundHeight: (worldX, worldZ) => sampleRelief(worldX / WORLD_SIZE, worldZ / WORLD_SIZE),
    seed: 127,
  }));

  return group;
}

export function getSylvariaGroundHeight(worldX: number, worldZ: number): number {
  return sampleRelief(worldX / WORLD_SIZE, worldZ / WORLD_SIZE);
}