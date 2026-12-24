import { waitForCoverStrips } from './shelfCover'

export const BOOT_SPLASH_ID = 'boot-splash'
export const BOOT_READY_TIMEOUT_MS = 3000
export const BOOT_SPLASH_FADE_MS = 360

export interface BootReadyOptions {
  /** Current app DOM; every rendered `<img>` is decoded before reveal. */
  root?: ParentNode | null
  /** Active cabinet wallpaper (painted as a CSS background). */
  wallpaper?: string
  timeoutMs?: number
}

/** Unique image sources used by the rendered app plus the cabinet wallpaper. */
export function bootImageSources(root: ParentNode, wallpaper?: string): string[] {
  const sources: string[] = []
  if (wallpaper) sources.push(wallpaper)
  for (const img of root.querySelectorAll('img')) {
    const src = img.getAttribute('src')
    if (src) sources.push(src)
  }
  return [...new Set(sources)]
}

/**
 * Decode one image without blocking forever: broken images and browsers
 * without `decode()` fall back to load/error events instead of rejecting.
 */
function preloadImage(source: string): Promise<void> {
  if (typeof Image === 'undefined') return Promise.resolve()
  return new Promise((resolve) => {
    const img = new Image()
    let settled = false
    const done = (): void => {
      if (settled) return
      settled = true
      resolve()
    }
    img.onload = done
    img.onerror = done
    img.src = source
    if (typeof img.decode === 'function') {
      img.decode().then(done, done)
    } else if (img.complete) {
      done()
    }
  })
}

/**
 * Decode the given sources in parallel, deduplicated, with a hard timeout so
 * one slow or hanging image can never hold the boot splash indefinitely.
 */
export function preloadImages(
  sources: readonly (string | null | undefined)[],
  timeoutMs = BOOT_READY_TIMEOUT_MS,
): Promise<void> {
  const unique = [
    ...new Set(
      sources.filter((source): source is string => typeof source === 'string' && source.length > 0),
    ),
  ]
  if (!unique.length) return Promise.resolve()
  let timer: ReturnType<typeof setTimeout> | undefined
  const all = Promise.all(unique.map(preloadImage)).then(() => undefined)
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, Math.max(0, timeoutMs))
  })
  return Promise.race([all, timeout]).finally(() => {
    if (timer !== undefined) clearTimeout(timer)
  })
}

/** Fade the static pre-paint splash out and remove it from the document. */
export function dismissBootSplash(fadeMs = BOOT_SPLASH_FADE_MS): void {
  if (typeof document === 'undefined') return
  const splash = document.getElementById(BOOT_SPLASH_ID)
  if (!splash || splash.classList.contains('boot-splash--leaving')) return
  splash.classList.add('boot-splash--leaving')
  splash.setAttribute('aria-hidden', 'true')
  const remove = (): void => splash.remove()
  if (fadeMs <= 0) {
    remove()
    return
  }
  setTimeout(remove, fadeMs)
}

/**
 * Wait until the mounted library's images are decoded and its shelf cover
 * strips are baked (bounded by the timeout) before the splash reveals it.
 */
export async function waitForBootReady(options: BootReadyOptions = {}): Promise<void> {
  const timeoutMs = options.timeoutMs ?? BOOT_READY_TIMEOUT_MS
  const sources = options.root ? bootImageSources(options.root, options.wallpaper) : []
  await Promise.all([preloadImages(sources, timeoutMs), waitForCoverStrips(timeoutMs)])
}
