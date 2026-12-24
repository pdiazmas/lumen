import type { Filter, LumenTag, Music, SubtitleCue } from '@lumen/contracts';
import { create } from 'zustand';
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
}

const EMPTY: Draft = { photos: [], video: null, edit: null, tag: null };

/** Lo elegido entre crear, editar y publicar. Solo en memoria, y de quien lo eligió. */
export const usePostDraft = create<Draft>(() => EMPTY);
onSignOut(() => usePostDraft.setState(EMPTY));

export const setDraftTag = (tag: LumenTag | null) => usePostDraft.setState({ tag });

export const setDraftPhotos = (photos: LocalPhoto[]) => usePostDraft.setState({ photos });

/** Empieza un reel: el vídeo entero, sin filtro ni texto. */
export const setDraftVideo = (video: LocalVideo | null) =>
  usePostDraft.setState({
    video,
    edit: video
      ? {
          start: 0,
          end: video.durationMs / 1000,
          filter: 'normal',
          overlay: '',
          music: null,
          subtitles: [],
        }
      : null,
  });

export const setVideoEdit = (change: Partial<VideoEdit>) =>
  usePostDraft.setState((s) => ({ edit: s.edit ? { ...s.edit, ...change } : null }));
