import type { ConfirmationStart, Locale } from '@lumen/contracts';
import { Button, OtpField, Sheet, StatusText, Text, space } from '@lumen/ui';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { accountApi } from '@/api/identity';
import { useAction } from '@/api/useAction';
import { ResendCode } from '@/features/access/ResendCode';

const CODE_LENGTH = 6;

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
  } = useAction(async () => {
    setLast('send');
    setSent(await accountApi.startConfirmation(i18n.language as Locale));
    setCode('');
  });
  const check = useAction(async () => {
    setLast('check');
    if (!sent) return;
    await accountApi.confirmIdentity(sent.challengeId, code);
    onConfirmed();
  });
  // El código se pide una sola vez, al abrir la hoja.
  const requested = useRef(false);
  useEffect(() => {
    if (requested.current) return;
    requested.current = true;
    void send();
  }, [send]);
  const error = last === 'send' ? sendError : check.error;

  return (
    <Sheet visible title={t('security.confirmTitle')} onClose={onClose}>
      <View style={{ gap: space[3] }}>
        <Text tone="inkMuted">
          {(() => {
            if (!sent) return t('security.confirmSending');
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
        />
        <StatusText variant="bodySm" message={error} />
        {sent ? <ResendCode sent={sent} busy={sending} onPress={() => void send()} /> : null}
        {!sent && sendError ? (
          <Button label={t('auth.resend')} variant="secondary" block onPress={() => void send()} />
        ) : null}
        <Button
          label={t('security.confirmButton')}
          variant="solid"
          block
          disabled={!sent || code.length < CODE_LENGTH}
          loading={check.busy}
          onPress={() => void check.run()}
        />
        <Button label={t('common.cancel')} variant="ghost" block onPress={onClose} />
      </View>
    </Sheet>
  );
}
