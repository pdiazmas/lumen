'use client';
import {
  SUPPORT_TEXT_MAX,
  SupportWriteSchema,
  type StaffSupportCase,
  type StaffSupportQueue,
  type StaffSupportThread,
} from '@lumen/contracts';
import Link from 'next/link';
import { useParams } from 'next/navigation';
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
import { ORIGIN, formatDateTime, personName } from '@/lib/text';
import { drafts } from '@/lib/session';
import { useAction, type RunAction } from '@/lib/useAction';
import { useDraft } from '@/lib/useDraft';
import { useResource } from '@/lib/useResource';

const CHANGED = {
  CONFLICT:
    'El caso ha cambiado: hay un mensaje nuevo o alguien lo ha cerrado. Lee lo nuevo antes de seguir.',
};

/** Con más mensajes, la respuesta queda fuera de la vista. */
const LONG = 6;

/** El primero que espera al equipo; sin ninguno, la cola. */
async function nextWaiting(): Promise<string> {
  const { cases } = await api<StaffSupportQueue>('GET', 'support/cases');
  const next = cases.find((c) => c.waitingMinutes !== null);
  return next ? `/soporte/${next.id}` : '/soporte';
}

function Answer({ item, run, reload }: { item: StaffSupportCase; run: RunAction } & Reload) {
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
      'Respuesta enviada.',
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
      <Field label="Respuesta" error={issue}>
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
                  'Esta persona no puede comprobar la llamada en su app, porque no ha verificado su identidad. Contéstale por escrito.',
              },
            )
          }
        >
          Voy a llamar
        </Button>
        <ConfirmButton
          small
          variant="secondary"
          label="Dar por resuelto"
          confirm={`Cerrar ${item.ref}`}
          onConfirm={resolve}
        />
      </div>
    </section>
  );
}

type Reload = { reload: () => void };

/** Un caso de soporte: la conversación entera y lo que se puede hacer con ella. */
export default function SupportCasePage() {
  const { id } = useParams<{ id: string }>();
  const thread = useResource(() => api<StaffSupportThread>('GET', `support/cases/${id}`), [id]);
  const { result, run } = useAction(thread.reload);
  const ref = thread.data?.case.ref;
  return (
    <Page title={ref ? `Caso ${ref}` : 'Caso de soporte'} about={ref}>
      <TemporaryAccess />
      <CaseLoaded resource={thread} path={`support/cases/${id}`}>
        {({ case: item, messages }) => (
          <>
            <div className="row">
              <strong className="wrap">{item.subject}</strong>
              <Badge>{ORIGIN[item.topic]}</Badge>
              <span className="mut">{personName(item.username, item.accountId)}</span>
              <Link
                className="btn btn--secondary btn--sm"
                href={`/usuarios/${item.accountId}?caso=${item.ref}`}
              >
                Ver ficha
              </Link>
              {messages.length > LONG && item.status !== 'resuelto' ? (
                <a className="btn btn--secondary btn--sm" href="#respuesta">
                  Ir a la respuesta
                </a>
              ) : null}
            </div>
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
                  Caso resuelto. Si la persona vuelve a escribir, se reabre.
                  {drafts.get(`soporte.${item.id}`)
                    ? ' Tu respuesta sin enviar se conserva: reábrelo para mandarla.'
                    : ''}
                </span>
                <Reopen path={`support/cases/${id}`} label={item.ref} run={run} />
              </div>
            ) : (
              <Answer item={item} run={run} reload={thread.reload} />
            )}
          </>
        )}
      </CaseLoaded>
      {thread.data?.case.waitingMinutes === null ? <NextCase find={nextWaiting} /> : null}
      <Result value={result} />
    </Page>
  );
}
