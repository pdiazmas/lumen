'use client';
import type { KycDecision, KycReview } from '@lumen/contracts';
import { useState } from 'react';
import { Alert, Badge, Button, Loading, Page, Table, TemporaryAccess } from '@/components/ui';
import { api } from '@/lib/api';
import { formatMinutes, minutesSince } from '@/lib/text';
import { useResource } from '@/lib/useResource';

const FACE_MATCH_OK = 0.9;

function Check({ label, ok, detail }: { label: string; ok: boolean; detail?: string }) {
  return (
    <li className="row">
      <Badge tone={ok ? 'success' : 'warning'}>{ok ? 'Correcto' : 'Revisar'}</Badge>
      <span>{label}</span>
      {detail ? <span className="t-body-sm mut">{detail}</span> : null}
    </li>
  );
}

/** Revisión manual de identidad (d-adm-kyc). Las imágenes las muestra el proveedor de verificación. */
export default function Verification() {
  const { data, error, reload } = useResource(() => api<KycReview[]>('GET', 'people/kyc'), []);
  const [selected, setSelected] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const review = data?.find((r) => r.sessionId === selected) ?? data?.[0];

  const decide = async (outcome: KycDecision['outcome']) => {
    if (!review) return;
    setFailed(false);
    try {
      await api('POST', `people/kyc/${review.sessionId}`, { outcome });
      setSelected(null);
      reload();
    } catch {
      setFailed(true);
    }
  };

  return (
    <Page title="Verificación de identidad">
      <TemporaryAccess />
      {!data ? (
        <Loading error={error} />
      ) : !review ? (
        <p className="mut">No hay verificaciones pendientes de revisión.</p>
      ) : (
        <>
          <Table head={['Persona', 'Espera', 'Coincidencia facial', '']}>
            {data.map((r) => (
              <tr key={r.sessionId}>
                <td>{r.username ? `@${r.username}` : r.accountId}</td>
                <td>{formatMinutes(minutesSince(r.createdAt))}</td>
                <td>{Math.round(r.checks.faceMatch * 100)} %</td>
                <td>
                  <Button small variant="secondary" onClick={() => setSelected(r.sessionId)}>
                    Revisar
                  </Button>
                </td>
              </tr>
            ))}
          </Table>
          <div className="cols">
            <div className="card">
              <strong>Documento y selfie</strong>
              <span className="mut">
                Se ven en la consola del proveedor de verificación: LUMEN no guarda las imágenes.
              </span>
            </div>
            <div className="card">
              <strong>Comprobaciones</strong>
              <ul className="cols" aria-label="Comprobaciones">
                <Check label="Documento auténtico" ok={review.checks.documentAuthentic} />
                <Check label="Mayor de 18 años" ok={review.checks.adult} />
                <Check
                  label="Coincidencia facial"
                  ok={review.checks.faceMatch >= FACE_MATCH_OK}
                  detail={`${Math.round(review.checks.faceMatch * 100)} %`}
                />
                <Check label="Sin duplicados" ok={review.checks.noDuplicates} />
              </ul>
            </div>
          </div>
          <div className="row">
            <Button onClick={() => decide('aprobar')}>Aprobar</Button>
            <Button variant="secondary" onClick={() => decide('nuevas-fotos')}>
              Pedir nuevas fotos
            </Button>
            <Button variant="danger" onClick={() => decide('rechazar')}>
              Rechazar
            </Button>
          </div>
          {failed ? <Alert tone="danger" title="No se ha podido guardar la decisión." /> : null}
        </>
      )}
    </Page>
  );
}
