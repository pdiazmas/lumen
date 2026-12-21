'use client';
import type { HealthResponse } from '@lumen/contracts';
import { Badge, Loading, Page } from '@/components/ui';
import { API_URL } from '@/lib/api';
import { useResource } from '@/lib/useResource';

/** Estado del servicio: la comprobación de vida pública del servidor. */
export default function ServiceStatus() {
  const { data, error } = useResource(
    () =>
      fetch(`${API_URL}/v1/health`, { cache: 'no-store' }).then(
        (r) => r.json() as Promise<HealthResponse>,
      ),
    [],
  );
  return (
    <Page title="Estado del servicio">
      {data ? (
        <div className="row">
          <span>Servidor</span>
          <Badge tone="success">Funcionando</Badge>
          <span className="t-body-sm mut">Versión {data.version}</span>
        </div>
      ) : (
        <Loading error={error} />
      )}
    </Page>
  );
}
