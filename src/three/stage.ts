import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js'
import { RENDER_TIERS, type Quality } from '../quality'

// Shared studio renderer setup for the 3D book preview, mirroring Vihko's
// quality tiers (pixel ratio cap, MSAA/HDR composer, soft shadow map) and
// render-on-demand frame pump.

export class FramePump {
  private raf = 0
  private live = false
  constructor(private frame: (now: number) => boolean) {}

  start(): void {
    this.live = true
    this.wake()
  }

  stop(): void {
    this.live = false
    cancelAnimationFrame(this.raf)
    this.raf = 0
  }

  wake(): void {
    if (!this.live || this.raf) return
    this.raf = requestAnimationFrame((now) => {
      this.raf = 0
      if (this.live && this.frame(now)) this.wake()
    })
  }
}

export function createRenderer(canvas: HTMLCanvasElement, quality: Quality): THREE.WebGLRenderer {
  const tier = RENDER_TIERS[quality]
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: tier.msaa, alpha: true })
  renderer.setPixelRatio(Math.min(Math.max(window.devicePixelRatio || 1, 1.5), tier.maxPixelRatio))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = tier.composer ? THREE.VSMShadowMap : THREE.PCFShadowMap
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05
  return renderer
}

export function createComposer(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  quality: Quality,
) {
  if (!RENDER_TIERS[quality].composer) {
    return {
      render: () => renderer.render(scene, camera),
      setSize: (_w: number, _h: number) => {},
      dispose: () => {},
    }
  }
  const size = renderer.getDrawingBufferSize(new THREE.Vector2())
  const target = new THREE.WebGLRenderTarget(size.x, size.y, {
    type: THREE.HalfFloatType,
    samples: 4,
  })
  const composer = new EffectComposer(renderer, target)
  composer.addPass(new RenderPass(scene, camera))
  composer.addPass(new OutputPass())
  const fxaa = new ShaderPass(FXAAShader)
  composer.addPass(fxaa)

  const setSize = (w: number, h: number) => {
    composer.setSize(w, h)
    const pr = renderer.getPixelRatio()
    fxaa.material.uniforms.resolution.value.set(1 / (w * pr), 1 / (h * pr))
  }
  return {
    render: () => composer.render(),
    setSize,
    dispose: () => {
      target.dispose()
      composer.dispose()
    },
  }
}

const studioEnvs = new WeakMap<THREE.WebGLRenderer, THREE.Texture>()

function studioEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  let env = studioEnvs.get(renderer)
  if (!env) {
    const pmrem = new THREE.PMREMGenerator(renderer)
    env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    pmrem.dispose()
    studioEnvs.set(renderer, env)
  }
  return env
}

export function addStudioRig(scene: THREE.Scene, renderer: THREE.WebGLRenderer, quality: Quality) {
  const tier = RENDER_TIERS[quality]
  scene.environment = studioEnvironment(renderer)
  scene.environmentIntensity = 0.42

  scene.add(new THREE.AmbientLight(0xffffff, 0.45))
  const key = new THREE.DirectionalLight(0xfff0dc, 1.8)
  key.position.set(-2.2, 3.2, 2.8)
  key.castShadow = true
  key.shadow.mapSize.setScalar(tier.shadowSize)
  key.shadow.camera.left = -1.8
  key.shadow.camera.right = 1.8
  key.shadow.camera.top = 1.8
  key.shadow.camera.bottom = -1.8
  key.shadow.camera.near = 0.5
  key.shadow.camera.far = 8
  key.shadow.radius = tier.shadowRadius
  key.shadow.blurSamples = tier.shadowBlur
  key.shadow.bias = -0.0003
  key.shadow.normalBias = 0.02
  scene.add(key)

  const fill = new THREE.DirectionalLight(0xcfdcff, 0.35)
  fill.position.set(3, 1.4, 2.2)
  scene.add(fill)
  const rim = new THREE.DirectionalLight(0xfff2df, 0.55)
  rim.position.set(0.5, 2.5, -3)
  scene.add(rim)
}
