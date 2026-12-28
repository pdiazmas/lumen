'use client';
import {
  ShopOrderNumberSchema,
  shopOrderNumber,
  type StaffShopAnswer,
  type StaffShopOrder,
} from '@lumen/contracts';
import { useEffect, useState, type ReactNode } from 'react';
import { Reopen } from '@/components/CaseLookup';
import { EvidenceMedia } from '@/components/EvidenceMedia';
import { Explain } from '@/components/Explain';
import {
  Badge,
  Button,
  ConfirmButton,
  Loaded,
  Quote,
  Result,
  SearchForm,
  Table,
} from '@/components/ui';
import { api } from '@/lib/api';
import { claimsOf, formatDateTime, formatEuros } from '@/lib/text';
import { useAction } from '@/lib/useAction';
import { useResource, type Resource } from '@/lib/useResource';

const PATH = 'support/shop-disputes';

const KIND: Record<NonNullable<StaffShopOrder['kind']>, string> = {
  incidencia: 'No le ha llegado',
  devolucion: 'Lo devuelve',
};
const STATUS: Record<StaffShopOrder['status'], string> = {
  preparando: 'Sin enviar',
  enviado: 'De camino',
  entregado: 'Entregado',
  cancelado: 'Cancelado',
  incidencia: 'Reclamado',
  devolucion: 'En devolución',
  devuelto: 'Dinero devuelto',
};
/** Lo que ha pasado con el pedido, en su orden. */
const DATES = [
  ['createdAt', 'Comprado'],
  ['shippedAt', 'Enviado'],
  ['deliveredAt', 'Entregado'],
  ['claimedAt', 'Reclamado'],
  ['returnAskedAt', 'Pide devolverlo'],
  ['returnSentAt', 'Lo manda de vuelta'],
  ['disputedAt', 'En revisión'],
  ['decidedAt', 'Decidido'],
] as const;

const at = (username: string | null) => (username ? `@${username}` : 'Sin cuenta');
/** De qué pedido es un botón, para no confundirlo con el de otra fila. */
const named = ({ orderId, shopName }: StaffShopOrder) => `${shopName}, ${shopOrderNumber(orderId)}`;

/** Pedidos de la Tienda con sus fechas y lo que dice cada parte. */
function Orders({
  label,
  empty,
  orders,
  action,
}: {
  label: string;
  empty: string;
  orders: StaffShopOrder[];
  /** Sin ella, la tabla es solo para mirar. */
  action?: (order: StaffShopOrder) => ReactNode;
}) {
  const head = ['Pedido', 'Fechas', 'Quien compró', 'La tienda'];
  return (
    <Table label={label} empty={empty} head={action ? [...head, 'Decisión'] : head}>
      {orders.map((order) => (
        <tr key={order.orderId}>
          <td className="free">
            <strong>{shopOrderNumber(order.orderId)}</strong> <Badge>{STATUS[order.status]}</Badge>
            <p>{order.items.map((item) => `${item.quantity} × ${item.name}`).join(', ')}</p>
            <p className="mut">{formatEuros(order.totalCents)}</p>
            {order.decisionText ? <Quote>{order.decisionText}</Quote> : null}
          </td>
          <td className="free">
            {DATES.map(([key, name]) => {
              const date = order[key];
              return date ? (
                <p key={key} className="mut">
                  {key === 'deliveredAt' && order.deliveryAssumed ? 'Dado por entregado' : name}:{' '}
                  {formatDateTime(date)}
                </p>
              ) : null;
            })}
          </td>
          <td className="free">
            {at(order.buyer)} {order.kind ? <Badge>{KIND[order.kind]}</Badge> : null}
            {order.buyerText ? <Quote>{order.buyerText}</Quote> : null}
            {order.buyerPhotoIds.map((id, i) => (
              <EvidenceMedia
                key={id}
                path={`support/shop-orders/${order.orderId}/photos/${id}`}
                label={`foto ${i + 1} de ${order.buyerPhotoIds.length}`}
              />
            ))}
            {order.returnTracking ? (
              <p className="mut">Seguimiento de vuelta: {order.returnTracking}</p>
            ) : null}
            <p className="mut">{claimsOf(order.customerHistory)}</p>
          </td>
          <td className="free">
            {order.shopName}, {at(order.seller)}
            {order.shopText ? <Quote>{order.shopText}</Quote> : null}
            {order.disputedAt && !order.shopText ? <p>No contestó a tiempo</p> : null}
            <p className="mut">Seguimiento de ida: {order.tracking || 'no hay'}</p>
            <p className="mut">{claimsOf(order.shopHistory)}</p>
          </td>
          {action ? <td>{action(order)}</td> : null}
        </tr>
      ))}
    </Table>
  );
}

/** Las dos salidas de un desacuerdo. Las dos se explican, porque las leen las dos partes. */
const OUTCOMES = [
  { refund: true, title: 'Devolver el dinero', done: 'Dinero devuelto.' },
  { refund: false, title: 'Dar la razón a la tienda', done: 'Decidido a favor de la tienda.' },
] as const;

/** Pedidos de la Tienda en los que las partes no están de acuerdo: decide el equipo (TIE-06). */
export function ShopDisputes({ disputes }: { disputes: Resource<StaffShopOrder[]> }) {
  const { result, run } = useAction(disputes.reload);
  const [chosen, choose] = useState<{ id: string; outcome: (typeof OUTCOMES)[number] } | null>(
    null,
  );
  return (
    <>
      <Loaded resource={disputes}>
        {(list) => {
          const order = list.find(({ orderId }) => orderId === chosen?.id);
          return (
            <>
              <Orders
                label="Desacuerdos de la Tienda"
                empty="No hay desacuerdos por revisar."
                orders={list}
                action={(item) => (
                  <div className="row">
                    {OUTCOMES.map((outcome) => (
                      <Button
                        key={outcome.title}
                        small
                        variant={outcome.refund ? 'solid' : 'secondary'}
                        aria-label={`${outcome.title}: ${named(item)}`}
                        onClick={() => choose({ id: item.orderId, outcome })}
                      >
                        {outcome.title}
                      </Button>
                    ))}
                  </div>
                )}
              />
              {order && chosen ? (
                <Explain
                  key={`${order.orderId}-${chosen.outcome.title}`}
                  title={chosen.outcome.title}
                  about={`${formatEuros(order.totalCents)} de ${named(order)}`}
                  label="Por qué se decide así"
                  hint="Lo leen quien compró y la tienda."
                  draft={`tienda.${order.orderId}.${chosen.outcome.refund ? 'devolver' : 'negar'}`}
                  onSend={async (answer) => {
                    const { refund, done } = chosen.outcome;
                    const body: StaffShopAnswer = { refund, answer };
                    const saved = await run(
                      () => api('POST', `${PATH}/${order.orderId}`, body),
                      done,
                    );
                    if (saved) choose(null);
                    return saved;
                  }}
                  onCancel={() => choose(null)}
                />
              ) : null}
            </>
          );
        }}
      </Loaded>
      <Result value={result} />
    </>
  );
}

/** Los decididos a favor de la tienda: se corrigen mientras no se le haya ingresado. */
export function DecidedDisputes({ onReopen }: { onReopen: () => void }) {
  const list = useResource(() => api<StaffShopOrder[]>('GET', `${PATH}/decided`), []);
  const { result, run } = useAction(() => {
    list.reload();
    onReopen();
  });
  return (
    <>
      <Loaded resource={list}>
        {(orders) =>
          orders.length ? (
            <Orders
              label="Desacuerdos decididos a favor de la tienda"
              empty=""
              orders={orders}
              action={(order) => (
                <Reopen
                  path={`${PATH}/${order.orderId}`}
                  label={`el pedido de ${named(order)}`}
                  run={run}
                />
              )}
            />
          ) : null
        }
      </Loaded>
      <Result value={result} />
    </>
  );
}

/**
 * El pedido del que habla quien escribe, por el número que ve en su app. Se puede pasar a revisión si
 * mandó de vuelta el producto sin decirlo y la devolución caducó, y reabrir lo decidido.
 */
export function ShopOrderLookup({
  initial,
  onReview,
}: {
  /** El número que venía en el caso de soporte. */
  initial: string;
  onReview: () => void;
}) {
  const { result, run } = useAction();
  const [found, setFound] = useState<StaffShopOrder[] | null>(null);
  const review = async ({ orderId }: StaffShopOrder) => {
    const done = await run(
      () => api('POST', `support/shop-orders/${orderId}/review`),
      'En revisión: decídelo abajo.',
    );
    if (!done) return;
    setFound(null);
    onReview();
  };
  // Al reabrirlo pasa a la lista de lo que hay que decidir.
  const reopen: typeof run = async (...args) => {
    const done = await run(...args);
    if (done) {
      setFound(null);
      onReview();
    }
    return done;
  };
  const search = async (text: string) => {
    setFound(null);
    const query = ShopOrderNumberSchema.safeParse({ n: text });
    await run(
      async () => {
        if (query.success) setFound(await api('GET', `support/shop-orders?n=${query.data.n}`));
      },
      query.success
        ? `Pedido ${query.data.n.toUpperCase()}`
        : 'El número tiene ocho letras y cifras.',
    );
  };
  useEffect(() => {
    if (initial) void search(initial);
    // Solo al llegar desde un caso: después manda lo que se busque.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <>
      <SearchForm label="Número de pedido de la Tienda" initial={initial} onSearch={search} />
      <Result value={result} />
      {found ? (
        <Orders
          label="Pedido encontrado"
          empty="No hay ningún pedido con ese número."
          orders={found}
          action={
            found.some((order) => order.canReview || order.canReopen)
              ? (order) =>
                  order.canReview ? (
                    <ConfirmButton
                      small
                      variant="secondary"
                      label="Pasar a revisión"
                      about={named(order)}
                      confirm="Consta que lo mandó de vuelta: parar el ingreso y decidirlo"
                      onConfirm={() => review(order)}
                    />
                  ) : order.canReopen ? (
                    <Reopen
                      path={`${PATH}/${order.orderId}`}
                      label={`el pedido de ${named(order)}`}
                      run={reopen}
                    />
                  ) : null
              : undefined
          }
        />
      ) : null}
    </>
  );
}
