'use client';
import type { QueueName, QueueStats } from '@lumen/contracts';
import { Badge, Loading, Page, Table } from '@/components/ui';
import { api } from '@/lib/api';
import { QUEUE, formatMinutes } from '@/lib/text';
import { useResource } from '@/lib/useResource';

const TILE: Record<QueueName, string> = {
  kyc: 'KYC en cola',
  moderation: 'Denuncias abiertas',
  fraud: 'Alertas de fraude',
  support: 'Casos de soporte',
};

/** Estado frente al objetivo de respuesta de la cola (d-adm-resumen). */
export function QueueBadge({ queue }: { queue: QueueStats }) {
  if (!queue.available) return <Badge>No disponible aún</Badge>;
  const ratio = (queue.oldestMinutes ?? 0) / queue.targetMinutes;
  if (ratio >= 1) return <Badge tone="danger">Fuera de plazo</Badge>;
  if (ratio >= 0.6) return <Badge tone="warning">Cerca del límite</Badge>;
  return <Badge tone="success">En plazo</Badge>;
}

export default function Summary() {
  const { data, error } = useResource(() => api<QueueStats[]>('GET', 'platform/summary'), []);
  return (
    <Page title="Resumen">
      {!data ? (
        <Loading error={error} />
      ) : (
        <>
          <div className="grid">
            {data.map((q) => (
              <div key={q.queue} className="tile">
                <span className="t-body-sm mut">{TILE[q.queue]}</span>
                <strong>{q.available ? q.pending : '—'}</strong>
              </div>
            ))}
          </div>
          <Table head={['Cola', 'Pendientes', 'Más antiguo', 'Objetivo', 'Estado']}>
            {data.map((q) => (
              <tr key={q.queue}>
                <td>{QUEUE[q.queue]}</td>
                <td>{q.available ? q.pending : '—'}</td>
                <td>{q.oldestMinutes === null ? '—' : formatMinutes(q.oldestMinutes)}</td>
                <td>{formatMinutes(q.targetMinutes)}</td>
                <td>
                  <QueueBadge queue={q} />
                </td>
              </tr>
            ))}
          </Table>
        </>
      )}
    </Page>
  );
}
