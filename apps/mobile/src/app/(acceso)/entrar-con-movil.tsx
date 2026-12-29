import { Button, StatusText, Text } from '@lumen/ui';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { askPhone } from '@/api/approvals';
import { completeSignIn } from '@/api/completeSignIn';
import { useResource } from '@/api/useResource';
import { formatCode, linkQr } from '@/features/access/linkQr';
import { useAnswer } from '@/features/access/useAnswer';
import { QrCode } from '@/features/messaging/QrCode';
import { AuthScreen } from '@/shell/AuthScreen';

const QR_SIZE = 220;

/** La copia de los chats y su cifrado solo se cargan aquí: no pesan en la portada. */
const backup = () => import('@/messaging/backup');

/** Entrar en el navegador leyendo un código con la app, sin correo ni contraseña (D-290). */
export default function EntrarConMovil() {
  const { t } = useTranslation();
  const { data, failed, reload } = useResource(
    useCallback(async () => {
      const chatsKey = await (await backup()).newLinkKey();
      return { chatsKey, ...(await askPhone.toEnter()) };
    }, []),
  );
  const answer = useAnswer(data?.requestId, async ({ result, chats }) => {
    if (!data || result?.status !== 'authenticated') return;
    // Antes de abrir la sesión: al arrancar, los chats ya encuentran con qué recuperarse.
    if (chats) await (await backup()).adoptBackup(result.account.id, chats, data.chatsKey);
    await completeSignIn(result);
  });
  const waiting = data && answer === 'waiting';
  return (
    <AuthScreen
      title={t('approve.enterTitle')}
      footer={
        waiting ? null : (
          <Button
            label={t('approve.newCode')}
            block
            loading={!data && !failed}
            onPress={() => void reload()}
          />
        )
      }
    >
      {waiting ? (
        <>
          <Text tone="inkMuted">{t('approve.enterIntro')}</Text>
          <QrCode
            value={linkQr(data.code, data.chatsKey)}
            size={QR_SIZE}
            label={t('approve.qrLabel')}
          />
          <Text tone="inkMuted" align="center">
            {t('approve.orType')}
          </Text>
          <Text
            variant="mono"
            align="center"
            selectable
            accessibilityLabel={data.code.split('').join(' ')}
          >
            {formatCode(data.code)}
          </Text>
        </>
      ) : (
        <StatusText
          message={data ? t(`approve.${answer}`) : failed ? t('errors.loadFailedText') : null}
        />
      )}
    </AuthScreen>
  );
}
