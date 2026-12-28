import { MAX_PROFILES, type PublicProfile } from '@lumen/contracts';
import { isTransient } from './sendFailure';
import type { MessagingStore, Person } from './store';

/** Un nombre se da por bueno un día; después se sigue enseñando mientras llega el nuevo. */
const FRESH_MS = 24 * 3600_000;
/** Quien ya no está se vuelve a buscar pasado este tiempo: puede haber quitado un bloqueo. */
const GONE_MS = 10 * 60_000;
/** Tras un fallo de red no se insiste con cada cambio de la bandeja. */
const PAUSE_MS = 60_000;

export interface PeopleDeps {
  store: Pick<MessagingStore, 'listPeople' | 'savePeople' | 'deletePerson'>;
  /** Perfiles de varias cuentas; las que faltan ya no están o hay un bloqueo. */
  fetch: (accountIds: string[]) => Promise<PublicProfile[]>;
  changed: () => void;
  now: () => Date;
}

interface Asked {
  promise: Promise<PublicProfile>;
  resolve: (profile: PublicProfile) => void;
  reject: (error: unknown) => void;
}

/**
 * Cómo se llama cada persona con la que se habla. Se guarda en la base cifrada del móvil, junto a sus
 * chats: sin conexión, o con cientos de chats, la bandeja sigue diciendo quién es quién (R5A-01).
 */
export class People {
  private readonly known = new Map<string, Person>();
  private readonly gone = new Map<string, number>();
  private readonly asked = new Map<string, Asked>();
  private loading: Promise<void> | null = null;
  private flushing = false;
  private pausedUntil = 0;
  /** Su chat se ha borrado: si una pantalla abierta aún pide el nombre, no se vuelve a guardar. */
  private readonly unsaved = new Set<string>();
  /** Falta algún nombre que no se pudo pedir. */
  private missing = false;

  constructor(private readonly deps: PeopleDeps) {}

  load(): Promise<void> {
    this.loading ??= this.deps.store.listPeople().then((people) => {
      for (const person of people) this.known.set(person.profile.accountId, person);
    });
    return this.loading;
  }

  /** Lo que se sabe ahora mismo, sin esperar; si falta o es antiguo, se pide y avisa al llegar. */
  peek(id: string): PublicProfile | 'gone' | null {
    const now = this.deps.now().getTime();
    if ((this.gone.get(id) ?? 0) > now) return 'gone';
    const person = this.known.get(id);
    if (!person || now - Date.parse(person.at) > FRESH_MS) this.ask(id).catch(() => undefined);
    return person?.profile ?? null;
  }

  async get(id: string): Promise<PublicProfile> {
    await this.load();
    const found = this.peek(id);
    if (found === 'gone') throw notFound();
    return found ?? this.ask(id);
  }

  /** Vuelve a haber conexión: se piden los nombres que faltaban. */
  retry(): void {
    if (!this.missing) return;
    this.missing = false;
    this.pausedUntil = 0;
    this.deps.changed();
  }

  /** Olvida a los demás: al borrar un chat no queda ni con quién era (R6B-04). */
  async keepOnly(used: ReadonlySet<string>): Promise<void> {
    await this.load();
    for (const id of [...this.known.keys()].filter((known) => !used.has(known))) {
      this.unsaved.add(id);
      await this.forget(id);
    }
  }

  private async forget(id: string): Promise<void> {
    this.known.delete(id);
    await this.deps.store.deletePerson(id);
  }

  private ask(id: string): Promise<PublicProfile> {
    const waiting = this.asked.get(id);
    if (waiting) return waiting.promise;
    if (this.pausedUntil > this.deps.now().getTime()) {
      this.missing = true;
      return Promise.reject(Object.assign(new Error('Sin conexión'), { code: 'NETWORK' }));
    }
    const entry = {} as Asked;
    entry.promise = new Promise((resolve, reject) => Object.assign(entry, { resolve, reject }));
    this.asked.set(id, entry);
    void this.flush();
    return entry.promise;
  }

  /** Una petición cada vez: lo que pide una pantalla mientras tanto va junto en la siguiente. */
  private async flush(): Promise<void> {
    if (this.flushing) return;
    this.flushing = true;
    await Promise.resolve();
    try {
      while (this.asked.size) await this.fetchPage([...this.asked.keys()].slice(0, MAX_PROFILES));
    } finally {
      this.flushing = false;
    }
  }

  private async fetchPage(ids: string[]): Promise<void> {
    const settle = (id: string, act: (entry: Asked) => void) => {
      const entry = this.asked.get(id);
      this.asked.delete(id);
      if (entry) act(entry);
    };
    try {
      const found = new Map((await this.deps.fetch(ids)).map((p) => [p.accountId, p]));
      const at = this.deps.now();
      await this.deps.store.savePeople(
        [...found.values()]
          .filter(({ accountId }) => !this.unsaved.has(accountId))
          .map((profile) => ({ profile, at: at.toISOString() })),
      );
      let news = false;
      for (const id of ids) {
        const profile = found.get(id);
        const before = this.known.get(id)?.profile;
        news ||= !profile || JSON.stringify(profile) !== JSON.stringify(before);
        if (profile) {
          this.gone.delete(id);
          this.known.set(id, { profile, at: at.toISOString() });
          settle(id, (entry) => entry.resolve(profile));
        } else {
          this.gone.set(id, at.getTime() + GONE_MS);
          await this.forget(id);
          settle(id, (entry) => entry.reject(notFound()));
        }
      }
      if (news) this.deps.changed();
    } catch (error) {
      if (isTransient(error)) this.missing = true;
      const { retryAfter = 0 } = error as { retryAfter?: number };
      this.pausedUntil = this.deps.now().getTime() + Math.max(retryAfter * 1000, PAUSE_MS);
      for (const id of ids) settle(id, (entry) => entry.reject(error));
    }
  }
}

const notFound = () => Object.assign(new Error('La cuenta ya no está'), { code: 'NOT_FOUND' });
