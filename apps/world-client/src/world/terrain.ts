import * as THREE from "three";

/**
 * Height samples for a regular terrain grid.
 * Samples are read row by row along Z, with (segmentsX + 1) values per row.
 * Heights are world-space Y coordinates.
 */
export interface HeightfieldData {
  width: number;
  depth: number;
  segmentsX: number;
  segmentsZ: number;
  heights: ArrayLike<number>;
}

/**
 * Builds a terrain mesh from explicit height data.
 *
 * This function deliberately does not generate terrain, biomes, rivers,
 * vegetation, landmarks or spatial layouts. Those must come from approved
 * Sylvaria map data or an authored 3D asset.
 */
export function createHeightfieldTerrain(
  data: HeightfieldData,
  material: THREE.Material,
): THREE.Mesh<THREE.BufferGeometry, THREE.Material> {
  const {
    width,
    depth,
    segmentsX,
    segmentsZ,
    heights,
  } = data;

  if (!Number.isFinite(width) || width <= 0) {
    throw new Error("La largeur du terrain doit être un nombre positif.");
  }
  if (!Number.isFinite(depth) || depth <= 0) {
    throw new Error("La profondeur du terrain doit être un nombre positif.");
  }
  if (!Number.isInteger(segmentsX) || segmentsX < 1) {
    throw new Error("segmentsX doit être un entier supérieur ou égal à 1.");
  }
  if (!Number.isInteger(segmentsZ) || segmentsZ < 1) {
    throw new Error("segmentsZ doit être un entier supérieur ou égal à 1.");
  }

  const columns = segmentsX + 1;
  const rows = segmentsZ + 1;
  const expectedSamples = columns * rows;

  if (heights.length !== expectedSamples) {
    throw new Error(
      `Le heightmap doit contenir ${expectedSamples} valeurs (reçu : ${heights.length}).`,
    );
  }

  const positions = new Float32Array(expectedSamples * 3);
  const uvs = new Float32Array(expectedSamples * 2);
  const indices: number[] = [];

  for (let z = 0; z < rows; z += 1) {
    for (let x = 0; x < columns; x += 1) {
      const sampleIndex = z * columns + x;
      const height = heights[sampleIndex];

      if (!Number.isFinite(height)) {
        throw new Error(`Hauteur invalide à l'échantillon ${sampleIndex}.`);
      }

      const vertexIndex = sampleIndex * 3;
      positions[vertexIndex] = (x / segmentsX - 0.5) * width;
      positions[vertexIndex + 1] = height;
      positions[vertexIndex + 2] = (z / segmentsZ - 0.5) * depth;

      const uvIndex = sampleIndex * 2;
      uvs[uvIndex] = x / segmentsX;
      uvs[uvIndex + 1] = 1 - z / segmentsZ;
    }
  }

  for (let z = 0; z < segmentsZ; z += 1) {
    for (let x = 0; x < segmentsX; x += 1) {
      const topLeft = z * columns + x;
      const bottomLeft = topLeft + columns;
      const topRight = topLeft + 1;
      const bottomRight = bottomLeft + 1;

      // Winding order keeps the visible face oriented upward.
      indices.push(
        topLeft, bottomLeft, topRight,
        bottomLeft, bottomRight, topRight,
      );
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(positions, 3),
  );
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  const terrain = new THREE.Mesh(geometry, material);
  terrain.name = "Sylvaria_Heightfield";
  terrain.receiveShadow = true;
  terrain.castShadow = true;

  return terrain;
}
