import { useEffect, useState } from 'react';
import { file } from '@/lib/api';
import { useAction } from '@/lib/useAction';
import { Button, Result } from './ui';

/**
 * Una foto o un vídeo denunciado. No se ve hasta que se pide: puede ser desagradable, y cada vez que
 * se abre queda en el registro de accesos.
 */
export function EvidenceMedia({
  caseId,
  mediaId,
  label,
}: {
  caseId: string;
  mediaId: string;
  label: string;
}) {
  const [shown, setShown] = useState<{ url: string; video: boolean } | null>(null);
  const { result, run } = useAction();
  useEffect(() => () => (shown ? URL.revokeObjectURL(shown.url) : undefined), [shown]);
  const open = () =>
    run(async () => {
      const blob = await file(`moderation/cases/${caseId}/media/${mediaId}`);
      setShown({ url: URL.createObjectURL(blob), video: blob.type.startsWith('video/') });
    }, 'Abierto.');
  if (!shown) {
    return (
      <div className="row">
        <Button variant="secondary" small onClick={open}>
          Ver {label}
        </Button>
        <Result value={result} />
      </div>
    );
  }
  return shown.video ? (
    // Es la prueba tal como se subió: no lleva subtítulos.
    <video className="evidence" controls src={shown.url} aria-label={label} />
  ) : (
    // Viene de memoria: Next no puede optimizarla.
    <img className="evidence" src={shown.url} alt={label} />
  );
}
