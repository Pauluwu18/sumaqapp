import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.sumaq.agenda',
  appName: 'SUMAQ Agenda',
  webDir: 'dist',
  // La app abre siempre la versión publicada en la web: cada cambio llega sin regenerar el APK.
  server: {
    url: 'https://pauluwu18.github.io/sumaqapp/',
    cleartext: false
  },
  plugins: {
    // El contenido se acomoda debajo de la barra de notificaciones y sobre los botones del sistema
    SystemBars: {
      insetsHandling: 'native'
    }
  }
};

export default config;
