// Pure orbit / pan / zoom math for the 3D book preview (no DOM, no three).

export const ROTATE_SPEED = 0.0085 // radians per dragged px
export const PITCH_LIMIT = 1.2 // ~69°, so the book never flips upside down
export const TAP_SLOP = 6 // px of travel still treated as a tap on a cover
export const INERTIA_DECAY = 6
export const INERTIA_MIN = 0.03 // rad/s below which the spin is stopped
export const MAX_SPIN = 6 // rad/s cap for a fast flick

export const ZOOM_MIN = 0.55
export const ZOOM_MAX = 3.4
export const PAN_LIMIT = 1.7 // world units, as zoom → ∞

export function normalizeAngle(angle: number): number {
  const twoPi = Math.PI * 2
  let a = angle % twoPi
  if (a > Math.PI) a -= twoPi
  if (a < -Math.PI) a += twoPi
  return a
}

export function clampPitch(pitch: number): number {
  return Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, pitch))
}

export function orbitBy(
  yaw: number,
  pitch: number,
  dx: number,
  dy: number,
): { yaw: number; pitch: number } {
  return {
    yaw: normalizeAngle(yaw + dx * ROTATE_SPEED),
    pitch: clampPitch(pitch + dy * ROTATE_SPEED),
  }
}

export function clampSpin(velocity: number): number {
  return Math.max(-MAX_SPIN, Math.min(MAX_SPIN, velocity))
}

export interface OrbitState {
  yaw: number
  pitch: number
  yawVel: number
  pitchVel: number
}

export interface OrbitStep extends OrbitState {
  moving: boolean
}

/** Integrates flick momentum one frame, damping it and stopping at pitch limits. */
export function stepOrbit(state: OrbitState, dt: number): OrbitStep {
  const decay = Math.exp(-INERTIA_DECAY * dt)
  const rawPitch = state.pitch + state.pitchVel * dt
  const pitch = clampPitch(rawPitch)
  let pitchVel = rawPitch === pitch ? state.pitchVel * decay : 0
  let yawVel = state.yawVel * decay
  if (Math.abs(pitchVel) < INERTIA_MIN) pitchVel = 0
  if (Math.abs(yawVel) < INERTIA_MIN) yawVel = 0
  return {
    yaw: normalizeAngle(state.yaw + state.yawVel * dt),
    pitch,
    yawVel,
    pitchVel,
    moving: yawVel !== 0 || pitchVel !== 0,
  }
}

export function clampZoom(zoom: number): number {
  return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, zoom))
}

/** New zoom for a pinch: finger-span ratio × the zoom captured at gesture start. */
export function pinchZoom(zoom0: number, d0: number, d: number): number {
  return clampZoom(zoom0 * (d / Math.max(1, d0)))
}

export function wheelZoom(zoom: number, deltaY: number): number {
  return clampZoom(zoom * Math.exp(-deltaY * 0.0015))
}

/** Pan travel grows with zoom; at fit zoom (1) it is zero and recenters. */
export function panLimit(zoom: number): number {
  return PAN_LIMIT * Math.max(0, 1 - 1 / zoom)
}

/** Clamp a view-plane pan offset (x right, y up, world units) to the zoom limit. */
export function clampPan(x: number, y: number, zoom: number): [number, number] {
  const lim = panLimit(zoom)
  const length = Math.hypot(x, y)
  return length > lim && length > 0 ? [(x * lim) / length, (y * lim) / length] : [x, y]
}
