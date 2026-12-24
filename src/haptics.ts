/**
 * Short haptic tap for primary actions. The Vibration API needs the
 * android.permission.VIBRATE manifest permission in the WebView; where it is
 * missing or unsupported this silently does nothing.
 */
export function tapFeedback(duration = 10): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return
  navigator.vibrate(duration)
}
