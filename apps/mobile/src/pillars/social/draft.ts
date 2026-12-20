import { create } from 'zustand';
import type { LocalPhoto } from './photos';

/** Fotos elegidas entre «Nueva publicación» y «Publicar». Solo en memoria. */
export const usePostDraft = create<{ photos: LocalPhoto[] }>(() => ({ photos: [] }));

export const setDraftPhotos = (photos: LocalPhoto[]) => usePostDraft.setState({ photos });
