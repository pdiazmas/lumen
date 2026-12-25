'use client';
import { kycRef, type KycDecision, type KycReview } from '@lumen/contracts';
import Link from 'next/link';
import { useState } from 'react';
import {
  Badge,
  Button,
  ConfirmButton,
  Loaded,
  Page,
  Result,
  Table,
  TemporaryAccess,
} from '@/components/ui';
import { api } from '@/lib/api';
import { formatMinutes, minutesSince, personName } from '@/lib/text';
import { useAction, type RunAction } from '@/lib/useAction';
import { useResource } from '@/lib/useResource';

const FACE_MATCH_OK = 0.9;
const percent = (ratio: number) => `${Math.round(ratio * 100)} %`;

const DONE: Record<KycDecision['outcome'], string> = {
  aprobar: 'aprobada',
  'nuevas-fotos': 'a la espera de nuevas fotos',
  rechazar: 'rechazada',
};

function Check({ label, ok, detail }: { label: string; ok: boolean; detail?: string }) {
  return (
    <li className="row">
      <Badge tone={ok ? 'success' : 'warning'}>{ok ? 'Correcto' : 'Revisar'}</Badge>
      <span>{label}</span>
      {detail ? <span className="t-body-sm mut">{detail}</span> : null}
    </li>
  );
}

function Review({ review, run }: { review: KycReview; run: RunAction }) {
  const { sessionId, accountId, checks } = review;
  const name = personName(review.username, accountId);
  const ref = kycRef(sessionId);
  const decide = (outcome: KycDecision['outcome']) =>
    run(
      () => api('POST', `people/kyc/${sessionId}`, { outcome }),
      `Verificación de ${name} ${DONE[outcome]}.`,
      { CONFLICT: 'Esa verificación ya no está en revisión, o es de alguien menor de edad.' },
    );
  return (
    <section className="card" aria-label={`Revisión de ${name}`}>
      <div className="row">
        <h2 className="t-title-sm">
          Revisión de {name} · {ref}
        </h2>
        <Link className="btn btn--secondary btn--sm" href={`/usuarios/${accountId}?caso=${ref}`}>
          Ver ficha
        </Link>
      </div>
      <span className="mut">
        El documento y el selfie se ven en la consola del proveedor de verificación: LUMEN no guarda
        las imágenes.
      </span>
      <ul className="checks" aria-label="Comprobaciones">
        <Check label="Documento auténtico" ok={checks.documentAuthentic} />
        <Check label="Mayor de 18 años" ok={checks.adult} />
        <Check
          label="Coincidencia facial"
          ok={checks.faceMatch >= FACE_MATCH_OK}
          detail={percent(checks.faceMatch)}
        />
        <Check label="Sin duplicados" ok={checks.noDuplicates} />
      </ul>
      {checks.adult ? null : (
        <span className="mut">El documento es de alguien menor de edad: no se puede aprobar.</span>
      )}
      <div className="row">
        <ConfirmButton
          small
          variant="solid"
          label="Aprobar"
          confirm={`Aprobar a ${name}`}
          disabled={!checks.adult}
          onConfirm={() => decide('aprobar')}
        />
        <Button small variant="secondary" onClick={() => decide('nuevas-fotos')}>
          Pedir nuevas fotos
        </Button>
        <ConfirmButton
          small
          label="Rechazar"
          confirm={`Rechazar a ${name}`}
          onConfirm={() => decide('rechazar')}
        />
      </div>
    </section>
  );
}

/** Revisión manual de identidad (d-adm-kyc). Nunca hay nadie elegido sin haberlo pedido. */
export default function Verification() {
  const queue = useResource(() => api<KycReview[]>('GET', 'people/kyc'), []);
  const [selected, setSelected] = useState<string | null>(null);
  const { result, run } = useAction(queue.reload);
  return (
    <Page title="Verificación de identidad">
      <TemporaryAccess />
      <Loaded resource={queue}>
        {(reviews) => {
          const review = reviews.find((r) => r.sessionId === selected);
          return (
            <>
              <Table
                label="Verificaciones en revisión"
                head={['Persona', 'Número', 'Espera', 'Coincidencia facial', 'Acción']}
                empty="No hay verificaciones pendientes de revisión."
              >
                {reviews.map((r) => (
                  <tr key={r.sessionId}>
                    <td>{personName(r.username, r.accountId)}</td>
                    <td>{kycRef(r.sessionId)}</td>
                    <td>{formatMinutes(minutesSince(r.createdAt))}</td>
                    <td>{percent(r.checks.faceMatch)}</td>
                    <td>
                      <Button
                        small
                        variant="secondary"
                        aria-pressed={r === review}
                        aria-label={`Revisar a ${personName(r.username, r.accountId)}`}
                        onClick={() => setSelected(r.sessionId)}
                      >
                        Revisar
                      </Button>
                    </td>
                  </tr>
                ))}
              </Table>
              {review ? <Review key={review.sessionId} review={review} run={run} /> : null}
            </>
          );
        }}
      </Loaded>
      <Result value={result} />
    </Page>
  );
}
