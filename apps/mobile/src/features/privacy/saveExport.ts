import type { DataExport } from '@lumen/contracts';
import { Platform, Share } from 'react-native';

/** Entrega la copia de datos: descarga de un .json en la web y hoja de compartir en el móvil. */
export async function saveExport(data: DataExport): Promise<void> {
  const json = JSON.stringify(data, null, 2);
  if (Platform.OS !== 'web') {
    await Share.share({ title: 'lumen-datos.json', message: json });
    return;
  }
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `lumen-datos-${data.generatedAt.slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(url);
}
