'use client';
import {
  SupportWriteSchema,
  SUPPORT_TEXT_MAX,
  type StaffOrderClaim,
  type StaffShopDispute,
  type StaffSupportCase,
  type StaffSupportThread,
} from '@lumen/contracts';
import { useState } from 'react';
import { Alert, Badge, Button, Loading, Page, Table, TemporaryAccess } from '@/components/ui';
import { api, firstIssue } from '@/lib/api';
import { ORIGIN, formatDateTime, formatEuros, formatMinutes } from '@/lib/text';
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
 * Pedidos de Comida que el cliente dice que no llegaron y el restaurante no ha aceptado o no ha
 * contestado (SEG-28). Soporte devuelve el pedido entero o deniega; queda en el registro.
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
    <section aria-label="Pedidos que no llegaron">
      <h2 className="t-title-sm">Pedidos que no llegaron</h2>
      <Table head={['Restaurante', 'Pedido', 'Importe', 'Reclamado', 'Decisión']}>
        {data.map((claim) => (
          <tr key={claim.orderId}>
            <td>{claim.restaurantName}</td>
            <td>
              {claim.items.map((item) => `${item.quantity} × ${item.name}`).join(', ')}
              {claim.text ? <p className="quote">{claim.text}</p> : null}
            </td>
            <td>{formatEuros(claim.totalCents)}</td>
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

/** Pedidos de la Tienda en los que las partes no están de acuerdo: decide el equipo (TIE-06). */
function ShopDisputes() {
  const { data, error, reload } = useResource(
    () => api<StaffShopDispute[]>('GET', 'support/shop-disputes'),
    [],
  );
  const [issue, setIssue] = useState<string | null>(null);
  const decide = async (orderId: string, refund: boolean) => {
    setIssue(null);
    try {
      await api('POST', `support/shop-disputes/${orderId}`, { refund });
      reload();
    } catch {
      setIssue('No se ha podido guardar.');
    }
  };
  if (!data) return <Loading error={error} />;
  if (!data.length) return null;
  return (
    <section aria-label="Desacuerdos de la Tienda">
      <h2 className="t-title-sm">Desacuerdos de la Tienda</h2>
      <Table head={['Tienda', 'Pedido', 'Quien compró dice', 'La tienda dice', 'Decisión']}>
        {data.map((dispute) => (
          <tr key={dispute.orderId}>
            <td>{dispute.shopName}</td>
            <td>
              {dispute.items.map((item) => `${item.quantity} × ${item.name}`).join(', ')}
              <p className="mut">
                {formatEuros(dispute.totalCents)} · {formatDateTime(dispute.disputedAt)}
              </p>
            </td>
            <td>
              {dispute.kind === 'incidencia' ? 'No le ha llegado' : 'Lo ha devuelto'}
              {dispute.buyerText ? <p className="quote">{dispute.buyerText}</p> : null}
              {dispute.returnTracking ? (
                <p className="mut">Seguimiento de vuelta: {dispute.returnTracking}</p>
              ) : null}
            </td>
            <td>
              <p className="quote">{dispute.shopText}</p>
              <p className="mut">Seguimiento de ida: {dispute.tracking || 'no hay'}</p>
            </td>
            <td>
              <div className="row">
                <Button variant="solid" small onClick={() => decide(dispute.orderId, true)}>
                  Devolver el dinero
                </Button>
                <Button variant="secondary" small onClick={() => decide(dispute.orderId, false)}>
                  Dar la razón a la tienda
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
      <ShopDisputes />
    </Page>
  );
}
