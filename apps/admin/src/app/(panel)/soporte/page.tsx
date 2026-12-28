'use client';
import {
  type StaffClaimAnswer,
  type StaffOrderClaim,
  type StaffShopOrder,
  type StaffSupportCase,
  type StaffSupportQueue,
} from '@lumen/contracts';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { CaseLookup, Reopen } from '@/components/CaseLookup';
import { Explain } from '@/components/Explain';
import { DecidedDisputes, ShopDisputes, ShopOrderLookup } from '@/components/ShopOrders';
import {
  Badge,
  Button,
  Chips,
  ConfirmButton,
  Loaded,
  Page,
  Quote,
  Result,
  Table,
} from '@/components/ui';
import { api } from '@/lib/api';
import {
  CLAIM_REASON,
  ORIGIN,
  claimsOf,
  counted,
  formatDateTime,
  formatEuros,
  formatMinutes,
  personName,
} from '@/lib/text';
import { useAction } from '@/lib/useAction';
import { useResource, type Resource } from '@/lib/useResource';

const MODE: Record<StaffOrderClaim['orderedMode'], string> = {
  domicilio: 'A domicilio',
  recoger: 'Para recoger',
};

/** De quién es, para no confundir los botones de una fila con los de otra. */
const claimName = ({ username, restaurantName }: StaffOrderClaim) =>
  `${username ? `@${username}` : 'sin nombre'}, ${restaurantName}`;

/**
 * Incidencias de Comida que el restaurante no ha aceptado o no ha contestado (SEG-28). Soporte
 * devuelve lo reclamado, una parte o nada; si no es todo dice por qué, y queda en el registro.
 */
function OrderClaims({ claims }: { claims: Resource<StaffOrderClaim[]> }) {
  const { result, run } = useAction(claims.reload);
  const [explaining, setExplaining] = useState<{ id: string; part: boolean } | null>(null);
  const decide = async (orderId: string, body: StaffClaimAnswer) => {
    const saved = await run(
      () => api('POST', `support/order-claims/${orderId}`, body),
      !body.refund
        ? 'Devolución denegada.'
        : 'amountCents' in body
          ? 'Devuelta una parte.'
          : 'Dinero devuelto.',
    );
    if (saved) setExplaining(null);
    return saved;
  };
  return (
    <>
      <Loaded resource={claims}>
        {(list) => {
          const claimed = list.find((claim) => claim.orderId === explaining?.id);
          return (
            <section aria-label="Incidencias de pedidos">
              <Table
                label="Incidencias de pedidos"
                empty="No hay incidencias por revisar."
                head={['Persona', 'Restaurante', 'Pedido', 'A devolver', 'Reclamado', 'Decisión']}
              >
                {list.map((claim) => (
                  <tr key={claim.orderId}>
                    <td>
                      {claim.username ? `@${claim.username}` : '—'}
                      <p className="mut">{claimsOf(claim.customerHistory)}</p>
                    </td>
                    <td className="free">
                      {claim.restaurantName}
                      <p className="mut">
                        {claim.rejectedAt
                          ? `No está de acuerdo, ${formatDateTime(claim.rejectedAt)}`
                          : 'No contestó a tiempo o ya lo había cobrado'}
                      </p>
                      {claim.venueAnswer ? <Quote>{claim.venueAnswer}</Quote> : null}
                      <p className="mut">{claimsOf(claim.venueHistory)}</p>
                    </td>
                    <td className="free">
                      <Badge>{CLAIM_REASON[claim.reason]}</Badge>{' '}
                      {claim.items.map((item) => `${item.quantity} × ${item.name}`).join(', ')}
                      <p className="mut">
                        {MODE[claim.orderedMode]}, {formatDateTime(claim.orderedAt)}
                      </p>
                      {claim.text ? <Quote>{claim.text}</Quote> : null}
                    </td>
                    <td className="fix">
                      {formatEuros(claim.refundCents)} de {formatEuros(claim.totalCents)}
                    </td>
                    <td className="fix">{formatDateTime(claim.createdAt)}</td>
                    <td>
                      <div className="row">
                        <ConfirmButton
                          small
                          variant="solid"
                          label="Devolver"
                          about={claimName(claim)}
                          confirm={`Devolver ${formatEuros(claim.refundCents)}`}
                          onConfirm={() => decide(claim.orderId, { refund: true })}
                        />
                        {(['Devolver una parte', 'No devolver'] as const).map((label, i) => (
                          <Button
                            key={label}
                            small
                            variant="secondary"
                            aria-label={`${label}: ${claimName(claim)}`}
                            onClick={() => setExplaining({ id: claim.orderId, part: !i })}
                          >
                            {label}
                          </Button>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </Table>
              {claimed && explaining ? (
                <Explain
                  key={`${claimed.orderId}-${explaining.part}`}
                  about={`${formatEuros(claimed.refundCents)} de ${claimed.restaurantName}`}
                  draft={`pedido.${claimed.orderId}.${explaining.part ? 'parte' : 'negar'}`}
                  hint="Lo lee quien reclamó."
                  {...(explaining.part
                    ? {
                        title: 'Devolver una parte',
                        label: 'Por qué no se devuelve todo',
                        under: claimed.refundCents,
                        onSend: (answer, amountCents) =>
                          decide(claimed.orderId, { refund: true, answer, amountCents }),
                      }
                    : {
                        title: 'Denegar la devolución',
                        label: 'Por qué no se devuelve',
                        onSend: (answer) => decide(claimed.orderId, { refund: false, answer }),
                      })}
                  onCancel={() => setExplaining(null)}
                />
              ) : null}
            </section>
          );
        }}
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

function Cases({
  cases,
  empty,
  action,
}: {
  cases: StaffSupportCase[];
  empty: string;
  action?: (item: StaffSupportCase) => ReactNode;
}) {
  return (
    <Table
      label="Casos de soporte"
      head={['Caso', 'Persona', 'Asunto', 'Pilar', 'Espera', 'Acción']}
      empty={empty}
    >
      {cases.map((c) => (
        <tr key={c.id}>
          <td className="fix">{c.ref}</td>
          <td className="free">{personName(c.username, c.accountId)}</td>
          <td className="free">{c.subject}</td>
          <td>{ORIGIN[c.topic]}</td>
          <td>
            <Waiting item={c} />
          </td>
          <td>
            {action?.(c) ?? (
              <Link
                className="btn btn--secondary btn--sm"
                href={`/soporte/${c.id}`}
                aria-label={`Abrir ${c.ref}`}
              >
                Abrir
              </Link>
            )}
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

/** Incidencias de pedidos denegadas hace poco: se corrigen mientras el restaurante no las cobre. */
function DeniedClaims() {
  const path = 'support/order-claims';
  const list = useResource(() => api<StaffOrderClaim[]>('GET', `${path}/denied`), []);
  const { result, run } = useAction(list.reload);
  return (
    <>
      <Loaded resource={list}>
        {(claims) =>
          claims.length ? (
            <Table
              label="Incidencias de pedidos denegadas"
              head={['Persona', 'Restaurante', 'Importe', 'Motivo del no', 'Acción']}
              empty=""
            >
              {claims.map((claim) => (
                <tr key={claim.orderId}>
                  <td className="free">{claim.username ? `@${claim.username}` : '—'}</td>
                  <td className="free">{claim.restaurantName}</td>
                  <td>{formatEuros(claim.refundCents)}</td>
                  <td className="free">{claim.answer}</td>
                  <td>
                    <Reopen
                      path={`${path}/${claim.orderId}`}
                      label={`la incidencia de ${claim.restaurantName}`}
                      run={run}
                    />
                  </td>
                </tr>
              ))}
            </Table>
          ) : null
        }
      </Loaded>
      <Result value={result} />
    </>
  );
}

/** Verlos pide un acceso que acabó al cerrarlos; reabrir uno cerrado por error, no. */
function Resolved({ onReopen }: { onReopen: () => void }) {
  const list = useResource(() => api<StaffSupportCase[]>('GET', 'support/cases/resolved'), []);
  const { result, run } = useAction(list.reload);
  return (
    <>
      <DeniedClaims />
      <DecidedDisputes onReopen={onReopen} />
      <Loaded resource={list}>
        {(cases) => (
          <Cases
            cases={cases}
            empty="Aún no hay casos resueltos."
            action={(c) => <Reopen path={`support/cases/${c.id}`} label={c.ref} run={run} />}
          />
        )}
      </Loaded>
      <Result value={result} />
    </>
  );
}

const VIEWS = [
  ['abiertos', 'Abiertos'],
  ['pedidos', 'Incidencias de pedidos'],
  ['tienda', 'Desacuerdos de la Tienda'],
  ['resueltos', 'Últimos resueltos'],
] as const;

/** Cola de soporte (d-adm-soporte): primero lo que más lleva esperando. */
export default function SupportPage() {
  /** Un caso que habla de un pedido trae aquí su número. */
  const asked = useSearchParams().get('pedido') ?? '';
  const [view, setView] = useState<(typeof VIEWS)[number][0]>(asked ? 'tienda' : 'abiertos');
  const claims = useResource(() => api<StaffOrderClaim[]>('GET', 'support/order-claims'), []);
  const disputes = useResource(() => api<StaffShopOrder[]>('GET', 'support/shop-disputes'), []);
  const waiting = { abiertos: null, pedidos: claims.data, tienda: disputes.data, resueltos: null };
  const options = VIEWS.map(([key, name]) => [key, counted(name, waiting[key])] as const);
  return (
    <Page title="Soporte">
      <CaseLookup letter="S" api="support" page="/soporte" />
      <Chips label="Qué casos ver" options={options} value={view} onChange={setView} />
      {view === 'abiertos' ? (
        <Open />
      ) : view === 'pedidos' ? (
        <OrderClaims claims={claims} />
      ) : view === 'tienda' ? (
        <>
          <ShopOrderLookup initial={asked} onReview={disputes.reload} />
          <ShopDisputes disputes={disputes} />
        </>
      ) : (
        <Resolved onReopen={disputes.reload} />
      )}
    </Page>
  );
}
