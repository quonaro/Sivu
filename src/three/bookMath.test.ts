import { describe, expect, it } from 'vitest'
import {
  INERTIA_DECAY,
  MAX_SPIN,
  PAN_LIMIT,
  PITCH_LIMIT,
  ROTATE_SPEED,
  ZOOM_MAX,
  ZOOM_MIN,
  clampPan,
  clampPitch,
  clampSpin,
  clampZoom,
  normalizeAngle,
  orbitBy,
  panLimit,
  pinchZoom,
  stepOrbit,
  wheelZoom,
} from './bookMath'

describe('rotation', () => {
  it('wraps yaw into [-pi, pi]', () => {
    expect(normalizeAngle(0)).toBe(0)
    expect(normalizeAngle(Math.PI * 3)).toBeCloseTo(Math.PI)
    expect(normalizeAngle(-Math.PI * 1.5)).toBeCloseTo(Math.PI / 2)
  })

  it('maps drag distance to yaw and clamps pitch', () => {
    const moved = orbitBy(0, 0, 100, -50)
    expect(moved.yaw).toBeCloseTo(100 * ROTATE_SPEED)
    expect(moved.pitch).toBeCloseTo(-50 * ROTATE_SPEED)
    expect(orbitBy(0, 0, 0, 10000).pitch).toBe(PITCH_LIMIT)
    expect(orbitBy(0, 0, 0, -10000).pitch).toBe(-PITCH_LIMIT)
    expect(clampPitch(5)).toBe(PITCH_LIMIT)
  })

  it('caps flick velocity', () => {
    expect(clampSpin(100)).toBe(MAX_SPIN)
    expect(clampSpin(-100)).toBe(-MAX_SPIN)
    expect(clampSpin(2)).toBe(2)
  })

  it('decays spin inertia and stops at the pitch limit', () => {
    const step = stepOrbit({ yaw: 0, pitch: 0, yawVel: 4, pitchVel: 0 }, 0.1)
    expect(step.yaw).toBeCloseTo(0.4)
    expect(step.yawVel).toBeCloseTo(4 * Math.exp(-INERTIA_DECAY * 0.1))
    expect(step.moving).toBe(true)

    const hit = stepOrbit({ yaw: 0, pitch: PITCH_LIMIT, yawVel: 0, pitchVel: 3 }, 0.1)
    expect(hit.pitch).toBe(PITCH_LIMIT)
    expect(hit.pitchVel).toBe(0)
    expect(hit.moving).toBe(false)

    const slow = stepOrbit({ yaw: 0, pitch: 0, yawVel: 0.001, pitchVel: 0 }, 0.01)
    expect(slow.yawVel).toBe(0)
    expect(slow.moving).toBe(false)
  })
})

describe('pan and zoom', () => {
  it('clamps zoom and scales pinch from the gesture start', () => {
    expect(clampZoom(1)).toBe(1)
    expect(clampZoom(0)).toBe(ZOOM_MIN)
    expect(clampZoom(99)).toBe(ZOOM_MAX)
    expect(pinchZoom(1, 100, 200)).toBeCloseTo(2)
    expect(pinchZoom(1, 100, 50)).toBe(ZOOM_MIN)
    expect(pinchZoom(ZOOM_MIN, 0, 0)).toBe(ZOOM_MIN)
  })

  it('zooms with the wheel in both directions', () => {
    expect(wheelZoom(1, -100)).toBeGreaterThan(1)
    expect(wheelZoom(1, 100)).toBeLessThan(1)
    expect(wheelZoom(1, -100000)).toBe(ZOOM_MAX)
    expect(wheelZoom(1, 100000)).toBe(ZOOM_MIN)
  })

  it('allows no pan at fit zoom and clamps travel when zoomed', () => {
    expect(panLimit(1)).toBe(0)
    expect(panLimit(0.5)).toBe(0)
    expect(panLimit(2)).toBeCloseTo(PAN_LIMIT / 2)
    expect(clampPan(5, 5, 1)).toEqual([0, 0])
    const [x, y] = clampPan(10, 0, 2)
    expect(x).toBeCloseTo(PAN_LIMIT / 2)
    expect(y).toBe(0)
    expect(clampPan(0.2, 0.1, 2)).toEqual([0.2, 0.1])
  })
})
