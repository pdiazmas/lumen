import {
  POST_MEDIA_MAX,
  VIDEO_MAX_SECONDS,
  type Filter,
  type LumenTag,
  type Music,
  type SubtitleCue,
} from '@lumen/contracts';
import { create } from 'zustand';
import { ApiError } from '@/api/client';
import { onSignOut } from '@/state/session';
import type { LocalPhoto, LocalVideo } from './photos';

/** Lo que se edita de un vídeo antes de subirlo (m-soc-editor-video, SOC-06). */
export interface VideoEdit {
  start: number;
  end: number;
  filter: Filter;
  overlay: string;
  music: Music | null;
  subtitles: SubtitleCue[];
}

interface Draft {
  photos: LocalPhoto[];
  video: LocalVideo | null;
  edit: VideoEdit | null;
  /** Restaurante u oferta que se etiqueta (SOC-21); llega al abrir «Nueva publicación» desde su ficha. */
  tag: LumenTag | null;
  /** El reel es para anunciar algo (EMP-06): al publicarlo se vuelve a «Nuevo anuncio». */
  ad: AdDraft | null;
}

/** Lo que lleva la dirección de «Anuncios en reels», para volver con lo mismo. */
export type AdDraft = { id: string; nombre?: string; tipo?: string; producto?: string };

const EMPTY: Draft = { photos: [], video: null, edit: null, tag: null, ad: null };

/** Lo elegido entre crear, editar y publicar. Solo en memoria, y de quien lo eligió. Se publican fotos o un vídeo, nunca las dos cosas. */
export const usePostDraft = create<Draft>(() => EMPTY);

/** Lo que ya está en el servidor, por lo que se subió: reintentar o volver atrás no lo sube dos veces. */
const uploads = new Map<string, string>();

export async function uploadOnce(source: unknown, upload: () => Promise<{ id: string }>) {
  const key = JSON.stringify(source);
  const known = uploads.get(key);
  if (known) return known;
  const { id } = await upload();
  uploads.set(key, id);
  return id;
}

const forgetUploads = () => uploads.clear();

/** El servidor ya no tiene lo subido (o ya se usó): el siguiente intento lo sube de nuevo. */
export const forgetIfGone = (error: unknown): never => {
  if (error instanceof ApiError && ['NOT_FOUND', 'VALIDATION_FAILED'].includes(error.code)) {
    forgetUploads();
  }
  throw error;
};

/** Al publicar o al cerrar «Crear»: la siguiente publicación empieza de cero. */
export const clearDraft = () => {
  forgetUploads();
  usePostDraft.setState(EMPTY);
};
onSignOut(clearDraft);

/** Empieza un reel para anunciar algo: el de un restaurante tiene que etiquetarlo. */
export const startDraftAd = (ad: AdDraft, tag: LumenTag | null) =>
  usePostDraft.setState({ ad, tag });

/** Se dejó sin publicar: ni el anuncio ni su etiqueta pasan a la siguiente publicación. */
export const endDraftAd = () =>
  usePostDraft.setState(({ ad, tag }) => ({ ad: null, tag: ad && tag?.id === ad.id ? null : tag }));

export const setDraftTag = (tag: LumenTag | null) => usePostDraft.setState({ tag });

export const setDraftPhotos = (photos: LocalPhoto[]) =>
  usePostDraft.setState({ photos: photos.slice(0, POST_MEDIA_MAX), video: null, edit: null });

/** Lo que dura un vídeo, en segundos. Si el móvil no lo dice, se supone el máximo. */
export const lengthOf = (video: LocalVideo) =>
  video.durationMs > 0 ? video.durationMs / 1000 : VIDEO_MAX_SECONDS;

/** Empieza un reel: el vídeo desde el principio hasta donde cabe, sin filtro ni texto. */
export const setDraftVideo = (video: LocalVideo) =>
  usePostDraft.setState({
    photos: [],
    video,
    edit: {
      start: 0,
      end: Math.min(lengthOf(video), VIDEO_MAX_SECONDS),
      filter: 'normal',
      overlay: '',
      music: null,
      subtitles: [],
    },
  });

export const setVideoEdit = (change: Partial<VideoEdit>) =>
  usePostDraft.setState((s) => ({ edit: s.edit ? { ...s.edit, ...change } : null }));

/** Mueve el inicio; el fin le sigue si el trozo pasa del máximo o se queda sin longitud. */
export function trimStart(edit: VideoEdit, duration: number, wanted: number) {
  const start = Math.min(Math.max(0, wanted), Math.max(0, duration - 1));
  const end = Math.min(Math.max(edit.end, start + 1), start + VIDEO_MAX_SECONDS, duration);
  return { start, end };
}

/** Mueve el fin sin pasar del vídeo ni del máximo. */
export const trimEnd = (edit: VideoEdit, duration: number, wanted: number) => ({
  end: Math.max(
    Math.min(duration, wanted, edit.start + VIDEO_MAX_SECONDS),
    Math.min(duration, edit.start + 1),
  ),
});
