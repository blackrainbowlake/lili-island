import * as THREE from 'three';

const VERTEX_SHADER = /* glsl */ `
uniform float uTime;

varying vec3 vWorldPos;
varying float vWave;

void main() {
  vec3 pos = position;

  float t = uTime;
  float w1 = sin(pos.x * 0.34 + t * 0.95);
  float w2 = sin(pos.z * 0.46 - t * 1.25);
  float w3 = sin((pos.x + pos.z) * 0.21 + t * 0.65);
  float w4 = sin((pos.x * 0.72 - pos.z * 0.58) * 0.55 + t * 1.55);

  float wave = w1 * 0.05 + w2 * 0.04 + w3 * 0.03 + w4 * 0.018;
  pos.y += wave;
  vWave = wave;

  vec4 worldPosition = modelMatrix * vec4(pos, 1.0);
  vWorldPos = worldPosition.xyz;

  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}
`;

const FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;
uniform float uIslandScale;
uniform vec3 uShallow;
uniform vec3 uMid;
uniform vec3 uFar;
uniform vec3 uHorizon;
uniform vec3 uFoam;
uniform vec3 uSun;

varying vec3 vWorldPos;
varying float vWave;

float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

// Approximate signed distance to Purr Island's multi-lobe shoreline.
// Coordinates are in Three.js world space (X = east, Z = south; Z = -Sculpta Y).
// Negative inside the island, zero on the shoreline, positive in open water.
float sdIsland(vec2 p) {
  float s = max(uIslandScale, 0.001);
  vec2 q = p / s;

  float d = length(q) - 6.45;                                  // main
  d = smin(d, length(q - vec2(-3.8, 1.5)) - 3.35, 0.9);        // west lobe
  d = smin(d, length(q - vec2(3.9, 2.1)) - 3.25, 0.9);         // east lobe
  d = smin(d, length(q - vec2(0.0, -2.8)) - 4.15, 0.9);        // north lobe
  return d * s;
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

void main() {
  vec2 p = vWorldPos.xz;
  float t = uTime;
  float shore = sdIsland(p);
  float radial = length(p);

  // --------------------------------------------- depth color ramp
  float depthScale = max(1.0, uIslandScale * 0.72);
  float depthShallow = smoothstep(0.0, 3.8 * depthScale, shore);
  float depthMid = smoothstep(3.4 * depthScale, 19.0 * depthScale, shore);
  vec3 waterColor = mix(uShallow, uMid, depthShallow);
  waterColor = mix(waterColor, uFar, depthMid);

  // Seamless horizon blend into the soft daytime sky.
  float horizonMix = smoothstep(26.0 * depthScale, 72.0 * depthScale, radial);
  waterColor = mix(waterColor, uHorizon, horizonMix);

  // Soft drifting caustic shimmer over the shallows/mid water.
  float causticA = sin(p.x * 1.15 + t * 0.82 + sin(p.y * 0.7 + t * 0.4) * 1.1);
  float causticB = sin(p.y * 1.32 - t * 0.94 + sin(p.x * 0.62 - t * 0.5) * 1.1);
  float caustic = causticA * causticB;
  float causticMask = 1.0 - smoothstep(14.0 * depthScale, 46.0 * depthScale, radial);
  waterColor += uShallow * ((caustic * 0.5 + 0.5) * 0.08) * causticMask;

  // --------------------------------------------- shoreline foam
  float coastMask = smoothstep(0.0, 0.05, shore);

  // Breathing primary foam ring hugging the coast.
  float breath = 0.5 + 0.5 * sin(t * 1.25 + shore * 1.6);
  float foamEdge = 0.42 + 0.26 * breath;
  float primaryFoam = coastMask * (1.0 - smoothstep(foamEdge - 0.06, foamEdge + 0.12, shore));
  float foamNoise = valueNoise(p * 2.35 + vec2(t * 0.14, -t * 0.11));
  primaryFoam *= 0.5 + 0.5 * smoothstep(0.24, 0.74, foamNoise + 0.15 * breath);

  // Soft secondary ripple rings gently expanding outward.
  float ringA = 0.98 + 0.22 * sin(t * 0.82 + 0.5);
  float rippleA = (1.0 - smoothstep(0.0, 0.05, abs(shore - ringA))) * 0.34;
  rippleA *= smoothstep(0.2, 0.78, valueNoise(p * 1.7 - vec2(t * 0.1, t * 0.06)));

  float ringB = 1.62 + 0.34 * sin(t * 0.58 + 1.9);
  float rippleB = (1.0 - smoothstep(0.0, 0.07, abs(shore - ringB))) * 0.18;
  rippleB *= smoothstep(0.34, 0.82, valueNoise(p * 1.32 + vec2(t * 0.07, t * 0.09)));

  // Tiny extra foam flicks right at the waterline.
  float lace = coastMask * (1.0 - smoothstep(0.0, 0.16, shore));
  lace *= smoothstep(0.42, 0.8, valueNoise(p * 4.6 + vec2(t * 0.3, -t * 0.22))) * (0.45 + 0.25 * breath);

  float foamAmount = clamp(primaryFoam * 0.92 + rippleA + rippleB + lace * 0.55, 0.0, 1.0);
  waterColor = mix(waterColor, uFoam, foamAmount);

  // --------------------------------------------- sun sparkle glints
  float sparkleField = valueNoise(p * 3.15 + vec2(t * 0.32, -t * 0.21));
  float sparkleFlicker = 0.5 + 0.5 * sin(t * 2.3 + p.x * 3.1 + p.y * 2.4);
  float glint = smoothstep(0.78, 0.93, sparkleField) * smoothstep(0.15, 0.85, caustic) * sparkleFlicker;
  glint *= (1.0 - smoothstep(12.0 * depthScale, 48.0 * depthScale, radial)) * coastMask;
  waterColor += uSun * glint * 0.7;

  // Slight extra specular-like lift on wave crests far out (kept subtle).
  waterColor += uFar * smoothstep(0.05, 0.12, vWave) * 0.05 * (1.0 - horizonMix);

  float alpha = mix(0.9, 1.0, smoothstep(1.0, 32.0 * depthScale, radial));
  alpha = mix(alpha, 1.0, foamAmount * 0.75);

  gl_FragColor = vec4(waterColor, alpha);

  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export interface IslandWater {
  mesh: THREE.Mesh;
  update: (elapsed: number) => void;
  dispose: () => void;
}

export function createIslandWater(islandRadius = 6.45): IslandWater {
  const geometry = new THREE.PlaneGeometry(280, 280, 128, 128);
  geometry.rotateX(-Math.PI / 2);

  const uniforms = {
    uTime: { value: 0 },
    uIslandScale: { value: islandRadius / 6.45 },
    uShallow: { value: new THREE.Color('#6be5df') },
    uMid: { value: new THREE.Color('#2cb8db') },
    uFar: { value: new THREE.Color('#9fdff8') },
    uHorizon: { value: new THREE.Color('#cdeeff') },
    uFoam: { value: new THREE.Color('#fbffff') },
    uSun: { value: new THREE.Color('#fff8dc') },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    fog: false,
    side: THREE.FrontSide,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'island_water';
  mesh.position.y = -0.02;
  mesh.receiveShadow = false;
  mesh.castShadow = false;
  mesh.renderOrder = 0;

  let disposed = false;

  return {
    mesh,
    update: (elapsed: number) => {
      if (disposed) return;
      uniforms.uTime.value = elapsed;
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      geometry.dispose();
      material.dispose();
    },
  };
}
