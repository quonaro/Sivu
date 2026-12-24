/**
 * WebGPU inference is only enabled outside Android. Measured on Android 13
 * WebView (Chrome 159, Adreno 6xx), onnxruntime-web's WebGPU execution
 * provider returned an all-zero class-score channel for the book detector and
 * a corrupt saliency mask for u2netp.onnx, so both detectors silently found
 * nothing. The same models work correctly on WASM on the device.
 */
export function allowWebGpu(userAgent: string): boolean {
  return !/Android/i.test(userAgent)
}
