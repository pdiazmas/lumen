'use client';
import type { StaffOrderClaim, StaffSupportCase, StaffSupportQueue } from '@lumen/contracts';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Chips, ConfirmButton, Loaded, Page, Quote, Result, Table } from '@/components/ui';
import { api } from '@/lib/api';
import { ORIGIN, formatDateTime, formatEuros, formatMinutes, personName } from '@/lib/text';
import { useAction } from '@/lib/useAction';
import { useResource } from '@/lib/useResource';

/**
 * Pedidos de Comida que el cliente dice que no llegaron y el restaurante no ha aceptado o no ha
 * contestado (SEG-28). Soporte devuelve el pedido entero o deniega; queda en el registro.
 */
function OrderClaims() {
  const claims = useResource(() => api<StaffOrderClaim[]>('GET', 'support/order-claims'), []);
  const { result, run } = useAction(claims.reload);
  const decide = (orderId: string, refund: boolean) =>
    run(
      () => api('POST', `support/order-claims/${orderId}`, { refund }),
      refund ? 'Pedido devuelto.' : 'Devolución denegada.',
    );
  return (
    <>
      <Loaded resource={claims}>
        {(list) =>
          list.length === 0 ? null : (
            <section aria-label="Pedidos que no llegaron">
              <h2 className="t-title-sm">Pedidos que no llegaron</h2>
              <Table
                label="Pedidos que no llegaron"
                head={['Restaurante', 'Pedido', 'Importe', 'Reclamado', 'Decisión']}
              >
                {list.map((claim) => (
                  <tr key={claim.orderId}>
                    <td>{claim.restaurantName}</td>
                    <td>
                      {claim.items.map((item) => `${item.quantity} × ${item.name}`).join(', ')}
                      {claim.text ? <Quote>{claim.text}</Quote> : null}
                    </td>
                    <td>{formatEuros(claim.totalCents)}</td>
                    <td>{formatDateTime(claim.createdAt)}</td>
                    <td>
                      <div className="row">
                        <ConfirmButton
                          small
                          variant="solid"
                          label="Devolver"
                          confirm={`Devolver ${formatEuros(claim.totalCents)}`}
                          onConfirm={() => decide(claim.orderId, true)}
                        />
                        <ConfirmButton
                          small
                          variant="secondary"
                          label="Denegar"
                          confirm="Denegar la devolución"
                          onConfirm={() => decide(claim.orderId, false)}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </Table>
            </section>
          )
        }
      </Loaded>
      <Result value={result} />
    </>
  );
}

function Waiting({ item }: { item: StaffSupportCase }) {
  if (item.status === 'resuelto') return <Badge>Resuelto</Badge>;
  if (item.waitingMinutes === null) return <Badge>Espera a la persona</Badge>;
  return formatMinutes(item.waitingMinutes);
}

function Cases({ cases, empty }: { cases: StaffSupportCase[]; empty: string }) {
  return (
    <Table
      label="Casos de soporte"
      head={['Caso', 'Persona', 'Asunto', 'Pilar', 'Espera', 'Acción']}
      empty={empty}
    >
      {cases.map((c) => (
        <tr key={c.id}>
          <td>{c.ref}</td>
          <td>{personName(c.username, c.accountId)}</td>
          <td>{c.subject}</td>
          <td>{ORIGIN[c.topic]}</td>
          <td>
            <Waiting item={c} />
          </td>
          <td>
            <Link
              className="btn btn--secondary btn--sm"
              href={`/soporte/${c.id}`}
              aria-label={`Abrir ${c.ref}`}
            >
              Abrir
            </Link>
          </td>
        </tr>
      ))}
    </Table>
  );
}

function Open() {
  const queue = useResource(() => api<StaffSupportQueue>('GET', 'support/cases'), []);
  return (
    <Loaded resource={queue}>
      {({ cases, total }) => (
        <>
          {total > cases.length ? (
            <p className="mut">
              Se ven {cases.length} de {total}: primero los que más llevan esperando.
            </p>
          ) : null}
          <Cases cases={cases} empty="No hay casos abiertos." />
        </>
      )}
    </Loaded>
  );
}

function Resolved() {
  const list = useResource(() => api<StaffSupportCase[]>('GET', 'support/cases/resolved'), []);
  return (
    <Loaded resource={list}>
      {(cases) => <Cases cases={cases} empty="Aún no hay casos resueltos." />}
    </Loaded>
  );
}

const VIEWS = [
  ['abiertos', 'Abiertos'],
  ['resueltos', 'Últimos resueltos'],
] as const;

/** Cola de soporte (d-adm-soporte): primero lo que más lleva esperando. */
export default function SupportPage() {
  const [view, setView] = useState<(typeof VIEWS)[number][0]>('abiertos');
  return (
    <Page title="Soporte">
      <OrderClaims />
      <Chips label="Qué casos ver" options={VIEWS} value={view} onChange={setView} />
      {view === 'abiertos' ? <Open /> : <Resolved />}
    </Page>
  );
}
