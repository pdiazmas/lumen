import type { DataExport } from '@lumen/contracts';
import { shareFile } from '@/shell/shareFile';
import type { ExportedMessage } from './exportMessages';

/** Copia de datos: lo del servidor y, si se piden, los mensajes que solo tiene este móvil. */
export type DeviceExport = DataExport & {
  messages?: ExportedMessage[];
  people?: Record<string, string>;
};

/** Entrega la copia como archivo .json: descarga en la web y hoja de compartir en el móvil. */
export const saveExport = (data: DeviceExport): Promise<void> =>
  shareFile({
    name: `lumen-datos-${data.generatedAt.slice(0, 10)}.json`,
    mimeType: 'application/json',
    uti: 'public.json',
    content: JSON.stringify(data, null, 2),
  });
