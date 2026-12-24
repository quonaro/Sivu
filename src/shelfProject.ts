/**
 * Exact fixed-camera projection for standing shelf books.
 *
 * Shelf books used live CSS 3D (`perspective` + `preserve-3d` faces), which
 * created ~6 compositor layers per book and stalled mobile WebView. The camera
 * never moves (8 deg turn, 5 deg pitch, 1800 px perspective), so each face's
 * projected parallelogram is constant for a given book box. We compose the
 * same transforms (including perspective) into one 2D affine matrix per face
 * and paint the faces in the shelf's normal 2D layer. The floating drag ghost
 * keeps real CSS 3D.
 */
import { SHELF_PERSPECTIVE, SHELF_PITCH_DEG, SHELF_TURN_DEG } from './shelfCamera'

const PERSPECTIVE = SHELF_PERSPECTIVE
const DEG = Math.PI / 180

/** Row-major 4x4 matrix. */
type Mat4 = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
]

export interface ShelfFace {
  /** Natural element size the matrix maps from. */
  width: number
  height: number
  /** CSS matrix(a, b, c, d, e, f) mapping local top-left to book coords. */
  matrix: [number, number, number, number, number, number]
  /** Projected axis-aligned bounds in book coords. */
  left: number
  top: number
  right: number
  bottom: number
  /**
   * Homogeneous 4x4 matrix in CSS `matrix3d(...)` column order. Unlike the
   * affine `matrix`, it reproduces the perspective quad exactly (no seam and
   * no overhanging bleed on thick books).
   */
  matrix3d: number[]
}

export interface ShelfProjection {
  width: number
  height: number
  spine: ShelfFace
  cover: ShelfFace
  pages: ShelfFace
  /** Visual bounds relative to the book box, used for the 2D cast shadow. */
  left: number
  right: number
}

export interface ShelfBox {
  /** Spine width. */
  width: number
  /** Book height. */
  height: number
  /** Front-cover depth projected away from the spine. */
  depth: number
}

function mul(a: Mat4, b: Mat4): Mat4 {
  const out = new Array<number>(16).fill(0)
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      let sum = 0
      for (let k = 0; k < 4; k++) sum += a[row * 4 + k] * b[k * 4 + col]
      out[row * 4 + col] = sum
    }
  }
  return out as Mat4
}

function translate(x: number, y: number, z: number): Mat4 {
  return [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z, 0, 0, 0, 1]
}

function rotateX(angle: number): Mat4 {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  return [1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0, 0, 0, 0, 1]
}

function rotateY(angle: number): Mat4 {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  return [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, 0, 0, 0, 1]
}

function transform(m: Mat4, x: number, y: number, z: number): [number, number, number] {
  return [
    m[0] * x + m[1] * y + m[2] * z + m[3],
    m[4] * x + m[5] * y + m[6] * z + m[7],
    m[8] * x + m[9] * y + m[10] * z + m[11],
  ]
}

function elementMatrix(
  left: number,
  top: number,
  width: number,
  height: number,
  local: Mat4,
): Mat4 {
  // translate(left, top) * translate(w/2, h/2) * local * translate(-w/2, -h/2)
  const placed = mul(mul(translate(left, top, 0), translate(width / 2, height / 2, 0)), local)
  return mul(placed, translate(-width / 2, -height / 2, 0))
}

type FaceKind = 'spine' | 'cover' | 'pages'

function face(box: ShelfBox, body: Mat4, kind: FaceKind): ShelfFace {
  const { width: W, height: H, depth: D } = box
  let width = W
  let height = H
  let left = 0
  let top = 0
  let local: Mat4

  if (kind === 'spine') {
    local = translate(0, 0, D / 2)
  } else if (kind === 'cover') {
    width = D
    left = W - D / 2
    local = rotateY(90 * DEG)
  } else {
    width = W
    height = D
    top = -D / 2
    local = rotateX(90 * DEG)
  }

  const total = mul(body, elementMatrix(left, top, width, height, local))
  const project = (x: number, y: number): [number, number] => {
    const [px, py, pz] = transform(total, x, y, 0)
    const scale = PERSPECTIVE / (PERSPECTIVE - pz)
    return [W / 2 + (px - W / 2) * scale, H / 2 + (py - H / 2) * scale]
  }
  const p0 = project(0, 0)
  const p1 = project(width, 0)
  const p2 = project(width, height)
  const p3 = project(0, height)
  const corners = [p0, p1, p2, p3]
  const xs = corners.map((p) => p[0])
  const ys = corners.map((p) => p[1])
  // Perspective makes the quad a hair non-parallelogram; an affine fit from
  // the top-left corner and its two edges stays within sub-pixel error at
  // small sizes but drifts a few px on thick/tall books. Keep the affine
  // matrix for layout bounds, and also emit the exact homogeneous projection
  // (screen = P4 * total) so faces can map all four corners without seams.
  const p4: Mat4 = [
    PERSPECTIVE,
    0,
    -W / 2,
    0,
    0,
    PERSPECTIVE,
    -H / 2,
    0,
    0,
    0,
    1,
    0,
    0,
    0,
    -1,
    PERSPECTIVE,
  ]
  const ux = (p1[0] - p0[0]) / width
  const uy = (p1[1] - p0[1]) / width
  const vx = (p3[0] - p0[0]) / height
  const vy = (p3[1] - p0[1]) / height
  const m = mul(p4, total)
  const matrix3d = [
    m[0],
    m[4],
    m[8],
    m[12],
    m[1],
    m[5],
    m[9],
    m[13],
    m[2],
    m[6],
    m[10],
    m[14],
    m[3],
    m[7],
    m[11],
    m[15],
  ]
  return {
    width,
    height,
    matrix: [ux, uy, vx, vy, p0[0], p0[1]],
    left: Math.min(...xs),
    top: Math.min(...ys),
    right: Math.max(...xs),
    bottom: Math.max(...ys),
    matrix3d,
  }
}

/** Project the three visible faces of a shelf book at the fixed camera. */
export function shelfProjection(box: ShelfBox): ShelfProjection {
  const { width: W, height: H, depth: D } = box
  const turn = SHELF_TURN_DEG * DEG
  const pitch = SHELF_PITCH_DEG * DEG
  // Same stack as the old CSS on `.book__body` (transform-origin 50% 100%).
  const body = mul(
    mul(mul(translate(W / 2, H, 0), translate(0, 0, -D / 2)), rotateY(-turn)),
    mul(rotateX(-pitch), translate(-W / 2, -H, 0)),
  )
  const spine = face(box, body, 'spine')
  const cover = face(box, body, 'cover')
  const pages = face(box, body, 'pages')
  return {
    width: W,
    height: H,
    spine,
    cover,
    pages,
    left: Math.min(spine.left, cover.left, pages.left),
    right: Math.max(spine.right, cover.right, pages.right),
  }
}
