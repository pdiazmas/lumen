'use client';
import {
  DECISION_ACTIONS,
  DecisionRequestSchema,
  STATEMENT_MAX,
  type DecisionAction,
  type DecisionGround,
  type ModerationCase,
} from '@lumen/contracts';
import { useState } from 'react';
import { Alert, Button } from '@/components/ui';
import { api, firstIssue } from '@/lib/api';
import { ACTION, GROUND } from '@/lib/text';

const REMOVABLE = new Set<ModerationCase['target']>([
  'perfil',
  'publicacion',
  'comentario',
  'historia',
  'producto',
]);
const ACCOUNT_ACTIONS = new Set<DecisionAction>(['restringir', 'cerrar']);

/** Decisión motivada (DSA art. 17): se explica a la persona afectada y puede reclamarse 6 meses. */
export function DecisionForm({
  item,
  initialAction,
  onDecided,
}: {
  item: ModerationCase;
  initialAction: DecisionAction | null;
  onDecided: () => void;
}) {
  const [action, setAction] = useState<DecisionAction | null>(initialAction);
  const [ground, setGround] = useState<DecisionGround>('condiciones');
  const [statement, setStatement] = useState('');
  const [issue, setIssue] = useState<string | null>(null);

  const allowed = (a: DecisionAction) =>
    a === 'retirar'
      ? REMOVABLE.has(item.target)
      : ACCOUNT_ACTIONS.has(a)
        ? item.accountId !== null
        : true;

  const submit = async () => {
    const request = { action, ground, statement: statement.trim() };
    if (!action) return setIssue('Elige qué decisión tomas.');
    if (firstIssue(DecisionRequestSchema, request))
      return setIssue(
        'Explica los hechos y la norma o condición incumplida (20 caracteres o más).',
      );
    try {
      await api('POST', `moderation/cases/${item.id}/decision`, request);
      onDecided();
    } catch {
      setIssue('No se ha podido guardar la decisión.');
    }
  };

  return (
    <section className="card" aria-label="Decisión">
      <strong>Caso {item.ref} · Motivos de la decisión</strong>
      <span className="t-body-sm mut">
        Toda decisión se explica al usuario y puede reclamarse durante 6 meses.
      </span>
      <div className="row" role="group" aria-label="Decisión">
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
      <div className="field">
        <label htmlFor="ground">Fundamento</label>
        <select
          id="ground"
          value={ground}
          onChange={(e) => setGround(e.target.value as DecisionGround)}
        >
          {Object.entries(GROUND).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="statement">Motivos que leerá la persona</label>
        <textarea
          id="statement"
          maxLength={STATEMENT_MAX}
          value={statement}
          onChange={(e) => setStatement(e.target.value)}
        />
      </div>
      {issue ? <p className="error">{issue}</p> : null}
      <div className="row">
        <Button variant="solid" small onClick={submit}>
          Guardar decisión
        </Button>
      </div>
    </section>
  );
}

/** Resolver una reclamación: la revisa otra persona del equipo (DSA art. 20). */
export function AppealForm({ appealId, onResolved }: { appealId: string; onResolved: () => void }) {
  const [resolution, setResolution] = useState('');
  const [error, setError] = useState<string | null>(null);
  const resolve = async (outcome: 'confirmada' | 'revocada') => {
    if (resolution.trim().length < 20)
      return setError('Explica la resolución (20 caracteres o más).');
    try {
      await api('POST', `moderation/appeals/${appealId}`, {
        outcome,
        resolution: resolution.trim(),
      });
      onResolved();
    } catch {
      setError('La reclamación la tiene que resolver otra persona distinta de quien decidió.');
    }
  };
  return (
    <div className="card">
      <div className="field">
        <label htmlFor={`resolution-${appealId}`}>Resolución</label>
        <textarea
          id={`resolution-${appealId}`}
          maxLength={STATEMENT_MAX}
          value={resolution}
          onChange={(e) => setResolution(e.target.value)}
        />
      </div>
      {error ? <Alert tone="danger" title={error} /> : null}
      <div className="row">
        <Button variant="secondary" small onClick={() => resolve('confirmada')}>
          Confirmar la decisión
        </Button>
        <Button variant="solid" small onClick={() => resolve('revocada')}>
          Revocar la decisión
        </Button>
      </div>
    </div>
  );
}
