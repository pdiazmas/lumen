'use client';
import {
  SUPPORT_TEXT_MAX,
  SupportWriteSchema,
  type StaffDating,
  type StaffPlus,
  type StaffSupportCase,
  type StaffSupportQueue,
  type StaffSupportThread,
} from '@lumen/contracts';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { CaseLoaded, NextCase, Reopen } from '@/components/CaseLookup';
import {
  Alert,
  Badge,
  Button,
  ConfirmButton,
  Field,
  Page,
  Quote,
  Result,
  TemporaryAccess,
} from '@/components/ui';
import { api, isValid } from '@/lib/api';
import { ORIGIN, formatDate, formatDateTime, personName } from '@/lib/text';
import { drafts } from '@/lib/session';
import { useAction, type RunAction } from '@/lib/useAction';
import { useDraft } from '@/lib/useDraft';
import { useResource } from '@/lib/useResource';

const CHANGED = {
  CONFLICT:
    'El caso ha cambiado: hay un mensaje nuevo o alguien lo ha cerrado. Lee lo nuevo antes de seguir.',
  DELIVERY_FAILED: 'El correo no ha salido y el caso sigue abierto. Prueba otra vez en un rato.',
};

/** Con más mensajes, la respuesta queda fuera de la vista. */
const LONG = 6;

/** El primero que espera al equipo; sin ninguno, la cola. */
async function nextWaiting(): Promise<string> {
  const { cases } = await api<StaffSupportQueue>('GET', 'support/cases');
  const next = cases.find((c) => c.waitingMinutes !== null);
  return next ? `/soporte/${next.id}` : '/soporte';
}

function Answer({
  item,
  email,
  run,
  reload,
}: { item: StaffSupportCase; email: string | null; run: RunAction } & Reload) {
  const { text, write, sent: clear } = useDraft(`soporte.${item.id}`);
  const [issue, setIssue] = useState<string | null>(null);
  const post = (action: string, body?: unknown) =>
    api('POST', `support/cases/${item.id}/${action}`, body);
  // Se manda hasta dónde se había leído: si hay algo más nuevo no se envía y se vuelve a cargar.
  const seenAt = item.updatedAt;

  const reply = async () => {
    const message = { text: text.trim() };
    if (!isValid(SupportWriteSchema, message)) return setIssue('Escribe la respuesta.');
    setIssue(null);
    const sent = await run(
      () => post('messages', { ...message, seenAt }),
      email ? 'Respuesta enviada por correo. El caso queda resuelto.' : 'Respuesta enviada.',
      CHANGED,
    );
    if (sent) clear(text);
    else reload();
  };
  const resolve = async () => {
    if (!(await run(() => post('resolve', { seenAt }), 'Caso resuelto.', CHANGED))) reload();
  };

  return (
    <section className="card" id="respuesta" tabIndex={-1} aria-label="Contestar">
      <Alert title="No pidas ni aceptes códigos">
        El panel no permite ver ni cambiar credenciales de un usuario.
      </Alert>
      <Field
        label="Respuesta"
        hint={email ? `Sale por correo a ${email} y cierra el caso.` : undefined}
        error={issue}
      >
        {(control) => (
          <textarea
            {...control}
            maxLength={SUPPORT_TEXT_MAX}
            value={text}
            onChange={(e) => write(e.target.value)}
          />
        )}
      </Field>
      <div className="row">
        <Button variant="solid" small onClick={reply}>
          Responder
        </Button>
        {item.accountId ? (
          <Button
            variant="secondary"
            small
            onClick={() =>
              run(
                () => post('call'),
                'Llamada anunciada: su app confirma durante unos minutos que es de LUMEN.',
                {
                  NOT_FOUND: 'Las llamadas se anuncian en Banco, que está apagado.',
                  FORBIDDEN:
                    'Esta persona no puede comprobar la llamada en su app, porque no usa Banco o no puede entrar en su cuenta. Contéstale por escrito.',
                },
              )
            }
          >
            Voy a llamar
          </Button>
        ) : null}
        <ConfirmButton
          small
          variant="secondary"
          label="Dar por resuelto"
          confirm={
            email ? `Cerrar ${item.ref} sin contestar: no se le avisa` : `Cerrar ${item.ref}`
          }
          onConfirm={resolve}
        />
      </div>
    </section>
  );
}

type Reload = { reload: () => void };

/** Quien escribió sin cuenta puede pedir que se borre lo que mandó, y no tiene dónde hacerlo. */
function Erase({ item }: { item: StaffSupportCase }) {
  const { result, run } = useAction();
  const router = useRouter();
  return (
    <div className="row">
      <ConfirmButton
        small
        label="Borrar el caso"
        confirm={`Borrar ${item.ref} y sus mensajes para siempre`}
        onConfirm={() =>
          run(async () => {
            await api('DELETE', `support/cases/${item.id}`);
            router.replace('/soporte');
          }, 'Caso borrado.')
        }
      />
      <span className="mut">Solo si lo pide desde ese mismo correo.</span>
      <Result value={result} />
    </div>
  );
}

/** El plan que tiene, para atender una baja o un desistimiento (D-115). */
function Plus({ plus: { tier, trial, startedAt, endsAt } }: { plus: StaffPlus }) {
  return (
    <section className="card" aria-label="LUMEN Plus">
      <h2>{tier === 'total' ? 'Plus Total' : 'LUMEN Plus'}</h2>
      <span>
        Desde el {formatDate(startedAt)}
        {trial ? ' · en el mes de prueba, sin nada cobrado' : ''}
        {endsAt ? ` · cancelado, le dura hasta el ${formatDate(endsAt)}` : ''}
      </span>
      <span className="mut">
        Puede desistir en los 14 días siguientes a la compra. El panel aún no hace devoluciones:
        pásalo a quien lleve los pagos.
      </span>
    </section>
  );
}

/** Lo que tiene en Citas: su plan, y si está fuera por una cuenta anterior con su mismo contacto. */
function Dating({
  dating: { plan, inheritedUntil },
  resolved,
  lift,
}: {
  dating: StaffDating;
  resolved: boolean;
  lift: () => Promise<unknown>;
}) {
  return (
    <section className="card" aria-label="Citas">
      <h2>Citas</h2>
      {plan ? (
        <>
          <span>
            Plan {plan.plan === 'premium' ? 'Premium' : 'Plus'} desde el {formatDate(plan.since)}
            {plan.leftAt ? ` · lo dejó el ${formatDate(plan.leftAt)}` : ''}
          </span>
          <span className="mut">
            Puede desistir en los 14 días siguientes a la compra. El panel aún no hace devoluciones:
            pásalo a quien lleve los pagos.
          </span>
        </>
      ) : null}
      {inheritedUntil ? (
        <>
          <span>
            Fuera de Citas hasta el {formatDate(inheritedUntil)}: se retiró el perfil de una cuenta
            borrada que tenía su mismo correo o teléfono.
          </span>
          <span className="mut">
            Un número de teléfono puede cambiar de manos. Levántalo solo si te convence de que
            aquella cuenta no era suya; queda en el registro.
          </span>
          {resolved ? null : (
            <ConfirmButton
              label="Dejarle entrar en Citas"
              small
              variant="secondary"
              confirm="Levantar la retirada que venía de su cuenta anterior"
              onConfirm={lift}
            />
          )}
        </>
      ) : null}
    </section>
  );
}

/** El número de pedido de la Tienda que la app pone en el asunto al pedir ayuda. */
const orderIn = ({ topic, subject }: StaffSupportCase) =>
  topic === 'tienda' ? (/\b[0-9A-F]{8}\b/.exec(subject)?.[0] ?? null) : null;

/** Un caso de soporte: la conversación entera y lo que se puede hacer con ella. */
export default function SupportCasePage() {
  const { id } = useParams<{ id: string }>();
  const thread = useResource(() => api<StaffSupportThread>('GET', `support/cases/${id}`), [id]);
  const { result, run } = useAction(thread.reload);
  const ref = thread.data?.case.ref;
  const order = thread.data && orderIn(thread.data.case);
  return (
    <Page title={ref ? `Caso ${ref}` : 'Caso de soporte'} about={ref}>
      <TemporaryAccess />
      <CaseLoaded resource={thread} path={`support/cases/${id}`}>
        {({ case: item, messages, email, plus, dating, datingFailed }) => (
          <>
            <div className="row">
              <strong className="wrap">{item.subject}</strong>
              <Badge>{ORIGIN[item.topic]}</Badge>
              <span className="mut">{personName(item.username, item.accountId)}</span>
              {item.accountId ? (
                <Link
                  className="btn btn--secondary btn--sm"
                  href={`/usuarios/${item.accountId}?caso=${item.ref}`}
                >
                  Ver ficha
                </Link>
              ) : null}
              {order ? (
                <Link className="btn btn--secondary btn--sm" href={`/soporte?pedido=${order}`}>
                  Ver el pedido
                </Link>
              ) : null}
              {messages.length > LONG && item.status !== 'resuelto' ? (
                <a className="btn btn--secondary btn--sm" href="#respuesta">
                  Ir a la respuesta
                </a>
              ) : null}
            </div>
            {email ? (
              <>
                <Alert title="Escribió sin entrar en su cuenta">
                  No sabemos quién es, aunque diga serlo. No le confirmes si una cuenta existe ni le
                  des datos de ninguna: dile cómo recuperarla desde la app.
                </Alert>
                <Erase item={item} />
              </>
            ) : null}
            {plus ? <Plus plus={plus} /> : null}
            {datingFailed ? (
              <Alert title="No se puede leer Citas ahora">
                No sabemos si tiene un plan ni si está fuera. Vuelve a abrir el caso en un rato.
              </Alert>
            ) : null}
            {dating?.plan || dating?.inheritedUntil ? (
              <Dating
                dating={dating}
                resolved={item.status === 'resuelto'}
                lift={() =>
                  run(
                    () => api('POST', `support/cases/${id}/dating-removal/lift`),
                    'Hecho: ya puede entrar en Citas.',
                  )
                }
              />
            ) : null}
            <section className="card" aria-label="Conversación">
              {messages.map((m) => (
                <Quote
                  key={m.id}
                  by={`${m.from === 'equipo' ? `${m.staffName} · equipo` : 'Persona'} · ${formatDateTime(m.sentAt)}`}
                >
                  {m.text}
                </Quote>
              ))}
            </section>
            {item.status === 'resuelto' ? (
              <div className="row">
                <span className="mut">
                  {email
                    ? 'Caso resuelto. Si vuelve a escribir, será otro caso.'
                    : 'Caso resuelto. Si la persona vuelve a escribir, se reabre.'}
                  {drafts.get(`soporte.${item.id}`)
                    ? ' Tu respuesta sin enviar se conserva: reábrelo para mandarla.'
                    : ''}
                </span>
                <Reopen path={`support/cases/${id}`} label={item.ref} run={run} />
              </div>
            ) : (
              <Answer item={item} email={email} run={run} reload={thread.reload} />
            )}
          </>
        )}
      </CaseLoaded>
      {thread.data?.case.waitingMinutes === null ? <NextCase find={nextWaiting} /> : null}
      <Result value={result} />
    </Page>
  );
}
