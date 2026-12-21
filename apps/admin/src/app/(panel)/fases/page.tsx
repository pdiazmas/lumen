'use client';
import { PILLARS, type Pillar } from '@lumen/contracts';
import { Alert, Badge, Loading, Page, Table } from '@/components/ui';
import { api } from '@/lib/api';
import { ORIGIN } from '@/lib/text';
import { useResource } from '@/lib/useResource';

/**
 * Activación por fases (d-adm-fases), solo lectura (D-98): encender un pilar se hace en la
 * configuración del despliegue, con dos aprobaciones, nunca desde el panel.
 */
export default function Phases() {
  const { data, error } = useResource(
    () => api<{ enabled: Pillar[] }>('GET', 'platform/pillars'),
    [],
  );
  return (
    <Page title="Activación por fases">
      {!data ? (
        <Loading error={error} />
      ) : (
        <Table head={['Función', 'En este despliegue']}>
          {PILLARS.map((p) => (
            <tr key={p}>
              <td>{ORIGIN[p]}</td>
              <td>
                {data.enabled.includes(p) ? (
                  <Badge tone="success">Activa</Badge>
                ) : (
                  <Badge>Apagada</Badge>
                )}
              </td>
            </tr>
          ))}
        </Table>
      )}
      <Alert title="Los cambios piden dos aprobaciones">
        Encender un pilar en una ciudad necesita el visto bueno de producto y de seguridad, y se
        hace en la configuración del despliegue.
      </Alert>
    </Page>
  );
}
