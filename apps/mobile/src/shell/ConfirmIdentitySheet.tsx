import type { ConfirmationStart, Locale } from '@lumen/contracts';
import { Button, OtpField, Sheet, Text, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { accountApi } from '@/api/identity';
import { useAction } from '@/api/useAction';
import { ResendCode } from '@/features/access/ResendCode';

const CODE_LENGTH = 6;
/** La cuenta solo tiene un teléfono y este servidor no manda SMS (PRO9-04). */
const SEND_MESSAGES = { CONFLICT: 'security.confirmNoContact' } as const;

/**
 * Antes de una acción delicada (EST-60): manda un código al teléfono o al correo de la cuenta y,
 * cuando se escribe bien, avisa para repetir la acción.
 */
export function ConfirmIdentitySheet({
  onConfirmed,
  onClose,
}: {
  onConfirmed: () => void;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [sent, setSent] = useState<ConfirmationStart | null>(null);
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
    setSent(await accountApi.startConfirmation(i18n.language as Locale));
    setCode('');
  }, SEND_MESSAGES);
  const check = useAction(async () => {
    setLast('check');
    if (!sent) return;
    await accountApi.confirmIdentity(sent.challengeId, code);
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
  // El código se pide una sola vez, al abrir la hoja.
  const requested = useRef(false);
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
  const error = last === 'send' ? sendError : check.error;

  return (
    <Sheet visible title={t('security.confirmTitle')} onClose={onClose}>
      <View style={{ gap: space[3] }}>
        <Text tone="inkMuted">
          {(() => {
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
        {sent ? <ResendCode sent={sent} busy={sending} onPress={() => void send()} /> : null}
        {!sent && sendError ? (
          unreachable ? (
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
