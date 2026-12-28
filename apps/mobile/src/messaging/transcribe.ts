import { recognizeOnDevice } from '@/shell/speech';

/** Transcribe una nota de voz en el propio móvil (MSG-04); null si no se puede en el dispositivo. */
export async function transcribeOnDevice(uri: string, lang: string): Promise<string | null> {
  const found = await recognizeOnDevice(uri, lang);
  const text = (found ?? [])
    .map((r) => r.transcript)
    .join(' ')
    .trim();
  return text || null;
}
