import type { PickedFile } from './localFile';

const blobOf = async (uri: string) => (await fetch(uri)).blob();

export const sizeOf = async (uri: string): Promise<number> => (await blobOf(uri)).size;

export const discard = (uri: string): void => URL.revokeObjectURL(uri);

export function pickFile(): Promise<PickedFile | null> {
  const input = document.createElement('input');
  input.type = 'file';
  return new Promise((resolve) => {
    input.addEventListener('cancel', () => resolve(null));
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      const { name, type, size } = file;
      resolve({ uri: URL.createObjectURL(file), name, mime: type, size });
    });
    input.click();
  });
}

/** Suficiente para la voz: unos 2 MB por minuto. */
const VOICE_RATE = 16_000;
const WAV_HEADER = 44;

/** Un WAV mono de 16 bits: lo único que reproducen todos los móviles y navegadores sin más. */
function toWav(samples: Float32Array, rate: number): Blob {
  const view = new DataView(new ArrayBuffer(WAV_HEADER + samples.length * 2));
  const text = (at: number, value: string) =>
    [...value].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, view.byteLength - 8, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) =>
    view.setInt16(WAV_HEADER + i * 2, Math.max(-1, Math.min(1, s)) * 0x7fff, true),
  );
  return new Blob([view], { type: 'audio/wav' });
}

/**
 * Safari graba en MP4 con AAC, que se oye en todas partes. Chrome y Firefox, en WebM, que el iPhone
 * no reproduce: se pasa a WAV antes de cifrarla.
 */
export async function portableAudio(uri: string): Promise<{ uri: string; mime: string }> {
  const recorded = await blobOf(uri);
  if (/^audio\/mp4(?!.*opus)/.test(recorded.type)) return { uri, mime: 'audio/mp4' };
  const context = new OfflineAudioContext(1, 1, VOICE_RATE);
  const audio = await context.decodeAudioData(await recorded.arrayBuffer());
  discard(uri);
  const wav = toWav(audio.getChannelData(0), audio.sampleRate);
  return { uri: URL.createObjectURL(wav), mime: wav.type };
}
