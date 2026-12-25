import Link from 'next/link';
import { Page } from '@/components/ui';

export default function NotFound() {
  return (
    <main>
      <Page title="Esta página no existe">
        <p>La dirección está mal escrita o ya no se usa.</p>
        <div>
          <Link className="btn btn--secondary" href="/">
            Ir al resumen
          </Link>
        </div>
      </Page>
    </main>
  );
}
