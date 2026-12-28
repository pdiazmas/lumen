'use client';
import type {
  AccessGrantList,
  AccountDetail,
  AccountEvent,
  DecisionAction,
  ModerationCase,
  ModerationReason,
} from '@lumen/contracts';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { AccessRequest } from '@/components/AccessRequest';
import { can, useStaffSession } from '@/components/Shell';
import {
  Button,
  ConfirmButton,
  Loaded,
  Page,
  Result,
  Table,
  TemporaryAccess,
} from '@/components/ui';
import { api } from '@/lib/api';
import {
  ACCOUNT_STATUS,
  ACTION,
  ORIGIN,
  REASON,
  VERIFICATION,
  VERIFICATION_RESULT,
  formatDate,
  formatDateTime,
  personName,
  standing,
} from '@/lib/text';
import { useAction } from '@/lib/useAction';
import { isForbidden, useResource } from '@/lib/useResource';

const EVENT: Record<AccountEvent['kind'], { label: string; detail: (value: string) => string }> = {
  denuncia: { label: 'Caso abierto', detail: (v) => REASON[v as ModerationReason] },
  decision: { label: 'Decisión', detail: (v) => ACTION[v as DecisionAction] },
  verificacion: { label: 'Verificación', detail: (v) => VERIFICATION_RESULT[v] ?? v },
};

/** Restringir o cerrar una cuenta exige una decisión motivada, y se toma desde uno de sus casos. */
function OpenCases({ cases }: { cases: ModerationCase[] }) {
  return (
    <section aria-label="Casos abiertos">
      <h2 className="t-title-sm">Casos abiertos</h2>
      <Table
        label="Casos abiertos"
        head={['Caso', 'Motivo', 'Pilar', 'Acción']}
        empty="Restringir o cerrar la cuenta exige una decisión motivada en un caso abierto, y no hay ninguno."
      >
        {cases.map((c) => (
          <tr key={c.id}>
            <td className="fix">{c.ref}</td>
            <td>{REASON[c.reason]}</td>
            <td>{ORIGIN[c.origin]}</td>
            <td>
              <Link
                className="btn btn--secondary btn--sm"
                href={`/moderacion/${c.id}`}
                aria-label={`Decidir ${c.ref}`}
              >
                Decidir
              </Link>
            </td>
          </tr>
        ))}
      </Table>
    </section>
  );
}

/** Para una cuenta robada: restringirla o cerrarla castigaría a su dueño. */
function CloseSessions({ accountId }: { accountId: string }) {
  const { result, run } = useAction();
  return (
    <section className="card" aria-label="Sesiones">
      <h2>Sesiones</h2>
      <span className="mut">
        Si alguien ha entrado en la cuenta, ciérralas todas: se le avisa a la persona por correo o
        SMS y tendrá que entrar de nuevo. Quien tenga su teléfono o una llave suya podrá volver a
        entrar.
      </span>
      <div className="row">
        <ConfirmButton
          small
          label="Cerrar todas las sesiones"
          confirm="Sí, cerrar todas"
          onConfirm={() =>
            run(
              () => api('POST', `people/accounts/${accountId}/sessions/close`),
              'Sesiones cerradas en todos sus dispositivos.',
            )
          }
        />
      </div>
      <Result value={result} />
    </section>
  );
}

/** Su dueño ha cambiado hace poco de correo y de teléfono, y la app no le deja pararla. */
function StopRecovery({ accountId }: { accountId: string }) {
  const { result, run } = useAction();
  return (
    <section className="card" aria-label="Recuperación">
      <h2>Recuperación</h2>
      <span className="mut">
        Si la persona te escribe porque no ha pedido ella recuperar la cuenta, párala. Antes,
        comprueba que quien escribe es su dueño: un ladrón que esté dentro pediría lo mismo.
      </span>
      <div className="row">
        <ConfirmButton
          small
          label="Parar la recuperación"
          confirm="Sí, pararla"
          onConfirm={() =>
            run(
              () => api('POST', `people/accounts/${accountId}/recovery/stop`),
              'Recuperación parada. Se le ha avisado.',
            )
          }
        />
      </div>
      <Result value={result} />
    </section>
  );
}

/** Se cerró por estafa: su saldo y sus ventas esperan a que alguien compruebe que son suyos. */
function ReleaseFunds({ accountId, onDone }: { accountId: string; onDone: () => void }) {
  const { result, run } = useAction();
  return (
    <section className="card" aria-label="Dinero retenido">
      <h2>Dinero retenido</h2>
      <span className="mut">
        La cuenta se cerró por estafa: no puede sacar su saldo ni cobrar lo que vendió. Antes de
        aprobarlo, comprueba que no queda nadie a quien devolverle dinero. No se le avisa:
        cuéntaselo tú en su caso.
      </span>
      <div className="row">
        <ConfirmButton
          small
          label="Dejar que lo saque"
          confirm="Sí, que lo saque"
          onConfirm={() =>
            run(async () => {
              await api('POST', `people/accounts/${accountId}/funds/release`);
              onDone();
            }, 'Ya puede sacar su dinero a otro banco.')
          }
        />
      </div>
      <Result value={result} />
    </section>
  );
}

/** El proveedor la marcó como menor de edad y no lo es. */
function RepeatVerification({
  account: { id, status },
  onDone,
}: {
  account: AccountDetail['account'];
  onDone: () => void;
}) {
  const { result, run } = useAction();
  return (
    <section className="card" aria-label="Menor de edad">
      <h2>Menor de edad</h2>
      <span className="mut">
        La verificación dijo que es menor. Si la persona explica que es un error, deja que la
        repita: la cuenta vuelve a estar sin verificar y decide otra vez el proveedor. No le pidas
        su documento por el chat.
      </span>
      {status === 'restringida' || status === 'cerrada' ? (
        <span className="mut">
          La cuenta está {ACCOUNT_STATUS[status].toLowerCase()}. Si fue por esto, el caso vuelve a
          la cola de moderación, que decide si la medida sigue.
          {status === 'cerrada'
            ? ' No se le avisa: hasta que se levante no podrá repetirla. Cuéntaselo tú.'
            : null}
        </span>
      ) : null}
      <div className="row">
        <ConfirmButton
          small
          label="Dejar que la repita"
          confirm="Sí, que la repita"
          onConfirm={() =>
            run(async () => {
              await api('POST', `people/accounts/${id}/verification/reset`);
              onDone();
            }, 'Puede volver a verificarse.')
          }
        />
      </div>
      <Result value={result} />
    </section>
  );
}

/** Mientras se espera a quien aprueba: cada cuánto se mira y hasta cuándo, sin alargar la sesión. */
const CHECK_EVERY_MS = 15_000;
const CHECK_FOR_MS = 10 * 60_000;

/** Pedir el teléfono y el correo, y cómo va lo que ya se pidió (JOR-03). */
function AskContact({
  accountId,
  caseRef,
  onGranted,
}: {
  accountId: string;
  caseRef: string;
  onGranted: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const { data, reload } = useResource(
    () => api<AccessGrantList>('GET', 'people/access'),
    [accountId],
  );
  const last = data?.mine.find((g) => g.accountId === accountId && g.scope === 'contacto');
  const status = last?.status;
  useEffect(() => {
    if (status === 'activo') onGranted();
    if (status !== 'pendiente') return;
    const checking = setInterval(reload, CHECK_EVERY_MS);
    const enough = setTimeout(() => clearInterval(checking), CHECK_FOR_MS);
    return () => {
      clearInterval(checking);
      clearTimeout(enough);
    };
  }, [status, reload, onGranted]);
  if (last && status === 'pendiente')
    return (
      <div className="row">
        <span className="mut" role="status">
          Teléfono y correo pedidos el {formatDateTime(last.createdAt)}. Falta que lo apruebe una
          persona de seguridad.
        </span>
        <Button small variant="secondary" onClick={reload}>
          Comprobar ahora
        </Button>
      </div>
    );
  return (
    <>
      <div className="row">
        {last && status === 'rechazado' ? (
          <span className="mut">
            Te rechazaron el acceso que pediste el {formatDateTime(last.createdAt)}.
          </span>
        ) : null}
        <Button small variant="secondary" onClick={() => setAsking(true)}>
          Pedir teléfono y correo
        </Button>
      </div>
      {asking ? (
        <AccessRequest
          accountId={accountId}
          scope="contacto"
          initialRef={caseRef}
          onAsked={() => {
            setAsking(false);
            reload();
          }}
        />
      ) : null}
    </>
  );
}

function Detail({
  detail,
  caseRef,
  reload,
}: {
  detail: AccountDetail;
  caseRef: string;
  reload: () => void;
}) {
  const session = useStaffSession();
  const { account, events, contact, openCases, fundsHeld } = detail;
  return (
    <>
      <div className="row">
        <div className="avatar" aria-hidden>
          {(account.username ?? '?').slice(0, 2).toUpperCase()}
        </div>
        <div>
          <div className="t-title-sm">{personName(account.username, account.id)}</div>
          <div className="t-body-sm mut">
            {ACCOUNT_STATUS[account.status]} · {VERIFICATION[account.verification]} · Alta el{' '}
            {formatDate(account.createdAt)} · {standing(account)}
          </div>
        </div>
      </div>
      {contact ? (
        <div className="card">
          <h2>Contacto (acceso aprobado)</h2>
          <span>Teléfono: {contact.phone ?? '—'}</span>
          <span>Correo: {contact.email ?? '—'}</span>
        </div>
      ) : (
        <AskContact accountId={account.id} caseRef={caseRef} onGranted={reload} />
      )}
      <Table
        label="Historial"
        head={['Fecha', 'Suceso', 'Caso', 'Pilar', 'Detalle', 'Quién']}
        empty={
          can(session, 'moderation')
            ? 'Sin denuncias, decisiones ni verificaciones.'
            : 'Sin verificaciones. Las denuncias y las decisiones las ve moderación.'
        }
      >
        {events.map((e, i) => (
          <tr key={`${e.at}-${i}`}>
            <td className="fix">{formatDate(e.at)}</td>
            <td>{EVENT[e.kind].label}</td>
            <td className="fix">{e.caseRef ?? '—'}</td>
            <td>{ORIGIN[e.origin]}</td>
            <td>{EVENT[e.kind].detail(e.detail)}</td>
            <td>{e.by.join(' y ') || '—'}</td>
          </tr>
        ))}
      </Table>
      {can(session, 'support') ? (
        <>
          <CloseSessions accountId={account.id} />
          <StopRecovery accountId={account.id} />
          {fundsHeld ? <ReleaseFunds accountId={account.id} onDone={reload} /> : null}
          {account.verification === 'underage' ? (
            <RepeatVerification account={account} onDone={reload} />
          ) : null}
        </>
      ) : null}
      {can(session, 'moderation') ? <OpenCases cases={openCases} /> : null}
    </>
  );
}

/** Ficha de usuario (d-adm-usuario): acceso temporal, registrado y ligado a un caso. */
export default function AccountPage() {
  const { id } = useParams<{ id: string }>();
  const caseRef = useSearchParams().get('caso') ?? '';
  const account = useResource(() => api<AccountDetail>('GET', `people/accounts/${id}`), [id]);
  return (
    <Page title="Ficha de usuario">
      {isForbidden(account.error) ? (
        <AccessRequest accountId={id} scope="caso" initialRef={caseRef} onAsked={account.reload} />
      ) : (
        <>
          <TemporaryAccess />
          <Loaded resource={account}>
            {(detail) => <Detail detail={detail} caseRef={caseRef} reload={account.reload} />}
          </Loaded>
        </>
      )}
    </Page>
  );
}
