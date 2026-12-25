'use client';
import type { AppealStatus, CaseDetail, StaffAppeal } from '@lumen/contracts';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { AppealForm, DecisionForm } from '@/components/DecisionForm';
import { useStaffSession } from '@/components/Shell';
import {
  Alert,
  Badge,
  ConfirmButton,
  Loaded,
  Page,
  Quote,
  Result,
  Table,
  TemporaryAccess,
} from '@/components/ui';
import { api } from '@/lib/api';
import { ACTION, DETECTION, ORIGIN, REASON, TARGET, formatDateTime, reports } from '@/lib/text';
import { useAction, type RunAction } from '@/lib/useAction';
import { useResource } from '@/lib/useResource';

const APPEAL_STATUS: Record<AppealStatus, string> = {
  abierta: 'Abierta',
  confirmada: 'Confirmada',
  revocada: 'Revocada',
};

function Evidence({ detail: { evidence, notice } }: { detail: CaseDetail }) {
  const { text, mediaIds, messages } = evidence;
  const nothing = !text && mediaIds.length === 0 && messages.length === 0;
  return (
    <>
      {notice ? (
        <section className="card" aria-label="Aviso de contenido ilegal">
          <strong>Aviso de contenido ilegal</strong>
          {/* Sin enlace: la dirección la escribe quien avisa y puede llevar a cualquier sitio. */}
          <Quote>{notice.url}</Quote>
          <Quote>{notice.explanation}</Quote>
        </section>
      ) : (
        <section className="card" aria-label="Pruebas">
          <strong>Pruebas</strong>
          {text ? <Quote>{text}</Quote> : null}
          {mediaIds.length > 0 ? (
            <span className="mut">Fotos o vídeos adjuntos: {mediaIds.length}</span>
          ) : null}
          {messages.map((m, i) => (
            <Quote key={i} by={formatDateTime(m.sentAt)}>
              {m.text}
            </Quote>
          ))}
          {nothing ? <span className="mut">El contenido ya no está disponible.</span> : null}
        </section>
      )}
    </>
  );
}

function Appeal({
  appeal,
  decidedByMe,
  run,
}: {
  appeal: StaffAppeal;
  decidedByMe: boolean;
  run: RunAction;
}) {
  return (
    <section className="card" aria-label="Reclamación">
      <strong>
        Reclamación de {appeal.by === 'afectada' ? 'la persona afectada' : 'quien denunció'} ·{' '}
        {APPEAL_STATUS[appeal.status]}
      </strong>
      <Quote by={formatDateTime(appeal.createdAt)}>{appeal.text}</Quote>
      {appeal.resolution ? <span className="mut">{appeal.resolution}</span> : null}
      {appeal.status !== 'abierta' ? null : decidedByMe ? (
        <Alert title="La tiene que resolver otra persona">
          La decisión reclamada es tuya. Avisa a alguien más del equipo.
        </Alert>
      ) : (
        <AppealForm appealId={appeal.id} run={run} />
      )}
    </section>
  );
}

/** Detalle de un caso: pruebas, historial de decisiones y reclamaciones. */
export default function CasePage() {
  const { id } = useParams<{ id: string }>();
  const me = useStaffSession().member.id;
  const detail = useResource(() => api<CaseDetail>('GET', `moderation/cases/${id}`), [id]);
  const { result, run } = useAction(detail.reload);
  const item = detail.data?.case;
  return (
    <Page
      title={item ? `Caso ${item.ref}` : 'Caso'}
      action={item?.urgent ? <Badge tone="danger">Urgente</Badge> : null}
    >
      <TemporaryAccess />
      <Loaded resource={detail}>
        {(data) => {
          const { case: c, decisions, appeals } = data;
          return (
            <>
              <div className="row">
                <Badge>{ORIGIN[c.origin]}</Badge>
                <Badge>{TARGET[c.target]}</Badge>
                <Badge>{REASON[c.reason]}</Badge>
                <Badge>{DETECTION[c.detection]}</Badge>
                <span className="t-body-sm mut">{reports(c.reports)}</span>
                {c.accountId ? (
                  <Link
                    className="btn btn--secondary btn--sm"
                    href={`/usuarios/${c.accountId}?caso=${c.ref}`}
                  >
                    Ver ficha
                  </Link>
                ) : null}
              </div>
              <Evidence detail={data} />
              {decisions.length > 0 ? (
                <Table
                  label="Decisiones"
                  head={['Fecha', 'Decisión', 'Motivos', 'Reclamable hasta']}
                >
                  {decisions.map((d) => (
                    <tr key={d.id}>
                      <td>{formatDateTime(d.decidedAt)}</td>
                      <td>{ACTION[d.action]}</td>
                      <td>{d.statement}</td>
                      <td>{formatDateTime(d.appealUntil)}</td>
                    </tr>
                  ))}
                </Table>
              ) : null}
              {appeals.map((a) => (
                <Appeal
                  key={a.id}
                  appeal={a}
                  decidedByMe={decisions.at(-1)?.staffId === me}
                  run={run}
                />
              ))}
              {c.status === 'abierto' ? (
                <DecisionForm item={c} run={run} />
              ) : appeals.some((a) => a.status === 'abierta') ? null : (
                <div className="row">
                  <ConfirmButton
                    small
                    variant="secondary"
                    label="Reabrir el caso"
                    confirm={`Devolver ${c.ref} a la cola`}
                    onConfirm={() =>
                      run(
                        () => api('POST', `moderation/cases/${id}/reopen`),
                        'Caso reabierto. La medida sigue en vigor hasta la nueva decisión.',
                      )
                    }
                  />
                </div>
              )}
            </>
          );
        }}
      </Loaded>
      <Result value={result} />
    </Page>
  );
}
