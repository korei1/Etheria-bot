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
  /** Optional irregularity seed for a repeatable shoreline. */
  seed?: number;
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

function createShoreGeometry(
  radiusX: number,
  radiusZ: number,
  seed: number,
): THREE.BufferGeometry {
  const segments = 96;
  const rings = 7;
  const positions: number[] = [];
  const indices: number[] = [];

  for (let ring = 0; ring <= rings; ring += 1) {
    const t = ring / rings;
    for (let segment = 0; segment <= segments; segment += 1) {
      const angle = (segment / segments) * Math.PI * 2;
      const inner = 0.94 + pondNoise(angle, seed) * 0.45;
      const outer = 1.18 + pondNoise(angle, seed + 17);
      const radius = THREE.MathUtils.lerp(inner, outer, t);
      const x = Math.cos(angle) * radiusX * radius;
      const z = Math.sin(angle) * radiusZ * radius;
      const y = THREE.MathUtils.lerp(-0.2, 0, t) + Math.sin(t * Math.PI) * 0.025;
      positions.push(x, y, z);

      if (ring < rings && segment < segments) {
        const a = ring * (segments + 1) + segment;
        const b = a + segments + 1;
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

/**
 * Builds a reusable pond assembly (basin bed, sloped muddy margin and water).
 * It is not inserted into Sylvaria automatically: no pond position has been
 * approved in the current world layout. The terrain heightfield must be carved
 * at the chosen coordinates before this group is added to the scene.
 */
export function createSylvariaPond(options: SylvariaPondOptions): THREE.Group {
  const {
    x,
    z,
    bankHeight,
    radiusX,
    radiusZ,
    depth = 1.35,
    seed = 23,
  } = options;

  if (radiusX <= 0 || radiusZ <= 0 || depth <= 0) {
    throw new Error("Les dimensions et la profondeur de l'étang doivent être positives.");
  }

  const pond = new THREE.Group();
  pond.name = "Sylvaria_Pond";
  pond.position.set(x, bankHeight, z);
  pond.userData.waterLevel = -depth * 0.28;
  pond.userData.basinDepth = depth;

  const bed = new THREE.Mesh(
    new THREE.CircleGeometry(1, 96),
    new THREE.MeshStandardMaterial({
      color: "#46564a",
      roughness: 1,
      side: THREE.DoubleSide,
    }),
  );
  bed.rotation.x = -Math.PI / 2;
  bed.position.y = -depth;
  bed.scale.set(radiusX * 0.93, radiusZ * 0.93, 1);
  bed.receiveShadow = true;

  const shore = new THREE.Mesh(
    createShoreGeometry(radiusX, radiusZ, seed),
    new THREE.MeshStandardMaterial({
      color: "#77735b",
      roughness: 1,
      side: THREE.DoubleSide,
    }),
  );
  shore.receiveShadow = true;

  const water = new THREE.Mesh(
    createWaterGeometry(radiusX * 0.92, radiusZ * 0.92, seed),
    new THREE.MeshPhysicalMaterial({
      color: "#789b98",
      roughness: 0.19,
      metalness: 0.04,
      clearcoat: 0.72,
      clearcoatRoughness: 0.16,
      transparent: true,
      opacity: 0.84,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  water.position.y = -depth * 0.28;
  water.renderOrder = 2;
  water.receiveShadow = true;

  pond.add(bed, shore, water);
  return pond;
}
