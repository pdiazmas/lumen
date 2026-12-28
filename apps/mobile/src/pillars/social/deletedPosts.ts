import { create } from 'zustand';

const useDeleted = create<{ ids: ReadonlySet<string> }>(() => ({ ids: new Set() }));

/** Publicación recién borrada: sale de todas las listas ya cargadas, no solo de la que se ve. */
export const markDeleted = (postId: string) =>
  useDeleted.setState(({ ids }) => ({ ids: new Set(ids).add(postId) }));

export const useDeletedPosts = () => useDeleted((s) => s.ids);
