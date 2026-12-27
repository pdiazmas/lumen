import { LumenError } from '@lumen/contracts';

/** Cuántas operaciones lentas tiene en marcha cada cuenta. */
export class Slots {
  private readonly taken = new Map<string, number>();

  constructor(private readonly max: number) {}

  /** Ocupa un sitio y devuelve cómo dejarlo libre; se puede llamar más de una vez. */
  take(accountId: string): () => void {
    const now = this.taken.get(accountId) ?? 0;
    if (now >= this.max) throw new LumenError('RATE_LIMITED');
    this.taken.set(accountId, now + 1);
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      const left = this.taken.get(accountId)! - 1;
      if (left) this.taken.set(accountId, left);
      else this.taken.delete(accountId);
    };
  }
}
