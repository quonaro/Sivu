import { describe, expect, it, vi } from 'vitest'
import { openCamera, waitForLiveFrames, watchTrackEnd } from './camera'

const stream = { id: 'stream' } as unknown as MediaStream

function devices(getUserMedia: (constraints: MediaStreamConstraints) => Promise<MediaStream>) {
  return { getUserMedia: vi.fn(getUserMedia) } as unknown as MediaDevices
}

function failure(name: string) {
  const error = new Error(name)
  error.name = name
  return error
}

describe('openCamera', () => {
  it('reports unsupported when the runtime has no mediaDevices', async () => {
    expect(await openCamera(undefined)).toEqual({ ok: false, reason: 'unsupported' })
  })

  it('asks for the back camera at a sane resolution first', async () => {
    const media = devices(async () => stream)
    expect(await openCamera(media)).toEqual({ ok: true, stream })
    expect(media.getUserMedia).toHaveBeenCalledTimes(1)
    expect(media.getUserMedia).toHaveBeenCalledWith({
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1920 },
        height: { ideal: 1080 },
      },
      audio: false,
    })
  })

  it('falls back to looser constraints when the camera rejects them', async () => {
    const getUserMedia = vi
      .fn()
      .mockRejectedValueOnce(failure('OverconstrainedError'))
      .mockResolvedValueOnce(stream)
    const media = { getUserMedia } as unknown as MediaDevices
    expect(await openCamera(media)).toEqual({ ok: true, stream })
    expect(getUserMedia).toHaveBeenCalledTimes(2)
  })

  it('tries every camera before giving up when none exists', async () => {
    const media = devices(async () => {
      throw failure('NotFoundError')
    })
    expect(await openCamera(media)).toEqual({ ok: false, reason: 'failed' })
    expect(media.getUserMedia).toHaveBeenCalledTimes(4)
  })

  it('stops immediately when the user denies the permission', async () => {
    const media = devices(async () => {
      throw failure('NotAllowedError')
    })
    expect(await openCamera(media)).toEqual({ ok: false, reason: 'denied' })
    expect(media.getUserMedia).toHaveBeenCalledTimes(1)
  })

  it('reports a failure when the camera cannot be read', async () => {
    const media = devices(async () => {
      throw failure('NotReadableError')
    })
    expect(await openCamera(media)).toEqual({ ok: false, reason: 'failed' })
  })
})

describe('watchTrackEnd', () => {
  it('fires on track end until unwatched', () => {
    const track = new EventTarget() as unknown as MediaStreamTrack
    const stream = { getVideoTracks: () => [track] } as unknown as MediaStream
    const onEnd = vi.fn()

    const unwatch = watchTrackEnd(stream, onEnd)
    track.dispatchEvent(new Event('ended'))
    expect(onEnd).toHaveBeenCalledTimes(1)

    unwatch()
    track.dispatchEvent(new Event('ended'))
    expect(onEnd).toHaveBeenCalledTimes(1)
  })
})

describe('waitForLiveFrames', () => {
  it('resolves once the sampled frames change', async () => {
    const frames = [
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [200, 200, 200, 200],
    ]
    let call = 0
    const sample = vi.fn(() => frames[Math.min(call++, frames.length - 1)])
    await waitForLiveFrames(sample, { interval: 1, timeout: 100 })
    expect(sample).toHaveBeenCalledTimes(3)
  })

  it('gives up after the timeout when the picture never changes', async () => {
    const sample = vi.fn(() => [10, 10, 10, 10])
    await waitForLiveFrames(sample, { interval: 1, timeout: 3 })
    expect(sample).toHaveBeenCalledTimes(3)
  })

  it('gives up after the timeout when no frames are available at all', async () => {
    const sample = vi.fn(() => null)
    await waitForLiveFrames(sample, { interval: 1, timeout: 2 })
    expect(sample).toHaveBeenCalledTimes(2)
  })

  it('stops waiting quickly on a still scene with the default timeout', async () => {
    vi.useFakeTimers()
    const sample = vi.fn(() => [10, 10, 10, 10])
    const done = waitForLiveFrames(sample)
    await vi.advanceTimersByTimeAsync(1000)
    await expect(done).resolves.toBeUndefined()
    expect(sample.mock.calls.length).toBeLessThanOrEqual(12)
    vi.useRealTimers()
  })
})
