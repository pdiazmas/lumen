'use client';
import {
  CLAIM_ANSWER_MAX,
  CLAIM_HISTORY_DAYS,
  StaffClaimAnswerSchema,
  type StaffClaimAnswer,
  type StaffOrderClaim,
  type StaffShopDispute,
  type StaffSupportCase,
  type StaffSupportQueue,
} from '@lumen/contracts';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { CaseLookup, Reopen } from '@/components/CaseLookup';
import {
  Badge,
  Button,
  Chips,
  ConfirmButton,
  Field,
  Loaded,
  Page,
  Quote,
  Result,
  Table,
} from '@/components/ui';
import { api, isValid } from '@/lib/api';
import {
  CLAIM_REASON,
  ORIGIN,
  counted,
  formatDateTime,
  formatEuros,
  formatMinutes,
  personName,
} from '@/lib/text';
import { useAction } from '@/lib/useAction';
import { useDraft } from '@/lib/useDraft';
import { useResource, type Resource } from '@/lib/useResource';

const MODE: Record<StaffOrderClaim['orderedMode'], string> = {
  domicilio: 'A domicilio',
  recoger: 'Para recoger',
};

/** Cuánto reclama una persona, o cuánto le reclaman a un restaurante, frente a lo que pide. */
const history = ({ orders, claims }: StaffOrderClaim['venueHistory']) =>
  `${claims} de ${orders} pedidos con incidencia en ${CLAIM_HISTORY_DAYS} días`;

/** El formulario se abre debajo de la tabla: se lleva allí a quien lo ha pedido (R7A-09). */
const focusOnce = (field: HTMLTextAreaElement | null) => field?.focus();

/** De quién es, para no confundir los botones de una fila con los de otra. */
const claimName = ({ username, restaurantName }: StaffOrderClaim) =>
  `${username ? `@${username}` : 'sin nombre'}, ${restaurantName}`;

/** No devolver se explica: quien reclamó lo lee en su pedido (JOR-04). */
function Denial({
  title,
  about,
  draft,
  onDeny,
  onCancel,
}: {
  title: string;
  /** De qué es, con su importe. */
  about: string;
  /** Con qué nombre se guarda lo escrito a medias. */
  draft: string;
  onDeny: (body: StaffClaimAnswer) => Promise<boolean>;
  onCancel: () => void;
}) {
  const { text, write, sent } = useDraft(draft);
  const [issue, setIssue] = useState<string | null>(null);
  const deny = async () => {
    const body: StaffClaimAnswer = { refund: false, answer: text.trim() };
    if (!isValid(StaffClaimAnswerSchema, body))
      return setIssue('Explica por qué no se devuelve (10 caracteres o más).');
    setIssue(null);
    if (await onDeny(body)) sent(text);
  };
  return (
    <section className="card" aria-label={title}>
      <h2>
        {title}: {about}
      </h2>
      <Field label="Por qué no se devuelve" hint="Lo lee quien reclamó." error={issue}>
        {(control) => (
          <textarea
            {...control}
            ref={focusOnce}
            maxLength={CLAIM_ANSWER_MAX}
            value={text}
            onChange={(e) => write(e.target.value)}
          />
        )}
      </Field>
      <div className="row">
        <Button small variant="solid" onClick={deny}>
          {title}
        </Button>
        <Button small variant="secondary" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </section>
  );
}

/**
 * Incidencias de Comida que el restaurante no ha aceptado o no ha contestado (SEG-28). Soporte
 * devuelve lo reclamado o lo deniega; queda en el registro.
 */
function OrderClaims({ claims }: { claims: Resource<StaffOrderClaim[]> }) {
  const { result, run } = useAction(claims.reload);
  const [denying, setDenying] = useState<string | null>(null);
  const decide = async (orderId: string, body: StaffClaimAnswer) => {
    const saved = await run(
      () => api('POST', `support/order-claims/${orderId}`, body),
      body.refund ? 'Dinero devuelto.' : 'Devolución denegada.',
    );
    if (saved) setDenying(null);
    return saved;
  };
  return (
    <>
      <Loaded resource={claims}>
        {(list) => {
          const denied = list.find((claim) => claim.orderId === denying);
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
                      <p className="mut">{history(claim.customerHistory)}</p>
                    </td>
                    <td className="free">
                      {claim.restaurantName}
                      <p className="mut">
                        {claim.rejectedAt
                          ? `No está de acuerdo, ${formatDateTime(claim.rejectedAt)}`
                          : 'No contestó a tiempo o ya lo había cobrado'}
                      </p>
                      {claim.venueAnswer ? <Quote>{claim.venueAnswer}</Quote> : null}
                      <p className="mut">{history(claim.venueHistory)}</p>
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
                        <Button
                          small
                          variant="secondary"
                          aria-label={`No devolver: ${claimName(claim)}`}
                          onClick={() => setDenying(claim.orderId)}
                        >
                          No devolver
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </Table>
              {denied ? (
                <Denial
                  key={denied.orderId}
                  title="Denegar la devolución"
                  about={`${formatEuros(denied.refundCents)} de ${denied.restaurantName}`}
                  draft={`pedido.${denied.orderId}`}
                  onDeny={(body) => decide(denied.orderId, body)}
                  onCancel={() => setDenying(null)}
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

/** Lo que dice cada parte de un pedido de la Tienda, con su prueba de envío. */
const DISPUTE: Record<StaffShopDispute['kind'], string> = {
  incidencia: 'No le ha llegado',
  devolucion: 'Lo ha devuelto',
};

/** Pedidos de la Tienda en los que las partes no están de acuerdo: decide el equipo (TIE-06). */
function ShopDisputes({ disputes }: { disputes: Resource<StaffShopDispute[]> }) {
  const { result, run } = useAction(disputes.reload);
  const [denying, setDenying] = useState<string | null>(null);
  const decide = async (orderId: string, body: StaffClaimAnswer) => {
    const saved = await run(
      () => api('POST', `support/shop-disputes/${orderId}`, body),
      body.refund ? 'Dinero devuelto.' : 'Decidido a favor de la tienda.',
    );
    if (saved) setDenying(null);
    return saved;
  };
  return (
    <>
      <Loaded resource={disputes}>
        {(list) => {
          const denied = list.find((dispute) => dispute.orderId === denying);
          return (
            <>
              <Table
                label="Desacuerdos de la Tienda"
                empty="No hay desacuerdos por revisar."
                head={['Tienda', 'Pedido', 'Quien compró dice', 'La tienda dice', 'Decisión']}
              >
                {list.map((dispute) => (
                  <tr key={dispute.orderId}>
                    <td className="free">
                      {dispute.shopName}
                      <p className="mut">{history(dispute.shopHistory)}</p>
                    </td>
                    <td className="free">
                      {dispute.items.map((item) => `${item.quantity} × ${item.name}`).join(', ')}
                      <p className="mut">
                        {formatEuros(dispute.totalCents)}, {formatDateTime(dispute.disputedAt)}
                      </p>
                    </td>
                    <td className="free">
                      <Badge>{DISPUTE[dispute.kind]}</Badge>
                      {dispute.buyerText ? <Quote>{dispute.buyerText}</Quote> : null}
                      {dispute.returnTracking ? (
                        <p className="mut">Seguimiento de vuelta: {dispute.returnTracking}</p>
                      ) : null}
                      <p className="mut">{history(dispute.customerHistory)}</p>
                    </td>
                    <td className="free">
                      {dispute.shopText ? (
                        <Quote>{dispute.shopText}</Quote>
                      ) : (
                        'No contestó a tiempo'
                      )}
                      <p className="mut">Seguimiento de ida: {dispute.tracking || 'no hay'}</p>
                    </td>
                    <td>
                      <div className="row">
                        <ConfirmButton
                          small
                          variant="solid"
                          label="Devolver"
                          about={dispute.shopName}
                          confirm={`Devolver ${formatEuros(dispute.totalCents)}`}
                          onConfirm={() => decide(dispute.orderId, { refund: true })}
                        />
                        <Button
                          small
                          variant="secondary"
                          aria-label={`Dar la razón a la tienda: ${dispute.shopName}`}
                          onClick={() => setDenying(dispute.orderId)}
                        >
                          Dar la razón a la tienda
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </Table>
              {denied ? (
                <Denial
                  key={denied.orderId}
                  title="Dar la razón a la tienda"
                  about={`${formatEuros(denied.totalCents)} de ${denied.shopName}`}
                  draft={`tienda.${denied.orderId}`}
                  onDeny={(body) => decide(denied.orderId, body)}
                  onCancel={() => setDenying(null)}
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
function Resolved() {
  const list = useResource(() => api<StaffSupportCase[]>('GET', 'support/cases/resolved'), []);
  const { result, run } = useAction(list.reload);
  return (
    <>
      <DeniedClaims />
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
  const [view, setView] = useState<(typeof VIEWS)[number][0]>('abiertos');
  const claims = useResource(() => api<StaffOrderClaim[]>('GET', 'support/order-claims'), []);
  const disputes = useResource(() => api<StaffShopDispute[]>('GET', 'support/shop-disputes'), []);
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
        <ShopDisputes disputes={disputes} />
      ) : (
        <Resolved />
      )}
    </Page>
  );
}
