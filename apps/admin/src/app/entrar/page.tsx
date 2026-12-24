'use client';
import {
  StaffEnrollStartSchema,
  type StaffLoginResult,
  type WebAuthnChallenge,
} from '@lumen/contracts';
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Alert, Button } from '@/components/ui';
import { api, firstIssue } from '@/lib/api';
import { staffToken } from '@/lib/session';

type Options = Parameters<typeof startAuthentication>[0]['optionsJSON'];
type EnrollOptions = Parameters<typeof startRegistration>[0]['optionsJSON'];

/** Entrada al panel: solo con llave de seguridad física (SEC-21). */
export default function SignIn() {
  const router = useRouter();
  const [invite, setInvite] = useState('');
  const [message, setMessage] = useState<{ tone?: 'danger'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setMessage(null);
    try {
      await action();
    } catch {
      setMessage({
        tone: 'danger',
        text: 'La llave no se ha podido comprobar. Vuelve a intentarlo.',
      });
    } finally {
      setBusy(false);
    }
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
    const issue = firstIssue(StaffEnrollStartSchema, { invite: invite.trim() });
    if (issue) return setMessage({ tone: 'danger', text: 'El código de invitación no es válido.' });
    return run(async () => {
      const code = invite.trim();
      const { challengeId, options } = await api<WebAuthnChallenge>('POST', 'enroll/options', {
        invite: code,
      });
      const response = await startRegistration({
        optionsJSON: options as unknown as EnrollOptions,
      });
      await api('POST', 'enroll', { invite: code, challengeId, response });
      setInvite('');
      setMessage({ text: 'Llave registrada. Ya puedes entrar con ella.' });
    });
  };

  return (
    <main className="center">
      <div className="narrow">
        <div className="logo">
          lumen<span>.</span>
        </div>
        <h1 className="t-title-lg">Administración interna</h1>
        <p className="mut">Solo para el equipo de LUMEN. Entra con tu llave de seguridad física.</p>
        <Button onClick={signIn} disabled={busy}>
          Entrar con la llave
        </Button>
        {message ? <Alert tone={message.tone} title={message.text} /> : null}
        <div className="card">
          <div className="field">
            <label htmlFor="invite">¿Tienes una invitación? Registra tu llave</label>
            <input
              id="invite"
              value={invite}
              autoComplete="off"
              onChange={(e) => setInvite(e.target.value)}
            />
          </div>
          <Button variant="secondary" onClick={enroll} disabled={busy}>
            Registrar llave
          </Button>
        </div>
      </div>
    </main>
  );
}
