import * as THREE from "three";

const sylvariaWindClock = { value: 0 };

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

      // Rafales larges qui traversent la zone, avec une montée et une retombée douces.
      float windPhase = uSylvariaWindTime * 0.72
        - dot(windWorldPosition.xz, vec2(0.017, 0.011))
        + sin(dot(windWorldPosition.xz, vec2(0.006, -0.009))) * 0.42;
      float gustPulse = smoothstep(-0.52, 0.82, sin(windPhase));
      float gustShape = gustPulse * gustPulse * (3.0 - 2.0 * gustPulse);
      float quietSway = 0.10 + 0.90 * gustShape;

      // Le mouvement augmente vers les extrémités, avec un léger retard le long des tiges.
      // Ancrage strict au pied des brins : aucune translation du sol ou des racines.
      float heightMask = smoothstep(0.015, 0.68, position.y);
      float localWave = sin(windPhase - position.y * 1.7 + windWorldPosition.x * 0.025);
      float bend = ${strength.toFixed(4)} * heightMask * quietSway;
      vec2 windDirection = normalize(vec2(0.83, 0.56) + vec2(localWave * 0.10, -localWave * 0.08));
      vec3 windWorldOffset = vec3(windDirection.x, 0.0, windDirection.y) * bend;

      // Convertit le déplacement du monde vers l'espace local, y compris pour les instances.
      mat3 windBasis = mat3(windModelMatrix);
      vec3 windScale = vec3(length(windBasis[0]), length(windBasis[1]), length(windBasis[2]));
      mat3 windRotation = mat3(
        windBasis[0] / max(windScale.x, 0.0001),
        windBasis[1] / max(windScale.y, 0.0001),
        windBasis[2] / max(windScale.z, 0.0001)
      );
      transformed += (transpose(windRotation) * windWorldOffset) / max(windScale, vec3(0.0001));`;

    shader.vertexShader = shader.vertexShader.replace("#include <begin_vertex>", windCode);
    material.userData.sylvariaWindShader = shader;
  };

  material.customProgramCacheKey = () => `sylvaria-gust-wind-v3-${strength.toFixed(4)}`;
}
