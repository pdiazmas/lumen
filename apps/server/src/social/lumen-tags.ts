import type { Comida } from '@lumen/comida';
import { LumenError, type LumenTag, type LumenTagRef } from '@lumen/contracts';
import type { Trabajo } from '@lumen/trabajo';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { COMIDA } from '../comida/tokens';
import { TRABAJO } from '../trabajo/tokens';

/**
 * Etiquetas LUMEN de una publicación (SOC-21): quien publica solo dice qué restaurante u oferta
 * etiqueta, y el nombre que se enseña lo pone el servidor desde su pilar. Así nadie publica un
 * enlace a un sitio con el nombre de otro, y Social sigue sin conocer a Comida ni a Trabajo.
 */
@Injectable()
export class LumenTagResolver {
  constructor(
    @Optional() @Inject(COMIDA) private readonly comida?: Comida,
    @Optional() @Inject(TRABAJO) private readonly trabajo?: Trabajo,
  ) {}

  /** Lo etiquetado tiene que existir y poder verlo quien publica; si no, «no encontrado». */
  async resolve(viewerId: string, ref: LumenTagRef): Promise<LumenTag> {
    return { ...ref, label: await this.label(viewerId, ref) };
  }

  private async label(viewerId: string, { kind, id }: LumenTagRef): Promise<string> {
    if (kind === 'restaurante' && this.comida) {
      return (await this.comida.restaurants.get(id, viewerId)).name;
    }
    if (kind === 'oferta' && this.trabajo) {
      const job = await this.trabajo.jobs.get(viewerId, id);
      return `${job.title} · ${job.company.name}`;
    }
    throw new LumenError('NOT_FOUND');
  }
}
