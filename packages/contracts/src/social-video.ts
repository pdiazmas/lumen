import { z } from 'zod';

/** Reels y vídeos de Social (SOC-05, SOC-06, SOC-31). */
export const VIDEO_MAX_SECONDS = 180;
export const MAX_VIDEO_BYTES = 300 * 1024 * 1024;
export const SUBTITLES_MAX = 300;
export const SUBTITLE_TEXT_MAX = 120;
export const OVERLAY_MAX = 100;

/** Filtros de la cámara y del editor: el servidor los aplica al recodificar (m-soc-camara). */
export const FilterSchema = z.enum(['normal', 'calido', 'mono', 'grano', 'noche']);
export type Filter = z.infer<typeof FilterSchema>;

export const PhotoUploadQuerySchema = z.object({ filtro: FilterSchema.default('normal') }).strict();
export type PhotoUploadQuery = z.infer<typeof PhotoUploadQuerySchema>;

const seconds = z.coerce.number().min(0).max(3600);

/** Recorte (en segundos) y filtro: se aplican al recodificar en el servidor. */
export const VideoUploadQuerySchema = z
  .object({
    filtro: FilterSchema.default('normal'),
    inicio: seconds.default(0),
    fin: seconds.optional(),
  })
  .strict()
  .refine((q) => q.fin === undefined || q.fin > q.inicio, { path: ['fin'] });
export type VideoUploadQuery = z.infer<typeof VideoUploadQuerySchema>;

export const SubtitleCueSchema = z
  .object({
    startMs: z.number().int().min(0),
    endMs: z.number().int().min(1),
    text: z.string().trim().min(1).max(SUBTITLE_TEXT_MAX),
  })
  .strict()
  .refine((c) => c.endMs > c.startMs, { path: ['endMs'] });
export type SubtitleCue = z.infer<typeof SubtitleCueSchema>;

/** Subtítulos (generados en el móvil y corregidos a mano) y texto sobre el vídeo. */
export const VideoDetailsSchema = z
  .object({
    subtitles: z.array(SubtitleCueSchema).max(SUBTITLES_MAX),
    overlay: z.string().trim().min(1).max(OVERLAY_MAX).nullable(),
  })
  .strict();
export type VideoDetails = z.infer<typeof VideoDetailsSchema>;

/** Música del reel: solo título y artista, sin catálogo con licencia (D-59). */
export const MUSIC_TEXT_MAX = 60;
export const MusicSchema = z
  .object({
    title: z.string().trim().min(1).max(MUSIC_TEXT_MAX),
    artist: z.string().trim().min(1).max(MUSIC_TEXT_MAX),
  })
  .strict();
export type Music = z.infer<typeof MusicSchema>;
