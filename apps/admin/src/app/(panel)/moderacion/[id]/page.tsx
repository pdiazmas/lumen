'use client';
import {
  NoticeContentSchema,
  REMOVABLE_TARGETS,
  type AppealStatus,
  type ModerationQueue,
  type OpenAppeal,
  type StaffAppeal,
  type StaffCase,
} from '@lumen/contracts';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { CaseLoaded, NextCase, useReopen } from '@/components/CaseLookup';
import { AppealForm, DecisionForm } from '@/components/DecisionForm';
import { EvidenceMedia } from '@/components/EvidenceMedia';
import { ProposalCard } from '@/components/ProposalCard';
import { useStaffSession } from '@/components/Shell';
import {
  Alert,
  Badge,
  Button,
  ConfirmButton,
  Field,
  Page,
  Quote,
  Result,
  Table,
  TemporaryAccess,
} from '@/components/ui';
import { api, isValid } from '@/lib/api';
import {
  ACTION,
  DETECTION,
  ORIGIN,
  REASON,
  TARGET,
  VERIFICATION,
  accountName,
  formatDateTime,
  formatEuros,
  reports,
} from '@/lib/text';
import { useAction, type RunAction } from '@/lib/useAction';
import { useResource } from '@/lib/useResource';

const APPEAL_STATUS: Record<AppealStatus, string> = {
  abierta: 'Abierta',
  confirmada: 'Confirmada',
  revocada: 'Revocada',
};

/** Lo que otros casos ya decidieron sobre lo mismo, y si decidir en este lo cambia. */
function Elsewhere({ measures }: { measures: StaffCase['elsewhere'] }) {
  const [here, apart] = [true, false].map((joined) => measures.filter((m) => m.joined === joined));
  const list = (some: typeof measures) =>
    some.map(({ id, ref, action }, i) => (
      <span key={ref}>
        {i > 0 ? ', ' : null}
        <Link href={`/moderacion/${id}`}>{ref}</Link> ({ACTION[action]})
      </span>
    ));
  return (
    <>
      {here!.length > 0 ? (
        <Alert title="También se decide aquí">
          Se reabrió y se unió a este caso: {list(here!)}. Si no repites la medida, se quita.
        </Alert>
      ) : null}
      {apart!.length > 0 ? (
        <Alert title="Hay otras medidas en vigor">
          Lo que se decida aquí no las quita: {list(apart!)}.
        </Alert>
      ) : null}
    </>
  );
}

/** Lo ya decidido sobre lo mismo: ayuda a ver una denuncia repetida, o a quien reincide. */
function Previous({ cases, dismissed, sameReporter }: StaffCase['previous']) {
  if (cases === 0) return null;
  return (
    <Alert title={cases === 1 ? 'Hay un caso anterior' : `Hay ${cases} casos anteriores`}>
      {dismissed === 0 ? 'Todos acabaron con una medida.' : `${dismissed} sin infracción.`}
      {sameReporter ? ' Denuncia otra vez la misma persona.' : null}
    </Alert>
  );
}

function Evidence({
  detail: { case: item, evidence, notices, changedFrom, verification },
}: {
  detail: StaffCase;
}) {
  const { text, about, mediaIds, messages, recorded = [], told, cancels } = evidence;
  const nothing = !text && !mediaIds.length && !messages.length && !recorded.length;
  const aboutAge = item.target === 'cuenta' && item.reason === 'menor';
  const byVerification = aboutAge && item.detection === 'automatica';
  const minor = aboutAge && verification === 'underage';
  return (
    <>
      {notices.map((notice, i) => (
        <section key={i} className="card" aria-label="Aviso de contenido ilegal">
          <h2>Aviso de contenido ilegal · {notice.ref}</h2>
          {/* Sin enlace: la dirección la escribe quien avisa y puede llevar a cualquier sitio. */}
          <Quote>{notice.url}</Quote>
          <Quote>{notice.explanation}</Quote>
        </section>
      ))}
      {item.target === 'enlace' ? null : (
        <section className="card" aria-label="Pruebas">
          <h2>Pruebas</h2>
          {about ? <span className="mut">{about}</span> : null}
          {changedFrom.map((words, i) => (
            <Quote key={i} by="Lo que decía al denunciarlo">
              {words}
            </Quote>
          ))}
          {text ? (
            <Quote by={changedFrom.length > 0 ? 'Lo que dice ahora' : null}>{text}</Quote>
          ) : null}
          {mediaIds.map((id, i) => (
            <EvidenceMedia
              key={id}
              path={`moderation/cases/${item.id}/media/${id}`}
              label={`archivo ${i + 1} de ${mediaIds.length}`}
            />
          ))}
          {recorded.map((m, i) => (
            <Quote key={i} by={`Mensaje de un me gusta · ${formatDateTime(m.sentAt)}`}>
              {m.text}
            </Quote>
          ))}
          {messages.length > 0 ? (
            <span className="mut">
              Mensajes de un chat cifrado, enviados por quien denuncia: LUMEN no puede comprobarlos.
            </span>
          ) : null}
          {messages.map((m, i) => (
            <Quote key={i} by={formatDateTime(m.sentAt)}>
              {m.text}
            </Quote>
          ))}
          {byVerification || minor ? (
            <span>
              {minor
                ? 'La verificación de identidad dice que el documento es de alguien menor de edad.'
                : 'Lo abrió la verificación de identidad, que daba a esta persona por menor de edad. Ese resultado ya no vale.'}
              {verification ? ` Verificación ahora: ${VERIFICATION[verification]}.` : null}
            </span>
          ) : null}
          {nothing && !(byVerification && item.reports === 0) ? (
            <span className="mut">
              {REMOVABLE_TARGETS.includes(item.target)
                ? 'El contenido ya no está disponible.'
                : 'Quien denunció no adjuntó pruebas.'}
            </span>
          ) : null}
          {told.map((words, i) => (
            <Quote key={i} by="Lo que cuenta quien denunció">
              {words}
            </Quote>
          ))}
          {cancels ? (
            <Alert title="Retirarlo cancela pedidos">
              {cancels.orders === 1
                ? '1 pedido sin enviar'
                : `${cancels.orders} pedidos sin enviar`}
              : se devuelven {formatEuros(cancels.cents)} al momento, también si se cierra la
              cuenta. No se puede deshacer.
            </Alert>
          ) : null}
        </section>
      )}
    </>
  );
}

/** Un aviso cuya dirección no llevaba a nada: hasta encontrar el contenido no se puede retirar. */
function FindContent({ caseId, run }: { caseId: string; run: RunAction }) {
  const router = useRouter();
  const [url, setUrl] = useState('');
  const [issue, setIssue] = useState<string | null>(null);
  const link = async () => {
    const request = { url: url.trim() };
    if (!isValid(NoticeContentSchema, request)) return setIssue('Escribe la dirección completa.');
    setIssue(null);
    await run(
      async () => {
        const { id } = await api<{ id: string }>(
          'POST',
          `moderation/cases/${caseId}/content`,
          request,
        );
        if (id !== caseId) router.replace(`/moderacion/${id}`);
      },
      'Caso vinculado a su contenido.',
      {
        NOT_FOUND: 'Esa dirección no lleva a ninguna publicación, producto, oferta o perfil.',
      },
    );
  };
  return (
    <section className="card" aria-label="De qué contenido trata">
      <h2>De qué contenido trata</h2>
      <Field
        label="Dirección en LUMEN"
        hint="Búscalo en la app y copia su enlace. Hasta entonces no se puede retirar."
        error={issue}
      >
        {(control) => (
          <input {...control} type="url" value={url} onChange={(e) => setUrl(e.target.value)} />
        )}
      </Field>
      <div className="row">
        <Button variant="secondary" small onClick={link}>
          Vincular
        </Button>
      </div>
    </section>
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
      <h2>
        Reclamación de {appeal.by === 'afectada' ? 'la persona afectada' : 'quien denunció'} ·{' '}
        {APPEAL_STATUS[appeal.status]}
      </h2>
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

/** El primero que puede decidir donde se estaba: la cola, la de un pilar o las reclamaciones. */
async function nextCase(from: string | null, current: string): Promise<string> {
  const back = from ? `?ver=${from}` : '';
  const first =
    from === 'reclamaciones'
      ? (await api<OpenAppeal[]>('GET', 'moderation/appeals'))
          .filter((a) => a.mine)
          .map((a) => a.case)
          .find((c) => c.id !== current)
      : (
          await api<ModerationQueue>('GET', `moderation/cases${from ? `?origin=${from}` : ''}`)
        ).cases.find((c) => c.mine);
  return first ? `/moderacion/${first.id}${back}` : `/moderacion${back}`;
}

/** Detalle de un caso: pruebas, historial de decisiones y reclamaciones. */
export default function CasePage() {
  const { id } = useParams<{ id: string }>();
  const me = useStaffSession().member.id;
  const detail = useResource(() => api<StaffCase>('GET', `moderation/cases/${id}`), [id]);
  const seen = useSearchParams().get('ver');
  const from = seen === 'decididos' ? null : seen;
  const { result, run } = useAction(detail.reload);
  const reopen = useReopen(run);
  const item = detail.data?.case;
  return (
    <Page
      title={item ? `Caso ${item.ref}` : 'Caso'}
      about={item?.ref}
      action={item?.urgent ? <Badge tone="danger">Urgente</Badge> : null}
    >
      <TemporaryAccess />
      <CaseLoaded resource={detail} path={`moderation/cases/${id}`}>
        {(data) => {
          const {
            case: c,
            decisions,
            deciders,
            appeals,
            reasons,
            secondPerson,
            mine,
            username,
          } = data;
          const claimed = (a: StaffAppeal) => decisions.find((d) => d.id === a.decisionId);
          return (
            <>
              <div className="row">
                <Badge>{ORIGIN[c.origin]}</Badge>
                <Badge>{TARGET[c.target]}</Badge>
                <Badge>{REASON[c.reason]}</Badge>
                <Badge>{DETECTION[c.detection]}</Badge>
                <span className="t-body-sm mut">
                  {reasons.length > 1
                    ? reasons.map((r) => `${REASON[r.reason]}: ${r.reports}`).join(' · ')
                    : reports(c.reports)}
                </span>
                {c.accountId ? (
                  <Link
                    className="btn btn--secondary btn--sm"
                    href={`/usuarios/${c.accountId}?caso=${c.ref}`}
                  >
                    Ver ficha{username ? ` de @${username}` : ''}
                  </Link>
                ) : null}
              </div>
              <Evidence detail={data} />
              {decisions.length > 0 ? (
                <Table
                  label="Decisiones"
                  head={['Fecha', 'Decisión', 'Quién', 'Motivos', 'Reclamable hasta']}
                >
                  {decisions.map((d) => (
                    <tr key={d.id}>
                      <td className="fix">{formatDateTime(d.decidedAt)}</td>
                      <td>{ACTION[d.action]}</td>
                      <td>
                        {deciders
                          .filter(({ id: who }) => [d.staffId, d.approvedBy].includes(who))
                          .map(({ name }) => name)
                          .join(' y ')}
                      </td>
                      <td className="free">{d.statement}</td>
                      <td className="fix">{formatDateTime(d.appealUntil)}</td>
                    </tr>
                  ))}
                </Table>
              ) : null}
              {appeals.map((a) => (
                <Appeal
                  key={a.id}
                  appeal={a}
                  decidedByMe={[claimed(a)?.staffId, claimed(a)?.approvedBy].includes(me)}
                  run={run}
                />
              ))}
              <Previous {...data.previous} />
              <Elsewhere measures={data.elsewhere} />
              {c.status === 'abierto' && c.target === 'enlace' ? (
                <FindContent caseId={c.id} run={run} />
              ) : null}
              {!mine && c.status === 'abierto' ? (
                <Alert title="Lo decide otra persona">
                  Ya decidiste sobre este caso y se reclamó: esta vez le toca a alguien más del
                  equipo.
                </Alert>
              ) : secondPerson.proposal ? (
                <ProposalCard
                  proposal={secondPerson.proposal}
                  path={`moderation/cases/${id}/proposal`}
                  what={`Cerrar ${accountName(username)} y sus sesiones`}
                  seen={data.revision}
                  onDiscard="Cierre descartado. La cuenta sigue restringida hasta la nueva decisión."
                  run={run}
                />
              ) : c.status === 'abierto' ? (
                <DecisionForm
                  item={c}
                  username={username}
                  seen={data.revision}
                  closingNeedsTwo={secondPerson.needed}
                  measured={decisions.some((d) => d.action !== 'sin-infraccion')}
                  run={run}
                />
              ) : appeals.some((a) => a.status === 'abierta') ? null : (
                <div className="row">
                  <ConfirmButton
                    small
                    variant="secondary"
                    label="Reabrir el caso"
                    confirm={`Devolver ${c.ref} a la cola`}
                    onConfirm={() =>
                      reopen(
                        `moderation/cases/${id}`,
                        'Caso reabierto. La medida sigue en vigor hasta la nueva decisión.',
                      )
                    }
                  />
                </div>
              )}
            </>
          );
        }}
      </CaseLoaded>
      {item?.status === 'resuelto' ||
      detail.data?.secondPerson.proposal ||
      detail.data?.mine === false ? (
        <NextCase find={() => nextCase(from, id)} />
      ) : null}
      <Result value={result} />
    </Page>
  );
}
