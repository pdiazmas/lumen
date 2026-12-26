'use client';
import { AccessRequestSchema, type AccessScope } from '@lumen/contracts';
import { useState } from 'react';
import { Button, Field, Result } from '@/components/ui';
import { api, isValid } from '@/lib/api';
import { useAction } from '@/lib/useAction';
import { useDraft } from '@/lib/useDraft';

const COPY: Record<AccessScope, { title: string; button: string }> = {
  caso: { title: 'Para abrir la ficha hace falta un caso', button: 'Pedir acceso' },
  contacto: { title: 'Pedir acceso al teléfono y al correo', button: 'Pedir aprobación' },
};

/** Acceso temporal (SEC-21): el de caso es automático con un caso abierto; el de contacto lo aprueba seguridad. */
export function AccessRequest({
  accountId,
  scope,
  initialRef = '',
  onAsked,
}: {
  accountId: string;
  scope: AccessScope;
  /** Caso desde el que se llega, para no tener que copiarlo. */
  initialRef?: string;
  /** Ya está concedido o, si lo tiene que aprobar otra persona, pedido. */
  onAsked: () => void;
}) {
  const [caseRef, setCaseRef] = useState(initialRef);
  const { text: justification, write, sent } = useDraft(`acceso.${scope}.${accountId}`);
  const [issue, setIssue] = useState<string | null>(null);
  const { result, run } = useAction(onAsked);

  const submit = async () => {
    const request = {
      accountId,
      scope,
      caseRef: caseRef.trim(),
      justification: justification.trim(),
    };
    if (!isValid(AccessRequestSchema, request))
      return setIssue('Indica el caso y explica por qué lo necesitas (10 caracteres o más).');
    setIssue(null);
    await run(
      async () => {
        await api('POST', 'people/access', request);
        sent(justification);
      },
      'Petición enviada.',
      { FORBIDDEN: 'No hay un caso abierto con esa referencia para esta persona.' },
    );
  };

  return (
    <section className="card" aria-label={COPY[scope].title}>
      <h2>{COPY[scope].title}</h2>
      <Field label="Caso">
        {(control) => (
          <input
            {...control}
            placeholder="M-12, S-30 o K-1A2B3C"
            value={caseRef}
            onChange={(e) => setCaseRef(e.target.value)}
          />
        )}
      </Field>
      <Field label="Por qué lo necesitas" error={issue}>
        {(control) => (
          <textarea
            {...control}
            maxLength={500}
            value={justification}
            onChange={(e) => write(e.target.value)}
          />
        )}
      </Field>
      <div className="row">
        <Button variant="secondary" onClick={submit}>
          {COPY[scope].button}
        </Button>
      </div>
      <Result value={result} />
    </section>
  );
}
