'use client';
import {
  HealthResponseSchema,
  type CrashCount,
  type Outcome,
  type ServiceStatus,
} from '@lumen/contracts';
import { can, useStaffSession } from '@/components/Shell';
import { Badge, Loaded, Page, Table } from '@/components/ui';
import { api, request } from '@/lib/api';
import { formatDateTime } from '@/lib/text';
import { useResource } from '@/lib/useResource';

const CHANNEL: Record<string, string> = { email: 'Correo', sms: 'SMS' };
const megabytes = (bytes: number) => `${(bytes / 1024 ** 2).toFixed(0)} MB`;
const seconds = (ms: number) =>
  `${(ms / 1000).toLocaleString('es-ES', { maximumFractionDigits: 1 })} s`;
const when = (at: string | null) => (at ? formatDateTime(at) : 'Aún no');

/** Cuándo salió bien y cuándo falló por última vez cada cosa que el servidor hace por su cuenta. */
function Outcomes({ label, list }: { label: string; list: Outcome[] }) {
  const timed = list.some(({ ms }) => ms !== null);
  return (
    <section className="card" aria-label={label}>
      <h2>{label}</h2>
      <Table
        label={label}
        head={['Qué', 'Estado', 'Última vez bien', ...(timed ? ['Tardó'] : []), 'Último fallo']}
      >
        {list.map(({ name, okAt, failedAt, failing, ms }) => (
          <tr key={name}>
            <td className="free">{CHANNEL[name] ?? name}</td>
            <td>
              {failing ? (
                <Badge tone="danger">Falla</Badge>
              ) : okAt ? (
                <Badge tone="success">Bien</Badge>
              ) : (
                <Badge>Sin usar</Badge>
              )}
            </td>
            <td className="fix">{when(okAt)}</td>
            {timed ? <td className="fix">{ms === null ? '' : seconds(ms)}</td> : null}
            <td className="fix">{failedAt ? formatDateTime(failedAt) : 'Ninguno'}</td>
          </tr>
        ))}
      </Table>
    </section>
  );
}

/** Lo que falla en los móviles. El punto del código se busca con el mapa de esa versión. */
const Crashes = ({ list }: { list: CrashCount[] }) => (
  <section className="card" aria-label="Fallos de la app">
    <h2>Fallos de la app</h2>
    <span className="mut">
      Últimos 7 días, solo de quien aceptó la analítica. Los cierres que no son de JavaScript no
      salen aquí.
    </span>
    {list.length ? (
      <Table label="Fallos de la app" head={['Día', 'Qué', 'Pantalla', 'Dónde', 'Veces']}>
        {list.map((crash) => (
          <tr key={JSON.stringify(crash)}>
            <td className="fix">{crash.day}</td>
            <td className="fix">
              {crash.kind} · {crash.platform} {crash.fatal ? '· cerró la app' : ''}
            </td>
            <td className="fix">{crash.screen || 'Sin saber'}</td>
            <td className="free">{crash.frames.join(' ← ') || 'Sin saber'}</td>
            <td className="fix">{crash.count}</td>
          </tr>
        ))}
      </Table>
    ) : (
      <p>Ninguno.</p>
    )}
  </section>
);

function Inside({ status }: { status: ServiceStatus }) {
  const { databases, databaseLimit, tasks, messages, crashes, startedAt } = status;
  const used = databases.reduce((total, { bytes }) => total + (bytes ?? 0), 0);
  return (
    <>
      <p className="t-body-sm mut">
        En marcha desde {formatDateTime(startedAt)}. Lo de abajo cuenta desde entonces, salvo los
        envíos que ya fallaban.
      </p>
      <section className="card" aria-label="Bases de datos">
        <h2>Bases de datos</h2>
        <span className="mut">
          Entre todas ocupan {megabytes(used)}
          {databaseLimit
            ? ` de ${megabytes(databaseLimit)} (${Math.round((used / databaseLimit) * 100)} %)`
            : ''}
          .
        </span>
        <Table label="Bases de datos" head={['Base', 'Estado', 'Ocupa']}>
          {databases.map(({ name, bytes }) => (
            <tr key={name}>
              <td className="free">{name}</td>
              <td>
                {bytes === null ? (
                  <Badge tone="danger">No contesta</Badge>
                ) : (
                  <Badge tone="success">Contesta</Badge>
                )}
              </td>
              <td className="fix">{bytes === null ? '' : megabytes(bytes)}</td>
            </tr>
          ))}
        </Table>
      </section>
      <Outcomes label="Códigos y avisos" list={messages} />
      <Outcomes label="Tareas de fondo" list={tasks} />
      <Crashes list={crashes} />
    </>
  );
}

const isWell = ({ databases, tasks, messages }: ServiceStatus) =>
  databases.every(({ bytes }) => bytes !== null) &&
  ![...tasks, ...messages].some(({ failing }) => failing);

/** Estado del servicio: si contesta y, para quien lleva la plataforma, si por dentro va todo. */
export default function ServiceStatusPage() {
  const inside = can(useStaffSession(), 'platform');
  const health = useResource(
    async () => ({
      version: HealthResponseSchema.parse(await request<unknown>('health')).version,
      status: inside ? await api<ServiceStatus>('GET', 'platform/status') : null,
      ready: await request('health/ready').then(
        () => true,
        () => false,
      ),
    }),
    [inside],
  );
  return (
    <Page title="Estado del servicio">
      <Loaded resource={health}>
        {({ version, status, ready }) => (
          <>
            <div className="row">
              <span>Servidor</span>
              {health.error ? (
                <Badge tone="danger">No contesta</Badge>
              ) : ready && (!status || isWell(status)) ? (
                <Badge tone="success">Funcionando</Badge>
              ) : (
                <Badge tone="warning">Funciona a medias</Badge>
              )}
              <span className="t-body-sm mut">Versión {version}</span>
            </div>
            {status ? <Inside status={status} /> : null}
          </>
        )}
      </Loaded>
    </Page>
  );
}
