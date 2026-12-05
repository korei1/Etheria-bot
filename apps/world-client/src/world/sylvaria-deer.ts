import * as THREE from "three";

type Section = { t: number; width: number; height: number; centerY: number; centerZ: number };

function makeLoft(
  sections: Section[],
  radialSegments = 24,
  longitudinalSegments = 48,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(
    sections.map((section) => new THREE.Vector3(section.width, section.centerY, section.centerZ)),
    false,
    "catmullrom",
    0.35,
  );
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const sample = (t: number): Section => {
    const scaled = t * (sections.length - 1);
    const index = Math.min(sections.length - 2, Math.floor(scaled));
    const local = scaled - index;
    const a = sections[index];
    const b = sections[index + 1];
    const eased = local * local * (3 - 2 * local);
    return {
      t,
      width: THREE.MathUtils.lerp(a.width, b.width, eased),
      height: THREE.MathUtils.lerp(a.height, b.height, eased),
      centerY: THREE.MathUtils.lerp(a.centerY, b.centerY, eased),
      centerZ: THREE.MathUtils.lerp(a.centerZ, b.centerZ, eased),
    };
  };

  for (let row = 0; row <= longitudinalSegments; row += 1) {
    const section = sample(row / longitudinalSegments);
    const previous = sample(Math.max(0, row / longitudinalSegments - 0.002));
    const next = sample(Math.min(1, row / longitudinalSegments + 0.002));
    const tangent = new THREE.Vector3(0, next.centerY - previous.centerY, next.centerZ - previous.centerZ).normalize();
    const normal = new THREE.Vector3(0, -tangent.z, tangent.y).normalize();
    for (let column = 0; column <= radialSegments; column += 1) {
      const angle = (column / radialSegments) * Math.PI * 2;
      const side = Math.cos(angle) * section.width;
      const vertical = Math.sin(angle) * section.height;
      positions.push(
        side,
        section.centerY + normal.y * vertical,
        section.centerZ + normal.z * vertical,
      );
      uvs.push(column / radialSegments, row / longitudinalSegments);
      if (row < longitudinalSegments && column < radialSegments) {
        const a = row * (radialSegments + 1) + column;
        const b = a + radialSegments + 1;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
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

function makeOrganicTube(
  points: THREE.Vector3[],
  radii: number[],
  radialSegments = 10,
  tubularSegments = 28,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points, false, "centripetal");
  const frames = curve.computeFrenetFrames(tubularSegments, false);
  const positions: number[] = [];
  const indices: number[] = [];
  const uvs: number[] = [];
  for (let i = 0; i <= tubularSegments; i += 1) {
    const t = i / tubularSegments;
    const scaled = t * (radii.length - 1);
    const ri = Math.min(radii.length - 2, Math.floor(scaled));
    const radius = THREE.MathUtils.lerp(radii[ri], radii[ri + 1], scaled - ri);
    const center = curve.getPointAt(t);
    for (let j = 0; j <= radialSegments; j += 1) {
      const angle = (j / radialSegments) * Math.PI * 2;
      const normal = frames.normals[i].clone().multiplyScalar(Math.cos(angle));
      const binormal = frames.binormals[i].clone().multiplyScalar(Math.sin(angle));
      const offset = normal.add(binormal).multiplyScalar(radius);
      positions.push(center.x + offset.x, center.y + offset.y, center.z + offset.z);
      uvs.push(j / radialSegments, t);
      if (i < tubularSegments && j < radialSegments) {
        const a = i * (radialSegments + 1) + j;
        const b = a + radialSegments + 1;
        indices.push(a, a + 1, b, b, a + 1, b + 1);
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

function makeFurTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Impossible de créer la texture du pelage du cerf.");
  context.fillStyle = "#98704c";
  context.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 17000; i += 1) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const light = Math.random() > 0.53;
    context.strokeStyle = light ? "rgba(224,190,145,0.18)" : "rgba(57,38,25,0.14)";
    context.lineWidth = 0.5 + Math.random() * 1.1;
    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(x + (Math.random() - 0.5) * 2.5, y + 3 + Math.random() * 6);
    context.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2.2, 1.5);
  texture.anisotropy = 4;
  return texture;
}

function makeMaterial(color: string, roughness = 0.92): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness });
}

export function createSylvariaDeer(groundHeight: (x: number, z: number) => number): THREE.Group {
  const deer = new THREE.Group();
  deer.name = "Sylvaria_Wild_Deer";
  const coatTexture = makeFurTexture();
  const coat = new THREE.MeshStandardMaterial({
    color: "#c08a5a",
    map: coatTexture,
    roughness: 0.96,
  });
  const coatLight = makeMaterial("#d6ad7e");
  const coatShadow = makeMaterial("#795238");
  const cream = makeMaterial("#ead9bd");
  const hoof = makeMaterial("#40352d", 0.82);
  const antler = makeMaterial("#c7b18b", 0.88);
  const eye = new THREE.MeshPhysicalMaterial({
    color: "#241a15",
    roughness: 0.18,
    clearcoat: 0.8,
    clearcoatRoughness: 0.12,
  });
  const nose = makeMaterial("#49352c", 0.55);

  // Corps fuselé, avec une ligne de dos légèrement arquée et un poitrail profond.
  const torso = new THREE.Mesh(makeLoft([
    { t: 0, width: 0.03, height: 0.04, centerY: 1.25, centerZ: -0.78 },
    { t: 0.18, width: 0.34, height: 0.43, centerY: 1.31, centerZ: -0.55 },
    { t: 0.42, width: 0.48, height: 0.53, centerY: 1.34, centerZ: -0.12 },
    { t: 0.68, width: 0.43, height: 0.49, centerY: 1.31, centerZ: 0.34 },
    { t: 0.86, width: 0.29, height: 0.37, centerY: 1.28, centerZ: 0.68 },
    { t: 1, width: 0.04, height: 0.06, centerY: 1.25, centerZ: 0.88 },
  ], 40, 64), coat);
  torso.castShadow = true;
  torso.receiveShadow = true;
  deer.add(torso);

  // Poitrine et dessous du ventre, raccordés au volume principal.
  const chest = new THREE.Mesh(makeLoft([
    { t: 0, width: 0.05, height: 0.06, centerY: 1.23, centerZ: 0.7 },
    { t: 0.25, width: 0.26, height: 0.31, centerY: 1.08, centerZ: 0.48 },
    { t: 0.65, width: 0.30, height: 0.34, centerY: 1.04, centerZ: 0.18 },
    { t: 1, width: 0.04, height: 0.05, centerY: 1.08, centerZ: -0.03 },
  ], 32, 36), coatLight);
  chest.castShadow = true;
  deer.add(chest);

  // Cou incliné vers l'avant, puis tête allongée : surfaces continues et lissées.
  const neck = new THREE.Mesh(makeOrganicTube([
    new THREE.Vector3(0, 1.35, 0.56),
    new THREE.Vector3(0, 1.55, 0.82),
    new THREE.Vector3(0, 1.88, 1.03),
    new THREE.Vector3(0, 2.12, 1.17),
    new THREE.Vector3(0, 2.19, 1.28),
  ], [0.34, 0.30, 0.235, 0.18, 0.13], 24, 40), coat);
  neck.castShadow = true;
  neck.receiveShadow = true;
  deer.add(neck);

  const head = new THREE.Mesh(makeLoft([
    { t: 0, width: 0.025, height: 0.03, centerY: 2.10, centerZ: 1.12 },
    { t: 0.22, width: 0.16, height: 0.19, centerY: 2.18, centerZ: 1.28 },
    { t: 0.48, width: 0.19, height: 0.19, centerY: 2.14, centerZ: 1.49 },
    { t: 0.74, width: 0.125, height: 0.13, centerY: 2.02, centerZ: 1.69 },
    { t: 0.93, width: 0.075, height: 0.085, centerY: 1.96, centerZ: 1.82 },
    { t: 1, width: 0.025, height: 0.035, centerY: 1.96, centerZ: 1.86 },
  ], 28, 44), coatLight);
  head.castShadow = true;
  head.receiveShadow = true;
  deer.add(head);

  // Museau sombre et menton crème.
  const muzzle = new THREE.Mesh(makeOrganicTube([
    new THREE.Vector3(0, 2.01, 1.61),
    new THREE.Vector3(0, 1.99, 1.73),
    new THREE.Vector3(0, 1.96, 1.84),
    new THREE.Vector3(0, 1.95, 1.91),
  ], [0.105, 0.085, 0.067, 0.045], 18, 22), coatLight);
  deer.add(muzzle);
  const noseMesh = new THREE.Mesh(new THREE.SphereGeometry(0.074, 20, 14), nose);
  noseMesh.position.set(0, 1.96, 1.91);
  noseMesh.scale.set(1.05, 0.72, 0.78);
  deer.add(noseMesh);

  const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.105, 20, 14), cream);
  jaw.position.set(0, 1.91, 1.71);
  jaw.scale.set(0.75, 0.58, 1.25);
  deer.add(jaw);

  // Oreilles longues, modelées en feuilles courbes à double surface.
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(makeOrganicTube([
      new THREE.Vector3(side * 0.12, 2.22, 1.25),
      new THREE.Vector3(side * 0.27, 2.31, 1.23),
      new THREE.Vector3(side * 0.46, 2.34, 1.18),
      new THREE.Vector3(side * 0.60, 2.30, 1.12),
    ], [0.075, 0.067, 0.043, 0.008], 12, 22), coat);
    ear.scale.set(1, 0.78, 1.35);
    deer.add(ear);
    const innerEar = new THREE.Mesh(makeOrganicTube([
      new THREE.Vector3(side * 0.20, 2.275, 1.285),
      new THREE.Vector3(side * 0.36, 2.32, 1.245),
      new THREE.Vector3(side * 0.51, 2.325, 1.19),
    ], [0.025, 0.03, 0.006], 8, 16), coatShadow);
    deer.add(innerEar);

    const eyeMesh = new THREE.Mesh(new THREE.SphereGeometry(0.043, 20, 16), eye);
    eyeMesh.position.set(side * 0.174, 2.205, 1.46);
    eyeMesh.scale.set(0.8, 1, 0.62);
    deer.add(eyeMesh);
    const eyeGlint = new THREE.Mesh(new THREE.SphereGeometry(0.012, 10, 8), cream);
    eyeGlint.position.set(side * 0.188, 2.222, 1.485);
    deer.add(eyeGlint);

    // Bois ramifiés : plusieurs courbes effilées, sans segments anguleux.
    const antlerBase = new THREE.Vector3(side * 0.105, 2.30, 1.22);
    const mainBeam = new THREE.Mesh(makeOrganicTube([
      antlerBase,
      new THREE.Vector3(side * 0.16, 2.48, 1.20),
      new THREE.Vector3(side * 0.25, 2.68, 1.16),
      new THREE.Vector3(side * 0.39, 2.82, 1.10),
      new THREE.Vector3(side * 0.48, 2.98, 1.04),
    ], [0.075, 0.065, 0.052, 0.032, 0.006], 12, 30), antler);
    mainBeam.castShadow = true;
    deer.add(mainBeam);
    const tines = [
      [
        new THREE.Vector3(side * 0.21, 2.57, 1.17),
        new THREE.Vector3(side * 0.12, 2.72, 1.16),
        new THREE.Vector3(side * 0.10, 2.87, 1.14),
      ],
      [
        new THREE.Vector3(side * 0.31, 2.70, 1.13),
        new THREE.Vector3(side * 0.31, 2.87, 1.11),
        new THREE.Vector3(side * 0.27, 3.00, 1.10),
      ],
      [
        new THREE.Vector3(side * 0.40, 2.82, 1.08),
        new THREE.Vector3(side * 0.54, 2.91, 1.02),
        new THREE.Vector3(side * 0.61, 3.04, 0.99),
      ],
    ];
    for (const tine of tines) {
      const branch = new THREE.Mesh(makeOrganicTube(tine, [0.044, 0.027, 0.004], 10, 20), antler);
      branch.castShadow = true;
      deer.add(branch);
    }
  }

  // Quatre membres anatomiques : volumes continus, articulations et sabots.
  const legSpecs = [
    { x: -0.29, z: 0.56, front: true },
    { x: 0.29, z: 0.56, front: true },
    { x: -0.30, z: -0.59, front: false },
    { x: 0.30, z: -0.59, front: false },
  ];
  for (const leg of legSpecs) {
    const kneeY = leg.front ? 0.72 : 0.76;
    const hockY = leg.front ? 0.37 : 0.43;
    const upper = new THREE.Mesh(makeOrganicTube([
      new THREE.Vector3(leg.x, 1.25, leg.z),
      new THREE.Vector3(leg.x * 1.02, 1.03, leg.z + (leg.front ? 0.02 : -0.06)),
      new THREE.Vector3(leg.x * 0.98, kneeY, leg.z + (leg.front ? 0.04 : -0.11)),
    ], [0.17, 0.125, 0.078], 16, 24), coat);
    upper.castShadow = true;
    deer.add(upper);
    const lower = new THREE.Mesh(makeOrganicTube([
      new THREE.Vector3(leg.x * 0.98, kneeY, leg.z + (leg.front ? 0.04 : -0.11)),
      new THREE.Vector3(leg.x * 0.96, hockY, leg.z + (leg.front ? 0.06 : -0.18)),
      new THREE.Vector3(leg.x * 0.94, 0.12, leg.z + (leg.front ? 0.08 : -0.20)),
    ], [0.078, 0.047, 0.038], 14, 24), coatLight);
    lower.castShadow = true;
    deer.add(lower);
    const fetlock = new THREE.Mesh(makeOrganicTube([
      new THREE.Vector3(leg.x * 0.94, 0.19, leg.z + (leg.front ? 0.08 : -0.20)),
      new THREE.Vector3(leg.x * 0.94, 0.10, leg.z + (leg.front ? 0.08 : -0.20)),
    ], [0.047, 0.05], 12, 10), coatShadow);
    deer.add(fetlock);
    const hoofMesh = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 12), hoof);
    hoofMesh.position.set(leg.x * 0.94, 0.075, leg.z + (leg.front ? 0.12 : -0.16));
    hoofMesh.scale.set(0.82, 0.68, 1.35);
    deer.add(hoofMesh);
    // Fente subtile entre les deux onglons.
    const cleft = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.055, 0.10), coatShadow);
    cleft.position.set(leg.x * 0.94, 0.078, leg.z + (leg.front ? 0.12 : -0.16));
    deer.add(cleft);
  }

  // Queue courte, dessous clair et taches de robe discrètes.
  const tail = new THREE.Mesh(makeOrganicTube([
    new THREE.Vector3(0, 1.38, -0.72),
    new THREE.Vector3(0, 1.30, -0.88),
    new THREE.Vector3(0, 1.18, -0.99),
  ], [0.095, 0.075, 0.018], 12, 18), cream);
  deer.add(tail);
  for (let i = 0; i < 18; i += 1) {
    const x = ((i * 7) % 9 - 4) * 0.073;
    const z = -0.52 + ((i * 11) % 7) * 0.115;
    const y = 1.76 + ((i * 5) % 4) * 0.035;
    const spot = new THREE.Mesh(new THREE.SphereGeometry(0.018 + (i % 3) * 0.004, 8, 6), cream);
    spot.position.set(x, y, z);
    spot.scale.set(0.8, 0.4, 1.7);
    deer.add(spot);
  }

  deer.scale.setScalar(0.92);
  const worldX = 24.5;
  const worldZ = -5.5;
  deer.position.set(worldX, groundHeight(worldX, worldZ), worldZ);
  deer.rotation.y = -Math.PI / 2;
  deer.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      object.castShadow = true;
      object.receiveShadow = true;
      if (object.geometry instanceof THREE.BufferGeometry) {
        object.geometry.computeVertexNormals();
      }
    }
  });
  return deer;
}
