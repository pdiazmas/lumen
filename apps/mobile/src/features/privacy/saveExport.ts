import type { DataExport } from '@lumen/contracts';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import type { ExportedMessage } from './exportMessages';

/** Copia de datos: lo del servidor y, si se piden, los mensajes que solo tiene este móvil. */
export type DeviceExport = DataExport & { messages?: ExportedMessage[] };

const fileName = (data: DeviceExport) => `lumen-datos-${data.generatedAt.slice(0, 10)}.json`;

/** Entrega la copia como archivo .json: descarga en la web y hoja de compartir en el móvil. */
export async function saveExport(data: DeviceExport): Promise<void> {
  const json = JSON.stringify(data, null, 2);
  if (Platform.OS !== 'web') {
    const file = new File(Paths.cache, fileName(data));
    if (file.exists) file.delete();
    file.create();
    file.write(json);
    try {
      await Sharing.shareAsync(file.uri, { mimeType: 'application/json', UTI: 'public.json' });
    } finally {
      // Lleva datos personales: no se queda en la caché una vez entregado.
      file.delete();
    }
    return;
  }
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName(data);
  link.click();
  URL.revokeObjectURL(url);
}
