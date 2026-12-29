import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

export interface SharedFile {
  name: string;
  mimeType: string;
  /** Tipo de Apple (UTI), para que la hoja de compartir ofrezca las apps que lo abren. */
  uti: string;
  content: string | Uint8Array<ArrayBuffer>;
}

/** Entrega un archivo que ya está en el dispositivo: descarga en la web, hoja de compartir en el móvil. */
export async function shareUri(
  uri: string,
  { name, mime, title }: { name: string; mime: string; title: string },
): Promise<void> {
  if (Platform.OS === 'web') download(uri, name);
  else await Sharing.shareAsync(uri, { mimeType: mime, dialogTitle: title });
}

function download(url: string, name: string): void {
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
}

/**
 * Entrega un archivo hecho en la app: descarga en la web y hoja de compartir en el móvil. El
 * archivo solo pasa por la caché el tiempo de entregarlo, porque suele llevar datos personales.
 */
export async function shareFile({ name, mimeType, uti, content }: SharedFile): Promise<void> {
  if (Platform.OS !== 'web') {
    const file = new File(Paths.cache, name);
    if (file.exists) file.delete();
    file.create();
    file.write(content);
    try {
      await Sharing.shareAsync(file.uri, { mimeType, UTI: uti });
    } finally {
      file.delete();
    }
    return;
  }
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  download(url, name);
  URL.revokeObjectURL(url);
}

/** Los bytes de un texto en base64, como llegan los documentos del servidor. */
export const bytesFromBase64 = (base64: string) =>
  Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
