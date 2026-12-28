import { uuidv7 } from '@lumen/crypto';

const TTL_MS = 30 * 60_000;
const LISTS_MAX = 500;

interface RankedList {
  viewerId: string;
  postIds: string[];
  expiresAt: number;
}

/**
 * Listas ya ordenadas por relevancia mientras alguien las recorre. Sin guardarlas, cada página se
 * ordenaría de nuevo con los me gusta de ese momento y saldrían repetidas o saltadas. Viven en
 * memoria: si el servidor se reinicia, la siguiente página se ordena otra vez y ya está.
 */
export class RankedLists {
  private readonly lists = new Map<string, RankedList>();

  save(viewerId: string, postIds: string[], now: number): string {
    for (const [id, list] of this.lists) {
      if (list.expiresAt > now && this.lists.size < LISTS_MAX) break;
      this.lists.delete(id);
    }
    const id = uuidv7();
    this.lists.set(id, { viewerId, postIds, expiresAt: now + TTL_MS });
    return id;
  }

  /** La lista, si es de quien la pide y no ha caducado. */
  find(viewerId: string, id: string, now: number): string[] | null {
    const list = this.lists.get(id);
    return list && list.viewerId === viewerId && list.expiresAt > now ? list.postIds : null;
  }

  forget(viewerId: string): void {
    for (const [id, list] of this.lists) if (list.viewerId === viewerId) this.lists.delete(id);
  }
}
