import { describe, expect, it } from 'vitest'
import { allowWebGpu } from './webgpu'

const ANDROID_WEBVIEW =
  'Mozilla/5.0 (Linux; Android 13; NTH-NX9 Build/HONORNTH-N29; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/159.0.8154.107 Mobile Safari/537.36'
const DESKTOP_CHROME =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36'

describe('allowWebGpu', () => {
  it('blocks WebGPU inference in Android WebView and Chrome', () => {
    expect(allowWebGpu(ANDROID_WEBVIEW)).toBe(false)
    expect(
      allowWebGpu(
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36',
      ),
    ).toBe(false)
  })

  it('keeps WebGPU inference on desktop browsers', () => {
    expect(allowWebGpu(DESKTOP_CHROME)).toBe(true)
  })
})
