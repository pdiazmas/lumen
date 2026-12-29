import {
  Button,
  StatusText,
  ListItem,
  SecurityAlert,
  Switch,
  Text,
  TextField,
  space,
  useAnnouncement,
} from '@lumen/ui';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { accountApi } from '@/api/identity';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { MessagingFallback } from '@/features/messaging/MessagingGate';
import { backupApi } from '@/messaging/api';
import {
  backupNow,
  checkBackup,
  loadBackupSettings,
  markBackupCodeSeen,
  NewerBackupError,
  NoBackupError,
  recoveryCode,
  removeBackup,
  restoreBackup,
  setAutoBackup,
  WrongBackupCodeError,
} from '@/messaging/backup';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessaging } from '@/messaging/state';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useConfirmedAction } from '@/shell/useConfirmedAction';
import { useFormatBytes } from '@/shell/useFormatBytes';
import { useFormatDate } from '@/shell/useFormatDate';

/** Sin copia nueva en este tiempo, algo falla y hay que decirlo. */
const STALE_MS = 3 * 24 * 3600_000;

/** Recuperar la copia: con un toque si la abre la clave de este móvil; si no, con su código. */
function Restore({
  runtime,
  opens,
  onRestored,
}: {
  runtime: MessagingRuntime;
  opens: boolean;
  onRestored: () => void;
}) {
  const { t } = useTranslation();
  const [code, setCode] = useState('');
  const [result, setResult] = useState<{ restored: number; skipped: number } | null>(null);
  const [reason, setReason] = useState<string | null>(null);
  const restore = useAction(async () => {
    setReason(null);
    setResult(null);
    try {
      setResult(await restoreBackup(runtime, opens ? undefined : code));
      setCode('');
      onRestored();
    } catch (error) {
      // Sin red no es que el código esté mal: ese caso lo dice la acción.
      if (error instanceof WrongBackupCodeError) setReason(t('messages.restoreFailed'));
      else if (error instanceof NewerBackupError) setReason(t('messages.restoreNewer'));
      else if (error instanceof NoBackupError) setReason(t('messages.restoreNone'));
      else throw error;
    }
  });
  return (
    <ListSection title={t('messages.restore')}>
      <View style={{ gap: space[3] }}>
        {opens ? (
          <Text tone="inkMuted">{t('messages.restoreHere')}</Text>
        ) : (
          <TextField
            label={t('messages.restoreCode')}
            value={code}
            onChangeText={setCode}
            mono
            autoCapitalize="none"
          />
        )}
        <Button
          label={t('messages.restore')}
          variant="secondary"
          disabled={!opens && !code}
          loading={restore.busy}
          onPress={() => void restore.run()}
        />
        <StatusText message={reason ?? restore.error} />
        <StatusText
          tone="inkMuted"
          message={result && t('messages.restoreDone', { count: result.restored })}
        />
        <StatusText
          message={result?.skipped ? t('messages.restoreSkipped', { count: result.skipped }) : null}
        />
      </View>
    </ListSection>
  );
}

function BackupScreen({ runtime }: { runtime: MessagingRuntime }) {
  const { t } = useTranslation();
  const date = useFormatDate({ dateStyle: 'medium', timeStyle: 'short' });
  const bytes = useFormatBytes();
  const { accountId } = runtime;
  // Si no se puede saber de quién es la copia, se trata como ajena: antes de pisarla se pregunta.
  const loadInfo = useCallback(async () => {
    const info = await backupApi.info();
    const unknown = { mine: false, opens: false };
    const checked = info ? await checkBackup(runtime, info).catch(() => unknown) : null;
    const stale = !!info && Date.now() - Date.parse(info.updatedAt) > STALE_MS;
    return { info, checked, stale };
  }, [runtime]);
  const { data, failed, reload } = useResource(loadInfo);
  const info = data?.info;
  const foreign = !!data?.checked && !data.checked.mine;
  /** Es de antes de salir de la cuenta en este móvil: la clave sigue aquí, los chats no. */
  const recoverable = foreign && !!data?.checked?.opens;
  const [done, setDone] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [settings, setSettings] = useState<{ key: string; auto: boolean } | null>(null);
  const [showCode, setShowCode] = useState(false);
  useEffect(() => {
    void loadBackupSettings(accountId)
      .then(setSettings)
      .catch(() => undefined);
  }, [accountId]);
  const save = async () => {
    setDone(false);
    await backupNow(runtime);
    await reload();
    setDone(true);
  };
  const backup = useAction(save);
  // Con el móvil en la mano y el código se abre la copia en otro sitio (R4A-10).
  const reveal = useConfirmedAction(
    async () => {
      await accountApi.checkConfirmation();
      setShowCode(true);
      await markBackupCodeSeen(runtime, true);
    },
    undefined,
    { reason: t('messages.codeReason') },
  );
  const remove = useConfirmedAction(async () => {
    await removeBackup(runtime);
    setSettings((s) => (s ? { ...s, auto: false } : s));
    setDone(false);
    await reload();
  });
  useAnnouncement(done ? t('messages.backupDone') : '');
  const toggleAuto = async (auto: boolean) => {
    await setAutoBackup(accountId, auto);
    setSettings((s) => (s ? { ...s, auto } : s));
  };

  return (
    <Screen
      header={<ScreenHeader title={t('messages.backup')} leading={<BackButton />} />}
      onRefresh={reload}
      failed={failed && !data}
      footer={
        <Button
          label={t('messages.backupNow')}
          block
          loading={backup.busy}
          disabled={!data}
          onPress={() => (foreign ? setReplacing(true) : void backup.run())}
        />
      }
    >
      {foreign ? (
        <SecurityAlert
          tone="warning"
          title={t(recoverable ? 'messages.pendingBackup' : 'messages.otherBackup')}
          text={t(recoverable ? 'messages.pendingBackupText' : 'messages.otherBackupText')}
        />
      ) : info && data.stale && settings?.auto ? (
        <SecurityAlert
          tone="warning"
          title={t('messages.backupStale')}
          text={t('messages.backupStaleText', { date: date(info.updatedAt) })}
        />
      ) : info ? (
        <SecurityAlert
          tone="success"
          icon="confirmar"
          title={t('messages.backupActive')}
          text={t('messages.backupLast', { date: date(info.updatedAt) })}
        />
      ) : data ? (
        <SecurityAlert
          tone="info"
          title={t('messages.backupNone')}
          text={t('messages.backupNoneText')}
        />
      ) : null}
      {done ? <Text tone="inkMuted">{t('messages.backupDone')}</Text> : null}
      <StatusText message={backup.error ? t('messages.backupFailed') : null} />
      <StatusText message={reveal.error ?? remove.error} />
      {removing ? null : (reveal.sheet ?? remove.sheet)}
      {replacing ? (
        <ConfirmSheet
          danger
          title={t('messages.replaceBackup')}
          text={t('messages.replaceBackupText')}
          onClose={() => setReplacing(false)}
          onConfirm={async () => {
            await save();
            setReplacing(false);
          }}
        />
      ) : null}
      {removing ? (
        <ConfirmSheet
          danger
          title={t('messages.removeBackup')}
          text={t('messages.removeBackupText')}
          onClose={() => setRemoving(false)}
          onConfirm={async () => {
            await remove.run();
            setRemoving(false);
          }}
        />
      ) : null}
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
            onPress={() => (showCode ? setShowCode(false) : void reveal.run())}
          />
          {info ? (
            <ListItem
              title={t('messages.size')}
              trailing={<Text tone="inkMuted">{bytes(info.size)}</Text>}
            />
          ) : null}
          {info ? (
            <ListItem
              icon="papelera"
              title={t('messages.removeBackup')}
              last
              onPress={() => setRemoving(true)}
            />
          ) : null}
        </View>
      ) : null}
      {showCode && settings ? (
        <View style={{ gap: space[2] }}>
          <Text tone="inkMuted">{t('messages.codeHelp')}</Text>
          <Text variant="mono" selectable>
            {recoveryCode(settings.key)}
          </Text>
        </View>
      ) : null}
      <Text variant="bodySm" tone="inkMuted">
        {t('messages.backupScope')}
      </Text>
      <Text variant="bodySm" tone="inkMuted">
        {t('messages.backupWarning')}
      </Text>
      <Restore
        runtime={runtime}
        opens={recoverable}
        onRestored={() => {
          void loadBackupSettings(accountId).then(setSettings);
          void reload();
        }}
      />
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
