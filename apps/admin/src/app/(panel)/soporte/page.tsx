'use client';
import {
  SupportWriteSchema,
  SUPPORT_TEXT_MAX,
  type StaffOrderClaim,
  type StaffSupportCase,
  type StaffSupportThread,
} from '@lumen/contracts';
import { useState } from 'react';
import { Alert, Badge, Button, Loading, Page, Table, TemporaryAccess } from '@/components/ui';
import { api, firstIssue } from '@/lib/api';
import { CLAIM_REASON, ORIGIN, formatDateTime, formatEuros, formatMinutes } from '@/lib/text';
import { useResource } from '@/lib/useResource';

function Conversation({ id, onChanged }: { id: string; onChanged: () => void }) {
  const { data, error, reload } = useResource(
    () => api<StaffSupportThread>('GET', `support/cases/${id}`),
    [id],
  );
  const [text, setText] = useState('');
  const [issue, setIssue] = useState<string | null>(null);
  const run = async (action: () => Promise<void>) => {
    setIssue(null);
    try {
      await action();
      reload();
      onChanged();
    } catch {
      setIssue('No se ha podido guardar.');
    }
  };
  const reply = () => {
    if (firstIssue(SupportWriteSchema, { text: text.trim() }))
      return setIssue('Escribe la respuesta.');
    return run(async () => {
      await api('POST', `support/cases/${id}/messages`, { text: text.trim() });
      setText('');
    });
  };
  if (!data) return <Loading error={error} />;
  return (
    <section className="card" aria-label={`Caso ${data.case.ref}`}>
      <strong>
        Caso {data.case.ref} · {data.case.subject}
      </strong>
      {data.messages.map((m) => (
        <p key={m.id} className="quote">
          <span className="t-caption mut">
            {m.from === 'equipo' ? `${m.staffName} · equipo` : 'Persona'} ·{' '}
            {formatDateTime(m.sentAt)}
          </span>
          {'\n'}
          {m.text}
        </p>
      ))}
      <Alert title="No pidas ni aceptes códigos">
        El panel no permite ver ni cambiar credenciales de un usuario.
      </Alert>
      {data.case.status === 'resuelto' ? (
        <span className="mut">Caso resuelto. Si la persona vuelve a escribir, se reabre.</span>
      ) : (
        <>
          <div className="field">
            <label htmlFor="reply">Respuesta</label>
            <textarea
              id="reply"
              maxLength={SUPPORT_TEXT_MAX}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </div>
          <div className="row">
            <Button variant="solid" small onClick={reply}>
              Responder
            </Button>
            <Button
              variant="secondary"
              small
              onClick={() => run(() => api('POST', `support/cases/${id}/resolve`))}
            >
              Dar por resuelto
            </Button>
          </div>
        </>
      )}
      {issue ? <p className="error">{issue}</p> : null}
    </section>
  );
}

/**
 * Incidencias de Comida que el restaurante no ha aceptado o no ha contestado (SEG-28). Soporte
 * devuelve lo reclamado o lo deniega; queda en el registro.
 */
function OrderClaims() {
  const { data, error, reload } = useResource(
    () => api<StaffOrderClaim[]>('GET', 'support/order-claims'),
    [],
  );
  const [issue, setIssue] = useState<string | null>(null);
  const decide = async (orderId: string, refund: boolean) => {
    setIssue(null);
    try {
      await api('POST', `support/order-claims/${orderId}`, { refund });
      reload();
    } catch {
      setIssue('No se ha podido guardar.');
    }
  };
  if (!data) return <Loading error={error} />;
  if (!data.length) return null;
  return (
    <section aria-label="Incidencias de pedidos">
      <h2 className="t-title-sm">Incidencias de pedidos</h2>
      <Table head={['Restaurante', 'Pedido', 'A devolver', 'Reclamado', 'Decisión']}>
        {data.map((claim) => (
          <tr key={claim.orderId}>
            <td>{claim.restaurantName}</td>
            <td>
              {claim.items.map((item) => `${item.quantity} × ${item.name}`).join(', ')}
              <p>
                <Badge>{CLAIM_REASON[claim.reason]}</Badge>
                {claim.denied ? ' El restaurante dice que no' : null}
              </p>
              {claim.text ? <p className="quote">{claim.text}</p> : null}
            </td>
            <td>
              {formatEuros(claim.refundCents)} de {formatEuros(claim.totalCents)}
            </td>
            <td>{formatDateTime(claim.createdAt)}</td>
            <td>
              <div className="row">
                <Button variant="solid" small onClick={() => decide(claim.orderId, true)}>
                  Devolver
                </Button>
                <Button variant="secondary" small onClick={() => decide(claim.orderId, false)}>
                  Denegar
                </Button>
              </div>
            </td>
          </tr>
        ))}
      </Table>
      {issue ? <p className="error">{issue}</p> : null}
    </section>
  );
}

/** Cola de soporte (d-adm-soporte): primero lo que más lleva esperando. */
export default function Support() {
  const { data, error, reload } = useResource(
    () => api<StaffSupportCase[]>('GET', 'support/cases'),
    [],
  );
  const [selected, setSelected] = useState<string | null>(null);
  return (
    <Page title="Soporte">
      <TemporaryAccess />
      {!data ? (
        <Loading error={error} />
      ) : data.length === 0 ? (
        <p className="mut">No hay casos abiertos.</p>
      ) : (
        <div className="cols">
          <Table head={['Caso', 'Asunto', 'Pilar', 'Espera']}>
            {data.map((c) => (
              <tr key={c.id}>
                <td>
                  <button
                    type="button"
                    className="chip"
                    aria-pressed={c.id === selected}
                    onClick={() => setSelected(c.id)}
                  >
                    {c.ref}
                  </button>
                </td>
                <td>{c.subject}</td>
                <td>{ORIGIN[c.topic]}</td>
                <td>
                  {c.waitingMinutes === null ? (
                    <Badge>Espera a la persona</Badge>
                  ) : (
                    formatMinutes(c.waitingMinutes)
                  )}
                </td>
              </tr>
            ))}
          </Table>
          {selected ? <Conversation id={selected} onChanged={reload} /> : null}
        </div>
      )}
      <OrderClaims />
    </Page>
  );
}
