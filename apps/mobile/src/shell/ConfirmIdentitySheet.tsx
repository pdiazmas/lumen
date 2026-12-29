import type { Locale } from '@lumen/contracts';
import { Button, OtpField, Sheet, StatusText, Text, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { askPhone } from '@/api/approvals';
import { accountApi } from '@/api/identity';
import { useAction } from '@/api/useAction';
import { ApiError } from '@/api/client';
import { PhoneApproval } from '@/features/access/PhoneApproval';
import { ResendCode } from '@/features/access/ResendCode';
import { codeInUse, forgetCode, sendCode } from './confirmationCode';

const CODE_LENGTH = 6;
/** La cuenta solo tiene un teléfono y este servidor no manda SMS (PRO9-04). */
const SEND_MESSAGES = { CONFLICT: 'security.confirmNoContact' } as const;

/**
 * Antes de una acción delicada (EST-60): manda un código al teléfono o al correo de la cuenta y,
 * cuando se escribe bien, avisa para repetir la acción. `reason` dice para qué es.
 */
export function ConfirmIdentitySheet({
  reason,
  onConfirmed,
  onClose,
}: {
  reason?: string;
  onConfirmed: () => void;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [sent, setSent] = useState(codeInUse);
  const [code, setCode] = useState('');
  // Se enseña el error de lo último: con un código nuevo, «ese ya no vale» sobra.
  const [last, setLast] = useState<'send' | 'check'>('send');
  const {
    run: send,
    busy: sending,
    error: sendError,
    errorCode: sendErrorCode,
  } = useAction(async () => {
    setLast('send');
    setSent(await sendCode(i18n.language as Locale));
    setCode('');
  }, SEND_MESSAGES);
  // El código se envió y no llegó la respuesta: puede que ya estuviera confirmado.
  const unanswered = useRef(false);
  const check = useAction(async () => {
    setLast('check');
    if (!sent) return;
    try {
      await accountApi.confirmIdentity(sent.challengeId, code);
    } catch (error) {
      const isSpent = error instanceof ApiError && error.code === 'CHALLENGE_EXPIRED';
      // Gastado o caducado: al volver a abrir la hoja hace falta otro.
      if (isSpent) forgetCode();
      // Lo gastó el intento que se cortó: se repite la acción, y si no, se pedirá otro (R9B-08).
      if (!isSpent || !unanswered.current) {
        unanswered.current = error instanceof ApiError && error.code === 'NETWORK';
        throw error;
      }
    }
    forgetCode();
    // Cancelada mientras se comprobaba: lo que se iba a hacer ya no se hace (PRO9-01).
    if (open.current) onConfirmed();
  });
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);
  // El código se pide una sola vez, al abrir la hoja, y solo si no hay uno que aún valga.
  const requested = useRef(!!sent);
  useEffect(() => {
    if (requested.current) return;
    requested.current = true;
    void send();
  }, [send]);
  const askForHelp = () => {
    onClose();
    router.push('/ayuda');
  };
  const unreachable = sendErrorCode === 'CONFLICT';
  // Ya no salen más por ahora: el último sigue valiendo.
  const spent = sendErrorCode === 'RATE_LIMITED';
  const error = last === 'check' ? check.error : spent ? null : sendError;

  return (
    <Sheet visible title={t('security.confirmTitle')} onClose={onClose}>
      <View style={{ gap: space[3] }}>
        {reason ? <Text>{t(reason)}</Text> : null}
        <Text tone="inkMuted">
          {(() => {
            if (spent) return t(sent ? 'security.confirmUseLast' : 'security.confirmNoMore');
            if (!sent) return unreachable ? null : t('security.confirmSending');
            return t(
              sent.channel === 'email' ? 'security.confirmSentEmail' : 'security.confirmSentPhone',
            );
          })()}
        </Text>
        <OtpField
          label={t('auth.codeLabel')}
          length={CODE_LENGTH}
          value={code}
          onChange={setCode}
          autoFocus
          error={error}
        />
        {spent ? <StatusText message={sendError} tone="inkMuted" /> : null}
        {sent && !spent ? (
          <ResendCode sent={sent} busy={sending} onPress={() => void send()} />
        ) : null}
        {!sent && sendError ? (
          unreachable || spent ? (
            <Button label={t('support.contact')} variant="secondary" block onPress={askForHelp} />
          ) : (
            <Button
              label={t('auth.resend')}
              variant="secondary"
              block
              onPress={() => void send()}
            />
          )
        ) : null}
        <Button
          label={t('security.confirmButton')}
          variant="solid"
          block
          disabled={!sent || code.length < CODE_LENGTH}
          loading={check.busy}
          onPress={() => void check.run()}
        />
        <PhoneApproval ask={askPhone.confirmation} onApproved={onConfirmed} />
        {sent ? (
          <Button
            label={t('security.confirmNoAccess')}
            variant="ghost"
            block
            onPress={askForHelp}
          />
        ) : null}
        <Button label={t('common.cancel')} variant="ghost" block onPress={onClose} />
      </View>
    </Sheet>
  );
}
