'use client';
import { AccessRequestSchema, type AccessGrant, type AccessScope } from '@lumen/contracts';
import { useState } from 'react';
import { Alert, Button } from '@/components/ui';
import { api, firstIssue } from '@/lib/api';

const COPY: Record<AccessScope, { title: string; button: string }> = {
  caso: { title: 'Para abrir la ficha hace falta un caso', button: 'Pedir acceso' },
  contacto: { title: 'Pedir acceso a más datos', button: 'Pedir aprobación' },
};

/** Acceso temporal (SEC-21): el de caso es automático con un caso abierto; el de contacto lo aprueba seguridad. */
export function AccessRequest({
  accountId,
  scope,
  onGranted,
}: {
  accountId: string;
  scope: AccessScope;
  onGranted: () => void;
}) {
  const [caseRef, setCaseRef] = useState('');
  const [justification, setJustification] = useState('');
  const [result, setResult] = useState<{ tone?: 'danger'; text: string } | null>(null);

  const submit = async () => {
    const request = {
      accountId,
      scope,
      caseRef: caseRef.trim(),
      justification: justification.trim(),
    };
    const issue = firstIssue(AccessRequestSchema, request);
    if (issue)
      return setResult({ tone: 'danger', text: 'Indica el caso y explica por qué lo necesitas.' });
    try {
      const grant = await api<AccessGrant>('POST', 'people/access', request);
      if (grant.status === 'activo') return onGranted();
      setResult({ text: 'Petición enviada. Otra persona de seguridad tiene que aprobarla.' });
    } catch {
      setResult({
        tone: 'danger',
        text: 'No hay un caso abierto con esa referencia para esta persona.',
      });
    }
  };

  return (
    <div className="card">
      <strong>{COPY[scope].title}</strong>
      <div className="field">
        <label htmlFor={`ref-${scope}`}>Caso</label>
        <input id={`ref-${scope}`} value={caseRef} onChange={(e) => setCaseRef(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor={`why-${scope}`}>Por qué lo necesitas</label>
        <textarea
          id={`why-${scope}`}
          value={justification}
          onChange={(e) => setJustification(e.target.value)}
        />
      </div>
      <div className="row">
        <Button variant="secondary" onClick={submit}>
          {COPY[scope].button}
        </Button>
      </div>
      {result ? <Alert tone={result.tone} title={result.text} /> : null}
    </div>
  );
}
