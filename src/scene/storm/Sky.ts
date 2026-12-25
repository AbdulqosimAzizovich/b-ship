import { BufferGeometry, Float32BufferAttribute, GLSL3, Matrix4, Mesh, ShaderMaterial } from 'three';
import { ATMOSPHERE, COMMON, type Atmosphere } from './atmosphere';

const vertexShader = /* glsl */ `
  uniform mat4 uUnproject;
  out vec3 vRay;
  void main() {
    vec4 far = uUnproject * vec4(position.xy, 1.0, 1.0);
    vRay = far.xyz / far.w - cameraPosition;
    gl_Position = vec4(position.xy, 1.0, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  in vec3 vRay;
  out vec4 result;
  ${COMMON}
  ${ATMOSPHERE}
  void main() {
    vec3 d = normalize(vRay);
    vec3 colour = skyLight(d, 0.0);
    if (uRain > 0.01 && d.y < 0.2) {
      // Sheets of rain hang below the clouds and drift with the wind.
      float lean = atan(d.x, -d.z) + d.y * 0.5 * uWind;
      float veil = valueNoise(vec2(lean * 26.0 - uTime * 0.05, d.y * 3.0)) * 0.6 + valueNoise(vec2(lean * 71.0 - uTime * 0.12, d.y * 6.0)) * 0.4;
      colour = mix(colour, hazeLight(d) * mix(0.82, 1.22, veil), uRain * smoothstep(0.2, 0.0, d.y) * 0.62);
    }
    // The sun itself, wherever the clouds let it through.
    float open = textureLod(uClouds, windowUv(d), 0.0).a;
    float off = acos(clamp(dot(d, uSunDir), -1.0, 1.0)) * sqrt(uGlare);
    colour += uSunTint * vec3(1.0, 0.86, 0.66) * open * open * (16.0 * smoothstep(0.0098, 0.0082, off) + 1.1 * exp(-off * 40.0));
    result = vec4(max(colour, 0.0), mix(0.3, 1.0, smoothstep(0.16, 0.02, d.y)));
  }
`;

/** Backdrop at infinite distance. Drawn after everything solid, so hidden pixels cost nothing. */
export class Sky {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  readonly unproject = { value: new Matrix4() };

  constructor(air: Atmosphere) {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const material = new ShaderMaterial({
      glslVersion: GLSL3, vertexShader, fragmentShader, uniforms: { ...air, uUnproject: this.unproject }, depthWrite: false,
    });
    this.mesh = new Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
