import type { CapacitorConfig } from '@capacitor/cli';

// Configuración del APK del operario (proyecto android-operario). El APK abre la web publicada,
// y la web (operario/) detecta la versión del APK por el User-Agent "SumaqOperarioApk/1N".
const config: CapacitorConfig = {
  appId: 'com.sumaq.operario',
  appName: 'SUMAQ Operario',
  webDir: 'dist',
  server: { url: 'https://pauluwu18.github.io/sumaqapp/operario/', cleartext: false },
  android: { path: 'android-operario', appendUserAgent: 'SumaqOperarioApk/1' },
  plugins: { SystemBars: { insetsHandling: 'native' } }
};

export default config;
