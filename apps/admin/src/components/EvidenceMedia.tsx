import { useEffect, useState } from 'react';
import { file } from '@/lib/api';
import { useAction } from '@/lib/useAction';
import { Button, Result } from './ui';

/**
 * Una foto, un vídeo o una nota de voz denunciados. No se abren hasta que se pide: puede ser desagradable, y cada vez que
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
  const [shown, setShown] = useState<{ url: string; type: string } | null>(null);
  const { result, run } = useAction();
  useEffect(() => () => (shown ? URL.revokeObjectURL(shown.url) : undefined), [shown]);
  const open = () =>
    run(async () => {
      const blob = await file(`moderation/cases/${caseId}/media/${mediaId}`);
      setShown({ url: URL.createObjectURL(blob), type: blob.type });
    }, 'Abierto.');
  if (!shown) {
    return (
      <div className="row">
        <Button variant="secondary" small onClick={open}>
          Abrir {label}
        </Button>
        <Result value={result} />
      </div>
    );
  }
  // Es la prueba tal como se subió: no lleva subtítulos.
  if (shown.type.startsWith('video/'))
    return <video className="evidence" controls src={shown.url} aria-label={label} />;
  if (shown.type.startsWith('audio/')) return <audio controls src={shown.url} aria-label={label} />;
  // Viene de memoria: Next no puede optimizarla.
  return <img className="evidence" src={shown.url} alt={label} />;
}
