'use client';
import {
  actionFits,
  AppealResolutionSchema,
  DECISION_ACTIONS,
  CaseDecisionSchema,
  STATEMENT_MAX,
  type AppealResolution,
  type DecisionGround,
  type ModerationCase,
} from '@lumen/contracts';
import { useState } from 'react';
import { Button, ConfirmButton, Field } from '@/components/ui';
import { api, isValid } from '@/lib/api';
import { ACTION, CASE_CHANGED, GROUND, accountName } from '@/lib/text';
import type { RunAction } from '@/lib/useAction';
import { useDraft } from '@/lib/useDraft';

/** Decisión motivada (DSA art. 17): se explica a la persona afectada y puede reclamarse 6 meses. */
export function DecisionForm({
  item,
  username,
  seen,
  measured,
  closingNeedsTwo,
  run,
}: {
  item: ModerationCase;
  /** De quién es la cuenta: es lo que se lee antes de cerrarla (JOR-07). */
  username: string | null;
  /** La `revision` del caso que se está leyendo. */
  seen: number;
  /** Ya hubo una medida: levantarla sí se le cuenta a la persona. */
  measured: boolean;
  /** Cerrar la cuenta queda propuesto hasta que otra persona lo apruebe (SEG-56). */
  closingNeedsTwo: boolean;
  run: RunAction;
}) {
  // Se guarda todo: volver con los motivos y sin la decisión llevaría a firmar otra (VIS-05).
  const chosen = useDraft(`moderacion.${item.id}.accion`);
  const basis = useDraft(`moderacion.${item.id}.fundamento`);
  const { text: statement, write: setStatement, sent } = useDraft(`moderacion.${item.id}`);
  const action = DECISION_ACTIONS.find((a) => a === chosen.text && actionFits(a, item));
  const ground = (basis.text || 'condiciones') as DecisionGround;
  const [issue, setIssue] = useState<'action' | 'statement' | null>(null);

  const proposing = action === 'cerrar' && closingNeedsTwo;
  const quiet = action === 'sin-infraccion' && !measured;

  const submit = async () => {
    if (!action) return setIssue('action');
    const request = { action, ground, statement: statement.trim(), seen };
    if (!isValid(CaseDecisionSchema, request)) return setIssue('statement');
    setIssue(null);
    const saved = await run(
      () => api('POST', `moderation/cases/${item.id}/decision`, request),
      proposing
        ? 'Cierre propuesto. Mientras otra persona lo aprueba, la cuenta queda restringida.'
        : 'Decisión guardada.',
      {
        CONFLICT: CASE_CHANGED,
        FORBIDDEN:
          'Lo tiene que decidir otra persona: una reclamación dio la razón contra tu decisión.',
      },
    );
    if (!saved) return;
    sent(statement);
    chosen.sent(action);
    basis.sent(basis.text);
  };

  return (
    <section className="card" aria-label="Decisión">
      <h2>Caso {item.ref} · Motivos de la decisión</h2>
      <span className="t-body-sm mut">
        {quiet
          ? 'A la persona denunciada no se le dice nada: no se ha tomado ninguna medida.'
          : 'La decisión se explica a la persona y puede reclamarse durante 6 meses.'}
        {proposing ? ' Cerrar una cuenta lo tiene que aprobar otra persona.' : null}
      </span>
      <div className="row" role="group" aria-label="Qué decides">
        {DECISION_ACTIONS.map((a) => (
          <button
            key={a}
            type="button"
            className="chip"
            aria-pressed={a === action}
            disabled={!actionFits(a, item)}
            onClick={() => chosen.write(a)}
          >
            {ACTION[a]}
          </button>
        ))}
      </div>
      {issue === 'action' ? (
        <span className="error" role="alert">
          Elige qué decisión tomas.
        </span>
      ) : null}
      <Field label="Fundamento">
        {(control) => (
          <select {...control} value={ground} onChange={(e) => basis.write(e.target.value)}>
            {Object.entries(GROUND).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field
        label={quiet ? 'Motivos para el historial del equipo' : 'Motivos que leerá la persona'}
        hint="No menciones a quien denunció ni nada que permita saber quién es."
        error={
          issue === 'statement'
            ? 'Explica los hechos y la norma o condición incumplida (20 caracteres o más).'
            : null
        }
      >
        {(control) => (
          <textarea
            {...control}
            maxLength={STATEMENT_MAX}
            value={statement}
            onChange={(e) => setStatement(e.target.value)}
          />
        )}
      </Field>
      <div className="row">
        {action === 'cerrar' ? (
          <ConfirmButton
            small
            label="Guardar decisión"
            confirm={
              proposing
                ? `Proponer el cierre de ${accountName(username)}`
                : `Cerrar ${accountName(username)} y sus sesiones`
            }
            onConfirm={submit}
          />
        ) : (
          <Button variant="solid" small onClick={submit}>
            Guardar decisión
          </Button>
        )}
      </div>
    </section>
  );
}

/** Resolver una reclamación: la revisa otra persona del equipo (DSA art. 20). */
export function AppealForm({ appealId, run }: { appealId: string; run: RunAction }) {
  const { text: resolution, write: setResolution, sent } = useDraft(`reclamacion.${appealId}`);
  const [issue, setIssue] = useState<string | null>(null);
  const resolve = async (outcome: AppealResolution['outcome']) => {
    const request = { outcome, resolution: resolution.trim() };
    if (!isValid(AppealResolutionSchema, request))
      return setIssue('Explica la resolución (20 caracteres o más).');
    setIssue(null);
    const saved = await run(
      () => api('POST', `moderation/appeals/${appealId}`, request),
      'Reclamación resuelta.',
      { CONFLICT: 'Esta reclamación ya está resuelta. Vuelve a cargar el caso.' },
    );
    if (saved) sent(resolution);
  };
  return (
    <>
      <Field
        label="Resolución"
        hint="La lee quien ha reclamado. No menciones a otras personas."
        error={issue}
      >
        {(control) => (
          <textarea
            {...control}
            maxLength={STATEMENT_MAX}
            value={resolution}
            onChange={(e) => setResolution(e.target.value)}
          />
        )}
      </Field>
      <div className="row">
        <ConfirmButton
          small
          variant="secondary"
          label="Mantener la decisión"
          confirm="Desestimar la reclamación"
          onConfirm={() => resolve('confirmada')}
        />
        <ConfirmButton
          small
          variant="solid"
          label="Dar la razón a quien reclama"
          confirm="Revocar la decisión"
          onConfirm={() => resolve('revocada')}
        />
      </div>
    </>
  );
}
