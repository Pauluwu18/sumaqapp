import { Capacitor } from '@capacitor/core';

const aBase64 = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });

/**
 * Descarga un archivo. En el navegador/PC usa un enlace de descarga; en la app Android
 * (donde el WebView no descarga blobs) lo guarda y abre el menú de compartir para
 * guardarlo en el teléfono, Drive o enviarlo por WhatsApp.
 */
export const descargarArchivo = async (blob: Blob, nombre: string): Promise<void> => {
  if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Filesystem') && Capacitor.isPluginAvailable('Share')) {
    const [{ Filesystem, Directory }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
    const archivo = await Filesystem.writeFile({ path: nombre, data: await aBase64(blob), directory: Directory.Cache });
    try {
      await Share.share({ title: nombre, dialogTitle: 'Guardar o enviar el Excel', url: archivo.uri });
    } catch (e: any) {
      if (!/cancel/i.test(String(e?.message || e))) throw e;
    }
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};
