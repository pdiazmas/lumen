import { LINK_CODE_LENGTH } from '@lumen/contracts';
import { Button, SecurityAlert, StatusText, Switch, Text, TextField, space } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { approvalsApi } from '@/api/approvals';
import { useAction } from '@/api/useAction';
import { ForeignBackupError, shareBackup } from '@/messaging/backup';
import { useMessaging } from '@/messaging/state';
import { QrScanner } from '@/shell/QrScanner';
import { cleanCode, readLinkQr } from './linkQr';

interface Found {
  code: string;
  /** Solo si se ha escaneado: escrito a mano no llega la clave para pasar los chats. */
  chatsKey?: string;
  deviceName: string;
}

const MESSAGES = { CHALLENGE_EXPIRED: 'approve.codeGone' };

/** Dejar entrar a un navegador con esta cuenta: se lee su código, se mira qué es y se aprueba. */
export function LinkBrowser({ onLinked }: { onLinked: () => void }) {
  const { t } = useTranslation();
  const [scanning, setScanning] = useState(false);
  const [typed, setTyped] = useState('');
  const code = cleanCode(typed);
  const [found, setFound] = useState<Found | null>(null);
  const [unread, setUnread] = useState(false);
  const find = useAction(async (read: Omit<Found, 'deviceName'>) => {
    const { deviceName } = await approvalsApi.findLink(read.code);
    setFound({ ...read, deviceName });
  }, MESSAGES);

  if (found)
    return (
      <Confirm
        found={found}
        onCancel={() => setFound(null)}
        onLinked={() => {
          setFound(null);
          setTyped('');
          onLinked();
        }}
      />
    );
  return (
    <View style={{ gap: space[3] }}>
      <Text tone="inkMuted">{t('approve.linkIntro')}</Text>
      {scanning ? (
        <QrScanner
          onScanned={(data) => {
            const read = readLinkQr(data);
            setScanning(false);
            setUnread(!read);
            if (read) void find.run(read);
          }}
        />
      ) : (
        <Button
          icon="qr"
          label={t('approve.scan')}
          block
          loading={find.busy}
          onPress={() => {
            setUnread(false);
            setScanning(true);
          }}
        />
      )}
      <TextField
        label={t('approve.code')}
        value={typed}
        // Tal como se teclea: corregirlo a cada letra hace que el iPhone se coma algunas.
        onChangeText={setTyped}
        mono
        autoCapitalize="characters"
        autoCorrect={false}
        error={(unread ? t('approve.notOurs') : find.error) ?? undefined}
      />
      <Button
        label={t('common.continue')}
        variant="secondary"
        block
        disabled={code.length !== LINK_CODE_LENGTH}
        loading={find.busy}
        onPress={() => {
          setUnread(false);
          void find.run({ code });
        }}
      />
    </View>
  );
}

function Confirm({
  found: { code, chatsKey, deviceName },
  onCancel,
  onLinked,
}: {
  found: Found;
  onCancel: () => void;
  onLinked: () => void;
}) {
  const { t } = useTranslation();
  const runtime = useMessaging((s) => s.runtime);
  const canShare = !!runtime && !!chatsKey;
  const [withChats, setWithChats] = useState(true);
  const [foreign, setForeign] = useState(false);
  const link = useAction(async () => {
    try {
      const chats = canShare && withChats ? await shareBackup(runtime, chatsKey) : undefined;
      await approvalsApi.approveLink({ code, chats });
    } catch (error) {
      if (!(error instanceof ForeignBackupError)) throw error;
      setForeign(true);
      setWithChats(false);
      return;
    }
    onLinked();
  }, MESSAGES);
  return (
    <View style={{ gap: space[3] }}>
      <Text variant="titleSm">{t('approve.kind.login', { device: deviceName })}</Text>
      <SecurityAlert tone="warning" title={t('approve.warnTitle')} text={t('approve.warnText')} />
      {canShare ? (
        <Switch
          label={t('approve.withChats')}
          description={t('approve.withChatsHelp')}
          value={withChats}
          onChange={setWithChats}
        />
      ) : (
        <Text variant="bodySm" tone="inkMuted">
          {t('approve.withoutChats')}
        </Text>
      )}
      <StatusText message={foreign ? t('approve.foreignBackup') : link.error} />
      <Button
        label={t('approve.letIn')}
        block
        loading={link.busy}
        onPress={() => void link.run()}
      />
      <Button label={t('common.cancel')} variant="ghost" block onPress={onCancel} />
    </View>
  );
}
