'use client';
import type { ProposalAnswer, StaffProposal } from '@lumen/contracts';
import { useStaffSession } from '@/components/Shell';
import { Button, ConfirmButton, Quote } from '@/components/ui';
import { api } from '@/lib/api';
import { CASE_CHANGED, NOT_INDEPENDENT, formatDateTime } from '@/lib/text';
import type { RunAction } from '@/lib/useAction';

/** Una decisión que espera a otra persona (SEG-56): quien la propuso solo puede retirarla. */
export function ProposalCard({
  proposal: { id, by, decision, createdAt },
  path,
  what,
  onDiscard = 'Propuesta descartada.',
  seen,
  run,
}: {
  proposal: StaffProposal;
  /** Dónde se contesta. */
  path: string;
  /** Qué pasa si se aprueba. */
  what: string;
  /** Qué se dice si no sigue adelante. */
  onDiscard?: string;
  /** En un caso, la `revision` que se está leyendo. */
  seen?: number;
  run: RunAction;
}) {
  const mine = useStaffSession().member.id === by.id;
  const answer = (approve: boolean, done: string) =>
    run(
      () => api('POST', path, { id, approve, seen } satisfies ProposalAnswer & { seen?: number }),
      done,
      {
        CONFLICT:
          seen === undefined
            ? 'Alguien ya la ha contestado, o lo que se decide ha cambiado.'
            : CASE_CHANGED,
        FORBIDDEN: NOT_INDEPENDENT,
      },
    );
  return (
    <section className="card" aria-label="Pendiente de otra persona">
      <h2>
        {what} · {mine ? 'Lo propones tú' : `Lo propone ${by.name}`}, {formatDateTime(createdAt)}
      </h2>
      {decision ? <Quote>{decision.statement}</Quote> : null}
      <div className="row">
        {mine ? (
          <span className="mut">Falta que la apruebe otra persona de esta cola.</span>
        ) : (
          <ConfirmButton
            small
            variant="solid"
            label="Aprobar la propuesta"
            confirm={what}
            onConfirm={() => answer(true, 'Propuesta aprobada.')}
          />
        )}
        <Button small variant="secondary" onClick={() => answer(false, onDiscard)}>
          {mine ? 'Retirar la propuesta' : 'Rechazar la propuesta'}
        </Button>
      </div>
    </section>
  );
}
