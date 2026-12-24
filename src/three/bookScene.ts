import * as THREE from 'three'
import { bookDims } from '../bookSize'
import { resolveCoverTexture } from '../material'
import { DEFAULT_PAGE_COLOR, paintPageBlock, pageTone, resolvePageColor } from '../pageColor'
import { bookShell } from './bookShell'
import type { Quality } from '../quality'
import { textureHeight } from '../quality'
import type { BookSize, CoverTexture, PageColor } from '../types'
import {
  clampPan,
  clampSpin,
  orbitBy,
  pinchZoom,
  stepOrbit,
  TAP_SLOP,
  ROTATE_SPEED,
  wheelZoom,
  type OrbitState,
} from './bookMath'
import { buildFaceCanvas, type BookArt, type CoverSide } from './bookTexture'
import { FramePump, addStudioRig, createComposer, createRenderer } from './stage'

export interface BookSceneEvents {
  onPickCover?: (side: CoverSide) => void
  onPickSpine?: () => void
}

export interface BookSceneQuality {
  render: Quality
  cover: Quality
}

const FOV = 32
const BASE_DIST = 2.5
const INITIAL_YAW = 0.58
const INITIAL_PITCH = -0.05

/**
 * Material slots of the spine slab (BoxGeometry order: +x, -x, +y, -y, +z, -z).
 * Its outer face (-x) carries the spine art, while the +z/-z edges are flush
 * with the covers and must carry the cover materials: using raw board there
 * showed a bright white strip along the left edge of the book.
 */
export const SPINE_MATERIAL_SLOTS = ['board', 'spine', 'board', 'board', 'front', 'back'] as const

export type SpineFaceSlot = (typeof SPINE_MATERIAL_SLOTS)[number]

/** Surface finish of the selected cover material in the 3D preview. */
const MATERIAL_FINISH: Record<CoverTexture, { roughness: number; envMapIntensity: number }> = {
  paper: { roughness: 0.86, envMapIntensity: 0.35 },
  smooth: { roughness: 0.22, envMapIntensity: 1.8 },
  comic: { roughness: 0.92, envMapIntensity: 0.28 },
}

export function materialFinish(texture: unknown): {
  roughness: number
  envMapIntensity: number
} {
  return MATERIAL_FINISH[resolveCoverTexture(texture)]
}

export function materialRoughness(texture: unknown): number {
  return materialFinish(texture).roughness
}

export type BookPickTarget = CoverSide | 'spine'

/** Maps a raycast hit on a book part to the photo it edits. */
export function bookPickTarget(
  hit: unknown,
  parts: { front: unknown; back: unknown; spine: unknown },
): BookPickTarget | null {
  if (hit === parts.front) return 'front'
  if (hit === parts.back) return 'back'
  if (hit === parts.spine) return 'spine'
  return null
}

function dimsKey(size?: Partial<BookSize> | null): string {
  const dims = bookDims(size)
  return `${dims.width.toFixed(4)}:${dims.height.toFixed(4)}:${dims.depth.toFixed(4)}`
}

function pageCanvas(color: PageColor): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 64
  const ctx = canvas.getContext('2d')
  if (ctx) paintPageBlock(ctx, 64, 64, pageTone(color))
  return canvas
}

/**
 * Single-book 3D preview: closed hardcover with the scanned spine, front/back
 * cover textures and paper block. One-finger drag orbits, two-finger pinch
 * zooms and pans, wheel zooms, a tap raycasts on the covers for photo capture.
 */
export class BookScene {
  private renderer: THREE.WebGLRenderer
  private post: ReturnType<typeof createComposer>
  private scene = new THREE.Scene()
  private camera: THREE.PerspectiveCamera
  private raycaster = new THREE.Raycaster()
  private yawGroup = new THREE.Group()
  private pitchGroup = new THREE.Group()
  private book = new THREE.Group()
  private frontBoard!: THREE.Mesh
  private backBoard!: THREE.Mesh
  private spineBoard!: THREE.Mesh
  private bookMeshes: THREE.Mesh[] = []
  private boardMat!: THREE.MeshStandardMaterial
  private pageMat!: THREE.MeshStandardMaterial
  private frontMat!: THREE.MeshStandardMaterial
  private backMat!: THREE.MeshStandardMaterial
  private spineMat!: THREE.MeshStandardMaterial
  private sizeKey = dimsKey(undefined)
  private pageColor: PageColor = DEFAULT_PAGE_COLOR

  private yaw = INITIAL_YAW
  private pitch = INITIAL_PITCH
  private yawVel = 0
  private pitchVel = 0
  private zoom = 1
  private panX = 0
  private panY = 0

  private touches = new Map<number, { x: number; y: number }>()
  private pinch: { d0: number; zoom0: number; mx: number; my: number } | null = null
  private drag: {
    id: number
    startX: number
    startY: number
    lastX: number
    lastY: number
    lastT: number
    moved: boolean
    pan: boolean
  } | null = null

  private cw = 1
  private ch = 1
  private last = 0
  private disposed = false
  private textureToken = 0
  private ro: ResizeObserver | null = null
  private pump = new FramePump((now) => {
    const dt = Math.min((now - this.last) / 1000, 0.05)
    this.last = now
    const state: OrbitState = {
      yaw: this.yaw,
      pitch: this.pitch,
      yawVel: this.yawVel,
      pitchVel: this.pitchVel,
    }
    const next = stepOrbit(state, dt)
    this.yaw = next.yaw
    this.pitch = next.pitch
    this.yawVel = next.yawVel
    this.pitchVel = next.pitchVel
    this.applyPose()
    this.post.render()
    return next.moving
  })

  constructor(
    private canvas: HTMLCanvasElement,
    private events: BookSceneEvents,
    private quality: BookSceneQuality,
  ) {
    this.renderer = createRenderer(canvas, quality.render)
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 20)
    this.yawGroup.add(this.pitchGroup)
    this.pitchGroup.add(this.book)
    this.scene.add(this.yawGroup)
    this.buildMaterials()
    this.buildBook()
    this.addBackdrop()
    addStudioRig(this.scene, this.renderer, quality.render)
    this.post = createComposer(this.renderer, this.scene, this.camera, quality.render)
    this.applyPose()

    canvas.addEventListener('pointerdown', this.onPointerDown)
    canvas.addEventListener('pointermove', this.onPointerMove)
    canvas.addEventListener('pointerup', this.onPointerUp)
    canvas.addEventListener('pointercancel', this.onPointerCancel)
    canvas.addEventListener('wheel', this.onWheel, { passive: false })
    canvas.addEventListener('contextmenu', this.onContextMenu)
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(() => this.resize())
      this.ro.observe(canvas)
    }
    this.resize()
  }

  // --- construction -------------------------------------------------------

  private buildMaterials(): void {
    const pages = pageTone(DEFAULT_PAGE_COLOR)
    this.boardMat = new THREE.MeshStandardMaterial({
      color: pages.board,
      roughness: 0.9,
      envMapIntensity: 0.3,
    })
    const pageTex = new THREE.CanvasTexture(pageCanvas(DEFAULT_PAGE_COLOR))
    pageTex.colorSpace = THREE.SRGBColorSpace
    this.pageMat = new THREE.MeshStandardMaterial({
      map: pageTex,
      roughness: 0.96,
      envMapIntensity: 0.25,
    })
    this.frontMat = new THREE.MeshStandardMaterial({
      color: 0x7a2e3a,
      roughness: 0.86,
      envMapIntensity: 0.35,
    })
    this.backMat = new THREE.MeshStandardMaterial({
      color: 0x5d3035,
      roughness: 0.88,
      envMapIntensity: 0.3,
    })
    this.spineMat = new THREE.MeshStandardMaterial({
      color: 0x8a4a3f,
      roughness: 0.86,
      envMapIntensity: 0.35,
    })
  }

  private addBackdrop(): void {
    // Backdrop catches the soft directional shadow; the CSS background behind
    // the canvas stays the dark studio gradient.
    const backdrop = new THREE.Mesh(
      new THREE.PlaneGeometry(4, 4),
      new THREE.ShadowMaterial({ opacity: 0.34 }),
    )
    backdrop.position.z = -0.55
    backdrop.receiveShadow = true
    this.scene.add(backdrop)
  }

  private buildBook(size?: Partial<BookSize> | null): void {
    for (const mesh of this.bookMeshes) {
      this.book.remove(mesh)
      mesh.geometry.dispose()
    }
    this.bookMeshes = []

    const dims = bookDims(size)
    const shell = bookShell(size)
    const boardMat = this.boardMat
    const boardT = shell.boardT
    const { width: boardW, height: boardH, depth: boardD } = shell.front
    const front = new THREE.Mesh(new THREE.BoxGeometry(boardW, boardH, boardD), [
      boardMat,
      boardMat,
      boardMat,
      boardMat,
      this.frontMat,
      boardMat,
    ])
    front.position.set(shell.front.x, shell.front.y, shell.front.z)
    const back = new THREE.Mesh(new THREE.BoxGeometry(boardW, boardH, boardD), [
      boardMat,
      boardMat,
      boardMat,
      boardMat,
      boardMat,
      this.backMat,
    ])
    back.position.set(shell.back.x, shell.back.y, shell.back.z)

    const spineFaces: Record<SpineFaceSlot, THREE.Material> = {
      board: boardMat,
      spine: this.spineMat,
      front: this.frontMat,
      back: this.backMat,
    }
    const spine = new THREE.Mesh(
      new THREE.BoxGeometry(shell.spine.width, shell.spine.height, shell.spine.depth),
      SPINE_MATERIAL_SLOTS.map((slot) => spineFaces[slot]),
    )
    spine.position.set(shell.spine.x, shell.spine.y, shell.spine.z)

    const pages = new THREE.Mesh(
      new THREE.BoxGeometry(
        Math.max(0.002, dims.width - 0.022 * dims.height),
        Math.max(0.002, dims.height - 0.026 * dims.height),
        Math.max(0.001, dims.depth - boardT * 2),
      ),
      this.pageMat,
    )
    pages.position.x = boardT * 0.4

    this.frontBoard = front
    this.backBoard = back
    this.spineBoard = spine
    this.bookMeshes = [front, back, spine, pages]
    for (const mesh of this.bookMeshes) {
      mesh.castShadow = true
      mesh.receiveShadow = true
      this.book.add(mesh)
    }
  }

  // --- public API ---------------------------------------------------------

  async setBook(art: BookArt): Promise<void> {
    const token = ++this.textureToken
    const nextKey = dimsKey(art.size)
    if (nextKey !== this.sizeKey) {
      this.sizeKey = nextKey
      this.buildBook(art.size)
    }
    const height = textureHeight(this.quality.cover)
    const [front, back, spine] = await Promise.all([
      buildFaceCanvas('front', art, height),
      buildFaceCanvas('back', art, height),
      buildFaceCanvas('spine', art, height),
    ])
    if (this.disposed || token !== this.textureToken) return
    this.applyTexture(this.frontMat, front)
    this.applyTexture(this.backMat, back)
    this.applyTexture(this.spineMat, spine)
    const nextPageColor = resolvePageColor(art.pageColor)
    if (nextPageColor !== this.pageColor) this.applyPageColor(nextPageColor)
    const finish = materialFinish(art.coverTexture)
    for (const mat of [this.frontMat, this.backMat, this.spineMat]) {
      mat.roughness = finish.roughness
      mat.envMapIntensity = finish.envMapIntensity
    }
    this.wake()
  }

  resetView(): void {
    this.yaw = INITIAL_YAW
    this.pitch = INITIAL_PITCH
    this.yawVel = 0
    this.pitchVel = 0
    this.zoom = 1
    this.panX = 0
    this.panY = 0
    this.applyPose()
    this.wake()
  }

  start(): void {
    this.last = performance.now()
    this.pump.start()
  }

  dispose(): void {
    this.disposed = true
    this.textureToken++
    this.pump.stop()
    this.ro?.disconnect()
    const c = this.canvas
    c.removeEventListener('pointerdown', this.onPointerDown)
    c.removeEventListener('pointermove', this.onPointerMove)
    c.removeEventListener('pointerup', this.onPointerUp)
    c.removeEventListener('pointercancel', this.onPointerCancel)
    c.removeEventListener('wheel', this.onWheel)
    c.removeEventListener('contextmenu', this.onContextMenu)
    const geos = new Set<THREE.BufferGeometry>()
    const mats = new Set<THREE.Material>()
    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        geos.add(obj.geometry)
        const list = Array.isArray(obj.material) ? obj.material : [obj.material]
        for (const m of list) mats.add(m)
      }
    })
    for (const m of mats) {
      const map = (m as THREE.MeshStandardMaterial).map
      map?.dispose()
      m.dispose()
    }
    for (const g of geos) g.dispose()
    this.post.dispose()
    this.renderer.dispose()
  }

  // --- internals ----------------------------------------------------------

  private applyTexture(mat: THREE.MeshStandardMaterial, canvas: HTMLCanvasElement): void {
    const tex = new THREE.CanvasTexture(canvas)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = Math.min(16, this.renderer.capabilities.getMaxAnisotropy())
    mat.map?.dispose()
    mat.map = tex
    mat.color.set(0xffffff)
    mat.needsUpdate = true
  }

  private applyPageColor(color: PageColor): void {
    this.pageColor = color
    const tone = pageTone(color)
    const tex = new THREE.CanvasTexture(pageCanvas(color))
    tex.colorSpace = THREE.SRGBColorSpace
    this.pageMat.map?.dispose()
    this.pageMat.map = tex
    this.pageMat.needsUpdate = true
    this.boardMat.color.set(tone.board)
    this.boardMat.needsUpdate = true
  }

  private visibleHeight(): number {
    return (2 * BASE_DIST * Math.tan((FOV * Math.PI) / 360)) / this.zoom
  }

  private setPan(x: number, y: number): void {
    ;[this.panX, this.panY] = clampPan(x, y, this.zoom)
  }

  private applyPose(): void {
    this.yawGroup.rotation.y = this.yaw
    this.pitchGroup.rotation.x = this.pitch
    const dist = BASE_DIST / this.zoom
    this.camera.position.set(this.panX, this.panY, dist)
    this.camera.lookAt(this.panX, this.panY, 0)
  }

  private wake(): void {
    this.pump.wake()
  }

  private resize(): void {
    const w = Math.max(1, this.canvas.clientWidth || 1)
    const h = Math.max(1, this.canvas.clientHeight || 1)
    if (w === this.cw && h === this.ch) return
    this.cw = w
    this.ch = h
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.post.setSize(w, h)
    this.applyPose()
    this.wake()
  }

  // --- input --------------------------------------------------------------

  private onContextMenu = (e: Event) => e.preventDefault()

  private onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button === 2) e.preventDefault()
    try {
      this.canvas.setPointerCapture(e.pointerId)
    } catch {
      // Synthetic events in tests may not have an active pointer.
    }
    this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (this.touches.size === 2) {
      this.drag = null
      this.yawVel = 0
      this.pitchVel = 0
      const [a, b] = [...this.touches.values()]
      this.pinch = {
        d0: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        zoom0: this.zoom,
        mx: (a.x + b.x) / 2,
        my: (a.y + b.y) / 2,
      }
      this.wake()
      return
    }
    if (this.touches.size > 2 || this.pinch) return
    this.drag = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      lastT: e.timeStamp,
      moved: false,
      pan: e.shiftKey || e.button === 1 || e.button === 2,
    }
    this.yawVel = 0
    this.pitchVel = 0
    this.wake()
  }

  private onPointerMove = (e: PointerEvent) => {
    const touch = this.touches.get(e.pointerId)
    if (touch) {
      touch.x = e.clientX
      touch.y = e.clientY
    }
    if (this.pinch && this.touches.size >= 2) {
      const [a, b] = [...this.touches.values()]
      const d = Math.hypot(a.x - b.x, a.y - b.y)
      this.zoom = pinchZoom(this.pinch.zoom0, this.pinch.d0, d)
      const mx = (a.x + b.x) / 2
      const my = (a.y + b.y) / 2
      const wpp = this.visibleHeight() / Math.max(1, this.canvas.clientHeight)
      this.setPan(this.panX - (mx - this.pinch.mx) * wpp, this.panY + (my - this.pinch.my) * wpp)
      this.pinch.mx = mx
      this.pinch.my = my
      this.applyPose()
      this.wake()
      return
    }
    if (!this.drag || e.pointerId !== this.drag.id) return
    const dx = e.clientX - this.drag.lastX
    const dy = e.clientY - this.drag.lastY
    const total = Math.hypot(e.clientX - this.drag.startX, e.clientY - this.drag.startY)
    if (total > TAP_SLOP) this.drag.moved = true
    if (!this.drag.moved) return
    const dt = Math.max(0.001, (e.timeStamp - this.drag.lastT) / 1000)
    if (this.drag.pan) {
      const wpp = this.visibleHeight() / Math.max(1, this.canvas.clientHeight)
      this.setPan(this.panX - dx * wpp, this.panY + dy * wpp)
    } else {
      const next = orbitBy(this.yaw, this.pitch, dx, dy)
      this.yaw = next.yaw
      this.pitch = next.pitch
      this.yawVel = clampSpin((dx * ROTATE_SPEED) / dt)
      this.pitchVel = clampSpin((dy * ROTATE_SPEED) / dt)
    }
    this.drag.lastX = e.clientX
    this.drag.lastY = e.clientY
    this.drag.lastT = e.timeStamp
    this.applyPose()
    this.wake()
  }

  private onPointerUp = (e: PointerEvent) => this.endPointer(e, true)
  private onPointerCancel = (e: PointerEvent) => this.endPointer(e, false)

  private endPointer(e: PointerEvent, tap: boolean): void {
    this.touches.delete(e.pointerId)
    if (this.canvas.hasPointerCapture?.(e.pointerId)) {
      this.canvas.releasePointerCapture(e.pointerId)
    }
    if (this.pinch) {
      this.pinch = null
      if (this.touches.size === 1) {
        const [id, t] = [...this.touches.entries()][0]
        this.drag = {
          id,
          startX: t.x,
          startY: t.y,
          lastX: t.x,
          lastY: t.y,
          lastT: e.timeStamp,
          moved: true,
          pan: false,
        }
      }
      this.wake()
      return
    }
    if (!this.drag || this.drag.id !== e.pointerId) return
    if (tap && !this.drag.moved) {
      this.yawVel = 0
      this.pitchVel = 0
      this.tapAt(e.clientX, e.clientY)
    } else if (e.timeStamp - this.drag.lastT > 120) {
      // Held still before lifting: don't launch a flick.
      this.yawVel = 0
      this.pitchVel = 0
    }
    this.drag = null
    this.wake()
  }

  private tapAt(clientX: number, clientY: number): void {
    const rect = this.canvas.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -(((clientY - rect.top) / rect.height) * 2 - 1),
    )
    this.raycaster.setFromCamera(ndc, this.camera)
    this.scene.updateMatrixWorld()
    const hit = this.raycaster.intersectObjects(
      [this.frontBoard, this.backBoard, this.spineBoard],
      false,
    )[0]
    const target = bookPickTarget(hit?.object, {
      front: this.frontBoard,
      back: this.backBoard,
      spine: this.spineBoard,
    })
    if (target === 'spine') this.events.onPickSpine?.()
    else if (target) this.events.onPickCover?.(target)
  }

  private onWheel = (e: WheelEvent) => {
    e.preventDefault()
    this.zoom = wheelZoom(this.zoom, e.deltaY)
    this.setPan(this.panX, this.panY)
    this.applyPose()
    this.wake()
  }
}
