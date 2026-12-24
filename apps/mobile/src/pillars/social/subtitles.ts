import { SUBTITLE_TEXT_MAX, SUBTITLES_MAX, type SubtitleCue } from '@lumen/contracts';
import { recognizeOnDevice, type Recognized } from '@/shell/speech';

const WORDS_PER_CUE = 7;

type Segment = Recognized['segments'][number];

/** Junta las palabras reconocidas en frases cortas para la pantalla. */
export function toCues(segments: Segment[]): SubtitleCue[] {
  const cues: SubtitleCue[] = [];
  for (let i = 0; i < segments.length; i += WORDS_PER_CUE) {
    const group = segments.slice(i, i + WORDS_PER_CUE);
    const text = group
      .map((s) => s.segment)
      .join(' ')
      .trim()
      .slice(0, SUBTITLE_TEXT_MAX);
    const first = group[0]!;
    const last = group.at(-1)!;
    if (text) {
      cues.push({
        startMs: Math.round(first.startTimeMillis),
        endMs: Math.max(Math.round(last.endTimeMillis), Math.round(first.startTimeMillis) + 1),
        text,
      });
    }
  }
  return cues;
}

/** Subtítulos automáticos reconocidos en el propio móvil (SOC-06); null si no se puede. */
export async function generateSubtitles(uri: string, lang: string): Promise<SubtitleCue[] | null> {
  const found = await recognizeOnDevice(uri, lang);
  return found && toCues(found.flatMap((r) => r.segments));
}

/** Los subtítulos con texto, en el tiempo del vídeo ya recortado. */
export function shiftCues(cues: SubtitleCue[], startMs: number, endMs: number): SubtitleCue[] {
  return cues
    .map((c) => ({
      text: c.text.trim(),
      startMs: Math.round(Math.max(startMs, c.startMs) - startMs),
      endMs: Math.round(Math.min(endMs, c.endMs) - startMs),
    }))
    .filter((c) => c.text && c.endMs > c.startMs)
    .slice(0, SUBTITLES_MAX);
}
