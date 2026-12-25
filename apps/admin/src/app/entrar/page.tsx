'use client';
import {
  StaffEnrollStartSchema,
  type StaffLoginResult,
  type WebAuthnChallenge,
} from '@lumen/contracts';
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Alert, Button, Field, Result } from '@/components/ui';
import { ApiError, api, isValid } from '@/lib/api';
import { staffToken } from '@/lib/session';
import type { ActionResult } from '@/lib/useAction';

type Options = Parameters<typeof startAuthentication>[0]['optionsJSON'];
type EnrollOptions = Parameters<typeof startRegistration>[0]['optionsJSON'];

/** El navegador falla así cuando se cancela, se acaba el tiempo o la llave ya está registrada. */
const keyFailed = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : 'No se ha usado ninguna llave. Conéctala, vuelve a intentarlo y tócala cuando parpadee.';

/** Entrada al panel: solo con llave de seguridad física (SEC-21). */
export default function SignIn() {
  const router = useRouter();
  const expired = useSearchParams().get('motivo') === 'caducada';
  const [invite, setInvite] = useState('');
  const [issue, setIssue] = useState<string | null>(null);
  const [result, setResult] = useState<ActionResult | null>(null);

  const run = async (action: () => Promise<void>) => {
    setResult(null);
    await action().catch((error: unknown) => setResult({ tone: 'danger', text: keyFailed(error) }));
  };

  const signIn = () =>
    run(async () => {
      const { challengeId, options } = await api<WebAuthnChallenge>('POST', 'session/options');
      const response = await startAuthentication({ optionsJSON: options as unknown as Options });
      const { token } = await api<StaffLoginResult>('POST', 'session', { challengeId, response });
      staffToken.set(token);
      router.replace('/');
    });

  const enroll = () => {
    const code = invite.trim();
    if (!isValid(StaffEnrollStartSchema, { invite: code }))
      return setIssue('El código de invitación no es válido.');
    setIssue(null);
    return run(async () => {
      const { challengeId, options } = await api<WebAuthnChallenge>('POST', 'enroll/options', {
        invite: code,
      });
      const response = await startRegistration({
        optionsJSON: options as unknown as EnrollOptions,
      });
      await api('POST', 'enroll', { invite: code, challengeId, response });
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
            Se cierra a los 30 minutos sin usarla y, siempre, a las 8 horas.
          </Alert>
        ) : null}
        <Button onClick={signIn}>Entrar con la llave</Button>
        <Result value={result} />
        <div className="card">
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
          <Button variant="secondary" onClick={enroll}>
            Registrar llave
          </Button>
        </div>
      </div>
    </main>
  );
}
