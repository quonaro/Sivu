/**
 * Camera access for the scan preview.
 *
 * Phones often expose several back "cameras" (main, ultra-wide, macro, depth,
 * monochrome...) and a WebView may open an auxiliary one that only produces a
 * meaningless grey picture. Asking for the main camera at a sane resolution
 * first nudges the platform towards the real sensor; the looser attempts keep
 * the preview working on devices that cannot satisfy the strict constraints.
 */

export type CameraErrorReason = 'unsupported' | 'denied' | 'failed'

export type CameraResult =
  | { ok: true; stream: MediaStream }
  | { ok: false; reason: CameraErrorReason }

const ATTEMPTS: MediaTrackConstraints[] = [
  { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
  { facingMode: { ideal: 'environment' } },
  { facingMode: { ideal: 'user' } },
  {},
]

/** null means "retry with the next attempt", a reason means "give up". */
function classify(error: unknown): CameraErrorReason | null {
  switch ((error as { name?: string } | null)?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'denied'
    case 'NotFoundError':
    case 'OverconstrainedError':
      return null
    default:
      return 'failed'
  }
}

export async function openCamera(
  mediaDevices: MediaDevices | undefined = typeof navigator === 'undefined'
    ? undefined
    : navigator.mediaDevices,
): Promise<CameraResult> {
  if (!mediaDevices?.getUserMedia) return { ok: false, reason: 'unsupported' }

  let reason: CameraErrorReason = 'failed'
  for (const video of ATTEMPTS) {
    try {
      return { ok: true, stream: await mediaDevices.getUserMedia({ video, audio: false }) }
    } catch (error) {
      const verdict = classify(error)
      if (verdict === 'denied') return { ok: false, reason: 'denied' }
      if (verdict) reason = verdict
    }
  }
  return { ok: false, reason }
}

/**
 * Calls onEnd when the stream's video track dies (camera taken by another app
 * or the device), so the UI can stop showing a frozen last frame. Returns a
 * cleanup function; stopping the tracks ourselves does not fire it.
 */
export function watchTrackEnd(stream: MediaStream, onEnd: () => void): () => void {
  const tracks = stream.getVideoTracks()
  for (const track of tracks) track.addEventListener('ended', onEnd)
  return () => {
    for (const track of tracks) track.removeEventListener('ended', onEnd)
  }
}

export interface LiveFrameOptions {
  /** Delay between samples in ms. */
  interval?: number
  /** Give up (and resolve) after this many ms. */
  timeout?: number
  /** Mean absolute difference per byte above which two samples count as different. */
  threshold?: number
}

/**
 * Resolves once two consecutive samples differ, i.e. real camera frames are
 * flowing instead of the static placeholder some Android cameras show while
 * they warm up. Also resolves on a short timeout so a perfectly still scene
 * (whose downscaled frames barely differ) never keeps the shutter locked.
 */
export function waitForLiveFrames(
  sample: () => ArrayLike<number> | null,
  { interval = 80, timeout = 800, threshold = 1 }: LiveFrameOptions = {},
): Promise<void> {
  const maxTicks = Math.max(1, Math.ceil(timeout / interval))
  return new Promise((resolve) => {
    let previous: ArrayLike<number> | null = null
    let ticks = 0
    const tick = () => {
      ticks += 1
      const current = sample()
      if (current && previous && current.length === previous.length) {
        let diff = 0
        for (let i = 0; i < current.length; i++) diff += Math.abs(current[i] - previous[i])
        if (diff / current.length > threshold) {
          resolve()
          return
        }
      }
      if (current) previous = current
      if (ticks >= maxTicks) {
        resolve()
        return
      }
      setTimeout(tick, interval)
    }
    tick()
  })
}
