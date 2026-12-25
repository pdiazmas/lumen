'use client';
import {
  AppealResolutionSchema,
  DECISION_ACTIONS,
  DecisionRequestSchema,
  STATEMENT_MAX,
  type AppealResolution,
  type DecisionAction,
  type DecisionGround,
  type ModerationCase,
} from '@lumen/contracts';
import { useState } from 'react';
import { Button, ConfirmButton, Field } from '@/components/ui';
import { api, isValid } from '@/lib/api';
import { ACTION, GROUND } from '@/lib/text';
import type { RunAction } from '@/lib/useAction';

const REMOVABLE = new Set<ModerationCase['target']>([
  'perfil',
  'publicacion',
  'comentario',
  'historia',
  'producto',
]);
const ACCOUNT_ACTIONS = new Set<DecisionAction>(['restringir', 'cerrar']);

/** Decisión motivada (DSA art. 17): se explica a la persona afectada y puede reclamarse 6 meses. */
export function DecisionForm({ item, run }: { item: ModerationCase; run: RunAction }) {
  const [action, setAction] = useState<DecisionAction | null>(null);
  const [ground, setGround] = useState<DecisionGround>('condiciones');
  const [statement, setStatement] = useState('');
  const [issue, setIssue] = useState<'action' | 'statement' | null>(null);

  const allowed = (a: DecisionAction) =>
    a === 'retirar'
      ? REMOVABLE.has(item.target)
      : ACCOUNT_ACTIONS.has(a)
        ? item.accountId !== null
        : true;

  const submit = async () => {
    if (!action) return setIssue('action');
    const request = { action, ground, statement: statement.trim() };
    if (!isValid(DecisionRequestSchema, request)) return setIssue('statement');
    setIssue(null);
    await run(
      () => api('POST', `moderation/cases/${item.id}/decision`, request),
      'Decisión guardada.',
      {
        CONFLICT: 'Otra persona ya ha decidido este caso. Vuelve a cargarlo para ver qué decidió.',
        FORBIDDEN: 'Lo tiene que decidir otra persona: la decisión anterior era tuya.',
      },
    );
  };

  return (
    <section className="card" aria-label="Decisión">
      <strong>Caso {item.ref} · Motivos de la decisión</strong>
      <span className="t-body-sm mut">
        Toda decisión se explica al usuario y puede reclamarse durante 6 meses.
      </span>
      <div className="row" role="group" aria-label="Qué decides">
        {DECISION_ACTIONS.map((a) => (
          <button
            key={a}
            type="button"
            className="chip"
            aria-pressed={a === action}
            disabled={!allowed(a)}
            onClick={() => setAction(a)}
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
          <select
            {...control}
            value={ground}
            onChange={(e) => setGround(e.target.value as DecisionGround)}
          >
            {Object.entries(GROUND).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field
        label="Motivos que leerá la persona"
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
            confirm="Cerrar la cuenta y sus sesiones"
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
  const [resolution, setResolution] = useState('');
  const [issue, setIssue] = useState<string | null>(null);
  const resolve = async (outcome: AppealResolution['outcome']) => {
    const request = { outcome, resolution: resolution.trim() };
    if (!isValid(AppealResolutionSchema, request))
      return setIssue('Explica la resolución (20 caracteres o más).');
    setIssue(null);
    await run(
      () => api('POST', `moderation/appeals/${appealId}`, request),
      'Reclamación resuelta.',
      { CONFLICT: 'Otra persona ya ha resuelto esta reclamación. Vuelve a cargar el caso.' },
    );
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
        <Button variant="secondary" small onClick={() => resolve('confirmada')}>
          Confirmar la decisión
        </Button>
        <Button variant="solid" small onClick={() => resolve('revocada')}>
          Revocar la decisión
        </Button>
      </div>
    </>
  );
}
