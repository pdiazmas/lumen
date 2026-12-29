import { File, Paths } from 'expo-file-system';

/** Un archivo elegido por la persona. */
export interface PickedFile {
  uri: string;
  name: string;
  mime: string;
  size: number;
}

export const sizeOf = async (uri: string): Promise<number> => new File(uri).size;

/** Borra un archivo de paso (de la cámara, del recorte, de la grabadora); los de la persona no se tocan. */
export function discard(uri: string): void {
  const file = new File(uri);
  if (uri.startsWith(Paths.cache.uri) && file.exists) file.delete();
}

export async function pickFile(): Promise<PickedFile | null> {
  const picked = await File.pickFileAsync();
  if (picked.canceled) return null;
  const { uri, name, type, size } = picked.result;
  return { uri, name, mime: type, size };
}

/** La grabadora del móvil ya deja las notas de voz en un formato que se oye en todas partes. */
export const portableAudio = async (uri: string) => ({ uri, mime: 'audio/mp4' });
