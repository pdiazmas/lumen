import { Button, ListItem, SecurityAlert, Switch, Text, TextField } from '@lumen/ui';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { MessagingFallback } from '@/features/messaging/MessagingGate';
import { backupApi } from '@/messaging/api';
import {
  backupNow,
  loadBackupSettings,
  recoveryCode,
  restoreBackup,
  setAutoBackup,
} from '@/messaging/backup';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessaging } from '@/messaging/state';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';

/** Símbolos de unidad, iguales en es, ca y en. Hermes no separa la unidad con `style: 'unit'`. */
const UNITS = ['B', 'KB', 'MB', 'GB'] as const;

function useFormatBytes() {
  const { i18n } = useTranslation();
  return (bytes: number) => {
    const exp = Math.min(
      Math.floor(Math.log(Math.max(bytes, 1)) / Math.log(1024)),
      UNITS.length - 1,
    );
    const amount = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(
      bytes / 1024 ** exp,
    );
    return `${amount} ${UNITS[exp]}`;
  };
}

function Restore({ runtime }: { runtime: MessagingRuntime }) {
  const { t } = useTranslation();
  const [code, setCode] = useState('');
  const [restored, setRestored] = useState<number | null>(null);
  const restore = useAction(async () => setRestored(await restoreBackup(runtime, code)));
  return (
    <ListSection title={t('messages.restore')}>
      <View style={{ gap: 12 }}>
        <TextField
          label={t('messages.restoreCode')}
          value={code}
          onChangeText={setCode}
          mono
          autoCapitalize="none"
        />
        <Button
          label={t('messages.restore')}
          variant="secondary"
          disabled={!code || restore.busy}
          onPress={() => void restore.run()}
        />
        {restore.error ? <Text tone="danger">{t('messages.restoreFailed')}</Text> : null}
        {restored !== null ? (
          <Text tone="inkMuted">{t('messages.restoreDone', { count: restored })}</Text>
        ) : null}
      </View>
    </ListSection>
  );
}

function BackupScreen({ runtime }: { runtime: MessagingRuntime }) {
  const { t } = useTranslation();
  const date = useFormatDate({ dateStyle: 'medium', timeStyle: 'short' });
  const bytes = useFormatBytes();
  const loadInfo = useCallback(() => backupApi.info(), []);
  const { data: info, reload } = useResource(loadInfo);
  const [settings, setSettings] = useState<{ key: string; auto: boolean } | null>(null);
  const [showCode, setShowCode] = useState(false);
  useEffect(() => {
    void loadBackupSettings().then(setSettings);
  }, []);
  const backup = useAction(async () => {
    await backupNow(runtime);
    await reload();
  });
  const toggleAuto = async (auto: boolean) => {
    await setAutoBackup(auto);
    setSettings((s) => (s ? { ...s, auto } : s));
  };

  return (
    <Screen
      header={<ScreenHeader title={t('messages.backup')} leading={<BackButton />} />}
      footer={
        <Button
          label={t('messages.backupNow')}
          block
          disabled={backup.busy}
          onPress={() => void backup.run()}
        />
      }
    >
      {info ? (
        <SecurityAlert
          tone="success"
          icon="confirmar"
          title={t('messages.backupActive')}
          text={t('messages.backupLast', { date: date(info.updatedAt) })}
        />
      ) : (
        <SecurityAlert
          tone="info"
          title={t('messages.backupNone')}
          text={t('messages.backupNoneText')}
        />
      )}
      {backup.error ? <Text tone="danger">{t('messages.backupFailed')}</Text> : null}
      {settings ? (
        <View>
          <Switch
            label={t('messages.autoDaily')}
            value={settings.auto}
            onChange={(on) => void toggleAuto(on)}
          />
          <ListItem
            icon="llave"
            title={t('messages.backupKey')}
            subtitle={t('messages.backupKeySub')}
            chevron
            onPress={() => setShowCode((v) => !v)}
          />
          {info ? (
            <ListItem
              title={t('messages.size')}
              trailing={<Text tone="inkMuted">{bytes(info.size)}</Text>}
              last
            />
          ) : null}
        </View>
      ) : null}
      {showCode && settings ? (
        <View style={{ gap: 8 }}>
          <Text tone="inkMuted">{t('messages.codeHelp')}</Text>
          <Text variant="mono" selectable>
            {recoveryCode(settings.key)}
          </Text>
        </View>
      ) : null}
      <Text variant="bodySm" tone="inkMuted">
        {t('messages.backupWarning')}
      </Text>
      <Restore runtime={runtime} />
    </Screen>
  );
}

/** Copia de seguridad (m-msg-copia, MSG-28): cifrada en el móvil; solo tú tienes la clave. */
export default function Copia() {
  const { t } = useTranslation();
  const runtime = useMessaging((s) => s.runtime);
  return runtime ? (
    <BackupScreen runtime={runtime} />
  ) : (
    <MessagingFallback title={t('messages.backup')} />
  );
}
