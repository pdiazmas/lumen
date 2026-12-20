import { IconButton, space, type IconName } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import type { ActiveCall, CallManager } from '@/calls/manager';

/** Botones de la llamada: silenciar, cámara, girar y colgar (m-msg-llamada, m-msg-videollamada). */
export function CallControls({ calls, call }: { calls: CallManager; call: ActiveCall }) {
  const { t } = useTranslation();
  const act = useAction((run: () => Promise<void>) => run());
  const buttons: { icon: IconName; label: string; run: () => Promise<void>; filled?: boolean }[] = [
    {
      icon: call.muted ? 'silencio' : 'microfono',
      label: call.muted ? t('calls.unmute') : t('calls.mute'),
      run: () => calls.toggleMute(),
    },
    {
      icon: 'video',
      label: call.cameraOn ? t('calls.camera') : t('calls.cameraOn'),
      run: () => calls.toggleCamera(),
    },
    ...(call.cameraOn
      ? [{ icon: 'girar' as const, label: t('calls.flipCamera'), run: () => calls.switchCamera() }]
      : []),
    { icon: 'colgar', label: t('calls.hangUp'), run: () => calls.hangUp(), filled: true },
  ];
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'center', gap: space[4] }}>
      {buttons.map((b) => (
        <IconButton
          key={b.icon}
          icon={b.icon}
          label={b.label}
          filled={b.filled}
          onPress={act.busy ? undefined : () => void act.run(b.run)}
        />
      ))}
    </View>
  );
}
