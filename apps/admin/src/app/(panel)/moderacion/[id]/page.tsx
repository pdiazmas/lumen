'use client';
import { DecisionActionSchema, type CaseDetail } from '@lumen/contracts';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { AppealForm, DecisionForm } from '@/components/DecisionForm';
import { Badge, Loading, Page, Table, TemporaryAccess } from '@/components/ui';
import { api } from '@/lib/api';
import { ACTION, DETECTION, ORIGIN, REASON, TARGET, formatDateTime } from '@/lib/text';
import { useResource } from '@/lib/useResource';

/** Detalle de un caso: pruebas, historial de decisiones y reclamaciones. */
export default function CasePage() {
  const { id } = useParams<{ id: string }>();
  const preset = DecisionActionSchema.safeParse(useSearchParams().get('accion'));
  const { data, error, reload } = useResource(
    () => api<CaseDetail>('GET', `moderation/cases/${id}`),
    [id],
  );

  if (!data)
    return (
      <Page title="Caso">
        <Loading error={error} />
      </Page>
    );

  const { case: item, evidence, notice, decisions, appeals } = data;
  return (
    <Page
      title={`Caso ${item.ref}`}
      action={item.urgent ? <Badge tone="danger">Urgente</Badge> : null}
    >
      <TemporaryAccess />
      <div className="row">
        <Badge>{ORIGIN[item.origin]}</Badge>
        <Badge>{TARGET[item.target]}</Badge>
        <Badge>{REASON[item.reason]}</Badge>
        <Badge>{DETECTION[item.detection]}</Badge>
        <span className="t-body-sm mut">{item.reports} denuncias</span>
        {item.accountId ? (
          <Link className="btn btn--secondary btn--sm" href={`/usuarios/${item.accountId}`}>
            Ver ficha
          </Link>
        ) : null}
      </div>
      {notice ? (
        <div className="card">
          <strong>Aviso de contenido ilegal</strong>
          <span className="mut">{notice.url}</span>
          <p className="quote">{notice.explanation}</p>
        </div>
      ) : null}
      <div className="card">
        <strong>Pruebas</strong>
        {evidence.text ? <p className="quote">{evidence.text}</p> : null}
        {evidence.mediaIds.length > 0 ? (
          <span className="mut">{evidence.mediaIds.length} fotos o vídeos adjuntos</span>
        ) : null}
        {evidence.messages.map((m) => (
          <p key={m.sentAt} className="quote">
            <span className="t-caption mut">{formatDateTime(m.sentAt)}</span>
            {'\n'}
            {m.text}
          </p>
        ))}
        {!evidence.text && evidence.mediaIds.length === 0 && evidence.messages.length === 0 ? (
          <span className="mut">El contenido ya no está disponible.</span>
        ) : null}
      </div>
      {decisions.length > 0 ? (
        <Table head={['Fecha', 'Decisión', 'Motivos', 'Reclamable hasta']}>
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
        <div key={a.id} className="card">
          <strong>
            Reclamación de {a.by === 'afectada' ? 'la persona afectada' : 'quien denunció'} ·{' '}
            {a.status === 'abierta'
              ? 'Abierta'
              : a.status === 'confirmada'
                ? 'Confirmada'
                : 'Revocada'}
          </strong>
          <p className="quote">{a.text}</p>
          {a.resolution ? <span className="mut">{a.resolution}</span> : null}
          {a.status === 'abierta' ? <AppealForm appealId={a.id} onResolved={reload} /> : null}
        </div>
      ))}
      {item.status === 'abierto' ? (
        <DecisionForm
          item={item}
          initialAction={preset.success ? preset.data : null}
          onDecided={reload}
        />
      ) : null}
    </Page>
  );
}
