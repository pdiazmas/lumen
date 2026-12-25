'use client';
import type { AnalyticsCount, QueueName, QueueStats } from '@lumen/contracts';
import { Badge, Loaded, Page, Table } from '@/components/ui';
import { api } from '@/lib/api';
import { ORIGIN, QUEUE, USAGE_EVENT, formatMinutes } from '@/lib/text';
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

/** Suma los días: una fila por evento, pilar y destino. */
function weekTotals(counts: AnalyticsCount[]) {
  const totals = new Map<string, AnalyticsCount>();
  for (const c of counts) {
    const key = `${c.name}|${c.area}|${c.to ?? ''}`;
    const total = totals.get(key);
    totals.set(key, total ? { ...total, count: total.count + c.count } : c);
  }
  return [...totals.values()].sort((a, b) => b.count - a.count);
}

/** Uso de la última semana, solo de quien aceptó la analítica (TRV-12). */
function Usage() {
  const { data } = useResource(() => api<AnalyticsCount[]>('GET', 'platform/usage'), []);
  if (!data?.length) return null;
  return (
    <>
      <h2 className="t-title-sm">Uso en los últimos 7 días</h2>
      <Table label="Uso" head={['Evento', 'Pilar', 'Hacia', 'Veces']}>
        {weekTotals(data).map((c) => (
          <tr key={`${c.name}|${c.area}|${c.to ?? ''}`}>
            <td>{USAGE_EVENT[c.name]}</td>
            <td>{ORIGIN[c.area]}</td>
            <td>{c.to ? ORIGIN[c.to] : '—'}</td>
            <td>{c.count}</td>
          </tr>
        ))}
      </Table>
    </>
  );
}

export default function Summary() {
  const queues = useResource(() => api<QueueStats[]>('GET', 'platform/summary'), []);
  return (
    <Page title="Resumen">
      <Loaded resource={queues}>
        {(data) => (
          <>
            <div className="grid">
              {data.map((q) => (
                <div key={q.queue} className="tile">
                  <span className="t-body-sm mut">{TILE[q.queue]}</span>
                  <strong>{q.available ? q.pending : '—'}</strong>
                </div>
              ))}
            </div>
            <Table label="Colas" head={['Cola', 'Pendientes', 'Más antiguo', 'Objetivo', 'Estado']}>
              {data.map((q) => (
                <tr key={q.queue}>
                  <td>{QUEUE[q.queue]}</td>
                  <td>{q.available ? q.pending : '—'}</td>
                  <td>{q.oldestMinutes === null ? '—' : formatMinutes(q.oldestMinutes)}</td>
                  <td className="fix">{formatMinutes(q.targetMinutes)}</td>
                  <td>
                    <QueueBadge queue={q} />
                  </td>
                </tr>
              ))}
            </Table>
          </>
        )}
      </Loaded>
      <Usage />
    </Page>
  );
}
