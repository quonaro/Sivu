import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  BOOT_SPLASH_FADE_MS,
  bootImageSources,
  dismissBootSplash,
  preloadImages,
  waitForBootReady,
} from './boot'

afterEach(() => {
  document.body.innerHTML = ''
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

class ResolvingImage {
  static decoded: string[] = []
  src = ''
  complete = false
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  decode(): Promise<void> {
    ResolvingImage.decoded.push(this.src)
    return Promise.resolve()
  }
}

describe('boot image preloading', () => {
  it('collects unique rendered image sources plus the cabinet wallpaper', () => {
    const root = document.createElement('div')
    root.innerHTML = `
      <img src="/cover-a.webp">
      <img src="/cover-a.webp">
      <img src="">
      <picture><img src="/spine-b.webp"></picture>
      <img>
    `
    expect(bootImageSources(root, '/wallpaper.webp')).toEqual([
      '/wallpaper.webp',
      '/cover-a.webp',
      '/spine-b.webp',
    ])
    expect(bootImageSources(root)).toEqual(['/cover-a.webp', '/spine-b.webp'])
  })

  it('decodes each unique source once and ignores empty entries', async () => {
    ResolvingImage.decoded = []
    vi.stubGlobal('Image', ResolvingImage)

    await preloadImages(['/a.webp', '/a.webp', '', null, undefined, '/b.webp'], 100)

    expect(ResolvingImage.decoded.sort()).toEqual(['/a.webp', '/b.webp'])
  })

  it('treats broken images as settled instead of failing the boot', async () => {
    class BrokenImage {
      src = ''
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      decode(): Promise<void> {
        return Promise.reject(new Error('cannot decode'))
      }
    }
    vi.stubGlobal('Image', BrokenImage)

    await expect(preloadImages(['/broken.webp'], 100)).resolves.toBeUndefined()
  })

  it('finishes after the timeout when an image decode hangs', async () => {
    class HangingImage {
      src = ''
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      decode(): Promise<void> {
        return new Promise(() => {})
      }
    }
    vi.stubGlobal('Image', HangingImage)

    await expect(preloadImages(['/slow.webp'], 15)).resolves.toBeUndefined()
  })

  it('waits for rendered covers and wallpaper before revealing the app', async () => {
    ResolvingImage.decoded = []
    vi.stubGlobal('Image', ResolvingImage)
    const root = document.createElement('div')
    root.innerHTML = '<img src="/cover.webp">'

    await waitForBootReady({ root, wallpaper: '/wall.webp', timeoutMs: 100 })

    expect(ResolvingImage.decoded.sort()).toEqual(['/cover.webp', '/wall.webp'])
  })
})

describe('boot splash dismissal', () => {
  it('fades the splash out and removes it from the document', () => {
    vi.useFakeTimers()
    const splash = document.createElement('div')
    splash.id = 'boot-splash'
    document.body.append(splash)

    dismissBootSplash()

    expect(splash.classList.contains('boot-splash--leaving')).toBe(true)
    expect(splash.getAttribute('aria-hidden')).toBe('true')
    vi.advanceTimersByTime(BOOT_SPLASH_FADE_MS - 1)
    expect(splash.isConnected).toBe(true)
    vi.advanceTimersByTime(2)
    expect(splash.isConnected).toBe(false)
  })

  it('removes immediately with a zero fade and tolerates a missing splash', () => {
    const splash = document.createElement('div')
    splash.id = 'boot-splash'
    document.body.append(splash)

    dismissBootSplash(0)
    expect(splash.isConnected).toBe(false)
    expect(() => dismissBootSplash(0)).not.toThrow()
  })
})

describe('boot splash document', () => {
  const html = readFileSync(resolve('index.html'), 'utf8')

  it('paints a themed book-shelf loader before the app mounts', () => {
    expect(html).toContain('id="boot-splash"')
    expect(html.indexOf('id="boot-splash"')).toBeLessThan(html.indexOf('<div id="app">'))
    expect(html).toContain('@keyframes boot-splash-bob')
    expect(html).toContain('@keyframes boot-splash-slide')
    expect(html).toContain('prefers-reduced-motion')
    expect(html).toContain("setProperty('--boot-bg'")
  })
})
