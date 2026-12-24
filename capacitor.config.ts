import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.quonaro.sivu',
  appName: 'Sivu',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
  },
  ios: {
    contentInset: 'never',
  },
  plugins: {
    // Launch default for the status/navigation bar icons (light theme → dark
    // icons). On Android the custom ThemeBars plugin applies icons + native
    // window background from the saved theme before the first frame
    // (MainActivity#onCreate) and on every theme/preset change; other native
    // platforms use SystemBars. ScanView temporarily forces light icons over
    // the dark crop editor.
    // Insets are handled in MainActivity: Capacitor pads the WebView below the
    // system bars on WebView < 140, which exposes the native window color as a
    // mismatched band; MainActivity keeps the WebView edge-to-edge and injects
    // --safe-area-inset-* CSS variables instead.
    SystemBars: {
      style: 'LIGHT',
      insetsHandling: 'disable',
    },
    // We only ever open 'no-encryption' SQLite connections: the plugin's
    // default encryption setup builds a keystore MasterKey at load() and
    // bricks the plugin on devices where keygen fails.
    CapacitorSQLite: {
      androidIsEncryption: false,
      iosIsEncryption: false,
    },
  },
}

export default config
