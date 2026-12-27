'use client';
import { Button, Page } from '@/components/ui';

/** Un fallo del propio panel: se explica y se puede volver a intentar sin perder la sesión. */
export default function PanelError({ reset }: { reset: () => void }) {
  return (
    <Page title="Algo ha fallado en el panel">
      <p>Vuelve a intentarlo. Si sigue pasando, avisa a quien lleva el panel.</p>
      <div>
        <Button onClick={reset}>Reintentar</Button>
      </div>
    </Page>
  );
}
