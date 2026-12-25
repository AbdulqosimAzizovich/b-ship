import {
  BufferGeometry, Float32BufferAttribute, GLSL3, Mesh, NoBlending, OrthographicCamera, Scene, ShaderMaterial,
  type Blending, type IUniform, type WebGLRenderer, type WebGLRenderTarget,
} from 'three';

export type Uniforms = Record<string, IUniform>;

const vertexShader = /* glsl */ `
  out vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/** One shader drawn over a whole render target. */
export class Pass {
  readonly material: ShaderMaterial;
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera();
  private readonly geometry = new BufferGeometry();

  constructor(fragmentShader: string, uniforms: Uniforms, defines: Record<string, string | number> = {}, blending: Blending = NoBlending) {
    this.material = new ShaderMaterial({
      glslVersion: GLSL3, vertexShader, fragmentShader, uniforms, defines, blending, depthTest: false, depthWrite: false,
      transparent: blending !== NoBlending,
    });
    // A single oversized triangle covers the target without a seam down the middle.
    this.geometry.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const mesh = new Mesh(this.geometry, this.material);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  get parts(): readonly [Scene, OrthographicCamera] {
    return [this.scene, this.camera];
  }

  render(gl: WebGLRenderer, target: WebGLRenderTarget | null, layer = 0): void {
    const { autoClear } = gl;
    // Every pixel is about to be painted, and some passes blend with what is already there.
    gl.autoClear = false;
    gl.setRenderTarget(target, layer);
    gl.render(this.scene, this.camera);
    gl.autoClear = autoClear;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
