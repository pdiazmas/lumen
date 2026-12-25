'use client';
import { StaffEnrollStartSchema, type StaffLoginResult } from '@lumen/contracts';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Alert, Button, Field, Form, Result } from '@/components/ui';
import { api, isValid } from '@/lib/api';
import { keyFailure, registerKey, touchKey } from '@/lib/keys';
import { insidePath, staffToken } from '@/lib/session';
import type { ActionResult } from '@/lib/useAction';

/** Entrada al panel: solo con llave de seguridad física (SEC-21). */
export default function SignIn() {
  const router = useRouter();
  const params = useSearchParams();
  const expired = params.get('motivo') === 'caducada';
  const [invite, setInvite] = useState('');
  const [issue, setIssue] = useState<string | null>(null);
  const [result, setResult] = useState<ActionResult | null>(null);

  const run = async (action: () => Promise<void>) => {
    setResult(null);
    await action().catch((error: unknown) => setResult(keyFailure(error)));
  };

  const signIn = () =>
    run(async () => {
      const { token, session } = await api<StaffLoginResult>('POST', 'session', await touchKey());
      staffToken.open(token, session.member.id);
      router.replace(insidePath(params.get('volver')));
    });

  const enroll = () => {
    const code = invite.trim();
    if (!isValid(StaffEnrollStartSchema, { invite: code }))
      return setIssue('El código de invitación no es válido.');
    setIssue(null);
    return run(async () => {
      await registerKey(code);
      setInvite('');
      setResult({ text: 'Llave registrada. Ya puedes entrar con ella.' });
    });
  };

  return (
    <main className="center">
      <title>Entrar · LUMEN</title>
      <div className="narrow">
        <div className="logo">
          lumen<span>.</span>
        </div>
        <h1 className="t-title-lg">Administración interna</h1>
        <p className="mut">Solo para el equipo de LUMEN. Entra con tu llave de seguridad física.</p>
        {expired && !result ? (
          <Alert tone="info" title="Tu sesión ha caducado">
            Se cierra a los 30 minutos sin usarla y, siempre, a las 8 horas. Lo que estabas
            escribiendo sigue en su caso.
          </Alert>
        ) : null}
        <Button onClick={signIn}>Entrar con la llave</Button>
        <Result value={result} />
        <Form className="card">
          <Field label="¿Tienes una invitación? Registra tu llave" error={issue}>
            {(control) => (
              <input
                {...control}
                value={invite}
                autoComplete="off"
                onChange={(e) => setInvite(e.target.value)}
              />
            )}
          </Field>
          <Button type="submit" variant="secondary" onClick={enroll}>
            Registrar llave
          </Button>
        </Form>
      </div>
    </main>
  );
}
