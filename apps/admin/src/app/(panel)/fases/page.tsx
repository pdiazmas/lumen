'use client';
import type { PillarPause, PillarStatus } from '@lumen/contracts';
import { useState } from 'react';
import { can, useStaffSession } from '@/components/Shell';
import {
  Alert,
  Badge,
  Button,
  ConfirmButton,
  Field,
  Loaded,
  Page,
  Result,
  Table,
} from '@/components/ui';
import { api } from '@/lib/api';
import { ORIGIN, formatDateTime } from '@/lib/text';
import { useAction, type RunAction } from '@/lib/useAction';
import { useResource } from '@/lib/useResource';

/** Poner un pilar en pausa: antes se dice por qué, y se confirma. */
function Pause({ pillar, run }: { pillar: PillarStatus['pillar']; run: RunAction }) {
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const name = ORIGIN[pillar];
  if (!asking)
    return (
      <Button small variant="secondary" onClick={() => setAsking(true)}>
        Poner en pausa
      </Button>
    );
  const body: PillarPause = { reason: reason.trim() };
  return (
    <div className="row">
      <Field label={`Por qué se para ${name}`} hint="Lo lee el resto del equipo.">
        {(control) => (
          <input
            {...control}
            maxLength={200}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            autoFocus
          />
        )}
      </Field>
      <ConfirmButton
        small
        label="Continuar"
        confirm={`Parar ${name} para todo el mundo`}
        disabled={body.reason.length < 5}
        onConfirm={() =>
          run(() => api('POST', `platform/pillars/${pillar}/pause`, body), `${name} está en pausa.`)
        }
      />
      <Button small variant="secondary" onClick={() => setAsking(false)}>
        Cancelar
      </Button>
    </div>
  );
}

/**
 * Activación por fases (d-adm-fases). Compilar un pilar se hace en la configuración del despliegue,
 * con dos aprobaciones (D-98); desde aquí solo se para y se reanuda ante una incidencia (D-184).
 */
export default function Phases() {
  const session = useStaffSession();
  const pillars = useResource(() => api<PillarStatus[]>('GET', 'platform/pillars'), []);
  const { result, run } = useAction(pillars.reload);
  const mayPause = can(session, 'platform');
  return (
    <Page title="Activación por fases">
      <Loaded resource={pillars}>
        {(list) => (
          <Table label="Pilares" head={['Función', 'En este despliegue', 'Incidencia']}>
            {list.map(({ pillar, compiled, paused }) => (
              <tr key={pillar}>
                <td>{ORIGIN[pillar]}</td>
                <td>
                  {!compiled ? (
                    <Badge>Apagada</Badge>
                  ) : paused ? (
                    <Badge tone="warning">En pausa</Badge>
                  ) : (
                    <Badge tone="success">Activa</Badge>
                  )}
                </td>
                <td>
                  {paused ? (
                    <div className="row">
                      <span>
                        {paused.reason}
                        <span className="t-body-sm mut">
                          {` ${paused.by}, ${formatDateTime(paused.since)}`}
                        </span>
                      </span>
                      {mayPause ? (
                        <ConfirmButton
                          small
                          variant="secondary"
                          label="Reanudar"
                          confirm={`Reanudar ${ORIGIN[pillar]}`}
                          onConfirm={() =>
                            run(
                              () => api('POST', `platform/pillars/${pillar}/resume`),
                              `${ORIGIN[pillar]} vuelve a funcionar.`,
                            )
                          }
                        />
                      ) : null}
                    </div>
                  ) : compiled && mayPause ? (
                    <Pause pillar={pillar} run={run} />
                  ) : null}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Loaded>
      <Result value={result} />
      <Alert title="Una pausa corta el pilar para todo el mundo">
        Sus pantallas dejan de cargar al momento. No se pierde nada, y las devoluciones y los pagos
        ya decididos siguen su curso. Añadir un pilar nuevo se hace en la configuración del
        despliegue, con dos aprobaciones.
      </Alert>
    </Page>
  );
}
