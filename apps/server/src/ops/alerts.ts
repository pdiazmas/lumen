import type { MessageSender } from '@lumen/contracts';
import type { Staff } from '@lumen/staff';
import { Logger } from '@nestjs/common';
import { safeError } from '../security/logging';

const logger = new Logger('Alertas');

/** Así se distinguen de los canales de envío, que se apuntan en la misma tabla. */
const saved = (task: string) => `tarea:${task}`;

/**
 * Avisa por correo cuando una tarea de fondo sigue fallando tras repetirse, como que el dinero no
 * cuadre. Una sola vez por avería, aunque el servidor se duerma y despierte: queda apuntada en la
 * base hasta que la tarea vuelve a ir bien.
 */
export class TaskAlerts {
  constructor(
    private readonly outages: Pick<Staff['outages'], 'open' | 'close' | 'list'>,
    private readonly sender: MessageSender,
    private readonly address: string,
  ) {}

  /** Tras cada pasada: `failed`, las que ya no se van a repetir hasta la próxima hora. */
  async after(passed: readonly string[], failed: readonly string[]): Promise<void> {
    try {
      const known = new Set((await this.outages.list()).map(({ name }) => name));
      for (const task of passed) if (known.has(saved(task))) await this.outages.close(saved(task));
      const fresh = failed.filter((task) => !known.has(saved(task)));
      if (!fresh.length) return;
      await this.sender.send({ channel: 'email', address: this.address }, 'task_failing', {
        tasks: fresh.join(', '),
      });
      // Después de mandarlo: si el correo no sale, se vuelve a intentar en la pasada siguiente.
      for (const task of fresh) await this.outages.open(saved(task), new Date());
    } catch (error) {
      logger.error({ error: safeError(error) }, 'No se ha podido avisar de una tarea averiada');
    }
  }
}
