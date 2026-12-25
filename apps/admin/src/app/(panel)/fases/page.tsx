'use client';
import {
  PausablePillarSchema,
  PillarPauseSchema,
  type PillarPause,
  type PillarStatus,
} from '@lumen/contracts';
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
import { api, isValid } from '@/lib/api';
import { ORIGIN, formatDateTime } from '@/lib/text';
import { useAction, type RunAction } from '@/lib/useAction';
import { useResource } from '@/lib/useResource';

/** Poner un pilar en pausa: antes se dice por qué, y con eso se confirma. */
function Pause({ pillar, run }: { pillar: PillarStatus['pillar']; run: RunAction }) {
  const [step, setStep] = useState<'closed' | 'asking' | 'cancelled'>('closed');
  const [reason, setReason] = useState('');
  const [issue, setIssue] = useState<string | null>(null);
  const name = ORIGIN[pillar];
  if (step !== 'asking')
    return (
      <Button
        small
        variant="secondary"
        // Al cancelar, el foco vuelve a donde estaba.
        autoFocus={step === 'cancelled'}
        aria-label={`Poner en pausa ${name}`}
        onClick={() => setStep('asking')}
      >
        Poner en pausa
      </Button>
    );
  const body: PillarPause = { reason: reason.trim() };
  const pause = async () => {
    if (!isValid(PillarPauseSchema, body)) return setIssue('Di qué pasa, en unas palabras.');
    setIssue(null);
    await run(
      () => api('POST', `platform/pillars/${pillar}/pause`, body),
      `${name} está en pausa.`,
    );
  };
  return (
    <div className="row" onKeyDown={(event) => event.key === 'Escape' && setStep('cancelled')}>
      <Field label={`Por qué se para ${name}`} hint="Lo lee el resto del equipo." error={issue}>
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
      <Button small variant="danger" onClick={pause}>
        Parar {name} para todo el mundo
      </Button>
      <Button small variant="secondary" onClick={() => setStep('cancelled')}>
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
                    isValid(PausablePillarSchema, pillar) ? (
                      <Pause pillar={pillar} run={run} />
                    ) : (
                      <span className="mut">Se para con Trabajo, Comida o Tienda.</span>
                    )
                  ) : null}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Loaded>
      <Result value={result} />
      <Alert title="Una pausa corta el pilar para todo el mundo">
        Sus pantallas dejan de cargar al momento y no se pierde nada. Con Banco en pausa tampoco se
        cobra en Comida, Tienda ni Trabajo, y los pagos programados y los ingresos a quien vende
        esperan a que vuelva. Las devoluciones de Comida siguen su curso. Añadir un pilar nuevo se
        hace en la configuración del despliegue, con dos aprobaciones.
      </Alert>
    </Page>
  );
}
