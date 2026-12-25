'use client';
import type { ProposalAnswer, StaffProposal } from '@lumen/contracts';
import { useStaffSession } from '@/components/Shell';
import { Button, ConfirmButton, Quote } from '@/components/ui';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/text';
import type { RunAction } from '@/lib/useAction';

/** Una decisión que espera a otra persona (SEG-56): quien la propuso solo puede retirarla. */
export function ProposalCard({
  proposal: { id, by, decision, createdAt },
  path,
  what,
  run,
}: {
  proposal: StaffProposal;
  /** Dónde se contesta. */
  path: string;
  /** Qué pasa si se aprueba. */
  what: string;
  run: RunAction;
}) {
  const mine = useStaffSession().member.id === by.id;
  const answer = (approve: boolean, done: string) =>
    run(() => api('POST', path, { id, approve } satisfies ProposalAnswer), done, {
      CONFLICT: 'Alguien ya la ha contestado, o lo que se decide ha cambiado.',
      FORBIDDEN:
        'Tiene que contestarla otra persona: ni quien invitó a quien la propone, ni alguien recién llegado.',
    });
  return (
    <section className="card" aria-label="Pendiente de otra persona">
      <strong>
        {what} · {mine ? 'Lo propones tú' : `Lo propone ${by.name}`}, {formatDateTime(createdAt)}
      </strong>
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
        <Button small variant="secondary" onClick={() => answer(false, 'Propuesta descartada.')}>
          {mine ? 'Retirar la propuesta' : 'Rechazar la propuesta'}
        </Button>
      </div>
    </section>
  );
}
