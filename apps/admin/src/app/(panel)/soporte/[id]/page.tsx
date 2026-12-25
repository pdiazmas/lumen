'use client';
import {
  SUPPORT_TEXT_MAX,
  SupportWriteSchema,
  type StaffSupportCase,
  type StaffSupportThread,
} from '@lumen/contracts';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  ConfirmButton,
  Field,
  Loaded,
  Page,
  Quote,
  Result,
  TemporaryAccess,
} from '@/components/ui';
import { api, isValid } from '@/lib/api';
import { ORIGIN, formatDateTime, personName } from '@/lib/text';
import { useAction, type RunAction } from '@/lib/useAction';
import { useResource } from '@/lib/useResource';

const CHANGED = {
  CONFLICT: 'La persona ha escrito o alguien ya ha contestado. Lee lo nuevo antes de seguir.',
};

function Answer({ item, run, reload }: { item: StaffSupportCase; run: RunAction } & Reload) {
  const [text, setText] = useState('');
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
    if (sent) setText('');
    else reload();
  };
  const resolve = async () => {
    if (!(await run(() => post('resolve', { seenAt }), 'Caso resuelto.', CHANGED))) reload();
  };

  return (
    <section className="card" aria-label="Contestar">
      <Alert title="No pidas ni aceptes códigos">
        El panel no permite ver ni cambiar credenciales de un usuario.
      </Alert>
      <Field label="Respuesta" error={issue}>
        {(control) => (
          <textarea
            {...control}
            maxLength={SUPPORT_TEXT_MAX}
            value={text}
            onChange={(e) => setText(e.target.value)}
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
              { NOT_FOUND: 'Las llamadas se anuncian en Banco, que está apagado.' },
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
    <Page title={ref ? `Caso ${ref}` : 'Caso de soporte'}>
      <TemporaryAccess />
      <Loaded resource={thread}>
        {({ case: item, messages }) => (
          <>
            <div className="row">
              <strong>{item.subject}</strong>
              <Badge>{ORIGIN[item.topic]}</Badge>
              <span className="mut">{personName(item.username, item.accountId)}</span>
              <Link
                className="btn btn--secondary btn--sm"
                href={`/usuarios/${item.accountId}?caso=${item.ref}`}
              >
                Ver ficha
              </Link>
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
                </span>
                <Button
                  small
                  variant="secondary"
                  onClick={() =>
                    run(() => api('POST', `support/cases/${id}/reopen`), 'Caso reabierto.')
                  }
                >
                  Reabrir
                </Button>
              </div>
            ) : (
              <Answer item={item} run={run} reload={thread.reload} />
            )}
          </>
        )}
      </Loaded>
      <Result value={result} />
    </Page>
  );
}
