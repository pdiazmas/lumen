import { LumenError } from '@lumen/contracts';

/** Cuántas veces por minuto se puede hacer algo, por clave. Vive en memoria: hay un solo servidor (D-185). */
export class Pace {
  private seen = new Map<string, number>();
  private since = 0;

  constructor(private readonly perMinute: number) {}

  take(key: string, now: Date): void {
    if (now.getTime() - this.since >= 60_000) {
      this.seen.clear();
      this.since = now.getTime();
    }
    const times = (this.seen.get(key) ?? 0) + 1;
    if (times > this.perMinute) throw new LumenError('RATE_LIMITED');
    this.seen.set(key, times);
  }
}
