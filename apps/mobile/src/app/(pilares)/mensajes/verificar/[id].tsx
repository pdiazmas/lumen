import { Button, SecurityAlert, StatusText, Text, space } from '@lumen/ui';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { MessagingFallback } from '@/features/messaging/MessagingGate';
import { QrCode } from '@/features/messaging/QrCode';
import { useChatParams } from '@/features/messaging/useChatParams';
import { usePeerName } from '@/features/messaging/usePeerName';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useChangedIdentity, useMessaging } from '@/messaging/state';
import { BackButton } from '@/shell/BackButton';
import { askPermission } from '@/shell/permission';
import { Screen, ScreenHeader } from '@/shell/Screen';

const QR_SIZE = 220;

/** Las 60 cifras en bloques de cinco, cuatro por línea: caben en un móvil estrecho. */
const formatDigits = (digits: string) =>
  (digits.match(/.{1,20}/g) ?? []).map((line) => line.match(/.{1,5}/g)!.join(' ')).join('\n');

function Scanner({ onScanned }: { onScanned: (data: string) => void }) {
  const { t } = useTranslation();
  const [permission, request] = useCameraPermissions();
  if (!permission?.granted)
    return (
      <View style={{ gap: space[3] }}>
        <Text tone="inkMuted">{t('messages.cameraPermission')}</Text>
        <Button
          label={t('messages.allowCamera')}
          variant="secondary"
          onPress={() => void askPermission(request, permission)}
        />
      </View>
    );
  return (
    <CameraView
      style={{ height: QR_SIZE, borderRadius: 12 }}
      barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
      onBarcodeScanned={({ data }) => onScanned(data)}
    />
  );
}

function VerifyScreen({ runtime, peerId }: { runtime: MessagingRuntime; peerId: string }) {
  const { t } = useTranslation();
  const name = usePeerName(peerId);
  // Si cambia de identidad con la pantalla abierta, el código es otro.
  const changed = useChangedIdentity([peerId]);
  const { data, failed, reload } = useResource(
    useCallback(
      async () => ({ changed, safety: await runtime.safetyNumber(peerId) }),
      [runtime, peerId, changed],
    ),
  );
  const safety = data?.changed === changed ? data.safety : null;
  const [scanning, setScanning] = useState(false);
  const [match, setMatch] = useState<boolean | null>(null);

  const check = useAction(async (scanned: string) => {
    setScanning(false);
    setMatch(null);
    setMatch(await runtime.matchesScanned(peerId, scanned));
  });

  const header = <ScreenHeader title={t('messages.verify')} leading={<BackButton />} />;
  if (!safety)
    return (
      <Screen header={header} failed={failed} onRefresh={reload}>
        {failed ? null : (
          <Text tone="inkMuted">{t(data ? 'messages.noSession' : 'common.loading')}</Text>
        )}
      </Screen>
    );
  return (
    <Screen
      header={header}
      footer={
        scanning ? null : (
          <Button icon="qr" label={t('messages.scan')} block onPress={() => setScanning(true)} />
        )
      }
    >
      <Text tone="inkMuted">{t('messages.verifyIntro', { name })}</Text>
      {scanning ? (
        <Scanner onScanned={(code) => void check.run(code)} />
      ) : (
        <QrCode value={safety.scannable} size={QR_SIZE} label={t('messages.qr')} />
      )}
      <Text
        variant="mono"
        align="center"
        accessibilityLabel={(safety.displayable.match(/.{1,5}/g) ?? [])
          .map((block) => block.split('').join(' '))
          .join(', ')}
      >
        {formatDigits(safety.displayable)}
      </Text>
      <StatusText message={check.error} />
      {match === true ? (
        <SecurityAlert
          tone="success"
          icon="confirmar"
          title={t('messages.verified')}
          text={t('messages.verifiedText', { name })}
        />
      ) : null}
      {match === false ? (
        <SecurityAlert
          tone="danger"
          title={t('messages.mismatch')}
          text={t('messages.mismatchText')}
        />
      ) : null}
    </Screen>
  );
}

/** Verificar cifrado (m-msg-verificar-cifrado, SEC-17): número de seguridad y código QR. */
export default function VerificarCifrado() {
  const { t } = useTranslation();
  const { peerId } = useChatParams();
  const runtime = useMessaging((s) => s.runtime);
  if (peerId && runtime) return <VerifyScreen runtime={runtime} peerId={peerId} />;
  return <MessagingFallback title={t('messages.verify')} />;
}
