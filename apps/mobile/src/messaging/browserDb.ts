import {
  decrypt,
  deriveSubkey,
  encrypt,
  joinSealed,
  keyedDigest,
  splitSealed,
} from '@lumen/crypto';
import { utf8Decode, utf8Encode } from '@lumen/messaging/client';

const ROWS = 'filas';
const FILES = 'archivos';
const HOLDER = 'turno';
const VERSION = 1;
/** El contexto que separa las dos subclaves de la base (8 caracteres). */
const CONTEXT = 'lumenweb';

/** Una fila guardada: su orden de llegada y su contenido cifrado, con la tabla y la clave dentro. */
interface Row {
  seq: number;
  sealed: Uint8Array;
}

/** Otra pestaña se ha quedado con los chats: esta ya no puede guardar nada. */
export class LostTurnError extends Error {}

/** Lo guardado no se puede descifrar o está a medias. */
export class DamagedDbError extends Error {}

const settled = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB'));
  });

export const deleteBrowserDb = (name: string) => settled(indexedDB.deleteDatabase(name));

/**
 * IndexedDB con todo cifrado (D-288): cada fila lleva dentro su tabla, su clave y su valor, y por
 * fuera solo una huella con clave. Los archivos llegan ya cifrados con la clave de su mensaje.
 */
export class BrowserDb<Change extends { table: string; key: string; value: unknown }> {
  private readonly holder = crypto.randomUUID();
  private readonly order = new Map<string, number>();
  private readonly dataKey: Uint8Array;
  private readonly nameKey: Uint8Array;
  private next = 1;

  private constructor(
    readonly name: string,
    private readonly db: IDBDatabase,
    key: Uint8Array,
  ) {
    this.dataKey = deriveSubkey(key, 1, CONTEXT);
    this.nameKey = deriveSubkey(key, 2, CONTEXT);
    // Al cerrar la sesión en otra pestaña se borra la base: abierta aquí, no se podría.
    db.onversionchange = () => db.close();
  }

  static async open<C extends { table: string; key: string; value: unknown }>(
    name: string,
    key: Uint8Array,
  ): Promise<BrowserDb<C>> {
    const request = indexedDB.open(name, VERSION);
    request.onupgradeneeded = () => {
      for (const store of [ROWS, FILES, HOLDER]) request.result.createObjectStore(store);
    };
    const opened = new BrowserDb<C>(name, await settled(request), key);
    const tx = opened.db.transaction(HOLDER, 'readwrite');
    await settled(tx.objectStore(HOLDER).put(opened.holder, HOLDER));
    return opened;
  }

  close(): void {
    this.db.close();
  }

  /** Todo lo guardado, en orden de llegada. */
  async load(): Promise<Change[]> {
    const store = this.db.transaction(ROWS).objectStore(ROWS);
    const [ids, rows] = await Promise.all([
      settled(store.getAllKeys()) as Promise<string[]>,
      settled(store.getAll()) as Promise<Row[]>,
    ]);
    const entries = ids.map((id, i) => ({ id, ...rows[i]! })).sort((a, b) => a.seq - b.seq);
    return entries.map(({ id, seq, sealed }) => {
      this.order.set(id, seq);
      this.next = seq + 1;
      try {
        return JSON.parse(utf8Decode(decrypt(this.dataKey, splitSealed(sealed), id))) as Change;
      } catch {
        throw new DamagedDbError();
      }
    });
  }

  /** Guarda los cambios en una sola transacción: o quedan todos o ninguno. */
  async commit(changes: Change[]): Promise<void> {
    // Se cifra antes: una transacción de IndexedDB se cierra sola si se la hace esperar.
    const rows = changes.map((change) => {
      const id = keyedDigest(`${change.table}:${change.key}`, this.nameKey);
      if (change.value === null) return { id, row: null };
      const seq = this.order.get(id) ?? this.next++;
      this.order.set(id, seq);
      const plain = utf8Encode(JSON.stringify(change));
      return { id, row: { seq, sealed: joinSealed(encrypt(this.dataKey, plain, id)) } };
    });
    await this.write(ROWS, (store) => {
      for (const { id, row } of rows) {
        if (row) store.put(row, id);
        else store.delete(id);
      }
    });
    for (const { id, row } of rows) if (!row) this.order.delete(id);
  }

  putFile = (id: string, sealed: Blob) => this.write(FILES, (store) => void store.put(sealed, id));
  deleteFile = (id: string) => this.write(FILES, (store) => void store.delete(id));
  getFile = (id: string) =>
    settled<Blob | undefined>(this.db.transaction(FILES).objectStore(FILES).get(id));
  fileIds = () =>
    settled(this.db.transaction(FILES).objectStore(FILES).getAllKeys()) as Promise<string[]>;

  /**
   * Escribe solo si esta pestaña sigue siendo la de los chats. Una que el navegador tenía dormida
   * puede despertar cuando otra ya se los ha quedado: guardar su estado viejo rompería el cifrado.
   */
  private write(name: string, run: (store: IDBObjectStore) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction([name, HOLDER], 'readwrite', { durability: 'strict' });
      let lost = false;
      const holder = tx.objectStore(HOLDER).get(HOLDER);
      holder.onsuccess = () => {
        lost = holder.result !== this.holder;
        if (lost) tx.abort();
        else run(tx.objectStore(name));
      };
      tx.oncomplete = () => resolve();
      tx.onabort = () =>
        reject(lost ? new LostTurnError() : (tx.error ?? new Error('No se ha podido guardar')));
    });
  }
}
