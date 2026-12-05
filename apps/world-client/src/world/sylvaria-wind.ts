import * as THREE from "three";

const sylvariaWindClock = { value: 0 };

/**
 * Une rafale se déplace dans le paysage, monte progressivement, puis retombe.
 * Le même champ anime les arbres, les buissons et les plantes basses.
 */
export function updateSylvariaWind(timeSeconds: number): void {
  sylvariaWindClock.value = timeSeconds;
}

export function enableSylvariaGustWind(
  material: THREE.MeshStandardMaterial,
  strength: number,
): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSylvariaWindTime = sylvariaWindClock;
    shader.vertexShader = shader.vertexShader.replace(
      "#include <common>",
      "#include <common>\nuniform float uSylvariaWindTime;",
    );

    const windCode = `#include <begin_vertex>
      mat4 windModelMatrix = modelMatrix;
      #ifdef USE_INSTANCING
        windModelMatrix = modelMatrix * instanceMatrix;
      #endif
      vec3 windWorldPosition = (windModelMatrix * vec4(position, 1.0)).xyz;

      // La phase se déplace dans une direction commune à tout le paysage.
      float gustPhase = dot(windWorldPosition.xz, vec2(0.0105, 0.0065)) - uSylvariaWindTime * 0.42;
      float gustWave = max(0.0, sin(gustPhase));
      // Puissance élevée : départ et retour au calme progressifs, sans à-coups.
      float gustEnvelope = pow(gustWave, 2.8);
      float slowVariation = 0.84 + 0.16 * sin(uSylvariaWindTime * 0.22 + gustPhase * 0.21);
      float heightMask = pow(clamp(position.y * 0.68 + 0.38, 0.0, 1.0), 1.25);
      float flutter = sin(uSylvariaWindTime * 1.25 + windWorldPosition.x * 0.075 + windWorldPosition.z * 0.061);
      float bend = ${strength.toFixed(4)} * heightMask * gustEnvelope * slowVariation;
      vec3 windWorldOffset = vec3(0.83, 0.0, 0.56) * bend;
      windWorldOffset += vec3(-0.56, 0.0, 0.83) * bend * flutter * 0.09;

      // Retrouve l'orientation et l'échelle de l'instance sans inverser une matrice complète.
      mat3 windBasis = mat3(windModelMatrix);
      vec3 windScale = vec3(
        length(windBasis[0]),
        length(windBasis[1]),
        length(windBasis[2])
      );
      mat3 windRotation = mat3(
        windBasis[0] / max(windScale.x, 0.0001),
        windBasis[1] / max(windScale.y, 0.0001),
        windBasis[2] / max(windScale.z, 0.0001)
      );
      transformed += (transpose(windRotation) * windWorldOffset) / max(windScale, vec3(0.0001));`;

    shader.vertexShader = shader.vertexShader.replace(
      "#include <begin_vertex>",
      windCode,
    );
    material.userData.sylvariaWindShader = shader;
  };

  material.customProgramCacheKey = () => `sylvaria-gust-wind-v2-${strength.toFixed(4)}`;
}
