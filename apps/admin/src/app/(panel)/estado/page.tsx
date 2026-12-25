'use client';
import { HealthResponseSchema } from '@lumen/contracts';
import { Badge, Loaded, Page } from '@/components/ui';
import { request } from '@/lib/api';
import { useResource } from '@/lib/useResource';

/** Estado del servicio: la comprobación de vida pública del servidor. */
export default function ServiceStatus() {
  const health = useResource(
    async () => HealthResponseSchema.parse(await request<unknown>('health')),
    [],
  );
  return (
    <Page title="Estado del servicio">
      <Loaded resource={health}>
        {({ version }) => (
          <div className="row">
            <span>Servidor</span>
            {health.error ? (
              <Badge tone="danger">No contesta</Badge>
            ) : (
              <Badge tone="success">Funcionando</Badge>
            )}
            <span className="t-body-sm mut">Versión {version}</span>
          </div>
        )}
      </Loaded>
    </Page>
  );
}
