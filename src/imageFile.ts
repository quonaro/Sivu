/** Scale dimensions down so the longest side is at most `maxSide`. */
export function fitWithin(
  width: number,
  height: number,
  maxSide: number,
): { width: number; height: number } {
  const longest = Math.max(width, height)
  if (!longest || longest <= maxSide) return { width, height }
  const scale = maxSide / longest
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

export function readFileAsDataURL(file: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

/**
 * Loads an image from a data URL and waits until its dimensions are known.
 * `decode()` can reject (or resolve before the bitmap is ready) on a cold
 * WebView; falling back to the load/error events keeps gallery photos from
 * skipping detection because `naturalWidth` was still 0.
 */
export async function decodeImage(src: string): Promise<HTMLImageElement | null> {
  const img = new Image()
  img.src = src
  if (typeof img.decode === 'function') await img.decode().catch(() => undefined)
  if (!img.naturalWidth || !img.naturalHeight) {
    if (!img.complete) {
      await new Promise<void>((resolve) => {
        const done = () => resolve()
        img.addEventListener('load', done, { once: true })
        img.addEventListener('error', done, { once: true })
      })
    }
  }
  return img.naturalWidth && img.naturalHeight ? img : null
}

/**
 * Reads an image file and downscales it before storing the data URL in SQLite:
 * cover photos are kept as compact rows instead of multi-megabyte originals.
 */
export async function readImageFile(file: Blob, maxSide = 1280): Promise<string> {
  const raw = await readFileAsDataURL(file)
  const img = new Image()
  img.src = raw
  await img.decode().catch(() => undefined)
  if (!img.naturalWidth || !img.naturalHeight) return raw
  const size = fitWithin(img.naturalWidth, img.naturalHeight, maxSide)
  if (size.width === img.naturalWidth && size.height === img.naturalHeight) return raw
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return raw
  ctx.drawImage(img, 0, 0, size.width, size.height)
  return canvas.toDataURL('image/jpeg', 0.9)
}
